import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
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
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import {
  academicCalendarPdfFileName,
  buildAcademicCalendarPdf,
  type CalendarPdfInput,
} from '../common/academic-calendar-pdf.util';
import { AuditService } from '../common/audit.module';
import { getOrLoadSharedCache, invalidateSharedCache } from '../common/ttl-cache';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  generateAcademicCalendarEvents,
  ISO_DATE_RE,
  validateAcademicCalendarData,
} from './academic-calendar.generator';

class ApplicabilityEntryDto {
  @IsString() courseId!: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() regulationName?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) academicYearLevel?: number;
}

class YearScheduleSlotDto {
  @IsOptional() @IsString() id?: string;
  @IsString() courseId!: string;
  @IsInt() @Min(1) @Max(4) yearNumber!: number;
  @IsInt() @Min(1) @Max(2) semesterInYear!: number;
  @IsOptional() @IsString() regulationName?: string;
  @IsIn(['MID_1', 'MID_2', 'SEMESTER_EXAM']) scheduleSlot!: 'MID_1' | 'MID_2' | 'SEMESTER_EXAM';
  @IsString() title!: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @Matches(ISO_DATE_RE) endDate!: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() instructions?: string;
}

class HolidayEntryDto {
  @IsOptional() @IsString() id?: string;
  @IsString() title!: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @IsOptional() @Matches(ISO_DATE_RE) endDate?: string;
  @IsString() holidayType!: string;
  @IsOptional() @IsString() description?: string;
}

class ExamWindowEntryDto {
  @IsOptional() @IsString() id?: string;
  @IsString() title!: string;
  @IsEnum(AcademicCalendarEventType) eventType!: AcademicCalendarEventType;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) yearNumber?: number;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() regulationName?: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @Matches(ISO_DATE_RE) endDate!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() instructions?: string;
}

class SaveStructuredCalendarDto {
  @IsString() name!: string;
  @IsString() academicYearId!: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @Matches(ISO_DATE_RE) endDate!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) applicableCourseIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableDepartmentIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableBatchIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableRegulations?: string[];
  @IsOptional() @IsObject() templateConfig?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApplicabilityEntryDto)
  applicabilities?: ApplicabilityEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => YearScheduleSlotDto)
  yearSchedules?: YearScheduleSlotDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HolidayEntryDto)
  holidays?: HolidayEntryDto[];

  @IsOptional() monthlyWorkingDays?: unknown;
  @IsOptional() @IsArray() @IsString({ each: true }) generalNotes?: string[];
  @IsOptional() @IsArray() annualActivities?: unknown[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamWindowEntryDto)
  examWindows?: ExamWindowEntryDto[];
}

class SemesterGenerationDto {
  @IsInt() @Min(1) @Max(12) semesterNumber!: number;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) yearNumber?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2) semesterInYear?: number;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() regulationName?: string;
  @Matches(ISO_DATE_RE) semesterCommencementDate!: string;
  @Matches(ISO_DATE_RE) classCommencementDate!: string;
  @Matches(ISO_DATE_RE) mid1StartDate!: string;
  @IsOptional() @Matches(ISO_DATE_RE) mid1EndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) mid1DurationDays?: number;
  @Matches(ISO_DATE_RE) mid2StartDate!: string;
  @IsOptional() @Matches(ISO_DATE_RE) mid2EndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) mid2DurationDays?: number;
  @IsOptional() @Matches(ISO_DATE_RE) practicalStartDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) practicalEndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) practicalDurationDays?: number;
  @Matches(ISO_DATE_RE) semExamStartDate!: string;
  @IsOptional() @Matches(ISO_DATE_RE) semExamEndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) semExamDurationDays?: number;
  @IsOptional() @Matches(ISO_DATE_RE) semesterEndDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) resultPublicationDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) resultPublicationEndDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) academicBreakStartDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) academicBreakEndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) academicBreakDurationDays?: number;
  @IsOptional() @IsString() academicBreakTitle?: string;
  @IsOptional() @Matches(ISO_DATE_RE) vacationStartDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) vacationEndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(120) vacationDurationDays?: number;
  @IsOptional() @IsString() vacationTitle?: string;
  @IsOptional() @Matches(ISO_DATE_RE) reopeningDate?: string;
  @IsOptional() @IsString() reopeningTitle?: string;
}

class NamedPeriodDto {
  @IsOptional() @IsString() id?: string;
  @IsString() title!: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @IsOptional() @Matches(ISO_DATE_RE) endDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(120) durationDays?: number;
  @IsOptional() @IsString() holidayType?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() batchId?: string;
}

class GenerateCalendarDto {
  @IsString() name!: string;
  @IsString() academicYearId!: string;
  @Matches(ISO_DATE_RE) startDate!: string;
  @Matches(ISO_DATE_RE) endDate!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) applicableCourseIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableDepartmentIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableBatchIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableRegulations?: string[];
  @IsOptional() @IsObject() templateConfig?: Record<string, unknown>;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SemesterGenerationDto)
  semesters!: SemesterGenerationDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => NamedPeriodDto)
  holidays?: NamedPeriodDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => NamedPeriodDto)
  vacations?: NamedPeriodDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => NamedPeriodDto)
  academicBreaks?: NamedPeriodDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => NamedPeriodDto)
  reopeningDates?: NamedPeriodDto[];
}

class ReturnCalendarDto {
  @IsString() reason!: string;
}

class WithdrawCalendarDto {
  @IsOptional() @IsString() reason?: string;
}

class ApproveCalendarDto {
  @IsOptional() @IsString() notes?: string;
}

class CreateCalendarDto extends SaveStructuredCalendarDto {
  @IsOptional() @IsEnum(AcademicCalendarStatus) status?: AcademicCalendarStatus;
}

class UpdateCalendarDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() academicYearId?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) applicableRegulations?: string[];
}

class CreateCalendarEventDto {
  @IsString() title!: string;
  @IsEnum(AcademicCalendarEventType) eventType!: AcademicCalendarEventType;
  @IsString() startDate!: string;
  @IsString() endDate!: string;
  @IsOptional() @IsString() eventCategory?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) yearNumber?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2) semesterInYear?: number;
  @IsOptional() @IsString() regulationName?: string;
  @IsOptional() @IsString() scheduleSlot?: string;
  @IsOptional() @IsString() holidayType?: string;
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
  @IsOptional() @IsString() eventCategory?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) yearNumber?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2) semesterInYear?: number;
  @IsOptional() @IsString() regulationName?: string;
  @IsOptional() @IsString() scheduleSlot?: string;
  @IsOptional() @IsString() holidayType?: string;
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
  @IsOptional() keepPublished?: boolean | string;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReviseCalendarEventPatchDto)
  eventUpdates?: ReviseCalendarEventPatchDto[];
}

function mapSlotEventType(slot: 'MID_1' | 'MID_2' | 'SEMESTER_EXAM'): AcademicCalendarEventType {
  if (slot === 'SEMESTER_EXAM') return AcademicCalendarEventType.SEMESTER_END_EXAMINATION;
  return AcademicCalendarEventType.INTERNAL_ASSESSMENT;
}

@Injectable()
export class AcademicCalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier: NotificationDispatchService
  ) {}

  private hasApplicabilityModel(): boolean {
    return Boolean((this.prisma as unknown as { academicCalendarApplicability?: unknown }).academicCalendarApplicability);
  }

  private assertIsoDate(value: string, label = 'Date') {
    if (!ISO_DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      throw new BadRequestException(`${label} ("${value}") must be a valid YYYY-MM-DD date`);
    }
  }

  private assertDateOrder(startDate: string, endDate: string, label = 'Range') {
    this.assertIsoDate(startDate, `${label} startDate`);
    this.assertIsoDate(endDate, `${label} endDate`);
    if (endDate < startDate) {
      throw new BadRequestException(`${label} endDate (${endDate}) cannot be earlier than startDate (${startDate})`);
    }
  }

  private assertInsideBounds(startDate: string, endDate: string, boundStart: string, boundEnd: string, label: string) {
    this.assertDateOrder(startDate, endDate, label);
    if (startDate < boundStart || endDate > boundEnd) {
      throw new BadRequestException(
        `${label} (${startDate} to ${endDate}) must fall within Academic Calendar dates (${boundStart} to ${boundEnd})`
      );
    }
  }

  private buildCalendarInclude(includeDraftEvents: boolean) {
    return {
      academicYear: true,
      course: true,
      branch: true,
      semester: true,
      ...(this.hasApplicabilityModel()
        ? { applicabilities: { include: { course: true } } }
        : {}),
      events: {
        where: includeDraftEvents ? undefined : { status: CalendarEventStatus.PUBLISHED },
        include: {
          course: true,
          branch: true,
          semester: true,
          examinations: { select: { id: true, name: true, status: true, calendarRevisionFlagged: true } },
        },
        orderBy: [{ startDate: 'asc' as const }, { yearNumber: 'asc' as const }, { semesterInYear: 'asc' as const }],
      },
      history: { orderBy: { createdAt: 'desc' as const }, take: 20 },
    };
  }

  private async resolveViewerCourseScope(user: AuthUser): Promise<{
    courseIds: Set<string> | null;
    branchId?: string;
    semesterId?: string;
  }> {
    if (user.role === UserRole.STUDENT && user.studentId) {
      const stu = await this.prisma.student.findUnique({
        where: { id: user.studentId },
        select: { courseId: true, branchId: true, semesterId: true },
      });
      if (stu) {
        return {
          courseIds: new Set([stu.courseId]),
          branchId: stu.branchId,
          semesterId: stu.semesterId,
        };
      }
    }
    if (user.role === UserRole.FACULTY && user.facultyId) {
      const allocations = await this.prisma.facultyAllocation.findMany({
        where: { facultyId: user.facultyId, status: 'Active' },
        select: { branchId: true, semesterId: true },
      });
      if (allocations.length > 0 && (this.prisma as unknown as { branch?: { findMany: Function } }).branch?.findMany) {
        const branches = await this.prisma.branch.findMany({
          where: { id: { in: allocations.map((a) => a.branchId) } },
          select: { courseId: true },
        });
        return { courseIds: new Set(branches.map((b) => b.courseId)) };
      }
    }
    return { courseIds: null };
  }

  private calendarMatchesViewerScope(
    cal: {
      courseId?: string | null;
      branchId?: string | null;
      semesterId?: string | null;
      applicabilities?: Array<{ courseId: string }>;
    },
    scope: { courseIds: Set<string> | null; branchId?: string; semesterId?: string }
  ): boolean {
    if (scope.courseIds && scope.courseIds.size > 0) {
      const appCourses = (cal.applicabilities ?? []).map((a) => a.courseId);
      const restrictedCourses = appCourses.length > 0 ? appCourses : cal.courseId ? [cal.courseId] : [];
      if (restrictedCourses.length > 0 && !restrictedCourses.some((cid) => scope.courseIds!.has(cid))) {
        return false;
      }
    }
    if (scope.branchId && cal.branchId && cal.branchId !== scope.branchId) return false;
    if (scope.semesterId && cal.semesterId && cal.semesterId !== scope.semesterId) return false;
    return true;
  }

  async listCalendars(
    user: AuthUser,
    filters: { academicYearId?: string; courseId?: string; branchId?: string; semesterId?: string; status?: AcademicCalendarStatus }
  ) {
    const isAdmin = user.role === UserRole.SUPER_ADMIN;
    const isController = user.role === UserRole.EXAMINATION;
    const allowedStatuses: AcademicCalendarStatus[] | undefined =
      isAdmin || isController
        ? filters.status
          ? [filters.status]
          : undefined
        : [AcademicCalendarStatus.PUBLISHED];

    const needsScopeCheck = !(isAdmin || isController || user.role === UserRole.ACCOUNTS);
    const usePublishedCache =
      !(isAdmin || isController) &&
      filters.status === AcademicCalendarStatus.PUBLISHED &&
      !filters.academicYearId &&
      !filters.courseId &&
      !filters.branchId &&
      !filters.semesterId;

    const loadRows = () =>
      this.prisma.academicCalendar.findMany({
        where: {
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          ...(filters.courseId
            ? {
                OR: [
                  { courseId: null },
                  { courseId: filters.courseId },
                  ...(this.hasApplicabilityModel()
                    ? [{ applicabilities: { some: { courseId: filters.courseId } } }]
                    : []),
                ],
              }
            : {}),
          ...(filters.branchId ? { OR: [{ branchId: null }, { branchId: filters.branchId }] } : {}),
          ...(filters.semesterId ? { OR: [{ semesterId: null }, { semesterId: filters.semesterId }] } : {}),
          ...(allowedStatuses ? { status: { in: allowedStatuses } } : {}),
        },
        relationLoadStrategy: 'join',
        include: this.buildCalendarInclude(isAdmin || isController),
        orderBy: [{ createdAt: 'desc' }],
      });

    const [scope, rows] = await Promise.all([
      needsScopeCheck ? this.resolveViewerCourseScope(user) : Promise.resolve({ courseIds: null }),
      usePublishedCache ? getOrLoadSharedCache('calendars:published', 180_000, loadRows) : loadRows(),
    ]);

    if (!needsScopeCheck) {
      return rows;
    }
    return rows.filter((cal) => this.calendarMatchesViewerScope(cal as never, scope));
  }

  async getPublishedCalendars(user: AuthUser, filters: { academicYearId?: string; courseId?: string }) {
    return this.listCalendars(user, { ...filters, status: AcademicCalendarStatus.PUBLISHED });
  }

  async getCalendar(id: string) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        ...(this.hasApplicabilityModel() ? { applicabilities: { include: { course: true } } } : {}),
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
          orderBy: [{ startDate: 'asc' }, { yearNumber: 'asc' }, { semesterInYear: 'asc' }],
        },
        history: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    return cal;
  }

  async getCalendarForUser(id: string, user: AuthUser) {
    const cal = await this.getCalendar(id);
    const isAdmin = user.role === UserRole.SUPER_ADMIN;
    const isController = user.role === UserRole.EXAMINATION;

    if (!isAdmin && !isController) {
      const allowed = cal.status === AcademicCalendarStatus.PUBLISHED;
      if (!allowed) {
        throw new ForbiddenException('Only published Academic Calendars are accessible in this dashboard');
      }
      const scope = await this.resolveViewerCourseScope(user);
      if (!this.calendarMatchesViewerScope(cal as never, scope)) {
        throw new ForbiddenException('You do not have access to an Academic Calendar outside your course scope');
      }
      return {
        ...cal,
        events: cal.events.filter((e) => e.status === CalendarEventStatus.PUBLISHED),
      };
    }
    return cal;
  }

  async getPrintCalendar(id: string, user: AuthUser) {
    const cal = await this.getCalendarForUser(id, user);
    let institutionName = 'Ashoka Institute of Technology & Management';
    if ((this.prisma as unknown as { institutionSetting?: { findUnique: Function } }).institutionSetting?.findUnique) {
      const inst = await this.prisma.institutionSetting.findUnique({ where: { key: 'institutionName' } });
      if (inst?.value) institutionName = String(inst.value);
    }

    const events = cal.events ?? [];
    const holidays = events.filter((e) => e.eventType === AcademicCalendarEventType.HOLIDAY);
    const examWindows = events.filter(
      (e) =>
        e.eventCategory === 'EXAM_WINDOW' ||
        (e.eventCategory !== 'YEAR_EXAM_SCHEDULE' &&
          e.eventType !== AcademicCalendarEventType.HOLIDAY &&
          e.eventType !== AcademicCalendarEventType.COLLEGE_EVENT)
    );
    const yearScheduleEvents = events.filter((e) => e.eventCategory === 'YEAR_EXAM_SCHEDULE');

    const groupMap = new Map<
      string,
      {
        courseId: string;
        courseCode: string;
        courseName: string;
        yearNumber: number;
        regulationName: string;
        semester1: typeof yearScheduleEvents;
        semester2: typeof yearScheduleEvents;
      }
    >();

    for (const ev of yearScheduleEvents) {
      const cId = ev.courseId ?? cal.courseId ?? 'ALL';
      const cCode = ev.course?.code ?? cal.course?.code ?? 'INST';
      const cName = ev.course?.name ?? cal.course?.name ?? 'All Courses';
      const yr = ev.yearNumber ?? 1;
      const reg = ev.regulationName ?? cal.applicableRegulations?.[0] ?? 'General';
      const key = `${cId}:${yr}:${reg}`;
      const existing = groupMap.get(key) ?? {
        courseId: cId,
        courseCode: cCode,
        courseName: cName,
        yearNumber: yr,
        regulationName: reg,
        semester1: [],
        semester2: [],
      };
      if ((ev.semesterInYear ?? 1) === 2) existing.semester2.push(ev);
      else existing.semester1.push(ev);
      groupMap.set(key, existing);
    }

    return {
      institutionName,
      printedAt: new Date().toISOString(),
      calendar: cal,
      groupedSchedules: Array.from(groupMap.values()).sort(
        (a, b) => a.courseCode.localeCompare(b.courseCode) || a.yearNumber - b.yearNumber
      ),
      holidays,
      examWindows,
    };
  }

  async getCalendarPdfPayload(id: string, user: AuthUser) {
    const cal = await this.getCalendarForUser(id, user);
    let institutionName = 'Ashoka Institute of Technology & Management';
    if ((this.prisma as unknown as { institutionSetting?: { findUnique: Function } }).institutionSetting?.findUnique) {
      const inst = await this.prisma.institutionSetting.findUnique({ where: { key: 'institutionName' } });
      if (inst?.value) institutionName = String(inst.value);
    }
    return { cal, institutionName };
  }

  private assertCalendarEditable(status: AcademicCalendarStatus) {
    if (status === AcademicCalendarStatus.SUBMITTED || status === AcademicCalendarStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Submitted calendars cannot be edited directly. Withdraw or return the calendar to Draft before making changes.'
      );
    }
    if (status === AcademicCalendarStatus.APPROVED || status === AcademicCalendarStatus.PUBLISHED) {
      throw new BadRequestException(
        'Approved or published calendars cannot be modified silently. Use an authorized amendment with a reason to create a new version.'
      );
    }
    if (status === AcademicCalendarStatus.ARCHIVED) {
      throw new BadRequestException('Archived calendars are read-only.');
    }
  }

  private async runCalendarValidation(
    cal: {
      id?: string;
      name?: string | null;
      academicYearId?: string | null;
      startDate: string;
      endDate: string;
      applicableRegulations?: string[];
      templateConfig?: unknown;
      academicYear?: { startDate?: string | null; endDate?: string | null } | null;
      applicabilities?: Array<{ courseId: string; regulationName?: string | null; academicYearLevel?: number | null }>;
      events: Array<{
        id?: string;
        title: string;
        eventType: AcademicCalendarEventType;
        eventCategory?: string | null;
        yearNumber?: number | null;
        semesterInYear?: number | null;
        regulationName?: string | null;
        scheduleSlot?: string | null;
        courseId?: string | null;
        branchId?: string | null;
        semesterId?: string | null;
        semester?: { number?: number; label?: string } | null;
        startDate: string;
        endDate: string;
      }>;
    },
    requireExamCompleteness = true
  ) {
    let ayStart = cal.academicYear?.startDate ?? null;
    let ayEnd = cal.academicYear?.endDate ?? null;
    if ((!ayStart || !ayEnd) && cal.academicYearId && (this.prisma as unknown as { academicYear?: { findUnique?: Function } }).academicYear?.findUnique) {
      const ay = await this.prisma.academicYear.findUnique({ where: { id: cal.academicYearId } });
      ayStart = ay?.startDate ?? null;
      ayEnd = ay?.endDate ?? null;
    }
    const tpl = cal.templateConfig as { expectedSemesterNumbers?: number[] } | null | undefined;
    return validateAcademicCalendarData({
      name: cal.name,
      academicYearId: cal.academicYearId,
      startDate: cal.startDate,
      endDate: cal.endDate,
      academicYearStartDate: ayStart,
      academicYearEndDate: ayEnd,
      applicableRegulations: cal.applicableRegulations ?? [],
      applicabilities: cal.applicabilities ?? [],
      expectedSemesterNumbers: Array.isArray(tpl?.expectedSemesterNumbers) ? tpl!.expectedSemesterNumbers : undefined,
      requireExamCompleteness,
      events: cal.events ?? [],
    });
  }

  private validateStructuredEntries(
    calStart: string,
    calEnd: string,
    dto: SaveStructuredCalendarDto,
    strictPublish: boolean
  ) {
    this.assertDateOrder(calStart, calEnd, 'Academic Calendar');

    for (const h of dto.holidays ?? []) {
      const hEnd = h.endDate || h.startDate;
      this.assertInsideBounds(h.startDate, hEnd, calStart, calEnd, `Holiday "${h.title}"`);
    }

    for (const w of dto.examWindows ?? []) {
      this.assertInsideBounds(w.startDate, w.endDate, calStart, calEnd, `Exam Window "${w.title}"`);
    }

    for (const slot of dto.yearSchedules ?? []) {
      this.assertInsideBounds(
        slot.startDate,
        slot.endDate,
        calStart,
        calEnd,
        `Year ${slot.yearNumber} Sem ${slot.semesterInYear} "${slot.title}"`
      );
    }

    if (strictPublish) {
      this.validateChronologyAndHolidayCollisions(
        (dto.yearSchedules ?? []).map((s) => ({
          courseId: s.courseId,
          yearNumber: s.yearNumber,
          semesterInYear: s.semesterInYear,
          regulationName: s.regulationName ?? '',
          scheduleSlot: s.scheduleSlot,
          title: s.title,
          startDate: s.startDate,
          endDate: s.endDate,
        })),
        (dto.holidays ?? []).map((h) => ({
          title: h.title,
          startDate: h.startDate,
          endDate: h.endDate || h.startDate,
        })),
        (dto.examWindows ?? []).map((w) => ({
          title: w.title,
          startDate: w.startDate,
          endDate: w.endDate,
        }))
      );
    }
  }

  private validateChronologyAndHolidayCollisions(
    schedules: Array<{
      courseId?: string | null;
      yearNumber?: number | null;
      semesterInYear?: number | null;
      regulationName?: string | null;
      scheduleSlot?: string | null;
      title: string;
      startDate: string;
      endDate: string;
    }>,
    holidays: Array<{ title: string; startDate: string; endDate: string }>,
    examWindows: Array<{ title: string; startDate: string; endDate: string }> = []
  ) {
    // Group year schedules by (course, year, regulation) to enforce Semester 1 -> Semester 2 and Mid 1 -> Mid 2 -> Sem Exam order
    const byYearGroup = new Map<string, typeof schedules>();
    for (const s of schedules) {
      const key = `${s.courseId ?? 'ALL'}:${s.yearNumber ?? 0}:${s.regulationName ?? ''}`;
      const list = byYearGroup.get(key) ?? [];
      list.push(s);
      byYearGroup.set(key, list);
    }

    for (const [key, list] of byYearGroup.entries()) {
      for (const semIdx of [1, 2]) {
        const semItems = list.filter((s) => (s.semesterInYear ?? 1) === semIdx);
        const mid1 = semItems.find((s) => s.scheduleSlot === 'MID_1');
        const mid2 = semItems.find((s) => s.scheduleSlot === 'MID_2');
        const semExam = semItems.find((s) => s.scheduleSlot === 'SEMESTER_EXAM');
        if (mid1 && mid2 && mid2.startDate < mid1.endDate) {
          throw new BadRequestException(
            `Schedule conflict (${key}, Semester ${semIdx}): Mid 2 (${mid2.startDate}) cannot start before Mid 1 ends (${mid1.endDate})`
          );
        }
        if (mid2 && semExam && semExam.startDate < mid2.endDate) {
          throw new BadRequestException(
            `Schedule conflict (${key}, Semester ${semIdx}): Semester ${semIdx} Examination (${semExam.startDate}) cannot start before Mid 2 ends (${mid2.endDate})`
          );
        }
        if (mid1 && semExam && semExam.startDate < mid1.endDate) {
          throw new BadRequestException(
            `Schedule conflict (${key}, Semester ${semIdx}): Semester ${semIdx} Examination (${semExam.startDate}) cannot start before Mid 1 ends (${mid1.endDate})`
          );
        }
      }

      const sem1MaxEnd = list
        .filter((s) => (s.semesterInYear ?? 1) === 1)
        .reduce((max, s) => (s.endDate > max ? s.endDate : max), '');
      const sem2MinStart = list
        .filter((s) => (s.semesterInYear ?? 1) === 2)
        .reduce((min, s) => (!min || s.startDate < min ? s.startDate : min), '');
      if (sem1MaxEnd && sem2MinStart && sem2MinStart < sem1MaxEnd) {
        throw new BadRequestException(
          `Schedule conflict (${key}): Semester 2 starts (${sem2MinStart}) before Semester 1 concludes (${sem1MaxEnd})`
        );
      }
    }

    // Reject schedules or exam windows that overlap any declared holiday interval
    const windowsToCheck = [
      ...schedules.map((s) => ({ title: s.title, startDate: s.startDate, endDate: s.endDate })),
      ...examWindows,
    ];
    for (const s of windowsToCheck) {
      for (const h of holidays) {
        if (s.startDate <= h.endDate && s.endDate >= h.startDate) {
          throw new BadRequestException(
            `Date conflict: "${s.title}" (${s.startDate} to ${s.endDate}) overlaps Holiday "${h.title}" (${h.startDate} to ${h.endDate})`
          );
        }
      }
    }
  }

  private async getSemesterIdMap(): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    const hasSem = (this.prisma as unknown as { semester?: { findMany?: Function } }).semester?.findMany;
    if (hasSem) {
      const semestersList = await this.prisma.semester.findMany();
      for (const s of semestersList) map.set(s.number, s.id);
    }
    return map;
  }

  private async syncStructuredChildren(
    tx: Prisma.TransactionClient,
    calendarId: string,
    targetStatus: CalendarEventStatus,
    dto: SaveStructuredCalendarDto,
    semByNumber: Map<number, string>,
    isNewCalendar = false
  ) {
    // 1) Sync applicabilities if structured course list or applicabilities supplied
    const hasStructuredApps =
      Array.isArray(dto.applicabilities) ||
      Array.isArray(dto.applicableCourseIds);
    if (hasStructuredApps && (tx as unknown as { academicCalendarApplicability?: unknown }).academicCalendarApplicability) {
      if (!isNewCalendar) {
        await tx.academicCalendarApplicability.deleteMany({ where: { academicCalendarId: calendarId } });
      }
      const rows: Array<{ academicCalendarId: string; courseId: string; regulationName: string | null; academicYearLevel: number | null }> = [];
      const seen = new Set<string>();
      const pushRow = (courseId: string, regulationName: string | null, academicYearLevel: number | null) => {
        const k = `${courseId}:${regulationName ?? ''}:${academicYearLevel ?? ''}`;
        if (!courseId || seen.has(k)) return;
        seen.add(k);
        rows.push({ academicCalendarId: calendarId, courseId, regulationName, academicYearLevel });
      };

      if (dto.applicabilities?.length) {
        for (const a of dto.applicabilities) {
          pushRow(a.courseId, a.regulationName?.trim() || null, a.academicYearLevel ?? null);
        }
      } else {
        const regs = dto.applicableRegulations?.length ? dto.applicableRegulations : [null];
        for (const cid of dto.applicableCourseIds ?? []) {
          for (const reg of regs) {
            pushRow(cid, reg, null);
          }
        }
      }
      if (rows.length > 0) {
        await tx.academicCalendarApplicability.createMany({ data: rows });
      }
    }

    // 2) Sync structured events (yearSchedules, holidays, examWindows) when provided
    const hasStructuredEvents =
      dto.yearSchedules !== undefined || dto.holidays !== undefined || dto.examWindows !== undefined;
    if (!hasStructuredEvents) return;

    const existingEvents = isNewCalendar
      ? []
      : await tx.academicCalendarEvent.findMany({
          where: { academicCalendarId: calendarId },
          include: { examinations: { select: { id: true } } },
        });

    const desired: Array<{
      id?: string;
      matchKey?: string;
      title: string;
      eventType: AcademicCalendarEventType;
      eventCategory: string;
      yearNumber: number | null;
      semesterInYear: number | null;
      regulationName: string | null;
      scheduleSlot: string | null;
      holidayType: string | null;
      courseId: string | null;
      branchId: string | null;
      semesterId: string | null;
      startDate: string;
      endDate: string;
      description: string;
      instructions: string | null;
    }> = [];

    for (const s of dto.yearSchedules ?? []) {
      const globalSemNum = (s.yearNumber - 1) * 2 + s.semesterInYear;
      const resolvedSemId = s.semesterId || semByNumber.get(globalSemNum) || null;
      desired.push({
        id: s.id,
        matchKey: `YEAR_EXAM_SCHEDULE:${s.courseId}:${s.yearNumber}:${s.semesterInYear}:${s.regulationName ?? ''}:${s.scheduleSlot}`,
        title: s.title.trim(),
        eventType: mapSlotEventType(s.scheduleSlot),
        eventCategory: 'YEAR_EXAM_SCHEDULE',
        yearNumber: s.yearNumber,
        semesterInYear: s.semesterInYear,
        regulationName: s.regulationName?.trim() || null,
        scheduleSlot: s.scheduleSlot,
        holidayType: null,
        courseId: s.courseId,
        branchId: s.branchId || null,
        semesterId: resolvedSemId,
        startDate: s.startDate,
        endDate: s.endDate,
        description: s.description?.trim() ?? '',
        instructions: s.instructions?.trim() || null,
      });
    }

    for (const h of dto.holidays ?? []) {
      desired.push({
        id: h.id,
        title: h.title.trim(),
        eventType: AcademicCalendarEventType.HOLIDAY,
        eventCategory: 'HOLIDAY',
        yearNumber: null,
        semesterInYear: null,
        regulationName: null,
        scheduleSlot: null,
        holidayType: h.holidayType.trim() || 'Institutional',
        courseId: null,
        branchId: null,
        semesterId: null,
        startDate: h.startDate,
        endDate: h.endDate || h.startDate,
        description: h.description?.trim() ?? '',
        instructions: null,
      });
    }

    for (const w of dto.examWindows ?? []) {
      desired.push({
        id: w.id,
        title: w.title.trim(),
        eventType: w.eventType,
        eventCategory: 'EXAM_WINDOW',
        yearNumber: w.yearNumber ?? null,
        semesterInYear: null,
        regulationName: w.regulationName?.trim() || null,
        scheduleSlot: null,
        holidayType: null,
        courseId: w.courseId || null,
        branchId: w.branchId || null,
        semesterId: w.semesterId || null,
        startDate: w.startDate,
        endDate: w.endDate,
        description: w.description?.trim() ?? '',
        instructions: w.instructions?.trim() || null,
      });
    }

    const keptIds = new Set<string>();
    const toCreate: Prisma.AcademicCalendarEventCreateManyInput[] = [];
    for (const item of desired) {
      const matched = existingEvents.find(
        (ev) =>
          (item.id && ev.id === item.id) ||
          (item.matchKey &&
            ev.eventCategory === 'YEAR_EXAM_SCHEDULE' &&
            `YEAR_EXAM_SCHEDULE:${ev.courseId ?? ''}:${ev.yearNumber ?? ''}:${ev.semesterInYear ?? ''}:${ev.regulationName ?? ''}:${ev.scheduleSlot ?? ''}` ===
              item.matchKey)
      );

      if (matched) {
        keptIds.add(matched.id);
        await tx.academicCalendarEvent.update({
          where: { id: matched.id },
          data: {
            title: item.title,
            eventType: item.eventType,
            eventCategory: item.eventCategory,
            yearNumber: item.yearNumber,
            semesterInYear: item.semesterInYear,
            regulationName: item.regulationName,
            scheduleSlot: item.scheduleSlot,
            holidayType: item.holidayType,
            courseId: item.courseId,
            branchId: item.branchId,
            semesterId: item.semesterId,
            startDate: item.startDate,
            endDate: item.endDate,
            description: item.description,
            instructions: item.instructions,
            status: targetStatus,
          },
        });
      } else {
        toCreate.push({
          academicCalendarId: calendarId,
          title: item.title,
          eventType: item.eventType,
          eventCategory: item.eventCategory,
          yearNumber: item.yearNumber,
          semesterInYear: item.semesterInYear,
          regulationName: item.regulationName,
          scheduleSlot: item.scheduleSlot,
          holidayType: item.holidayType,
          courseId: item.courseId,
          branchId: item.branchId,
          semesterId: item.semesterId,
          startDate: item.startDate,
          endDate: item.endDate,
          description: item.description,
          instructions: item.instructions,
          status: targetStatus,
        });
      }
    }

    if (toCreate.length > 0) {
      const hasCreateMany = Boolean((tx.academicCalendarEvent as unknown as { createMany?: Function }).createMany);
      if (hasCreateMany) {
        await tx.academicCalendarEvent.createMany({ data: toCreate });
      } else {
        for (const row of toCreate) {
          await tx.academicCalendarEvent.create({ data: row });
        }
      }
    }

    const toDeleteIds: string[] = [];
    for (const oldEv of existingEvents) {
      if (keptIds.has(oldEv.id)) continue;
      if (oldEv.examinations.length > 0) {
        throw new BadRequestException(
          `Cannot remove "${oldEv.title}" because ${oldEv.examinations.length} examination(s) are already linked to it.`
        );
      }
      toDeleteIds.push(oldEv.id);
    }
    if (toDeleteIds.length > 0) {
      const hasDeleteMany = Boolean((tx.academicCalendarEvent as unknown as { deleteMany?: Function }).deleteMany);
      if (hasDeleteMany) {
        await tx.academicCalendarEvent.deleteMany({ where: { id: { in: toDeleteIds } } });
      } else {
        for (const delId of toDeleteIds) {
          await tx.academicCalendarEvent.delete({ where: { id: delId } });
        }
      }
    }
  }

  async createCalendar(user: AuthUser, dto: CreateCalendarDto) {
    this.validateStructuredEntries(dto.startDate, dto.endDate, dto, false);
    const primaryCourseId = dto.courseId || dto.applicableCourseIds?.[0] || dto.applicabilities?.[0]?.courseId || null;
    const semByNumber = await this.getSemesterIdMap();

    const created = await this.prisma.$transaction(
      async (tx) => {
        const cal = await tx.academicCalendar.create({
          data: {
            name: dto.name.trim(),
            academicYearId: dto.academicYearId,
            courseId: primaryCourseId,
            branchId: dto.branchId || null,
            semesterId: dto.semesterId || null,
            startDate: dto.startDate,
            endDate: dto.endDate,
            description: dto.description?.trim() ?? '',
            ...(dto.applicableRegulations ? { applicableRegulations: dto.applicableRegulations } : {}),
            ...(dto.applicableDepartmentIds ? { applicableDepartmentIds: dto.applicableDepartmentIds } : {}),
            ...(dto.applicableBatchIds ? { applicableBatchIds: dto.applicableBatchIds } : {}),
            ...(dto.templateConfig ? { templateConfig: dto.templateConfig as Prisma.InputJsonValue } : {}),
            status: AcademicCalendarStatus.DRAFT,
            createdBy: user.name,
          },
        });
        await this.syncStructuredChildren(tx, cal.id, CalendarEventStatus.DRAFT, dto, semByNumber, true);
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
      },
      { maxWait: 10000, timeout: 20000 }
    );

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

  async previewGeneratedCalendar(dto: GenerateCalendarDto) {
    const semByNumber = await this.getSemesterIdMap();
    const { events: generated, errors: genErrors } = generateAcademicCalendarEvents(dto, semByNumber);
    const expectedSemesters = Array.from(new Set((dto.semesters ?? []).map((s) => s.semesterNumber)));
    const validation = await this.runCalendarValidation(
      {
        name: dto.name,
        academicYearId: dto.academicYearId,
        startDate: dto.startDate,
        endDate: dto.endDate,
        applicableRegulations: dto.applicableRegulations ?? [],
        templateConfig: { ...(dto.templateConfig ?? {}), expectedSemesterNumbers: expectedSemesters },
        events: generated.map((e, i) => ({
          id: `preview-${i}`,
          ...e,
          semester: e.semesterInYear && e.yearNumber
            ? { number: (e.yearNumber - 1) * 2 + e.semesterInYear }
            : undefined,
        })),
      },
      true
    );
    const allErrors = [...genErrors, ...validation.errors];
    const dedupErrors = allErrors.filter(
      (err, idx) => allErrors.findIndex((x) => x.field === err.field && x.message === err.message) === idx
    );
    return {
      valid: dedupErrors.length === 0,
      errors: dedupErrors,
      warnings: validation.warnings,
      previewEvents: generated,
      summary: {
        totalEvents: generated.length,
        semestersCovered: expectedSemesters,
        mid1Count: generated.filter((e) => e.scheduleSlot === 'MID_1').length,
        mid2Count: generated.filter((e) => e.scheduleSlot === 'MID_2').length,
        semExamCount: generated.filter((e) => e.scheduleSlot === 'SEMESTER_EXAM').length,
        practicalCount: generated.filter((e) => e.eventType === AcademicCalendarEventType.PRACTICAL_EXAMINATION).length,
        holidayCount: generated.filter((e) => e.eventType === AcademicCalendarEventType.HOLIDAY).length,
        vacationCount: generated.filter((e) => e.eventType === AcademicCalendarEventType.VACATION).length,
        breakCount: generated.filter((e) => e.eventType === AcademicCalendarEventType.ACADEMIC_BREAK).length,
      },
    };
  }

  async generateAndSaveCalendar(user: AuthUser, dto: GenerateCalendarDto, targetCalendarId?: string) {
    const preview = await this.previewGeneratedCalendar(dto);
    if (!preview.valid) {
      throw new BadRequestException({
        message: preview.errors.map((e) => e.message).join(' | '),
        errors: preview.errors,
        warnings: preview.warnings,
      });
    }

    if (targetCalendarId) {
      const existing = await this.prisma.academicCalendar.findUnique({
        where: { id: targetCalendarId },
        include: { events: { include: { examinations: { select: { id: true } } } } },
      });
      if (!existing) throw new NotFoundException('Academic calendar not found');
      this.assertCalendarEditable(existing.status);
      const linkedEv = existing.events.find((e) => e.examinations.length > 0);
      if (linkedEv) {
        throw new ConflictException(
          `Cannot regenerate calendar while event "${linkedEv.title}" has ${linkedEv.examinations.length} linked examination(s).`
        );
      }
    }

    const expectedSemesters = Array.from(new Set((dto.semesters ?? []).map((s) => s.semesterNumber)));
    const primaryCourseId = dto.applicableCourseIds?.[0] || null;
    const saved = await this.prisma.$transaction(
      async (tx) => {
        const calData = {
          name: dto.name.trim(),
          academicYearId: dto.academicYearId,
          courseId: primaryCourseId,
          startDate: dto.startDate,
          endDate: dto.endDate,
          description: dto.description?.trim() ?? '',
          applicableRegulations: dto.applicableRegulations ?? [],
          applicableDepartmentIds: dto.applicableDepartmentIds ?? [],
          applicableBatchIds: dto.applicableBatchIds ?? [],
          templateConfig: {
            ...(dto.templateConfig ?? {}),
            expectedSemesterNumbers: expectedSemesters,
            semesters: dto.semesters,
          } as unknown as Prisma.InputJsonValue,
          updatedBy: user.name,
        };

        const cal = targetCalendarId
          ? await tx.academicCalendar.update({ where: { id: targetCalendarId }, data: calData })
          : await tx.academicCalendar.create({
              data: {
                ...calData,
                status: AcademicCalendarStatus.DRAFT,
                createdBy: user.name,
              },
            });

        if (this.hasApplicabilityModel()) {
          await tx.academicCalendarApplicability.deleteMany({ where: { academicCalendarId: cal.id } });
          const appRows: Prisma.AcademicCalendarApplicabilityCreateManyInput[] = [];
          const regs = dto.applicableRegulations?.length ? dto.applicableRegulations : [null];
          for (const cid of dto.applicableCourseIds ?? []) {
            for (const reg of regs) {
              appRows.push({
                academicCalendarId: cal.id,
                courseId: cid,
                departmentId: dto.applicableDepartmentIds?.[0] ?? null,
                batchId: dto.applicableBatchIds?.[0] ?? null,
                regulationName: reg,
                academicYearLevel: null,
              });
            }
          }
          if (appRows.length > 0) {
            await tx.academicCalendarApplicability.createMany({ data: appRows });
          }
        }

        if (targetCalendarId) {
          await tx.academicCalendarEvent.deleteMany({ where: { academicCalendarId: cal.id } });
        }

        const createRows: Prisma.AcademicCalendarEventCreateManyInput[] = preview.previewEvents.map((ev) => ({
          academicCalendarId: cal.id,
          title: ev.title,
          eventType: ev.eventType,
          eventCategory: ev.eventCategory,
          yearNumber: ev.yearNumber,
          semesterInYear: ev.semesterInYear,
          regulationName: ev.regulationName,
          scheduleSlot: ev.scheduleSlot,
          holidayType: ev.holidayType,
          courseId: ev.courseId,
          departmentId: ev.departmentId,
          branchId: ev.branchId,
          semesterId: ev.semesterId,
          batchId: ev.batchId,
          startDate: ev.startDate,
          endDate: ev.endDate,
          description: ev.description,
          instructions: ev.instructions,
          status: CalendarEventStatus.DRAFT,
        }));
        if (createRows.length > 0) {
          await tx.academicCalendarEvent.createMany({ data: createRows });
        }

        await tx.academicCalendarHistory.create({
          data: {
            academicCalendarId: cal.id,
            action: 'GENERATE_CALENDAR',
            actorId: user.id,
            actorName: user.name,
            previousStatus: targetCalendarId ? cal.status : null,
            newStatus: cal.status,
            notes: `Generated ${createRows.length} calendar activity event(s) across semester(s) ${expectedSemesters.join(', ')}`,
            snapshot: { config: dto, generatedCount: createRows.length } as unknown as Prisma.InputJsonValue,
          },
        });
        return cal;
      },
      { maxWait: 10000, timeout: 20000 }
    );

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'GENERATE_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: saved.id,
      details: `Generated "${saved.name}" with ${preview.previewEvents.length} events`,
    });
    return this.getCalendar(saved.id);
  }

  async validateCalendarById(id: string) {
    const cal = await this.getCalendar(id);
    return this.runCalendarValidation(cal as never, true);
  }

  async saveStructuredDraft(user: AuthUser, id: string, dto: SaveStructuredCalendarDto) {
    const existing = await this.prisma.academicCalendar.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Academic calendar not found');
    this.assertCalendarEditable(existing.status);
    this.validateStructuredEntries(dto.startDate, dto.endDate, dto, false);

    const primaryCourseId =
      dto.courseId || dto.applicableCourseIds?.[0] || dto.applicabilities?.[0]?.courseId || existing.courseId || null;
    const semByNumber = await this.getSemesterIdMap();

    await this.prisma.$transaction(
      async (tx) => {
        const targetEventStatus =
          existing.status === AcademicCalendarStatus.PUBLISHED
            ? CalendarEventStatus.PUBLISHED
            : CalendarEventStatus.DRAFT;

        const cal = await tx.academicCalendar.update({
          where: { id },
          data: {
            name: dto.name.trim(),
            academicYearId: dto.academicYearId,
            courseId: primaryCourseId,
            ...(dto.monthlyWorkingDays !== undefined ? { monthlyWorkingDays: dto.monthlyWorkingDays as Prisma.InputJsonValue } : {}),
            ...(dto.generalNotes !== undefined ? { generalNotes: dto.generalNotes } : {}),
            ...(dto.annualActivities !== undefined ? { annualActivities: dto.annualActivities as Prisma.InputJsonValue } : {}),
            branchId: dto.branchId !== undefined ? dto.branchId || null : existing.branchId,
            semesterId: dto.semesterId !== undefined ? dto.semesterId || null : existing.semesterId,
            startDate: dto.startDate,
            endDate: dto.endDate,
            description: dto.description?.trim() ?? '',
            applicableRegulations: dto.applicableRegulations ?? existing.applicableRegulations ?? [],
            ...(dto.applicableDepartmentIds !== undefined ? { applicableDepartmentIds: dto.applicableDepartmentIds } : {}),
            ...(dto.applicableBatchIds !== undefined ? { applicableBatchIds: dto.applicableBatchIds } : {}),
            ...(dto.templateConfig !== undefined ? { templateConfig: dto.templateConfig as Prisma.InputJsonValue } : {}),
            updatedBy: user.name,
          },
        });

        await this.syncStructuredChildren(tx, id, targetEventStatus, dto, semByNumber, false);

        await tx.academicCalendarHistory.create({
          data: {
            academicCalendarId: id,
            action: 'SAVE_STRUCTURED_DRAFT',
            actorId: user.id,
            actorName: user.name,
            previousStatus: existing.status,
            newStatus: cal.status,
            notes: `Saved structured draft "${cal.name}" (${dto.yearSchedules?.length ?? 0} schedules, ${dto.holidays?.length ?? 0} holidays, ${dto.examWindows?.length ?? 0} windows)`,
            snapshot: dto as unknown as Prisma.InputJsonValue,
          },
        });
      },
      { maxWait: 10000, timeout: 20000 }
    );

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SAVE_ACADEMIC_CALENDAR_DRAFT',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Saved draft "${dto.name}" (notifications suppressed for draft)`,
    });

    return this.getCalendar(id);
  }

  async updateCalendar(user: AuthUser, id: string, dto: UpdateCalendarDto) {
    const existing = await this.prisma.academicCalendar.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Academic calendar not found');
    this.assertCalendarEditable(existing.status);
    const nextStart = dto.startDate ?? existing.startDate;
    const nextEnd = dto.endDate ?? existing.endDate;
    this.assertDateOrder(nextStart, nextEnd, 'Calendar');

    const updated = await this.prisma.$transaction(async (tx) => {
      const cal = await tx.academicCalendar.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId } : {}),
          ...(dto.courseId !== undefined ? { courseId: dto.courseId || null } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId || null } : {}),
          ...(dto.semesterId !== undefined ? { semesterId: dto.semesterId || null } : {}),
          startDate: nextStart,
          endDate: nextEnd,
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.applicableRegulations !== undefined ? { applicableRegulations: dto.applicableRegulations } : {}),
          updatedBy: user.name,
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
    this.assertCalendarEditable(cal.status);
    this.assertInsideBounds(dto.startDate, dto.endDate, cal.startDate, cal.endDate, `Event "${dto.title}"`);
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
          ...(dto.eventCategory !== undefined ? { eventCategory: dto.eventCategory } : {}),
          ...(dto.yearNumber !== undefined ? { yearNumber: dto.yearNumber } : {}),
          ...(dto.semesterInYear !== undefined ? { semesterInYear: dto.semesterInYear } : {}),
          ...(dto.regulationName !== undefined ? { regulationName: dto.regulationName } : {}),
          ...(dto.scheduleSlot !== undefined ? { scheduleSlot: dto.scheduleSlot } : {}),
          ...(dto.holidayType !== undefined ? { holidayType: dto.holidayType } : {}),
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
    this.assertCalendarEditable(existing.academicCalendar.status);
    const nextStart = dto.startDate ?? existing.startDate;
    const nextEnd = dto.endDate ?? existing.endDate;
    this.assertInsideBounds(
      nextStart,
      nextEnd,
      existing.academicCalendar.startDate,
      existing.academicCalendar.endDate,
      `Event "${dto.title ?? existing.title}"`
    );

    const datesChanged = nextStart !== existing.startDate || nextEnd !== existing.endDate;
    const isPublished = existing.academicCalendar.status === AcademicCalendarStatus.PUBLISHED;

    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendarEvent.update({
        where: { id: eventId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.eventType !== undefined ? { eventType: dto.eventType } : {}),
          ...(dto.eventCategory !== undefined ? { eventCategory: dto.eventCategory } : {}),
          ...(dto.yearNumber !== undefined ? { yearNumber: dto.yearNumber } : {}),
          ...(dto.semesterInYear !== undefined ? { semesterInYear: dto.semesterInYear } : {}),
          ...(dto.regulationName !== undefined ? { regulationName: dto.regulationName } : {}),
          ...(dto.scheduleSlot !== undefined ? { scheduleSlot: dto.scheduleSlot } : {}),
          ...(dto.holidayType !== undefined ? { holidayType: dto.holidayType } : {}),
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
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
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
    this.assertCalendarEditable(existing.academicCalendar.status);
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

  async reviewCalendar(
    user: AuthUser,
    id: string,
    dto: { decision: 'APPROVED' | 'REVISION_REQUIRED'; comments?: string },
  ) {
    const cal = await this.prisma.academicCalendar.findUnique({ where: { id } });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (dto.decision === 'REVISION_REQUIRED' && !dto.comments?.trim()) {
      throw new BadRequestException('Mandatory comments are required when returning a calendar for revision');
    }
    const nextStatus =
      dto.decision === 'APPROVED'
        ? AcademicCalendarStatus.PENDING_APPROVAL
        : AcademicCalendarStatus.REVISION_REQUIRED;
    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(dto.decision === 'APPROVED'
            ? { approvedBy: user.name, approvedAt: new Date(), rejectedReason: null }
            : { rejectedReason: dto.comments?.trim() }),
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: dto.decision === 'APPROVED' ? 'APPROVE_CALENDAR' : 'RETURN_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: nextStatus,
          notes: dto.comments?.trim() || `Calendar ${nextStatus}`,
        },
      });
    });
    return this.getCalendar(id);
  }

  async submitForApproval(user: AuthUser, id: string) {
    const cal = await this.getCalendar(id);
    if (
      cal.status !== AcademicCalendarStatus.DRAFT &&
      cal.status !== AcademicCalendarStatus.REVISION_REQUIRED
    ) {
      throw new BadRequestException(
        `Calendar is currently ${cal.status} and cannot be submitted for approval.`
      );
    }
    const validation = await this.runCalendarValidation(cal as never, true);
    if (!validation.valid) {
      throw new BadRequestException({
        message: validation.errors.map((e) => e.message).join(' | '),
        errors: validation.errors,
        warnings: validation.warnings,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.SUBMITTED,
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
          newStatus: AcademicCalendarStatus.SUBMITTED,
          notes: `Submitted calendar "${cal.name}" (v${cal.revisionNumber}) for admin approval`,
        },
      });
    });
    if ((this.prisma as unknown as { notification?: { create?: Function } }).notification?.create) {
      const submitNotif = await this.prisma.notification.create({
        data: {
          title: `Academic Calendar Submitted for Approval — ${cal.name}`,
          message: `${user.name} submitted "${cal.name}" (${cal.startDate} to ${cal.endDate}) for approval review.`,
          type: NotificationType.GENERAL,
          targetRoles: [UserRole.SUPER_ADMIN],
          targetCalendarId: id,
          createdBy: user.name,
        },
      });
      await this.notifier.dispatch?.(submitNotif.id);
    }
    invalidateSharedCache('calendars:');
    return this.getCalendar(id);
  }

  async withdrawSubmission(user: AuthUser, id: string, reason?: string) {
    const cal = await this.getCalendar(id);
    if (
      cal.status !== AcademicCalendarStatus.SUBMITTED &&
      cal.status !== AcademicCalendarStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        `Only Submitted calendars can be withdrawn (current status: ${cal.status}).`
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.DRAFT,
          updatedBy: user.name,
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'WITHDRAW_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: AcademicCalendarStatus.DRAFT,
          notes: reason?.trim()
            ? `Withdrawn to Draft: ${reason.trim()}`
            : `Withdrawn submitted calendar "${cal.name}" back to Draft for editing`,
        },
      });
    });
    invalidateSharedCache('calendars:');
    return this.getCalendar(id);
  }

  async returnForRevision(user: AuthUser, id: string, reason: string) {
    if (!reason?.trim()) {
      throw new BadRequestException('Return/revision reason is required.');
    }
    const cal = await this.getCalendar(id);
    if (
      cal.status !== AcademicCalendarStatus.SUBMITTED &&
      cal.status !== AcademicCalendarStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        `Only Submitted calendars can be returned for revision (current status: ${cal.status}).`
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.REVISION_REQUIRED,
          revisionReason: reason.trim(),
          updatedBy: user.name,
        },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'RETURN_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: AcademicCalendarStatus.REVISION_REQUIRED,
          notes: `Returned for revision: ${reason.trim()}`,
        },
      });
    });
    await this.notifier.createAndDispatch?.({
      title: `Academic Calendar Returned for Revision: ${cal.name}`,
      message: `${user.name} returned "${cal.name}" for edits: ${reason.trim()}`,
      type: NotificationType.GENERAL,
      targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
      targetCalendarId: id,
      createdBy: user.name,
    }).catch(() => undefined);
    invalidateSharedCache('calendars:');
    return this.getCalendar(id);
  }

  async approveCalendar(user: AuthUser, id: string, notes?: string) {
    const cal = await this.getCalendar(id);
    if (cal.status === AcademicCalendarStatus.APPROVED) {
      return cal;
    }
    if (
      cal.status !== AcademicCalendarStatus.SUBMITTED &&
      cal.status !== AcademicCalendarStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        `Only Submitted calendars can be approved (current status: ${cal.status}). Submit the calendar first.`
      );
    }
    const validation = await this.runCalendarValidation(cal as never, true);
    if (!validation.valid) {
      throw new BadRequestException({
        message: validation.errors.map((e) => e.message).join(' | '),
        errors: validation.errors,
        warnings: validation.warnings,
      });
    }

    const approvedAt = new Date();
    const approvedSnapshot = {
      id: cal.id,
      name: cal.name,
      academicYearId: cal.academicYearId,
      startDate: cal.startDate,
      endDate: cal.endDate,
      revisionNumber: cal.revisionNumber,
      approvedBy: user.name,
      approvedAt: approvedAt.toISOString(),
      events: cal.events,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.APPROVED,
          approvedBy: user.name,
          approvedAt,
          approvedSnapshot: approvedSnapshot as unknown as Prisma.InputJsonValue,
          updatedBy: user.name,
        },
      });
      await tx.academicCalendarEvent.updateMany({
        where: {
          academicCalendarId: id,
          status: { in: [CalendarEventStatus.DRAFT, CalendarEventStatus.REVISION_REQUIRED] },
        },
        data: { status: CalendarEventStatus.APPROVED },
      });
      await tx.academicCalendarHistory.create({
        data: {
          academicCalendarId: id,
          action: 'APPROVE_CALENDAR',
          actorId: user.id,
          actorName: user.name,
          previousStatus: cal.status,
          newStatus: AcademicCalendarStatus.APPROVED,
          notes: notes?.trim()
            ? `Approved (v${cal.revisionNumber}): ${notes.trim()}`
            : `Approved Academic Calendar "${cal.name}" (v${cal.revisionNumber})`,
          snapshot: approvedSnapshot as unknown as Prisma.InputJsonValue,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Approved "${cal.name}" (v${cal.revisionNumber})`,
    });
    invalidateSharedCache('calendars:');
    return this.getCalendar(id);
  }

  async publishCalendar(user: AuthUser, id: string) {
    const cal = await this.getCalendar(id);

    // Idempotency guard: if already PUBLISHED, never duplicate publication or re-send notifications
    if (cal.status === AcademicCalendarStatus.PUBLISHED) {
      return { ...cal, alreadyPublished: true };
    }

    if (cal.status !== AcademicCalendarStatus.APPROVED) {
      throw new BadRequestException(
        `Only an Approved calendar can be published (current status: ${cal.status}). Complete Draft -> Submitted -> Approved -> Published.`
      );
    }

    const validation = await this.runCalendarValidation(cal as never, true);
    if (!validation.valid) {
      throw new BadRequestException({
        message: validation.errors.map((e) => e.message).join(' | '),
        errors: validation.errors,
        warnings: validation.warnings,
      });
    }

    const pubDate = new Date();
    const pubDateStr = pubDate.toISOString().slice(0, 10);
    const snapshotPayload = {
      id: cal.id,
      name: cal.name,
      academicYearId: cal.academicYearId,
      academicYearLabel: cal.academicYear?.label ?? '',
      startDate: cal.startDate,
      endDate: cal.endDate,
      revisionNumber: cal.revisionNumber,
      approvedBy: cal.approvedBy ?? user.name,
      approvedAt: cal.approvedAt ?? pubDate.toISOString(),
      publishedBy: user.name,
      publishedAt: pubDate.toISOString(),
      events: cal.events,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.academicCalendar.update({
        where: { id },
        data: {
          status: AcademicCalendarStatus.PUBLISHED,
          approvedBy: cal.approvedBy ?? user.name,
          approvedAt: cal.approvedAt ?? pubDate,
          publishedBy: user.name,
          publishedAt: pubDate,
          publishedSnapshot: snapshotPayload as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.academicCalendarEvent.updateMany({
        where: {
          academicCalendarId: id,
          status: {
            in: [
              CalendarEventStatus.DRAFT,
              CalendarEventStatus.APPROVED,
              CalendarEventStatus.REVISION_REQUIRED,
            ],
          },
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
          notes: `Published Academic Calendar "${cal.name}" (v${cal.revisionNumber}) with ${cal.events.length} event(s)`,
          snapshot: snapshotPayload as unknown as Prisma.InputJsonValue,
        },
      });
    }, { maxWait: 10000, timeout: 20000 });

    invalidateSharedCache('calendars:');

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_ACADEMIC_CALENDAR',
      module: 'AcademicCalendar',
      entityId: id,
      details: `Published "${cal.name}" (${cal.events.length} event(s))`,
    });

    const ayLabel = cal.academicYear?.label ? `Academic Year ${cal.academicYear.label}` : cal.name;
    const singleCourseTarget =
      (cal as { applicabilities?: Array<{ courseId: string }> }).applicabilities &&
      (cal as { applicabilities?: Array<{ courseId: string }> }).applicabilities!.length > 1
        ? undefined
        : cal.courseId ?? undefined;

    let notificationWarning: string | undefined;
    try {
      await this.notifier.createAndDispatch({
        title: `Academic Calendar Published: ${cal.name}`,
        message: `Academic Calendar for ${ayLabel} (${cal.name}) was published on ${pubDateStr} (${cal.startDate} to ${cal.endDate}). Click to review the official academic schedule.`,
        type: NotificationType.GENERAL,
        targetRoles: [
          UserRole.STUDENT,
          UserRole.FACULTY,
          UserRole.SUPER_ADMIN,
          UserRole.EXAMINATION,
          UserRole.ACCOUNTS,
        ],
        targetCalendarId: id,
        targetCourseId: singleCourseTarget,
        targetBranchId: cal.branchId ?? undefined,
        targetSemesterId: cal.semesterId ?? undefined,
        createdBy: user.name,
        dedupeSeconds: 3600,
      });
    } catch (err) {
      notificationWarning = (err as Error).message || 'Notification dispatch failed';
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'CALENDAR_NOTIFICATION_FAILED',
        module: 'AcademicCalendar',
        entityId: id,
        details: notificationWarning,
      });
    }

    const full = await this.getCalendar(id);
    return notificationWarning ? { ...full, notificationWarning } : full;
  }

  async reviseCalendar(user: AuthUser, id: string, dto: ReviseCalendarDto) {
    const cal = await this.prisma.academicCalendar.findUnique({
      where: { id },
      include: { events: { include: { examinations: true } } },
    });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (!dto.reason?.trim()) throw new BadRequestException('Revision reason is required');

    const affectedExamIds = new Set<string>();
    const nextStatus = dto.keepPublished === false || dto.keepPublished === 'false'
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
          snapshot: { previousRevision: cal.revisionNumber, events: cal.events } as unknown as Prisma.InputJsonValue,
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
      title: `Academic Calendar Amended: ${cal.name}`,
      message: `Admin amended calendar "${cal.name}" to v${cal.revisionNumber + 1} (${dto.reason.trim()}). ${affectedExamIds.size} linked examination(s) flagged for review.`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
      targetCalendarId: id,
      targetCourseId: cal.courseId ?? undefined,
      targetBranchId: cal.branchId ?? undefined,
      targetSemesterId: cal.semesterId ?? undefined,
      createdBy: user.name,
    });
    invalidateSharedCache('calendars:');

    return { calendar: await this.getCalendar(id), flaggedExaminationIds: Array.from(affectedExamIds) };
  }

  async amendCalendar(user: AuthUser, id: string, dto: ReviseCalendarDto) {
    const cal = await this.prisma.academicCalendar.findUnique({ where: { id } });
    if (!cal) throw new NotFoundException('Academic calendar not found');
    if (
      cal.status !== AcademicCalendarStatus.APPROVED &&
      cal.status !== AcademicCalendarStatus.PUBLISHED
    ) {
      throw new BadRequestException(
        `Authorized amendments apply only to Approved or Published calendars (current status: ${cal.status}).`
      );
    }
    if (!dto.eventUpdates?.length && dto.keepPublished !== 'true') {
      return this.reviseCalendar(user, id, { ...dto, keepPublished: 'false' });
    }
    return this.reviseCalendar(user, id, dto);
  }

  async getPublishedEventsForUser(
    user: AuthUser,
    filters: { academicYearId?: string; courseId?: string; branchId?: string; semesterId?: string; eventType?: AcademicCalendarEventType }
  ) {
    const scope = await this.resolveViewerCourseScope(user);
    const courseFilter = filters.courseId ?? (scope.courseIds && scope.courseIds.size === 1 ? Array.from(scope.courseIds)[0] : undefined);
    const branchFilter = scope.branchId ?? filters.branchId;
    const semFilter = scope.semesterId ?? filters.semesterId;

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
      orderBy: [{ startDate: 'asc' }, { yearNumber: 'asc' }],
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

  @Get('published')
  listPublished(
    @CurrentUser() user: AuthUser,
    @Query('academicYearId') academicYearId?: string,
    @Query('courseId') courseId?: string
  ) {
    return this.service.getPublishedCalendars(user, { academicYearId, courseId });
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

  @Get(':id/print')
  getPrint(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getPrintCalendar(id, user);
  }

  @Get(':id/pdf')
  async downloadPdf(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('year') year: string | undefined,
    @Res() res: Response,
  ) {
    const hasYear = year !== undefined && String(year).trim() !== '';
    const parsedYear = hasYear ? Number(year) : undefined;
    if (hasYear && (!Number.isInteger(parsedYear) || (parsedYear as number) < 1 || (parsedYear as number) > 8)) {
      throw new BadRequestException('year must be an integer between 1 and 8');
    }
    const yearNumber = hasYear ? (parsedYear as number) : undefined;
    const { cal, institutionName } = await this.service.getCalendarPdfPayload(id, user);
    const pdf = buildAcademicCalendarPdf(cal as unknown as CalendarPdfInput, {
      institutionName,
      year: yearNumber,
    });
    const filename = academicCalendarPdfFileName(cal as unknown as CalendarPdfInput, yearNumber);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.end(pdf);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getCalendarForUser(id, user);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get(':id/history')
  async history(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const cal = await this.service.getCalendarForUser(id, user);
    return cal.history;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('generate/preview')
  previewGenerate(@Body() dto: GenerateCalendarDto) {
    return this.service.previewGeneratedCalendar(dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('generate')
  generateNew(@CurrentUser() user: AuthUser, @Body() dto: GenerateCalendarDto) {
    return this.service.generateAndSaveCalendar(user, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/generate')
  regenerateExisting(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: GenerateCalendarDto) {
    return this.service.generateAndSaveCalendar(user, dto, id);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/validate')
  validate(@Param('id') id: string) {
    return this.service.validateCalendarById(id);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/review')
  review(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { decision: 'APPROVED' | 'REVISION_REQUIRED'; comments?: string },
  ) {
    return this.service.reviewCalendar(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCalendarDto) {
    return this.service.createCalendar(user, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Put(':id/draft')
  saveDraft(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveStructuredCalendarDto) {
    return this.service.saveStructuredDraft(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCalendarDto) {
    return this.service.updateCalendar(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post(':id/events')
  addEvent(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateCalendarEventDto) {
    return this.service.addEvent(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Patch('events/:eventId')
  updateEvent(@CurrentUser() user: AuthUser, @Param('eventId') eventId: string, @Body() dto: UpdateCalendarEventDto) {
    return this.service.updateEvent(user, eventId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Delete('events/:eventId')
  deleteEvent(@CurrentUser() user: AuthUser, @Param('eventId') eventId: string) {
    return this.service.deleteEvent(user, eventId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post(':id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.submitForApproval(user, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post(':id/withdraw')
  withdraw(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: WithdrawCalendarDto) {
    return this.service.withdrawSubmission(user, id, dto?.reason);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/return')
  returnCalendar(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReturnCalendarDto) {
    return this.service.returnForRevision(user, id, dto.reason);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ApproveCalendarDto) {
    return this.service.approveCalendar(user, id, dto?.notes);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.publishCalendar(user, id);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/amend')
  amend(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviseCalendarDto) {
    return this.service.amendCalendar(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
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
