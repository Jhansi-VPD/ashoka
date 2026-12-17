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

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/periods')
  async upsertPeriod(@CurrentUser() user: AuthUser, @Body() dto: CreatePeriodDto) {
    if (dto.endTime <= dto.startTime) {
      throw new BadRequestException('Period end time must be after start time.');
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
    const updated = await this.prisma.classTimetableEntry.update({ where: { id }, data: dto });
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

  private async validateVersionConflicts(versionId: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({
      where: { id: versionId },
      include: { entries: true },
    });
    if (!ver) throw new NotFoundException('Timetable version not found');

    // Older published versions of the same batch are replaced on publish, so ignore them here.
    const otherPublished = await this.prisma.classTimetableEntry.findMany({
      where: {
        versionId: { not: versionId },
        version: { status: 'PUBLISHED', batchId: { not: ver.batchId } },
      },
    });
    const conflicts = detectClassTimetableConflicts([...ver.entries, ...otherPublished]);
    const relevant = conflicts.filter((c) => ver.entries.some((e) => e.id === c.entryAId || e.id === c.entryBId));
    return { versionId, valid: relevant.length === 0, conflictCount: relevant.length, conflicts: relevant };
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

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/submit')
  async submitReview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const { conflictCount, conflicts } = await this.validateVersionConflicts(id);
    if (conflictCount > 0) throw new ConflictException(`Resolve ${conflictCount} conflict(s) before review: ${conflicts[0].description}`);
    const updated = await this.prisma.classTimetableVersion.update({ where: { id }, data: { status: 'UNDER_REVIEW' } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_TIMETABLE_REVIEW',
      module: 'Timetables',
      entityId: id,
      details: `Submitted timetable v${updated.versionNumber} for review`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/approve')
  async approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions are locked.');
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
  async returnVersionToDraft(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions cannot be returned to Draft. Create a new version instead.');
    }
    const updated = await this.prisma.classTimetableVersion.update({
      where: { id },
      data: { status: 'DRAFT' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RETURN_TIMETABLE_DRAFT',
      module: 'Timetables',
      entityId: id,
      details: `Returned timetable version v${ver.versionNumber} to DRAFT`,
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
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable versions are locked.');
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
    await this.prisma.notification.create({
      data: {
        title: `Class Timetable v${published.versionNumber} Published`,
        message: `New weekly timetable (${published.effectiveFrom} to ${published.effectiveTo}) is now live.`,
        type: NotificationType.GENERAL,
        targetRoles: [UserRole.STUDENT, UserRole.FACULTY],
        createdBy: user.name,
      },
    });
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
        periodNumber: number;
        subjectCode: string;
        facultyEmail: string;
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

    const [subjects, faculties, periods, rooms] = await Promise.all([
      this.prisma.subject.findMany({ select: { id: true, code: true, name: true } }),
      this.prisma.faculty.findMany({ where: { status: 'ACTIVE' }, select: { id: true, institutionalEmail: true, name: true } }),
      this.prisma.timetablePeriod.findMany({ where: { active: true } }),
      this.prisma.examRoom.findMany({ select: { id: true, roomNumber: true } }),
    ]);

    const subjectByCode = new Map(subjects.map((s) => [s.code.trim().toUpperCase(), s]));
    const facultyByEmail = new Map(faculties.map((f) => [f.institutionalEmail.trim().toLowerCase(), f]));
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

    rows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const day = String(r.dayOfWeek ?? '').trim();
      const validDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      if (!validDays.includes(day)) {
        errors.push({ row: rowNum, field: 'dayOfWeek', message: `Invalid day "${day}"` });
      }
      const period = periodByNum.get(Number(r.periodNumber));
      if (!period || period.periodType === 'BREAK') {
        errors.push({ row: rowNum, field: 'periodNumber', message: `Invalid or break period "${r.periodNumber}"` });
      }
      const subject = subjectByCode.get(String(r.subjectCode ?? '').trim().toUpperCase());
      if (!subject) {
        errors.push({ row: rowNum, field: 'subjectCode', message: `Unknown subject code "${r.subjectCode}"` });
      }
      const faculty = facultyByEmail.get(String(r.facultyEmail ?? '').trim().toLowerCase());
      if (!faculty) {
        errors.push({ row: rowNum, field: 'facultyEmail', message: `Unknown or inactive faculty "${r.facultyEmail}"` });
      }
      const roomLabel = String(r.roomLabel ?? '').trim();
      if (!roomLabel) {
        errors.push({ row: rowNum, field: 'roomLabel', message: 'Room is required' });
      }
      if (period && subject && faculty && roomLabel && validDays.includes(day)) {
        const room = roomByCode.get(roomLabel.toUpperCase());
        resolved.push({
          subjectId: subject.id,
          facultyId: faculty.id,
          roomId: room?.id ?? null,
          roomLabel,
          dayOfWeek: day,
          classType: String(r.classType ?? 'THEORY').toUpperCase(),
          periodNumbers: [period.periodNumber],
          startTime: period.startTime,
          endTime: period.endTime,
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
    return created;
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
