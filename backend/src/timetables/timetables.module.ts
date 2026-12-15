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
    return this.prisma.timetablePeriod.findMany({ orderBy: { periodNumber: 'asc' } });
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
    const rooms = await this.prisma.examRoom.findMany({ where: { status: 'Available' } });
    if (allocs.length === 0) throw new BadRequestException('No active faculty allocations for this batch');

    await this.prisma.classTimetableEntry.deleteMany({ where: { versionId } });
    const created = [];
    const slotTimes = [
      { p: 1, start: '09:00', end: '10:00' },
      { p: 2, start: '10:00', end: '11:00' },
      { p: 3, start: '11:15', end: '12:15' },
      { p: 4, start: '13:15', end: '14:15' },
      { p: 5, start: '14:15', end: '15:15' },
    ];
    const occupiedSlotKeys = new Set<string>();

    // Keep new slots free of faculty, room and batch clashes with published timetables.
    const publishedEntries = await this.prisma.classTimetableEntry.findMany({
      where: { version: { status: 'PUBLISHED', id: { not: versionId } } },
      select: { batchId: true, facultyId: true, roomLabel: true, dayOfWeek: true, periodNumbers: true },
    });
    for (const entry of publishedEntries) {
      const roomKey = entry.roomLabel.trim().toLowerCase();
      for (const p of entry.periodNumbers) {
        occupiedSlotKeys.add(`b:${entry.batchId}:${entry.dayOfWeek}:${p}`);
        occupiedSlotKeys.add(`f:${entry.facultyId}:${entry.dayOfWeek}:${p}`);
        occupiedSlotKeys.add(`r:${roomKey}:${entry.dayOfWeek}:${p}`);
      }
    }

    for (let idx = 0; idx < allocs.length; idx++) {
      const alloc = allocs[idx];
      const wantsLab = alloc.subject.isElective;
      let chosenDay = '';
      let chosenPeriods: number[] = [];
      let chosenRoom: (typeof rooms)[number] | null = rooms[0] ?? null;
      let chosenStart = '';
      let chosenEnd = '';
      let found = false;
      for (let dOff = 0; dOff < DAYS.length && !found; dOff++) {
        const candDay = DAYS[(idx + dOff) % DAYS.length];
        for (let sOff = 0; sOff < slotTimes.length && !found; sOff++) {
          const candSlot = slotTimes[(idx + sOff) % slotTimes.length];
          const needConsec = wantsLab && candSlot.p < 5;
          const pList = needConsec ? [candSlot.p, candSlot.p + 1] : [candSlot.p];
          const endTime = needConsec ? slotTimes[candSlot.p].end : candSlot.end;
          for (const room of rooms.length > 0 ? rooms : [null]) {
            const roomLabel = room?.roomNumber ?? `Room ${101 + idx}`;
            const roomKey = roomLabel.trim().toLowerCase();
            const clash = pList.some(
              (p) =>
                occupiedSlotKeys.has(`b:${ver.batchId}:${candDay}:${p}`) ||
                occupiedSlotKeys.has(`f:${alloc.facultyId}:${candDay}:${p}`) ||
                occupiedSlotKeys.has(`r:${roomKey}:${candDay}:${p}`)
            );
            if (clash) continue;
            chosenDay = candDay;
            chosenPeriods = pList;
            chosenRoom = room;
            chosenStart = candSlot.start;
            chosenEnd = endTime;
            for (const p of pList) {
              occupiedSlotKeys.add(`b:${ver.batchId}:${candDay}:${p}`);
              occupiedSlotKeys.add(`f:${alloc.facultyId}:${candDay}:${p}`);
              occupiedSlotKeys.add(`r:${roomKey}:${candDay}:${p}`);
            }
            found = true;
            break;
          }
        }
      }
      if (!found) {
        throw new BadRequestException(
          `No free slot is available for ${alloc.subject.code}. Free a period, room, or faculty slot and try again.`
        );
      }
      const entry = await this.prisma.classTimetableEntry.create({
        data: {
          versionId,
          subjectId: alloc.subjectId,
          facultyId: alloc.facultyId,
          batchId: ver.batchId,
          roomId: chosenRoom?.id,
          roomLabel: chosenRoom?.roomNumber ?? `Room ${101 + idx}`,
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
      details: `Auto-generated ${created.length} slot(s) for batch ${ver.batchId}`,
    });
    return { generated: created.length, entries: created };
  }

  private async validateVersionConflicts(versionId: string) {
    const ver = await this.prisma.classTimetableVersion.findUnique({
      where: { id: versionId },
      include: { entries: true },
    });
    if (!ver) throw new NotFoundException('Timetable version not found');

    const otherPublished = await this.prisma.classTimetableEntry.findMany({
      where: { versionId: { not: versionId }, version: { status: 'PUBLISHED' } },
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
    const { conflictCount, conflicts } = await this.validateVersionConflicts(id);
    if (conflictCount > 0) throw new ConflictException(`Cannot publish with hard conflicts: ${conflicts[0].description}`);
    const published = await this.prisma.classTimetableVersion.update({
      where: { id },
      data: { status: 'PUBLISHED', approvedBy: user.name, publishedAt: new Date() },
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
      this.prisma.timetablePeriod.findMany({ orderBy: { periodNumber: 'asc' } }),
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
      })),
    };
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
