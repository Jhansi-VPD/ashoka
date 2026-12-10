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
  upsertPeriod(@Body() dto: CreatePeriodDto) {
    return this.prisma.timetablePeriod.upsert({
      where: { periodNumber: dto.periodNumber },
      update: { name: dto.name, startTime: dto.startTime, endTime: dto.endTime, periodType: dto.periodType ?? 'CLASS' },
      create: { periodNumber: dto.periodNumber, name: dto.name, startTime: dto.startTime, endTime: dto.endTime, periodType: dto.periodType ?? 'CLASS' },
    });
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
    return this.prisma.classTimetableVersion.create({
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
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/entries')
  async addEntry(@Param('id') versionId: string, @Body() dto: CreateTimetableEntryDto) {
    const ver = await this.prisma.classTimetableVersion.findUnique({ where: { id: versionId } });
    if (!ver) throw new NotFoundException('Timetable version not found');
    if (ver.status === 'PUBLISHED') {
      throw new ConflictException('Published timetable cannot be edited directly; create a new version');
    }
    return this.prisma.classTimetableEntry.create({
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
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('timetables/entries/:id')
  async updateEntry(@Param('id') id: string, @Body() dto: UpdateTimetableEntryDto) {
    const entry = await this.prisma.classTimetableEntry.findUnique({ where: { id }, include: { version: true } });
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.version.status === 'PUBLISHED') throw new ConflictException('Published timetable is read-only');
    return this.prisma.classTimetableEntry.update({ where: { id }, data: dto });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('timetables/entries/:id')
  async removeEntry(@Param('id') id: string) {
    const entry = await this.prisma.classTimetableEntry.findUnique({ where: { id }, include: { version: true } });
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.version.status === 'PUBLISHED') throw new ConflictException('Published timetable is read-only');
    return this.prisma.classTimetableEntry.delete({ where: { id } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/generate')
  async autoGenerateDraft(@Param('id') versionId: string) {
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

    for (let idx = 0; idx < allocs.length; idx++) {
      const alloc = allocs[idx];
      const day = DAYS[idx % 5];
      const slot = slotTimes[idx % slotTimes.length];
      const room = rooms[idx % Math.max(1, rooms.length)];
      const entry = await this.prisma.classTimetableEntry.create({
        data: {
          versionId,
          subjectId: alloc.subjectId,
          facultyId: alloc.facultyId,
          batchId: ver.batchId,
          roomId: room?.id,
          roomLabel: room?.roomNumber ?? `Room ${101 + idx}`,
          dayOfWeek: day,
          classType: alloc.subject.isElective ? 'LAB' : 'THEORY',
          periodNumbers: alloc.subject.isElective && slot.p < 5 ? [slot.p, slot.p + 1] : [slot.p],
          startTime: slot.start,
          endTime: alloc.subject.isElective && slot.p < 5 ? slotTimes[slot.p].end : slot.end,
        },
      });
      created.push(entry);
    }

    await this.prisma.classTimetableVersion.update({
      where: { id: versionId },
      data: { creationMethod: 'AUTO_GENERATED', status: 'DRAFT' },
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
    return { versionId, conflictCount: relevant.length, conflicts: relevant };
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
  async submitReview(@Param('id') id: string) {
    const { conflictCount, conflicts } = await this.validateVersionConflicts(id);
    if (conflictCount > 0) throw new ConflictException(`Resolve ${conflictCount} conflict(s) before review: ${conflicts[0].description}`);
    return this.prisma.classTimetableVersion.update({ where: { id }, data: { status: 'UNDER_REVIEW' } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/versions/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.prisma.classTimetableVersion.update({
      where: { id },
      data: { status: 'APPROVED', approvedBy: user.name },
    });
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
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetables/change-requests/:id/reject')
  rejectChange(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewChangeRequestDto) {
    return this.prisma.timetableChangeRequest.update({
      where: { id },
      data: { status: ApprovalStatus.REJECTED, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks ?? 'Rejected by Admin' },
    });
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
