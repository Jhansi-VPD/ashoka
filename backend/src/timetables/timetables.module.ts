import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, NotificationType, UserRole } from '@prisma/client';
import { IsArray, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { detectClassTimetableConflicts } from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIMETABLE_CONFIG_KEY = 'timetable.periodConfig';
const DEFAULT_WORKING_DAYS = [...DAYS];
const DEFAULT_TIMETABLE_CONFIG = {
  configurationName: 'Standard Weekly Timetable',
  workingDays: [...DEFAULT_WORKING_DAYS],
  collegeStartTime: '08:00',
  collegeEndTime: '16:30',
  periodDuration: 60,
  numberOfPeriods: 7,
  breaks: [
    { name: 'Morning Break', startTime: '11:00', endTime: '11:15' },
    { name: 'Lunch Break', startTime: '12:15', endTime: '13:15' },
    { name: 'Afternoon Break', startTime: '15:15', endTime: '15:30' },
  ],
  effectiveFrom: '',
  effectiveTo: '',
};

function timeToMinutes(value: string): number {
  const [h, m] = String(value || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isValidClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
}

class CreatePeriodDto {
  @IsInt() @Min(1) periodNumber!: number;
  @IsString() name!: string;
  @IsString() startTime!: string;
  @IsString() endTime!: string;
  @IsOptional() @IsString() periodType?: string;
}

class CreateTimetableVersionDto {
  @IsString() academicYearId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsString() batchId!: string;
  @IsString() effectiveFrom!: string;
  @IsString() effectiveTo!: string;
  @IsOptional() @IsString() creationMethod?: string;
}

class CreateTimetableEntryDto {
  @IsString() subjectId!: string;
  @IsString() facultyId!: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() roomId?: string;
  @IsString() roomLabel!: string;
  @IsString() dayOfWeek!: string;
  @IsOptional() @IsString() classType?: string;
  @IsArray() @IsInt({ each: true }) periodNumbers!: number[];
  @IsString() startTime!: string;
  @IsString() endTime!: string;
}

class UpdateTimetableEntryDto {
  @IsOptional() @IsString() subjectId?: string;
  @IsOptional() @IsString() facultyId?: string;
  @IsOptional() @IsString() roomLabel?: string;
  @IsOptional() @IsString() dayOfWeek?: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) periodNumbers?: number[];
  @IsOptional() @IsString() startTime?: string;
  @IsOptional() @IsString() endTime?: string;
  @IsOptional() @IsString() classType?: string;
}

class CreateChangeRequestDto {
  @IsString() entryId!: string;
  @IsString() proposedDay!: string;
  @IsArray() @IsInt({ each: true }) proposedPeriods!: number[];
  @IsString() proposedRoom!: string;
  @IsString() reason!: string;
}

class ReviewChangeRequestDto {
  @IsOptional() @IsString() remarks?: string;
}

class UpdateTimetableConfigDto {
  @IsOptional() @IsString() configurationName?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) workingDays?: string[];
  @IsOptional() @IsString() collegeStartTime?: string;
  @IsOptional() @IsString() collegeEndTime?: string;
  @IsOptional() @IsInt() @Min(1) periodDuration?: number;
  @IsOptional() @IsInt() @Min(1) numberOfPeriods?: number;
  @IsOptional() @IsArray() breaks?: Array<{ name: string; startTime: string; endTime: string }>;
  @IsOptional() @IsString() effectiveFrom?: string;
  @IsOptional() @IsString() effectiveTo?: string;
}

class RejectVersionDto {
  @IsOptional() @IsString() remarks?: string;
}

class CopyDayDto {
  @IsString() fromDay!: string;
  @IsString() toDay!: string;
}

@ApiTags('Timetables')
@ApiBearerAuth()
@Controller()
export class TimetablesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Get('timetables/periods')
  listPeriods() {
    return this.prisma.timetablePeriod.findMany({ orderBy: { startTime: 'asc' } });
  }

  private async readTimetableConfig() {
    const setting = await this.prisma.institutionSetting.findUnique({ where: { key: TIMETABLE_CONFIG_KEY } });
    const stored = setting?.value && typeof setting.value === 'object' ? (setting.value as Record<string, unknown>) : {};
    return { ...DEFAULT_TIMETABLE_CONFIG, ...stored } as typeof DEFAULT_TIMETABLE_CONFIG;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetables/config')
  getTimetableConfig() {
    return this.readTimetableConfig();
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/config')
  async saveTimetableConfig(@CurrentUser() user: AuthUser, @Body() dto: UpdateTimetableConfigDto) {
    const current = await this.readTimetableConfig();
    const workingDays = Array.from(new Set(dto.workingDays ?? current.workingDays));
    if (workingDays.length === 0 || workingDays.some((d) => !DAYS.includes(d))) {
      throw new BadRequestException('Working days must be a non-empty selection of Monday to Saturday.');
    }
    const collegeStartTime = dto.collegeStartTime ?? current.collegeStartTime;
    const collegeEndTime = dto.collegeEndTime ?? current.collegeEndTime;
    if (!isValidClock(collegeStartTime) || !isValidClock(collegeEndTime)) {
      throw new BadRequestException('College start and end times must use HH:MM format.');
    }
    if (timeToMinutes(collegeEndTime) <= timeToMinutes(collegeStartTime)) {
      throw new BadRequestException('College end time must be later than start time.');
    }
    const periodDuration = Number(dto.periodDuration ?? current.periodDuration);
    const numberOfPeriods = Number(dto.numberOfPeriods ?? current.numberOfPeriods);
    if (!Number.isFinite(periodDuration) || periodDuration <= 0 || !Number.isFinite(numberOfPeriods) || numberOfPeriods <= 0) {
      throw new BadRequestException('Period duration and number of periods must be greater than zero.');
    }
    const breaks = Array.isArray(dto.breaks) ? dto.breaks : current.breaks;
    let breakMinutes = 0;
    const normalizedBreaks = breaks.map((b) => {
      const name = String(b?.name ?? 'Break').trim() || 'Break';
      const startTime = String(b?.startTime ?? '');
      const endTime = String(b?.endTime ?? '');
      if (!isValidClock(startTime) || !isValidClock(endTime)) {
        throw new BadRequestException(`Break "${name}" must use HH:MM start and end times.`);
      }
      const s = timeToMinutes(startTime);
      const e = timeToMinutes(endTime);
      if (e <= s) throw new BadRequestException(`Break "${name}" end time must be after start time.`);
      if (s < timeToMinutes(collegeStartTime) || e > timeToMinutes(collegeEndTime)) {
        throw new BadRequestException(`Break "${name}" must fit inside college working hours.`);
      }
      breakMinutes += e - s;
      return { name, startTime, endTime };
    });
    for (let i = 0; i < normalizedBreaks.length; i++) {
      for (let j = i + 1; j < normalizedBreaks.length; j++) {
        const a = normalizedBreaks[i];
        const b = normalizedBreaks[j];
        if (timeToMinutes(a.startTime) < timeToMinutes(b.endTime) && timeToMinutes(b.startTime) < timeToMinutes(a.endTime)) {
          throw new BadRequestException(`Breaks "${a.name}" and "${b.name}" overlap.`);
        }
      }
    }
    const totalNeeded = periodDuration * numberOfPeriods + breakMinutes;
    const available = timeToMinutes(collegeEndTime) - timeToMinutes(collegeStartTime);
    if (totalNeeded > available) {
      throw new BadRequestException('Periods and breaks do not fit inside college working hours.');
    }
    const existingPeriods = await this.prisma.timetablePeriod.findMany({ where: { active: true } });
    for (const p of existingPeriods) {
      if (timeToMinutes(p.startTime) < timeToMinutes(collegeStartTime) || timeToMinutes(p.endTime) > timeToMinutes(collegeEndTime)) {
        throw new BadRequestException(`Existing period "${p.name}" is outside the configured college working hours.`);
      }
    }
    const effectiveFrom = dto.effectiveFrom ?? current.effectiveFrom;
    const effectiveTo = dto.effectiveTo ?? current.effectiveTo;
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new BadRequestException('Configuration effective end date cannot be earlier than start date.');
    }
    const config = {
      configurationName: (dto.configurationName ?? current.configurationName).trim() || 'Standard Weekly Timetable',
      workingDays,
      collegeStartTime,
      collegeEndTime,
      periodDuration,
      numberOfPeriods,
      breaks: normalizedBreaks,
      effectiveFrom,
      effectiveTo,
    };
    await this.prisma.institutionSetting.upsert({
      where: { key: TIMETABLE_CONFIG_KEY },
      update: { value: config as unknown as object, updatedBy: user.name },
      create: { key: TIMETABLE_CONFIG_KEY, value: config as unknown as object, updatedBy: user.name },
    });
    const publishedCount = await this.prisma.classTimetableVersion.count({ where: { status: 'PUBLISHED' } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SAVE_TIMETABLE_CONFIG',
      module: 'Timetables',
      details: `Saved period configuration "${config.configurationName}" (${workingDays.join(', ')})`,
    });
    return {
      ...config,
      note: publishedCount > 0 ? 'Configuration saved. Existing published timetables were not changed.' : 'Configuration saved.',
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/periods')
  async upsertPeriod(@CurrentUser() user: AuthUser, @Body() dto: CreatePeriodDto) {
    if (!dto.name?.trim()) throw new BadRequestException('Period name is required.');
    if (!isValidClock(dto.startTime) || !isValidClock(dto.endTime)) {
      throw new BadRequestException('Period times must use HH:MM format.');
    }
    if (timeToMinutes(dto.endTime) <= timeToMinutes(dto.startTime)) {
      throw new BadRequestException('Period end time must be after start time.');
    }
    const periodType = (dto.periodType ?? 'CLASS').toUpperCase();
    if (!['CLASS', 'BREAK'].includes(periodType)) {
      throw new BadRequestException('Period type must be CLASS or BREAK.');
    }
    const config = await this.readTimetableConfig();
    const start = timeToMinutes(dto.startTime);
    const end = timeToMinutes(dto.endTime);
    if (start < timeToMinutes(config.collegeStartTime) || end > timeToMinutes(config.collegeEndTime)) {
      throw new BadRequestException('Period must fit inside college working hours.');
    }
    const others = await this.prisma.timetablePeriod.findMany({ where: { periodNumber: { not: dto.periodNumber }, active: true } });
    for (const other of others) {
      if (start < timeToMinutes(other.endTime) && timeToMinutes(other.startTime) < end) {
        throw new ConflictException(`Period overlaps with "${other.name}" (${other.startTime}-${other.endTime}).`);
      }
    }
    const saved = await this.prisma.timetablePeriod.upsert({
      where: { periodNumber: dto.periodNumber },
      update: { name: dto.name, startTime: dto.startTime, endTime: dto.endTime, periodType: dto.periodType ?? 'CLASS' },
      create: { periodNumber: dto.periodNumber, name: dto.name, startTime: dto.startTime, endTime: dto.endTime, periodType: dto.periodType ?? 'CLASS' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPSERT_TIMETABLE_PERIOD',
      module: 'Timetables',
      entityId: saved.id,
      details: `Saved period #${saved.periodNumber} ${saved.name} (${saved.startTime}-${saved.endTime})`,
    });
    return saved;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetables/workspace')
  async workspace() {
    const [academicYears, courses, branches, semesters, batches, subjects, faculty, allocations, rooms, periods, versions, holidays, changeRequests, config] = await Promise.all([
      this.prisma.academicYear.findMany({ orderBy: { label: 'desc' } }),
      this.prisma.course.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.branch.findMany({ include: { course: true }, orderBy: { name: 'asc' } }),
      this.prisma.semester.findMany({ orderBy: { number: 'asc' } }),
      this.prisma.batch.findMany({ include: { branch: true, semester: true, _count: { select: { students: true } } }, orderBy: { name: 'asc' } }),
      this.prisma.subject.findMany({ include: { branch: true, semester: true }, orderBy: [{ semesterId: 'asc' }, { code: 'asc' }] }),
      this.prisma.faculty.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, institutionalEmail: true, departmentId: true }, orderBy: { name: 'asc' } }),
      this.prisma.facultyAllocation.findMany({ where: { status: 'Active' }, include: { subject: true, faculty: true, batch: true }, orderBy: [{ batchId: 'asc' }, { subjectId: 'asc' }] }),
      this.prisma.examRoom.findMany({ where: { status: 'Available' }, orderBy: { roomNumber: 'asc' } }),
      this.prisma.timetablePeriod.findMany({ orderBy: { startTime: 'asc' } }),
      this.prisma.classTimetableVersion.findMany({
        include: {
          batch: true,
          branch: true,
          semester: true,
          entries: { include: { subject: true, faculty: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
      this.prisma.academicCalendarEvent.findMany({
        where: { eventType: 'HOLIDAY' },
        select: { id: true, title: true, startDate: true, endDate: true, branchId: true, batchId: true, status: true },
        orderBy: { startDate: 'asc' },
        take: 300,
      }),
      this.prisma.timetableChangeRequest.findMany({ include: { entry: { include: { subject: true, faculty: true, batch: true } } } }),
      this.readTimetableConfig(),
    ]);

    const latestByBatch = new Map<string, (typeof versions)[number]>();
    for (const v of [...versions].sort((a, b) => b.versionNumber - a.versionNumber || b.createdAt.getTime() - a.createdAt.getTime())) {
      if (!latestByBatch.has(v.batchId)) latestByBatch.set(v.batchId, v);
    }
    const statusCount = (status: string) => [...latestByBatch.values()].filter((v) => v.status === status).length;
    const publishedEntriesByBatch = new Map<string, typeof versions[number]['entries']>();
    for (const v of versions) {
      if (v.status === 'PUBLISHED') publishedEntriesByBatch.set(v.batchId, v.entries);
    }
    let conflictCount = 0;
    for (const latest of latestByBatch.values()) {
      if (latest.entries.length === 0) continue;
      const otherEntries = [...publishedEntriesByBatch.entries()]
        .filter(([batchId]) => batchId !== latest.batchId)
        .flatMap(([, entries]) => entries);
      const all = [...latest.entries, ...otherEntries];
      const relevantIds = new Set(latest.entries.map((e) => e.id));
      const found = detectClassTimetableConflicts(all).filter((c) => relevantIds.has(c.entryAId) || (c.entryBId ? relevantIds.has(c.entryBId) : false));
      conflictCount += found.length;
    }
    const overview = {
      totalBranches: branches.length,
      totalActiveBatches: batches.length,
      totalSubjects: subjects.length,
      totalAssignedFaculty: new Set(allocations.map((a) => a.facultyId)).size,
      notCreated: batches.filter((b) => !latestByBatch.has(b.id)).length,
      draft: statusCount('DRAFT'),
      pendingApproval: statusCount('UNDER_REVIEW'),
      approved: statusCount('APPROVED'),
      published: statusCount('PUBLISHED'),
      returnedForCorrection: statusCount('RETURNED_FOR_CORRECTION'),
      conflictCount,
    };
    return {
      overview,
      academicYears,
      courses,
      branches,
      semesters,
      batches,
      subjects,
      faculty,
      allocations,
      rooms,
      periods,
      versions,
      holidays,
      changeRequests,
      config,
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('timetables/periods/:id')
  async deletePeriod(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const period = await this.prisma.timetablePeriod.findUnique({ where: { id } });
    if (!period) throw new NotFoundException('Timetable period not found');
    const inUse = await this.prisma.classTimetableEntry.count({
      where: { periodNumbers: { has: period.periodNumber } },
    });
    if (inUse > 0) {
      throw new ConflictException(`Period #${period.periodNumber} is referenced by ${inUse} timetable slot(s). Remove those slots first.`);
    }
    await this.prisma.timetablePeriod.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_TIMETABLE_PERIOD',
      module: 'Timetables',
      entityId: id,
      details: `Deleted period #${period.periodNumber} (${period.name})`,
    });
    return { deleted: true };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetables/versions')
  listVersions(@Query('batchId') batchId?: string) {
    return this.prisma.classTimetableVersion.findMany({
      where: { ...(batchId ? { batchId } : {}) },
      include: {
        batch: true,
        branch: true,
        semester: true,
        entries: { include: { subject: true, faculty: true, batch: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions')
  async createVersion(@CurrentUser() user: AuthUser, @Body() dto: CreateTimetableVersionDto) {
    const latest = await this.prisma.classTimetableVersion.findFirst({
      where: { batchId: dto.batchId },
      orderBy: { versionNumber: 'desc' },
    });
    const created = await this.prisma.classTimetableVersion.create({
      data: {
        academicYearId: dto.academicYearId,
        courseId: dto.courseId,
        branchId: dto.branchId,
        semesterId: dto.semesterId,
        batchId: dto.batchId,
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        creationMethod: dto.creationMethod ?? 'MANUAL',
        status: 'DRAFT',
        effectiveFrom: dto.effectiveFrom,
        effectiveTo: dto.effectiveTo,
        createdBy: user.name,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_TIMETABLE_VERSION',
      module: 'Timetables',
      entityId: created.id,
      details: `Created timetable draft v${created.versionNumber} for batch ${dto.batchId}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/entries')
  async addEntry(@CurrentUser() user: AuthUser, @Param('id') versionId: string, @Body() dto: CreateTimetableEntryDto) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id: versionId } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable cannot be edited directly; create a new version');
    }
    const created = await this.prisma.classTimetableEntry.create({
      data: {
        versionId,
        subjectId: dto.subjectId,
        facultyId: dto.facultyId,
        batchId: dto.batchId ?? ver.batchId,
        roomId: dto.roomId,
        roomLabel: dto.roomLabel,
        dayOfWeek: dto.dayOfWeek,
        classType: dto.classType ?? 'THEORY',
        periodNumbers: dto.periodNumbers,
        startTime: dto.startTime,
        endTime: dto.endTime,
      },
      include: { subject: true, faculty: true },
    });
    const check = await this.validateVersionConflicts(versionId, { skipCoverage: true });
    if (check.conflictCount > 0) {
      await this.prisma.classTimetableEntry.delete({ where: { id: created.id } });
      throw new ConflictException(`Slot rejected: ${check.conflicts[0]?.description ?? 'timetable conflict'}`);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADD_TIMETABLE_SLOT',
      module: 'Timetables',
      entityId: created.id,
      details: `Added ${dto.dayOfWeek} period [${dto.periodNumbers.join(',')}] slot to version ${versionId}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('timetables/entries/:id')
  async updateEntry(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateTimetableEntryDto) {
    const entry = await this.prisma.classTimetableEntry.findUnique({ where: { id }, include: { version: true } });
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.version.status === 'PUBLISHED') throw new ConflictException('Published timetable is read-only');
    const previous = {
      subjectId: entry.subjectId,
      facultyId: entry.facultyId,
      roomLabel: entry.roomLabel,
      dayOfWeek: entry.dayOfWeek,
      classType: entry.classType,
      periodNumbers: entry.periodNumbers,
      startTime: entry.startTime,
      endTime: entry.endTime,
    };
    const updated = await this.prisma.classTimetableEntry.update({ where: { id }, data: dto });
    const check = await this.validateVersionConflicts(entry.versionId, { skipCoverage: true });
    if (check.conflictCount > 0) {
      await this.prisma.classTimetableEntry.update({ where: { id }, data: previous });
      throw new ConflictException(`Slot update rejected: ${check.conflicts[0]?.description ?? 'timetable conflict'}`);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_TIMETABLE_SLOT',
      module: 'Timetables',
      entityId: id,
      details: `Updated timetable slot ${updated.dayOfWeek} P[${updated.periodNumbers.join(',')}]`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('timetables/entries/:id')
  async removeEntry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const entry = await this.prisma.classTimetableEntry.findUnique({ where: { id }, include: { version: true } });
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.version.status === 'PUBLISHED') throw new ConflictException('Published timetable is read-only');
    const deleted = await this.prisma.classTimetableEntry.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_TIMETABLE_SLOT',
      module: 'Timetables',
      entityId: id,
      details: `Removed timetable slot ${entry.dayOfWeek} P[${entry.periodNumbers.join(',')}] from version ${entry.versionId}`,
    });
    return deleted;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/generate')
  async autoGenerateDraft(@CurrentUser() user: AuthUser, @Param('id') versionId: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id: versionId } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') throw new ConflictException('Cannot overwrite published version');

    const allocs = await this.prisma.facultyAllocation.findMany({
      where: { batchId: ver.batchId, semesterId: ver.semesterId, status: 'Active' },
      include: { subject: true },
    });
    const [configuredRooms, configuredPeriods] = await Promise.all([
      this.prisma.examRoom.findMany({ where: { status: 'Available' } }),
      this.prisma.timetablePeriod.findMany({ where: { active: true }, orderBy: { startTime: 'asc' } }),
    ]);
    const extraRoomLabels = ['A-103', 'A-104', 'B-202'];
    const existingRoomKeys = new Set(configuredRooms.map((r) => r.roomNumber.trim().toLowerCase()));
    const rooms: Array<{ id: string | null; roomNumber: string }> = [
      ...configuredRooms.map((r) => ({ id: r.id as string | null, roomNumber: r.roomNumber })),
      ...extraRoomLabels
        .filter((label) => !existingRoomKeys.has(label.toLowerCase()))
        .map((roomNumber) => ({ id: null, roomNumber })),
    ];
    if (allocs.length === 0) throw new BadRequestException('No active faculty allocations for this batch');

    const classSlots = configuredPeriods
      .filter((p) => p.periodType === 'CLASS')
      .map((p) => ({ p: p.periodNumber, start: p.startTime, end: p.endTime }));
    if (classSlots.length === 0) throw new BadRequestException('No active class periods are configured');
    const toMinutes = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + (m || 0);
    };
    const labBlocks: Array<{ periods: number[]; start: string; end: string }> = [];
    for (let i = 0; i + 2 < classSlots.length; i++) {
      const a = classSlots[i];
      const b = classSlots[i + 1];
      const c = classSlots[i + 2];
      if (a.end === b.start && b.end === c.start && toMinutes(c.end) - toMinutes(a.start) === 180) {
        labBlocks.push({ periods: [a.p, b.p, c.p], start: a.start, end: c.end });
      }
    }

    await this.prisma.classTimetableEntry.deleteMany({ where: { versionId } });
    const created = [];
    const occupiedSlotKeys = new Set<string>();
    const globalDayLoad = new Map<string, number>();

    // Keep new slots free of faculty, room and batch clashes with published timetables
    // of other batches and with other batches' drafts/reviews still in the pipeline.
    const publishedEntries = await this.prisma.classTimetableEntry.findMany({
      where: {
        version: {
          id: { not: versionId },
          batchId: { not: ver.batchId },
          status: { in: ['PUBLISHED', 'APPROVED', 'UNDER_REVIEW', 'DRAFT'] },
        },
      },
      select: { batchId: true, facultyId: true, roomLabel: true, dayOfWeek: true, periodNumbers: true },
    });
    for (const entry of publishedEntries) {
      const roomKey = entry.roomLabel.trim().toLowerCase();
      globalDayLoad.set(
        entry.dayOfWeek,
        (globalDayLoad.get(entry.dayOfWeek) ?? 0) + entry.periodNumbers.length
      );
      for (const p of entry.periodNumbers) {
        occupiedSlotKeys.add(`b:${entry.batchId}:${entry.dayOfWeek}:${p}`);
        occupiedSlotKeys.add(`f:${entry.facultyId}:${entry.dayOfWeek}:${p}`);
        occupiedSlotKeys.add(`r:${roomKey}:${entry.dayOfWeek}:${p}`);
      }
    }

    // Each theory subject gets one session per weekly credit hour (3 or 4).
    // A lab subject gets one continuous 3-hour lab block.
    const tasks: Array<{ alloc: (typeof allocs)[number]; wantsLab: boolean }> = [];
    const maxSessions = Math.max(
      1,
      ...allocs.map((a) => (a.subject.isElective ? 1 : Math.max(1, a.subject.credits)))
    );
    for (let session = 0; session < maxSessions; session++) {
      for (const alloc of allocs) {
        const wantsLab = alloc.subject.isElective;
        const sessionCount = wantsLab ? 1 : Math.max(1, alloc.subject.credits);
        if (session < sessionCount) tasks.push({ alloc, wantsLab });
      }
    }

    const subjectDayCounts = new Map<string, number>();
    const batchDayCounts = new Map<string, number>();
    const batchPeriodLoad = new Map<string, number>();
    const incMap = (map: Map<string, number>, key: string) =>
      map.set(key, (map.get(key) ?? 0) + 1);

    for (let idx = 0; idx < tasks.length; idx++) {
      const { alloc, wantsLab } = tasks[idx];
      if (wantsLab && labBlocks.length === 0) {
        throw new BadRequestException('No continuous 3-hour lab block is configured');
      }
      const candidateSlots = wantsLab
        ? labBlocks
        : classSlots.map((s) => ({ periods: [s.p], start: s.start, end: s.end }));

      let chosenDay = '';
      let chosenPeriods: number[] = [];
      let chosenRoom: (typeof rooms)[number] | null = null;
      let chosenRoomLabel = '';
      let chosenStart = '';
      let chosenEnd = '';
      let bestScore = Number.POSITIVE_INFINITY;
      const dayOffset = idx % DAYS.length;

      for (let dOff = 0; dOff < DAYS.length; dOff++) {
        const candDay = DAYS[(dayOffset + dOff) % DAYS.length];
        const sameSubjectOnDay = subjectDayCounts.get(`${ver.batchId}:${alloc.subjectId}:${candDay}`) ?? 0;
        const batchDayLoad = batchDayCounts.get(candDay) ?? 0;
        const globalLoad = globalDayLoad.get(candDay) ?? 0;
        for (const candSlot of candidateSlots) {
          const pList = candSlot.periods;
          for (const room of rooms.length > 0 ? rooms : [{ id: null, roomNumber: `Room ${101 + idx}` }]) {
            const roomLabel = room.roomNumber;
            const roomKey = roomLabel.trim().toLowerCase();
            const clash = pList.some(
              (p) =>
                occupiedSlotKeys.has(`b:${ver.batchId}:${candDay}:${p}`) ||
                occupiedSlotKeys.has(`f:${alloc.facultyId}:${candDay}:${p}`) ||
                occupiedSlotKeys.has(`r:${roomKey}:${candDay}:${p}`)
            );
            if (clash) continue;
            const periodLoad = batchPeriodLoad.get(pList.join(',')) ?? 0;
            const score =
              sameSubjectOnDay * 10000 +
              batchDayLoad * 100 +
              periodLoad * 20 +
              globalLoad +
              dOff * 0.1;
            if (score < bestScore) {
              bestScore = score;
              chosenDay = candDay;
              chosenPeriods = pList;
              chosenRoom = room;
              chosenRoomLabel = roomLabel;
              chosenStart = candSlot.start;
              chosenEnd = candSlot.end;
            }
          }
        }
      }

      if (!chosenRoom) {
        throw new BadRequestException(
          `No free slot is available for ${alloc.subject.code}. Free a period, room, or faculty slot and try again.`
        );
      }

      const roomKey = chosenRoomLabel.trim().toLowerCase();
      for (const p of chosenPeriods) {
        occupiedSlotKeys.add(`b:${ver.batchId}:${chosenDay}:${p}`);
        occupiedSlotKeys.add(`f:${alloc.facultyId}:${chosenDay}:${p}`);
        occupiedSlotKeys.add(`r:${roomKey}:${chosenDay}:${p}`);
      }
      incMap(subjectDayCounts, `${ver.batchId}:${alloc.subjectId}:${chosenDay}`);
      incMap(batchDayCounts, chosenDay);
      incMap(batchPeriodLoad, chosenPeriods.join(','));
      globalDayLoad.set(chosenDay, (globalDayLoad.get(chosenDay) ?? 0) + chosenPeriods.length);

      const entry = await this.prisma.classTimetableEntry.create({
        data: {
          versionId,
          subjectId: alloc.subjectId,
          facultyId: alloc.facultyId,
          batchId: ver.batchId,
          roomId: chosenRoom.id,
          roomLabel: chosenRoomLabel,
          dayOfWeek: chosenDay,
          classType: wantsLab ? 'LAB' : 'THEORY',
          periodNumbers: chosenPeriods,
          startTime: chosenStart,
          endTime: chosenEnd,
        },
      });
      created.push(entry);
    }

    await this.prisma.classTimetableVersion.update({
      where: { id: versionId },
      data: { creationMethod: 'AUTO_GENERATED', status: 'DRAFT' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'AUTO_GENERATE_TIMETABLE',
      module: 'Timetables',
      entityId: versionId,
      details: `Auto-generated ${created.length} slot(s) with full weekly hours for batch ${ver.batchId}`,
    });
    return { generated: created.length, entries: created };
  }

  private async validateVersionConflicts(versionId: string, options?: { skipCoverage?: boolean }) {
    const ver = await this.prisma.classTimetableVersion.findUnique({
      where: { id: versionId },
      include: { entries: { include: { subject: true, faculty: true, room: true } } },
    });
    if (!ver) throw new NotFoundException('Timetable version not found');

    const [otherPublished, periods, config, allocs, rooms, batchStudents, holidays] = await Promise.all([
      this.prisma.classTimetableEntry.findMany({
        where: {
          versionId: { not: versionId },
          version: { status: 'PUBLISHED', batchId: { not: ver.batchId } },
        },
        select: { id: true, batchId: true, facultyId: true, roomLabel: true, dayOfWeek: true, periodNumbers: true, classType: true },
      }),
      this.prisma.timetablePeriod.findMany({ where: { active: true } }),
      this.readTimetableConfig(),
      this.prisma.facultyAllocation.findMany({
        where: { batchId: ver.batchId, semesterId: ver.semesterId, status: 'Active' },
        include: { subject: true },
      }),
      this.prisma.examRoom.findMany(),
      this.prisma.student.count({ where: { batchId: ver.batchId } }),
      this.prisma.academicCalendarEvent.findMany({
        where: { eventType: 'HOLIDAY' },
        select: { title: true, startDate: true, endDate: true, status: true },
      }),
    ]);

    type Issue = {
      severity: 'ERROR' | 'WARNING' | 'INFO';
      type: string;
      description: string;
      dayOfWeek?: string;
      overlapPeriods?: number[];
      batchId?: string;
      subjectId?: string;
      facultyId?: string;
      roomLabel?: string;
      entryId?: string;
    };
    const issues: Issue[] = [];
    const relevantIds = new Set(ver.entries.map((e) => e.id));
    const conflicts = detectClassTimetableConflicts([...ver.entries, ...otherPublished]).filter(
      (c) => relevantIds.has(c.entryAId) || (c.entryBId ? relevantIds.has(c.entryBId) : false)
    );
    for (const c of conflicts) {
      const entry = ver.entries.find((e) => e.id === c.entryAId) ?? ver.entries.find((e) => e.id === c.entryBId);
      issues.push({
        severity: 'ERROR',
        type: c.type,
        description: c.description,
        dayOfWeek: c.dayOfWeek,
        overlapPeriods: c.overlapPeriods,
        batchId: entry?.batchId,
        subjectId: entry?.subjectId,
        facultyId: entry?.facultyId,
        roomLabel: entry?.roomLabel,
        entryId: entry?.id,
      });
    }

    const periodByNumber = new Map(periods.map((p) => [p.periodNumber, p]));
    const breakPeriods = periods.filter((p) => p.periodType === 'BREAK');
    const roomByLabel = new Map(rooms.map((r) => [r.roomNumber.trim().toLowerCase(), r]));
    const allocBySubject = new Map(allocs.map((a) => [a.subjectId, a]));

    for (const entry of ver.entries) {
      const base = {
        batchId: entry.batchId,
        subjectId: entry.subjectId,
        facultyId: entry.facultyId,
        roomLabel: entry.roomLabel,
        entryId: entry.id,
      };
      if (!DAYS.includes(entry.dayOfWeek)) {
        issues.push({ severity: 'ERROR', type: 'INVALID_DAY', description: `Entry has invalid day "${entry.dayOfWeek}".`, ...base });
      } else if (!config.workingDays.includes(entry.dayOfWeek)) {
        issues.push({ severity: 'ERROR', type: 'NON_WORKING_DAY', description: `${entry.subject.code} is scheduled on ${entry.dayOfWeek}, which is not a configured working day.`, ...base });
      }
      const pnums = [...entry.periodNumbers].sort((a, b) => a - b);
      if (pnums.length === 0) {
        issues.push({ severity: 'ERROR', type: 'PERIOD_CONFLICT', description: `${entry.subject.code} has no period selected.`, ...base });
      }
      for (const pn of pnums) {
        const p = periodByNumber.get(pn);
        if (!p || p.periodType === 'BREAK') {
          issues.push({ severity: 'ERROR', type: 'PERIOD_CONFLICT', description: `${entry.subject.code} uses invalid or break period P${pn}.`, ...base });
        }
      }
      if (pnums.length > 0) {
        const first = periodByNumber.get(pnums[0]);
        const last = periodByNumber.get(pnums[pnums.length - 1]);
        if (first && entry.startTime !== first.startTime) {
          issues.push({ severity: 'ERROR', type: 'PERIOD_CONFLICT', description: `${entry.subject.code} start time ${entry.startTime} does not match period P${first.periodNumber} (${first.startTime}).`, ...base });
        }
        if (last && entry.endTime !== last.endTime) {
          issues.push({ severity: 'ERROR', type: 'PERIOD_CONFLICT', description: `${entry.subject.code} end time ${entry.endTime} does not match period P${last.periodNumber} (${last.endTime}).`, ...base });
        }
        for (let i = 1; i < pnums.length; i++) {
          const prev = periodByNumber.get(pnums[i - 1]);
          const curr = periodByNumber.get(pnums[i]);
          if (!prev || !curr || curr.periodNumber !== prev.periodNumber + 1 || prev.endTime !== curr.startTime) {
            issues.push({ severity: 'ERROR', type: 'NON_CONSECUTIVE_LAB', description: `${entry.subject.code} multi-period session spans a break or has non-continuous periods.`, ...base });
            break;
          }
        }
      }
      const entryStart = timeToMinutes(entry.startTime);
      const entryEnd = timeToMinutes(entry.endTime);
      for (const br of breakPeriods) {
        if (entryStart < timeToMinutes(br.endTime) && timeToMinutes(br.startTime) < entryEnd) {
          issues.push({ severity: 'ERROR', type: 'BREAK_OVERLAP', description: `${entry.subject.code} (${entry.startTime}-${entry.endTime}) overlaps break "${br.name}" (${br.startTime}-${br.endTime}).`, ...base });
        }
      }
      if ((entry.classType === 'LAB' || entry.classType === 'PRACTICAL') && pnums.length > 0) {
        if (pnums.length < 2 || (entry.classType === 'LAB' && entryEnd - entryStart < 180)) {
          issues.push({ severity: 'ERROR', type: 'NON_CONSECUTIVE_LAB', description: `${entry.subject.code} ${entry.classType} must use continuous periods for at least 3 hours.`, ...base });
        }
      }
      if (entry.subject.branchId !== ver.branchId || entry.subject.semesterId !== ver.semesterId) {
        issues.push({ severity: 'ERROR', type: 'ACADEMIC_MAPPING', description: `Subject ${entry.subject.code} is not mapped to this branch and semester.`, ...base });
      }
      if (entry.faculty.status !== 'ACTIVE') {
        issues.push({ severity: 'ERROR', type: 'FACULTY_INACTIVE', description: `Faculty ${entry.faculty.name} is not active.`, ...base });
      }
      const alloc = allocBySubject.get(entry.subjectId);
      if (!alloc) {
        issues.push({ severity: 'ERROR', type: 'ACADEMIC_MAPPING', description: `Subject ${entry.subject.code} has no active faculty allocation for this batch.`, ...base });
      } else if (alloc.facultyId !== entry.facultyId) {
        issues.push({ severity: 'ERROR', type: 'FACULTY_MAPPING', description: `${entry.faculty.name} is not the allocated faculty for ${entry.subject.code}.`, ...base });
      }
      const room = roomByLabel.get(entry.roomLabel.trim().toLowerCase()) ?? entry.room ?? null;
      if (room) {
        if (room.status !== 'Available') {
          issues.push({ severity: 'ERROR', type: 'ROOM_UNAVAILABLE', description: `Room ${entry.roomLabel} is not available (status: ${room.status}).`, ...base });
        }
        if (batchStudents > room.capacity) {
          issues.push({ severity: 'WARNING', type: 'ROOM_CAPACITY', description: `Room ${entry.roomLabel} capacity (${room.capacity}) is below batch strength (${batchStudents}).`, ...base });
        }
      }
    }

    if (!options?.skipCoverage) {
      for (const alloc of allocs) {
        const subjectEntries = ver.entries.filter((e) => e.subjectId === alloc.subjectId);
        if (alloc.subject.isElective) {
          const hasLab = subjectEntries.some((e) => (e.classType === 'LAB' || e.classType === 'PRACTICAL') && e.periodNumbers.length >= 3);
          if (!hasLab) {
            issues.push({ severity: 'ERROR', type: 'REQUIRED_PERIODS', description: `${alloc.subject.code} needs one continuous 3-hour lab block each week.`, batchId: ver.batchId, subjectId: alloc.subjectId });
          }
        } else {
          const scheduled = subjectEntries.filter((e) => e.classType !== 'LAB' && e.classType !== 'PRACTICAL').length;
          const required = Math.max(1, alloc.subject.credits);
          if (scheduled < required) {
            issues.push({ severity: 'ERROR', type: 'REQUIRED_PERIODS', description: `${alloc.subject.code} requires ${required} weekly period(s), but only ${scheduled} scheduled.`, batchId: ver.batchId, subjectId: alloc.subjectId });
          } else if (scheduled > required) {
            issues.push({ severity: 'WARNING', type: 'EXTRA_PERIODS', description: `${alloc.subject.code} has ${scheduled} weekly periods; ${required} configured.`, batchId: ver.batchId, subjectId: alloc.subjectId });
          }
        }
      }
    }

    const holidayStart = ver.effectiveFrom;
    const holidayEnd = ver.effectiveTo;
    for (const h of holidays) {
      if (h.status && !['APPROVED', 'PUBLISHED'].includes(String(h.status))) continue;
      if (h.endDate < holidayStart || h.startDate > holidayEnd) continue;
      const start = new Date(`${h.startDate}T00:00:00Z`);
      const clippedEnd = h.endDate < holidayEnd ? h.endDate : holidayEnd;
      const clippedStart = h.startDate > holidayStart ? h.startDate : holidayStart;
      const end = new Date(`${clippedEnd}T00:00:00Z`);
      const lower = new Date(`${clippedStart}T00:00:00Z`);
      if (Number.isNaN(lower.getTime()) || Number.isNaN(end.getTime())) continue;
      for (let d = new Date(lower); d <= end && d.getTime() - lower.getTime() <= 400 * 86400000; d.setUTCDate(d.getUTCDate() + 1)) {
        const day = DAYS[(d.getUTCDay() + 6) % 7];
        const hasEntry = ver.entries.some((e) => e.dayOfWeek === day);
        if (hasEntry) {
          issues.push({ severity: 'WARNING', type: 'HOLIDAY', description: `Holiday "${h.title}" on ${d.toISOString().slice(0, 10)} (${day}) falls on a scheduled weekday. Confirm no class is expected.`, batchId: ver.batchId, dayOfWeek: day });
          break;
        }
      }
      if (start > end) break;
    }

    const errors = issues.filter((i) => i.severity === 'ERROR');
    const warnings = issues.filter((i) => i.severity === 'WARNING');
    return {
      versionId,
      valid: errors.length === 0,
      conflictCount: errors.length,
      conflicts: errors.map((i) => ({
        type: i.type,
        entryAId: i.entryId ?? '',
        dayOfWeek: i.dayOfWeek ?? '',
        overlapPeriods: i.overlapPeriods ?? [],
        description: i.description,
      })),
      issues,
      warningCount: warnings.length,
    };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('timetables/versions/:id/validate')
  validate(@Param('id') versionId: string) {
    return this.validateVersionConflicts(versionId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetables/versions/:id/conflicts')
  getConflicts(@Param('id') versionId: string) {
    return this.validateVersionConflicts(versionId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('timetables/versions/:id/submit')
  async submitReview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (!['DRAFT', 'RETURNED_FOR_CORRECTION'].includes(ver.status)) {
      throw new ConflictException(`Only Draft or Returned timetables can be submitted (current: ${ver.status}).`);
    }
    const { conflictCount, conflicts, issues } = await this.validateVersionConflicts(id);
    if (conflictCount > 0) throw new ConflictException(`Resolve ${conflictCount} error(s) before review: ${conflicts[0].description}`);
    const updated = await this.prisma.classTimetableVersion.update({ where: { id }, data: { status: 'UNDER_REVIEW' } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_TIMETABLE_REVIEW',
      module: 'Timetables',
      entityId: id,
      details: `Submitted timetable v${updated.versionNumber} for review with ${issues?.filter((i: { severity: string }) => i.severity === 'WARNING').length ?? 0} warning(s)`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/approve')
  async approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status !== 'UNDER_REVIEW') {
      throw new ConflictException(`Only submitted timetables can be approved (current: ${ver.status}).`);
    }
    const updated = await this.prisma.classTimetableVersion.update({
      where: { id },
      data: { status: 'APPROVED', approvedBy: user.name },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_TIMETABLE_VERSION',
      module: 'Timetables',
      entityId: id,
      details: `Approved timetable v${updated.versionNumber}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/reject')
  async returnVersionToDraft(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: RejectVersionDto) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions cannot be returned. Create a new version instead.');
    }
    if (!['UNDER_REVIEW', 'APPROVED'].includes(ver.status)) {
      throw new ConflictException(`Only submitted or approved timetables can be returned (current: ${ver.status}).`);
    }
    const remarks = String(dto?.remarks ?? '').trim();
    if (!remarks) throw new BadRequestException('Returning a timetable for correction requires a comment.');
    const updated = await this.prisma.classTimetableVersion.update({
      where: { id },
      data: { status: 'RETURNED_FOR_CORRECTION' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RETURN_TIMETABLE_FOR_CORRECTION',
      module: 'Timetables',
      entityId: id,
      details: `Returned timetable v${ver.versionNumber} for correction: ${remarks}`,
      oldValue: ver.status,
      newValue: 'RETURNED_FOR_CORRECTION',
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('timetables/versions/:id')
  async deleteVersion(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions cannot be deleted.');
    }
    await this.prisma.$transaction([
      this.prisma.classTimetableEntry.deleteMany({ where: { versionId: id } }),
      this.prisma.classTimetableVersion.delete({ where: { id } }),
    ]);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_TIMETABLE_VERSION',
      module: 'Timetables',
      entityId: id,
      details: `Deleted draft timetable version v${ver.versionNumber}`,
    });
    return { deleted: true };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/publish')
  async publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({
      where: { id },
      include: { batch: { include: { branch: true, semester: true } } },
    });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions are locked.');
    }
    if (ver.status !== 'APPROVED') {
      throw new ConflictException(`Only approved timetables can be published (current: ${ver.status}).`);
    }
    const { conflictCount, conflicts } = await this.validateVersionConflicts(id);
    if (conflictCount > 0) throw new ConflictException(`Cannot publish with hard conflicts: ${conflicts[0].description}`);
    const published = await this.prisma.$transaction(async (tx) => {
      // A newly published timetable replaces the earlier published version of the same batch.
      await tx.classTimetableVersion.updateMany({
        where: { batchId: ver.batchId, status: 'PUBLISHED', id: { not: id } },
        data: { status: 'SUPERSEDED' },
      });
      return tx.classTimetableVersion.update({
        where: { id },
        data: { status: 'PUBLISHED', approvedBy: user.name, publishedAt: new Date() },
      });
    });
    const title = `Class Timetable v${published.versionNumber} Published — ${ver.batch.name}`;
    const message = `${ver.batch.branch?.name ?? 'Programme'} · ${ver.batch.name} · Semester ${ver.batch.semester?.number ?? ''}: new weekly timetable is live from ${published.effectiveFrom} to ${published.effectiveTo}. Open your Timetable page to view it.`;
    const existingNotification = await this.prisma.notification.findFirst({
      where: { title, message, targetBatchId: published.batchId, createdBy: user.name },
    });
    if (!existingNotification) {
      await this.prisma.notification.create({
        data: {
          title,
          message,
          type: NotificationType.GENERAL,
          targetRoles: [UserRole.STUDENT, UserRole.FACULTY],
          targetBatchId: published.batchId,
          targetBranchId: published.branchId,
          targetSemesterId: published.semesterId,
          targetCourseId: published.courseId,
          createdBy: user.name,
        },
      });
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_CLASS_TIMETABLE',
      module: 'Timetables',
      entityId: id,
      details: `Published version v${published.versionNumber} for batch ${published.batchId}`,
    });
    return published;
  }

  @Roles(UserRole.FACULTY)
  @Post('timetables/change-requests')
  async requestChange(@CurrentUser() user: AuthUser, @Body() dto: CreateChangeRequestDto) {
    const entry = await this.prisma.classTimetableEntry.findUnique({ where: { id: dto.entryId } });
    if (!entry) throw new NotFoundException('Timetable entry not found');
    if (entry.facultyId !== user.facultyId) throw new ForbiddenException('You can only request changes for your own classes');
    return this.prisma.timetableChangeRequest.create({
      data: {
        entryId: dto.entryId,
        requestedBy: user.name,
        proposedDay: dto.proposedDay,
        proposedPeriods: dto.proposedPeriods,
        proposedRoom: dto.proposedRoom,
        reason: dto.reason,
      },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('timetables/change-requests')
  listChangeRequests(@CurrentUser() user: AuthUser) {
    return this.prisma.timetableChangeRequest.findMany({
      where: user.role === UserRole.FACULTY && user.facultyId ? { entry: { facultyId: user.facultyId } } : {},
      include: { entry: { include: { subject: true, faculty: true, batch: true } } },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/change-requests/:id/approve')
  async approveChange(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewChangeRequestDto) {
    const req = await this.prisma.timetableChangeRequest.findUnique({ where: { id }, include: { entry: true } });
    if (!req) throw new NotFoundException('Request not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.classTimetableEntry.update({
        where: { id: req.entryId },
        data: { dayOfWeek: req.proposedDay, periodNumbers: req.proposedPeriods, roomLabel: req.proposedRoom },
      });
      return tx.timetableChangeRequest.update({
        where: { id },
        data: { status: ApprovalStatus.APPROVED, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks ?? 'Approved & schedule updated' },
      });
    });
    await this.prisma.notification.create({
      data: {
        title: 'Class Schedule Change Approved',
        message: `${req.entry.dayOfWeek} class moved to ${req.proposedDay} (Period ${req.proposedPeriods.join(', ')}) in ${req.proposedRoom}.`,
        type: NotificationType.GENERAL,
        targetRoles: [UserRole.STUDENT, UserRole.FACULTY],
        createdBy: user.name,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_TIMETABLE_CHANGE',
      module: 'Timetables',
      entityId: id,
      details: `Approved timetable change request ${id} -> ${req.proposedDay} P[${req.proposedPeriods.join(',')}]`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/change-requests/:id/reject')
  async rejectChange(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewChangeRequestDto) {
    const req = await this.prisma.timetableChangeRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Timetable change request not found');
    if (req.status !== ApprovalStatus.PENDING) {
      throw new ConflictException('Timetable change request has already been processed');
    }
    const updated = await this.prisma.timetableChangeRequest.update({
      where: { id },
      data: { status: ApprovalStatus.REJECTED, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks ?? 'Rejected by Admin' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REJECT_TIMETABLE_CHANGE',
      module: 'Timetables',
      entityId: id,
      details: `Rejected timetable change request ${id}: ${dto.remarks ?? 'Rejected by Admin'}`,
    });
    return updated;
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/class-timetable')
  async studentTimetable(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const stu = await this.prisma.student.findUnique({ where: { id: user.studentId } });
    if (!stu) throw new NotFoundException('Student not found');
    const [versions, periods] = await Promise.all([
      this.prisma.classTimetableVersion.findMany({
        where: { batchId: stu.batchId, status: 'PUBLISHED' },
        include: { entries: { include: { subject: true, faculty: true } } },
        orderBy: { versionNumber: 'desc' },
        take: 1,
      }),
      this.prisma.timetablePeriod.findMany({ where: { active: true }, orderBy: { startTime: 'asc' } }),
    ]);
    const latest = versions[0] ?? null;
    return {
      version: latest
        ? {
            id: latest.id,
            versionNumber: latest.versionNumber,
            publishedAt: latest.publishedAt,
          }
        : null,
      entries: latest?.entries ?? [],
      periods: periods.map((p) => ({
        periodNumber: p.periodNumber,
        label: p.name,
        startTime: p.startTime,
        endTime: p.endTime,
        periodType: p.periodType,
      })),
    };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('timetables/versions/:id/import-entries')
  async importEntries(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body()
    body: {
      rows: Array<{
        dayOfWeek: string;
        periodNumber?: number | string;
        periodNumbers?: number[];
        subjectCode: string;
        facultyEmail?: string;
        facultyId?: string;
        roomLabel: string;
        classType?: string;
      }>;
      confirm?: boolean;
    },
  ) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions are locked.');
    }
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    if (rows.length === 0) {
      throw new BadRequestException('No rows provided for import.');
    }

    const [subjects, faculties, periods, rooms, allocs, config] = await Promise.all([
      this.prisma.subject.findMany({ select: { id: true, code: true, name: true, branchId: true, semesterId: true } }),
      this.prisma.faculty.findMany({ where: { status: 'ACTIVE' }, select: { id: true, institutionalEmail: true, name: true } }),
      this.prisma.timetablePeriod.findMany({ where: { active: true } }),
      this.prisma.examRoom.findMany({ select: { id: true, roomNumber: true } }),
      this.prisma.facultyAllocation.findMany({ where: { batchId: ver.batchId, semesterId: ver.semesterId, status: 'Active' } }),
      this.readTimetableConfig(),
    ]);

    const subjectByCode = new Map(subjects.map((s) => [s.code.trim().toUpperCase(), s]));
    const facultyByEmail = new Map(faculties.map((f) => [f.institutionalEmail.trim().toLowerCase(), f]));
    const facultyById = new Map(faculties.map((f) => [f.id, f]));
    const periodByNum = new Map(periods.map((p) => [p.periodNumber, p]));
    const roomByCode = new Map(rooms.map((r) => [r.roomNumber.trim().toUpperCase(), r]));

    const errors: Array<{ row: number; field: string; message: string }> = [];
    const resolved: Array<{
      subjectId: string;
      facultyId: string;
      roomId: string | null;
      roomLabel: string;
      dayOfWeek: string;
      classType: string;
      periodNumbers: number[];
      startTime: string;
      endTime: string;
    }> = [];
    const seenSlots = new Set<string>();

    rows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const day = String(r.dayOfWeek ?? '').trim();
      if (!DAYS.includes(day)) {
        errors.push({ row: rowNum, field: 'dayOfWeek', message: `Invalid day "${day}"` });
      } else if (!config.workingDays.includes(day)) {
        errors.push({ row: rowNum, field: 'dayOfWeek', message: `${day} is not a configured working day` });
      }
      const rawPeriods: number[] = Array.isArray(r.periodNumbers)
        ? r.periodNumbers.map(Number)
        : String(r.periodNumber ?? '')
            .split(/[+,]/)
            .map((x) => Number(x.trim()))
            .filter((x) => Number.isFinite(x));
      const pList = rawPeriods.filter((n, i) => rawPeriods.indexOf(n) === i).sort((a, b) => a - b);
      const resolvedPeriods = pList.map((n) => periodByNum.get(n)).filter((p): p is NonNullable<typeof p> => Boolean(p));
      if (pList.length === 0 || resolvedPeriods.length !== pList.length || resolvedPeriods.some((p) => p.periodType === 'BREAK')) {
        errors.push({ row: rowNum, field: 'periodNumber', message: `Invalid or break period "${r.periodNumber ?? r.periodNumbers ?? ''}"` });
      }
      const classType = String(r.classType ?? 'THEORY').trim().toUpperCase();
      if (!['THEORY', 'LAB', 'PRACTICAL', 'TUTORIAL', 'SEMINAR', 'PROJECT'].includes(classType)) {
        errors.push({ row: rowNum, field: 'classType', message: `Invalid subject type "${classType}"` });
      }
      if (['LAB', 'PRACTICAL'].includes(classType) && pList.length >= 2) {
        for (let i = 1; i < resolvedPeriods.length; i++) {
          if (resolvedPeriods[i].periodNumber !== resolvedPeriods[i - 1].periodNumber + 1 || resolvedPeriods[i - 1].endTime !== resolvedPeriods[i].startTime) {
            errors.push({ row: rowNum, field: 'periodNumber', message: 'Lab or practical periods must be continuous with no break between them' });
            break;
          }
        }
      }
      if (['LAB', 'PRACTICAL'].includes(classType) && pList.length < 2) {
        errors.push({ row: rowNum, field: 'periodNumber', message: 'Lab or practical needs continuous periods (for example 1,2,3)' });
      }
      const subject = subjectByCode.get(String(r.subjectCode ?? '').trim().toUpperCase());
      if (!subject) {
        errors.push({ row: rowNum, field: 'subjectCode', message: `Unknown subject code "${r.subjectCode}"` });
      } else if (subject.branchId !== ver.branchId || subject.semesterId !== ver.semesterId) {
        errors.push({ row: rowNum, field: 'subjectCode', message: `Subject ${subject.code} is not mapped to this branch and semester` });
      }
      const faculty =
        (r.facultyEmail ? facultyByEmail.get(String(r.facultyEmail).trim().toLowerCase()) : undefined) ??
        (r.facultyId ? facultyById.get(String(r.facultyId).trim()) : undefined);
      if (!faculty) {
        errors.push({ row: rowNum, field: 'facultyEmail', message: `Unknown or inactive faculty "${r.facultyEmail ?? r.facultyId ?? ''}"` });
      }
      if (subject && faculty) {
        const allocated = allocs.some((a) => a.subjectId === subject.id && a.facultyId === faculty.id);
        if (!allocated) {
          errors.push({ row: rowNum, field: 'facultyEmail', message: `${faculty.name} is not allocated to ${subject.code} for this batch and semester` });
        }
      }
      const roomLabel = String(r.roomLabel ?? '').trim();
      if (!roomLabel) {
        errors.push({ row: rowNum, field: 'roomLabel', message: 'Room is required' });
      }
      if (day && pList.length > 0) {
        for (const pn of pList) {
          const key = `${day}|${pn}`;
          if (seenSlots.has(key)) {
            errors.push({ row: rowNum, field: 'periodNumber', message: `Duplicate entry for ${day} period ${pn}` });
          }
          seenSlots.add(key);
        }
      }
      const isMultiPeriod = ['LAB', 'PRACTICAL'].includes(classType);
      const periodsOk =
        resolvedPeriods.length === pList.length &&
        pList.length > 0 &&
        (!isMultiPeriod || pList.length >= 2);
      if (
        periodsOk &&
        subject &&
        faculty &&
        roomLabel &&
        DAYS.includes(day) &&
        config.workingDays.includes(day)
      ) {
        const room = roomByCode.get(roomLabel.toUpperCase());
        resolved.push({
          subjectId: subject.id,
          facultyId: faculty.id,
          roomId: room?.id ?? null,
          roomLabel,
          dayOfWeek: day,
          classType,
          periodNumbers: pList,
          startTime: resolvedPeriods[0].startTime,
          endTime: resolvedPeriods[resolvedPeriods.length - 1].endTime,
        });
      }
    });

    if (errors.length > 0 || !body.confirm) {
      return { validCount: resolved.length, errorCount: errors.length, errors, imported: false };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.classTimetableEntry.deleteMany({ where: { versionId: id } });
      await tx.classTimetableEntry.createMany({
        data: resolved.map((entry) => ({
          versionId: id,
          batchId: ver.batchId,
          ...entry,
        })),
      });
      await tx.classTimetableVersion.update({
        where: { id },
        data: { creationMethod: 'EXCEL_IMPORT' },
      });
    });

    const validation = await this.validateVersionConflicts(id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'IMPORT_TIMETABLE_EXCEL',
      module: 'Timetables',
      entityId: id,
      details: `Imported ${resolved.length} entries into timetable v${ver.versionNumber}`,
    });

    return { validCount: resolved.length, errorCount: 0, errors: [], imported: true, validation };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('timetables/versions/:id/duplicate')
  async duplicateVersion(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { targetBatchId?: string },
  ) {
    const source = await this.prisma.classTimetableVersion.findUnique({
      where: { id },
      include: { entries: true },
    });
    if (!source) throw new NotFoundException('Source timetable version not found');
    const targetBatchId = body?.targetBatchId || source.batchId;

    const latest = await this.prisma.classTimetableVersion.findFirst({
      where: { batchId: targetBatchId },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true },
    });
    const nextVersion = (latest?.versionNumber ?? 0) + 1;

    const created = await this.prisma.classTimetableVersion.create({
      data: {
        academicYearId: source.academicYearId,
        courseId: source.courseId,
        branchId: source.branchId,
        semesterId: source.semesterId,
        batchId: targetBatchId,
        versionNumber: nextVersion,
        creationMethod: 'DUPLICATE',
        status: 'DRAFT',
        effectiveFrom: source.effectiveFrom,
        effectiveTo: source.effectiveTo,
        createdBy: user.name,
        entries: {
          create: source.entries.map((e) => ({
            subjectId: e.subjectId,
            facultyId: e.facultyId,
            batchId: targetBatchId,
            roomId: e.roomId,
            roomLabel: e.roomLabel,
            dayOfWeek: e.dayOfWeek,
            classType: e.classType,
            periodNumbers: e.periodNumbers,
            startTime: e.startTime,
            endTime: e.endTime,
          })),
        },
      },
    });
    const check = await this.validateVersionConflicts(created.id);
    if (check.conflictCount > 0) {
      await this.prisma.classTimetableVersion.delete({ where: { id: created.id } });
      throw new ConflictException(`Duplicated timetable is invalid for the target batch: ${check.conflicts[0]?.description ?? 'validation failed'}`);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DUPLICATE_TIMETABLE_VERSION',
      module: 'Timetables',
      entityId: created.id,
      details: `Duplicated timetable v${source.versionNumber} to batch ${targetBatchId} as draft v${nextVersion}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('timetables/versions/:id/copy-day')
  async copyDay(
    @CurrentUser() user: AuthUser,
    @Param('id') versionId: string,
    @Body() dto: CopyDayDto,
  ) {
    if (!DAYS.includes(dto.fromDay) || !DAYS.includes(dto.toDay)) {
      throw new BadRequestException('Source and target days must be Monday to Saturday.');
    }
    if (dto.fromDay === dto.toDay) throw new BadRequestException('Source and target days must be different.');
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id: versionId }, include: { entries: true } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') throw new ConflictException('Published timetables are locked.');
    if (ver.status === 'APPROVED' || ver.status === 'UNDER_REVIEW') {
      throw new ConflictException('Return this version for correction or create a new draft before editing.');
    }
    const sourceEntries = ver.entries.filter((e) => e.dayOfWeek === dto.fromDay);
    if (sourceEntries.length === 0) throw new BadRequestException(`No entries found on ${dto.fromDay}.`);
    if (ver.entries.some((e) => e.dayOfWeek === dto.toDay)) {
      throw new ConflictException(`${dto.toDay} already has entries. Clear that day first or choose an empty day.`);
    }
    const createdIds: string[] = [];
    try {
      for (const e of sourceEntries) {
        const copy = await this.prisma.classTimetableEntry.create({
          data: {
            versionId,
            subjectId: e.subjectId,
            facultyId: e.facultyId,
            batchId: e.batchId,
            roomId: e.roomId,
            roomLabel: e.roomLabel,
            dayOfWeek: dto.toDay,
            classType: e.classType,
            periodNumbers: e.periodNumbers,
            startTime: e.startTime,
            endTime: e.endTime,
          },
        });
        createdIds.push(copy.id);
      }
      const check = await this.validateVersionConflicts(versionId, { skipCoverage: true });
      if (check.conflictCount > 0) throw new ConflictException(`Copy rejected: ${check.conflicts[0]?.description ?? 'timetable conflict'}`);
    } catch (error) {
      if (createdIds.length > 0) {
        await this.prisma.classTimetableEntry.deleteMany({ where: { id: { in: createdIds } } });
      }
      throw error;
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'COPY_TIMETABLE_DAY',
      module: 'Timetables',
      entityId: versionId,
      details: `Copied ${sourceEntries.length} slot(s) from ${dto.fromDay} to ${dto.toDay}`,
    });
    return { copied: createdIds.length, ids: createdIds };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetables/versions/:id/history')
  async versionHistory(@Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    const versions = await this.prisma.classTimetableVersion.findMany({
      where: { batchId: ver.batchId },
      orderBy: { versionNumber: 'desc' },
      include: { _count: { select: { entries: true } } },
    });
    const ids = versions.map((v) => v.id);
    const auditLogs = await this.prisma.auditLog.findMany({
      where: {
        module: 'Timetables',
        OR: [{ entityId: { in: ids } }, { details: { contains: ver.batchId } }, { entityId: ver.batchId }],
      },
      orderBy: { timestamp: 'desc' },
      take: 150,
    });
    return { batchId: ver.batchId, versions, auditLogs };
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/me/timetable')
  facultyTimetable(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.classTimetableEntry.findMany({
      where: { facultyId: user.facultyId, version: { status: 'PUBLISHED' } },
      include: { subject: true, batch: true, version: true },
    });
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/me/timetable/today')
  facultyTodayTimetable(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const dayName = new Date().toLocaleDateString('en-US', { weekday: 'long' });
    return this.prisma.classTimetableEntry.findMany({
      where: { facultyId: user.facultyId, dayOfWeek: dayName, version: { status: 'PUBLISHED' } },
      include: { subject: true, batch: true },
    });
  }
}

@Module({ controllers: [TimetablesController] })
export class TimetablesModule {}
