import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AcademicCalendarEventType,
  AcademicCalendarStatus,
  CalendarEventStatus,
  NotificationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateCalendarDto {
  @IsString() name!: string;
  @IsString() academicYearId!: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsString() startDate!: string;
  @IsString() endDate!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsEnum(AcademicCalendarStatus) status?: AcademicCalendarStatus;
}

class UpdateCalendarDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() description?: string;
}

class CreateCalendarEventDto {
  @IsString() title!: string;
  @IsEnum(AcademicCalendarEventType) eventType!: AcademicCalendarEventType;
  @IsString() startDate!: string;
  @IsString() endDate!: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() instructions?: string;
  @IsOptional() @IsEnum(CalendarEventStatus) status?: CalendarEventStatus;
}

class UpdateCalendarEventDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsEnum(AcademicCalendarEventType) eventType?: AcademicCalendarEventType;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() instructions?: string;
  @IsOptional() @IsEnum(CalendarEventStatus) status?: CalendarEventStatus;
  @IsOptional() @IsString() revisionReason?: string;
}

class ReviseCalendarEventPatchDto {
  @IsString() eventId!: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() instructions?: string;
}

class ReviseCalendarDto {
  @IsString() reason!: string;
  @IsOptional() @IsBooleanLikeString() keepPublished?: string;
  @IsOptional() @IsArray() eventUpdates?: ReviseCalendarEventPatchDto[];
}

function IsBooleanLikeString() {
  return IsOptional();
}

@Injectable()
export class AcademicCalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier: NotificationDispatchService
  ) {}

  private assertDateOrder(startDate: string, endDate: string, label = 'Range') {
    if (!startDate || !endDate || endDate < startDate) {
      throw new BadRequestException(`${label} endDate (${endDate}) cannot be earlier than startDate (${startDate})`);
    }
  }

  async listCalendars(
    user: AuthUser,
    filters: { academicYearId?: string; courseId?: string; branchId?: string; semesterId?: string; status?: AcademicCalendarStatus }
  ) {
    const isAdmin = user.role === UserRole.SUPER_ADMIN || user.role === UserRole.COLLEGE_ADMIN;
    const isController = user.role === UserRole.EXAMINATION;
    const allowedStatuses: AcademicCalendarStatus[] | undefined = isAdmin
      ? filters.status
        ? [filters.status]
        : undefined
      : isController
        ? [AcademicCalendarStatus.PUBLISHED, AcademicCalendarStatus.REVISION_REQUIRED]
        : [AcademicCalendarStatus.PUBLISHED];

    return this.prisma.academicCalendar.findMany({
      where: {
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.courseId ? { OR: [{ courseId: null }, { courseId: filters.courseId }] } : {}),
        ...(filters.branchId ? { OR: [{ branchId: null }, { branchId: filters.branchId }] } : {}),
        ...(filters.semesterId ? { OR: [{ semesterId: null }, { semesterId: filters.semesterId }] } : {}),
        ...(allowedStatuses ? { status: { in: allowedStatuses } } : {}),
      },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        events: {
          where: isAdmin ? undefined : { status: CalendarEventStatus.PUBLISHED },
          include: {
            course: true,
            branch: true,
            semester: true,
            examinations: { select: { id: true, name: true, status: true, calendarRevisionFlagged: true } },
          },
          orderBy: { startDate: 'asc' },
        },
        history: { orderBy: { createdAt: 'desc' }, take: 15 },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async getCalendar(id: string) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        events: {
          include: {
            course: true,
            branch: true,
            semester: true,
            examinations: {
              include: {
                timetableVersions: { orderBy: { versionNumber: 'desc' }, take: 1 },
              },
            },
          },
          orderBy: { startDate: 'asc' },
        },
        history: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    return cal;
  }

  async createCalendar(user: AuthUser, dto: CreateCalendarDto) {
    this.assertDateOrder(dto.startDate, dto.endDate, 'Calendar');
    const created = await this.prisma.$transaction(async (tx) => {
      const cal = await tx.academicCalendar.create({
        data: {
          name: dto.name.trim(),
          academicYearId: dto.academicYearId,
          courseId: dto.courseId || null,
          branchId: dto.branchId || null,
          semesterId: dto.semesterId || null,
          startDate: dto.startDate,
          endDate: dto.endDate,
          description: dto.description?.trim() ?? '',
          status: AcademicCalendarStatus.DRAFT,
          createdBy: user.name,
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: cal.id,
          action: 'CREATE_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          newStatus: AcademicCalendarStatus.DRAFT,
          notes: `Created draft calendar "${cal.name}" (${cal.startDate} to ${cal.endDate})`,
          snapshot: cal as unknown as Prisma.InputJsonValue,
        },
      });
      return cal;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: created.id,
      details: `${created.name} (${created.startDate} -> ${created.endDate})`,
    });
    return this.getCalendar(created.id);
  }

  async updateCalendar(user: AuthUser, id: string, dto: UpdateCalendarDto) {
    const existing = await this.prisma.academicCalendar.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Academic calendar not found');
    const nextStart = dto.startDate ?? existing.startDate;
    const nextEnd = dto.endDate ?? existing.endDate;
    this.assertDateOrder(nextStart, nextEnd, 'Calendar');

    const updated = await this.prisma.$transaction(async (tx) => {
      const cal = await tx.academicCalendar.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.courseId !== undefined ? { courseId: dto.courseId || null } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId || null } : {}),
          ...(dto.semesterId !== undefined ? { semesterId: dto.semesterId || null } : {}),
          startDate: nextStart,
          endDate: nextEnd,
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'UPDATE_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: existing.status,
          newStatus: cal.status,
          notes: `Updated calendar metadata/dates (${nextStart} to ${nextEnd})`,
          snapshot: cal as unknown as Prisma.InputJsonValue,
        },
      });
      return cal;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Updated "${updated.name}"`,
    });
    return this.getCalendar(id);
  }

  async addEvent(user: AuthUser, calendarId: string, dto: CreateCalendarEventDto) {
    const cal = await this.prisma.academicCalendar.findUnique({ where: { id: calendarId } });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    this.assertDateOrder(dto.startDate, dto.endDate, 'Event');
    if (dto.startDate < cal.startDate || dto.endDate > cal.endDate) {
      throw new BadRequestException(
        `Event dates (${dto.startDate} to ${dto.endDate}) must stay within calendar bounds (${cal.startDate} to ${cal.endDate})`
      );
    }
    const eventStatus =
      cal.status === AcademicCalendarStatus.PUBLISHED
        ? CalendarEventStatus.PUBLISHED
        : CalendarEventStatus.DRAFT;
    const ev = await this.prisma.$transaction(async (tx) => {
      const created = await tx.academicCalendarEvent.create({
        data: {
          academicCalendarId: calendarId,
          title: dto.title.trim(),
          eventType: dto.eventType,
          courseId: dto.courseId || cal.courseId || null,
          branchId: dto.branchId || cal.branchId || null,
          semesterId: dto.semesterId || cal.semesterId || null,
          startDate: dto.startDate,
          endDate: dto.endDate,
          description: dto.description?.trim() ?? '',
          instructions: dto.instructions?.trim() ?? null,
          status: dto.status ?? eventStatus,
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: calendarId,
          action: 'ADD_EVENT',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: cal.status,
          notes: `Added event "${created.title}" (${created.eventType}: ${created.startDate} -> ${created.endDate})`,
        },
      });
      return created;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADD_CALENDAR_EVENT',
      module: 'AcademicCalendar',
      entityId: ev.id,
      details: `Added ${ev.eventType} "${ev.title}" to "${cal.name}"`,
    });
    return this.getCalendar(calendarId);
  }

  async updateEvent(user: AuthUser, eventId: string, dto: UpdateCalendarEventDto) {
    const existing = await this.prisma.academicCalendarEvent.findUnique({
      where: { id: eventId },
      include: { academicCalendar: true, examinations: true },
    });
    if (!existing) throw new NotFoundException('Calendar event not found');
    const nextStart = dto.startDate ?? existing.startDate;
    const nextEnd = dto.endDate ?? existing.endDate;
    this.assertDateOrder(nextStart, nextEnd, 'Event');
    if (
      nextStart < existing.academicCalendar.startDate ||
      nextEnd > existing.academicCalendar.endDate
    ) {
      throw new BadRequestException(
        `Event dates (${nextStart} to ${nextEnd}) must stay within calendar bounds (${existing.academicCalendar.startDate} to ${existing.academicCalendar.endDate})`
      );
    }

    const datesChanged = nextStart !== existing.startDate || nextEnd !== existing.endDate;
    const isPublished = existing.academicCalendar.status === AcademicCalendarStatus.PUBLISHED;

    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendarEvent.update({
        where: { id: eventId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.eventType !== undefined ? { eventType: dto.eventType } : {}),
          ...(dto.courseId !== undefined ? { courseId: dto.courseId || null } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId || null } : {}),
          ...(dto.semesterId !== undefined ? { semesterId: dto.semesterId || null } : {}),
          startDate: nextStart,
          endDate: nextEnd,
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.instructions !== undefined ? { instructions: dto.instructions?.trim() || null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });

      // Scenario 4: revising a published exam-period event flags all linked examinations for Controller review
      if (isPublished && datesChanged && existing.examinations.length > 0) {
        const note = `Academic Calendar period "${dto.title ?? existing.title}" revised (${existing.startDate}..${existing.endDate} -> ${nextStart}..${nextEnd})${dto.revisionReason ? `: ${dto.revisionReason}` : ''}`;
        for (const exam of existing.examinations) {
          await tx.examination.update({
            where: { id: exam.id },
            data: { calendarRevisionFlagged: true, calendarRevisionNote: note },
          });
          await tx.examinationAuditLog.create({
            data: {
              examinationId: exam.id,
              action: 'CALENDAR_PERIOD_REVISED_FLAG',
              oldValues: { startDate: existing.startDate, endDate: existing.endDate },
              newValues: { startDate: nextStart, endDate: nextEnd, reason: dto.revisionReason ?? null },
              performedById: user.id,
              performedByName: user.name,
            },
          });
        }
      }

      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: existing.academicCalendarId,
          action: isPublished && datesChanged ? 'REVISE_PUBLISHED_EVENT' : 'UPDATE_EVENT',
          actorId: user.id,
          actorName: user.name,
          previousStatus: existing.academicCalendar.status,
          newStatus: existing.academicCalendar.status,
          notes: `Updated event "${dto.title ?? existing.title}" (${nextStart} -> ${nextEnd})${datesChanged && existing.examinations.length ? ` · Flagged ${existing.examinations.length} linked exam(s)` : ''}`,
        },
      });
    });

    if (isPublished && datesChanged && existing.examinations.length > 0) {
      await this.notifier.createAndDispatch({
        title: `Calendar Revision Alert: ${dto.title ?? existing.title}`,
        message: `Admin revised "${dto.title ?? existing.title}" to ${nextStart}–${nextEnd}. ${existing.examinations.length} linked examination(s) require timetable review.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
        targetCalendarId: existing.academicCalendarId,
        targetCourseId: existing.courseId ?? undefined,
        targetBranchId: existing.branchId ?? undefined,
        targetSemesterId: existing.semesterId ?? undefined,
        createdBy: user.name,
      });
    }

    return this.getCalendar(existing.academicCalendarId);
  }

  async deleteEvent(user: AuthUser, eventId: string) {
    const existing = await this.prisma.academicCalendarEvent.findUnique({
      where: { id: eventId },
      include: { examinations: true, academicCalendar: true },
    });
    if (!existing) throw new NotFoundException('Calendar event not found');
    if (existing.examinations.length > 0) {
      throw new BadRequestException('Cannot delete calendar event that already has linked examinations');
    }
    await this.prisma.academicCalendarEvent.delete({ where: { id: eventId } });
    await this.prisma.academicCalendarHistory.create({
      data: {
        academicCalendarId: existing.academicCalendarId,
        action: 'DELETE_EVENT',
        actorId: user.id,
        actorName: user.name,
        previousStatus: existing.academicCalendar.status,
        newStatus: existing.academicCalendar.status,
        notes: `Removed event "${existing.title}"`,
      },
    });
    return this.getCalendar(existing.academicCalendarId);
  }

  async submitForApproval(user: AuthUser, id: string) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: { events: true },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (cal.events.length === 0) {
      throw new BadRequestException('Add at least one calendar event before submitting for approval');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.PENDING_APPROVAL,
          submittedBy: user.name,
          submittedAt: new Date(),
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'SUBMIT_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: AcademicCalendarStatus.PENDING_APPROVAL,
          notes: `Submitted calendar "${cal.name}" for publication approval`,
        },
      });
    });
    return this.getCalendar(id);
  }

  async publishCalendar(user: AuthUser, id: string) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: { events: true },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (cal.events.length === 0) {
      throw new BadRequestException('Academic calendar must have at least one event before publishing');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.PUBLISHED,
          approvedBy: cal.approvedBy ?? user.name,
          approvedAt: cal.approvedAt ?? new Date(),
          publishedBy: user.name,
          publishedAt: new Date(),
        },
      });
      await tx.academicCalendarEvent.updateMany({
        where: {
          academicCalendarId: id,
          status: { in: [CalendarEventStatus.DRAFT, CalendarEventStatus.REVISION_REQUIRED] },
        },
        data: { status: CalendarEventStatus.PUBLISHED },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'PUBLISH_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: AcademicCalendarStatus.PUBLISHED,
          notes: `Published Academic Calendar "${cal.name}" with ${cal.events.length} event(s)`,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Published "${cal.name}" (${cal.events.length} event(s))`,
    });

    await this.notifier.createAndDispatch({
      title: `Academic Calendar Published: ${cal.name}`,
      message: `Approved calendar (${cal.startDate} to ${cal.endDate}) with ${cal.events.length} event(s) is now published for Examination Planning, Faculty, and Students.`,
      type: NotificationType.GENERAL,
      targetRoles: [UserRole.EXAMINATION, UserRole.FACULTY, UserRole.STUDENT, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
      targetCalendarId: id,
      targetCourseId: cal.courseId ?? undefined,
      targetBranchId: cal.branchId ?? undefined,
      targetSemesterId: cal.semesterId ?? undefined,
      createdBy: user.name,
    });

    return this.getCalendar(id);
  }

  async reviseCalendar(user: AuthUser, id: string, dto: ReviseCalendarDto) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: { events: { include: { examinations: true } } },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (!dto.reason?.trim()) throw new BadRequestException('Revision reason is required');

    const affectedExamIds = new Set<string>();
    const nextStatus = dto.keepPublished === 'false'
      ? AcademicCalendarStatus.REVISION_REQUIRED
      : AcademicCalendarStatus.PUBLISHED;

    await this.prisma.$transaction(async (tx) => {
      for (const patch of dto.eventUpdates ?? []) {
        const ev = cal.events.find((e) => e.id === patch.eventId);
        if (!ev) continue;
        const startDate = patch.startDate ?? ev.startDate;
        const endDate = patch.endDate ?? ev.endDate;
        this.assertDateOrder(startDate, endDate, `Event ${ev.title}`);
        await tx.academicCalendarEvent.update({
          where: { id: ev.id },
          data: {
            ...(patch.title ? { title: patch.title.trim() } : {}),
            ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}),
            startDate,
            endDate,
            status: nextStatus === AcademicCalendarStatus.PUBLISHED ? CalendarEventStatus.PUBLISHED : CalendarEventStatus.REVISION_REQUIRED,
          },
        });
        for (const exam of ev.examinations) {
          affectedExamIds.add(exam.id);
          await tx.examination.update({
            where: { id: exam.id },
            data: {
              calendarRevisionFlagged: true,
              calendarRevisionNote: `Calendar revised (${ev.title}: ${startDate}..${endDate}) — ${dto.reason.trim()}`,
            },
          });
          await tx.examinationAuditLog.create({
            data: {
              examinationId: exam.id,
              action: 'CALENDAR_REVISED_FLAG',
              oldValues: { startDate: ev.startDate, endDate: ev.endDate },
              newValues: { startDate, endDate, reason: dto.reason.trim() },
              performedById: user.id,
              performedByName: user.name,
            },
          });
        }
      }

      // If revising without specific eventUpdates, still flag all linked examinations on this calendar
      if (!dto.eventUpdates?.length) {
        for (const ev of cal.events) {
          for (const exam of ev.examinations) {
            affectedExamIds.add(exam.id);
            await tx.examination.update({
              where: { id: exam.id },
              data: {
                calendarRevisionFlagged: true,
                calendarRevisionNote: `Academic Calendar "${cal.name}" revised — ${dto.reason.trim()}`,
              },
            });
          }
        }
      }

      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: nextStatus,
          revisionNumber: { increment: 1 },
          revisionReason: dto.reason.trim(),
        },
      });

      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'REVISE_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: nextStatus,
          notes: `Rev #${cal.revisionNumber + 1}: ${dto.reason.trim()} (${affectedExamIds.size} linked exam(s) flagged)`,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVISE_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Revised "${cal.name}": ${dto.reason.trim()} (${affectedExamIds.size} exam(s) flagged)`,
    });

    await this.notifier.createAndDispatch({
      title: `Academic Calendar Revised: ${cal.name}`,
      message: `Admin revised calendar "${cal.name}" (${dto.reason.trim()}). ${affectedExamIds.size} linked examination(s) flagged for Examination Controller review.`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
      targetCalendarId: id,
      targetCourseId: cal.courseId ?? undefined,
      targetBranchId: cal.branchId ?? undefined,
      targetSemesterId: cal.semesterId ?? undefined,
      createdBy: user.name,
    });

    return { calendar: await this.getCalendar(id), flaggedExaminationIds: Array.from(affectedExamIds) };
  }

  async getPublishedEventsForUser(
    user: AuthUser,
    filters: { academicYearId?: string; courseId?: string; branchId?: string; semesterId?: string; eventType?: AcademicCalendarEventType }
  ) {
    let stuScope: { courseId: string; branchId: string; semesterId: string } | null = null;
    if (user.role === UserRole.STUDENT && user.studentId) {
      stuScope = await this.prisma.student.findUnique({
        where: { id: user.studentId },
        select: { courseId: true, branchId: true, semesterId: true },
      });
    }
    const courseFilter = stuScope?.courseId ?? filters.courseId;
    const branchFilter = stuScope?.branchId ?? filters.branchId;
    const semFilter = stuScope?.semesterId ?? filters.semesterId;

    return this.prisma.academicCalendarEvent.findMany({
      where: {
        status: CalendarEventStatus.PUBLISHED,
        academicCalendar: {
          status: AcademicCalendarStatus.PUBLISHED,
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        },
        ...(filters.eventType ? { eventType: filters.eventType } : {}),
        ...(courseFilter ? { OR: [{ courseId: null }, { courseId: courseFilter }] } : {}),
        ...(branchFilter ? { OR: [{ branchId: null }, { branchId: branchFilter }] } : {}),
        ...(semFilter ? { OR: [{ semesterId: null }, { semesterId: semFilter }] } : {}),
      },
      include: {
        academicCalendar: { select: { id: true, name: true, academicYearId: true, status: true, revisionNumber: true } },
        course: true,
        branch: true,
        semester: true,
      },
      orderBy: { startDate: 'asc' },
    });
  }
}

@ApiTags('Academic Calendar')
@ApiBearerAuth()
@Controller('academic-calendars')
export class AcademicCalendarController {
  constructor(private readonly service: AcademicCalendarService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('academicYearId') academicYearId?: string,
    @Query('courseId') courseId?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('status') status?: AcademicCalendarStatus
  ) {
    return this.service.listCalendars(user, { academicYearId, courseId, branchId, semesterId, status });
  }

  @Get('events/published')
  publishedEvents(
    @CurrentUser() user: AuthUser,
    @Query('academicYearId') academicYearId?: string,
    @Query('courseId') courseId?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('eventType') eventType?: AcademicCalendarEventType
  ) {
    return this.service.getPublishedEventsForUser(user, { academicYearId, courseId, branchId, semesterId, eventType });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.service.getCalendar(id);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get(':id/history')
  async history(@Param('id') id: string) {
    const cal = await this.service.getCalendar(id);
    return cal.history;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCalendarDto) {
    return this.service.createCalendar(user, dto);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCalendarDto) {
    return this.service.updateCalendar(user, id, dto);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post(':id/events')
  addEvent(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateCalendarEventDto) {
    return this.service.addEvent(user, id, dto);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('events/:eventId')
  updateEvent(@CurrentUser() user: AuthUser, @Param('eventId') eventId: string, @Body() dto: UpdateCalendarEventDto) {
    return this.service.updateEvent(user, eventId, dto);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Delete('events/:eventId')
  deleteEvent(@CurrentUser() user: AuthUser, @Param('eventId') eventId: string) {
    return this.service.deleteEvent(user, eventId);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post(':id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.submitForApproval(user, id);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post(':id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.publishCalendar(user, id);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post(':id/revise')
  revise(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviseCalendarDto) {
    return this.service.reviseCalendar(user, id, dto);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [AcademicCalendarController],
  providers: [AcademicCalendarService],
  exports: [AcademicCalendarService],
})
export class AcademicCalendarModule {}
