import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AcademicCalendarEventType,
  AcademicCalendarStatus,
  CalendarEventStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamTimetableVersionStatus,
  ExamType,
  MalpracticeCaseStatus,
  MarksWorkflowStatus,
  NotificationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { derivePlanningStatus, examTimesOverlap, validateExaminationTimetable } from '../common/domain.util';
import { getCondonationFeePaise, getExamFeePaise, getMinAttendancePct } from '../common/settings.util';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

const EXAM_PERIOD_EVENT_TYPES: AcademicCalendarEventType[] = [
  AcademicCalendarEventType.INTERNAL_ASSESSMENT,
  AcademicCalendarEventType.PRACTICAL_EXAMINATION,
  AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
  AcademicCalendarEventType.SUPPLEMENTARY_EXAMINATION,
  AcademicCalendarEventType.PROJECT_EVALUATION,
];

function mapEventTypeToExamType(eventType: AcademicCalendarEventType): ExamType {
  if (eventType === AcademicCalendarEventType.SUPPLEMENTARY_EXAMINATION) return ExamType.SUPPLEMENTARY;
  if (eventType === AcademicCalendarEventType.INTERNAL_ASSESSMENT) return ExamType.INTERNAL;
  return ExamType.REGULAR;
}

const ALLOWED_EXAM_TRANSITIONS: Record<ExamStatus, ExamStatus[]> = {
  [ExamStatus.DRAFT]: [ExamStatus.DRAFT, ExamStatus.REGISTRATION_OPEN],
  [ExamStatus.REGISTRATION_OPEN]: [
    ExamStatus.REGISTRATION_OPEN,
    ExamStatus.DRAFT,
    ExamStatus.REGISTRATION_CLOSED,
    ExamStatus.ELIGIBILITY_EVALUATED,
  ],
  [ExamStatus.REGISTRATION_CLOSED]: [
    ExamStatus.REGISTRATION_CLOSED,
    ExamStatus.REGISTRATION_OPEN,
    ExamStatus.ELIGIBILITY_EVALUATED,
    ExamStatus.TIMETABLE_SEATING_APPROVED,
  ],
  [ExamStatus.ELIGIBILITY_EVALUATED]: [
    ExamStatus.ELIGIBILITY_EVALUATED,
    ExamStatus.REGISTRATION_CLOSED,
    ExamStatus.TIMETABLE_SEATING_APPROVED,
  ],
  [ExamStatus.TIMETABLE_SEATING_APPROVED]: [
    ExamStatus.TIMETABLE_SEATING_APPROVED,
    ExamStatus.COMPLETED,
  ],
  [ExamStatus.COMPLETED]: [ExamStatus.COMPLETED, ExamStatus.RESULTS_PUBLISHED],
  [ExamStatus.RESULTS_PUBLISHED]: [ExamStatus.RESULTS_PUBLISHED],
};

@Injectable()
export class ExamPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier: NotificationDispatchService
  ) {}

  async listPlanningEvents(filters: {
    academicYearId?: string;
    courseId?: string;
    branchId?: string;
    semesterId?: string;
    examType?: ExamType;
    eventDate?: string;
    planningStatus?: string;
  }) {
    const events = await this.prisma.academicCalendarEvent.findMany({
      where: {
        eventType: { in: EXAM_PERIOD_EVENT_TYPES },
        status: { in: [CalendarEventStatus.APPROVED, CalendarEventStatus.PUBLISHED, CalendarEventStatus.REVISION_REQUIRED] },
        academicCalendar: {
          status: { in: [AcademicCalendarStatus.APPROVED, AcademicCalendarStatus.PUBLISHED, AcademicCalendarStatus.REVISION_REQUIRED] },
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        },
        ...(filters.courseId ? { OR: [{ courseId: null }, { courseId: filters.courseId }] } : {}),
        ...(filters.branchId ? { OR: [{ branchId: null }, { branchId: filters.branchId }] } : {}),
        ...(filters.semesterId ? { OR: [{ semesterId: null }, { semesterId: filters.semesterId }] } : {}),
        ...(filters.eventDate ? { startDate: { lte: filters.eventDate }, endDate: { gte: filters.eventDate } } : {}),
      },
      include: {
        academicCalendar: { include: { academicYear: true } },
        course: true,
        branch: true,
        semester: true,
        examinations: {
          include: {
            subjects: { include: { subject: true } },
            timetableVersions: {
              orderBy: { versionNumber: 'desc' },
              include: { approvals: { orderBy: { actionAt: 'desc' }, take: 3 } },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { startDate: 'asc' },
    });

    const todayIso = new Date().toISOString().slice(0, 10);
    const enriched = events.map((ev) => {
      const suggestedExamType = mapEventTypeToExamType(ev.eventType);
      const planningStatus = derivePlanningStatus({
        eventStatus: ev.status,
        startDate: ev.startDate,
        todayIso,
        examinations: ev.examinations,
      });
      return {
        ...ev,
        suggestedExamType,
        planningStatus,
      };
    });

    return enriched.filter((ev) => {
      if (filters.examType && ev.suggestedExamType !== filters.examType) return false;
      if (filters.planningStatus && ev.planningStatus !== filters.planningStatus) return false;
      return true;
    });
  }

  async getPlanningEventDetails(eventId: string) {
    const ev = await this.prisma.academicCalendarEvent.findUnique({
      where: { id: eventId },
      include: {
        academicCalendar: { include: { academicYear: true } },
        course: true,
        branch: true,
        semester: true,
        examinations: {
          include: {
            subjects: { include: { subject: true } },
            timetableVersions: {
              orderBy: { versionNumber: 'desc' },
              include: { sessions: { include: { subject: true } }, approvals: true },
            },
          },
        },
      },
    });
    if (!ev) throw new NotFoundException('Academic calendar event not found');
    const applicableSubjects = await this.findApplicableSubjects({
      courseId: ev.courseId ?? ev.academicCalendar.courseId ?? undefined,
      branchId: ev.branchId ?? ev.academicCalendar.branchId ?? undefined,
      semesterId: ev.semesterId ?? ev.academicCalendar.semesterId ?? undefined,
    });
    return {
      ...ev,
      suggestedExamType: mapEventTypeToExamType(ev.eventType),
      planningStatus: derivePlanningStatus({ eventStatus: ev.status, startDate: ev.startDate, examinations: ev.examinations }),
      applicableSubjects,
    };
  }

  async findApplicableSubjects(params: {
    courseId?: string;
    branchId?: string;
    semesterId?: string;
    examId?: string;
  }) {
    const subjects = await this.prisma.subject.findMany({
      where: {
        ...(params.branchId ? { branchId: params.branchId } : {}),
        ...(params.semesterId ? { semesterId: params.semesterId } : {}),
        ...(params.courseId && !params.branchId ? { branch: { courseId: params.courseId } } : {}),
      },
      include: {
        branch: true,
        semester: true,
        subjectEnrolments: { where: { active: true }, select: { studentId: true } },
        curriculumSubjects: { select: { category: true, isMandatory: true, credits: true } },
      },
      orderBy: { code: 'asc' },
    });

    const mapped = params.examId
      ? await this.prisma.examinationSubject.findMany({ where: { examId: params.examId } })
      : [];
    const mappedBySubId = new Map(mapped.map((m) => [m.subjectId, m]));

    return subjects.map((s) => {
      const exSub = mappedBySubId.get(s.id);
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        credits: s.credits,
        isElective: s.isElective,
        branchId: s.branchId,
        branchCode: s.branch.code,
        semesterId: s.semesterId,
        semesterLabel: s.semester.label,
        subjectType: s.isElective ? 'ELECTIVE' : (s.curriculumSubjects[0]?.category ?? 'CORE'),
        maximumMarks: exSub?.maximumMarks ?? s.maxMarks,
        passingMarks: exSub?.passingMarks ?? Math.ceil((exSub?.maximumMarks ?? s.maxMarks) * 0.4),
        applicableStudentCount: s.subjectEnrolments.length,
        alreadySelected: mappedBySubId.has(s.id),
      };
    });
  }

  async getExamApplicableSubjects(examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    return this.findApplicableSubjects({
      courseId: exam.courseId,
      branchId: exam.branchId,
      semesterId: exam.semesterId,
      examId,
    });
  }

  async listApprovedCalendarWindows(filters: {
    academicYearId?: string;
    semesterId?: string;
    examType?: ExamType;
    scheduleSlot?: string;
    courseId?: string;
    branchId?: string;
  }) {
    let targetSemNumber: number | undefined;
    if (filters.semesterId && (this.prisma as unknown as { semester?: { findUnique?: Function } }).semester?.findUnique) {
      const semRow = await this.prisma.semester.findUnique({ where: { id: filters.semesterId } });
      targetSemNumber = semRow?.number;
    }

    const expectedEventTypes: AcademicCalendarEventType[] = (() => {
      if (filters.scheduleSlot === 'MID_1' || filters.scheduleSlot === 'MID_2') {
        return [AcademicCalendarEventType.INTERNAL_ASSESSMENT];
      }
      if (filters.scheduleSlot === 'PRACTICAL') {
        return [AcademicCalendarEventType.PRACTICAL_EXAMINATION];
      }
      if (filters.scheduleSlot === 'SEMESTER_EXAM') {
        return [AcademicCalendarEventType.SEMESTER_END_EXAMINATION];
      }
      if (filters.examType === ExamType.INTERNAL) return [AcademicCalendarEventType.INTERNAL_ASSESSMENT];
      if (filters.examType === ExamType.SUPPLEMENTARY) return [AcademicCalendarEventType.SUPPLEMENTARY_EXAMINATION];
      if (filters.examType === ExamType.REGULAR) {
        return [AcademicCalendarEventType.SEMESTER_END_EXAMINATION, AcademicCalendarEventType.PRACTICAL_EXAMINATION];
      }
      return EXAM_PERIOD_EVENT_TYPES;
    })();

    const events = await this.prisma.academicCalendarEvent.findMany({
      where: {
        eventType: { in: expectedEventTypes },
        status: { in: [CalendarEventStatus.APPROVED, CalendarEventStatus.PUBLISHED] },
        academicCalendar: {
          status: { in: [AcademicCalendarStatus.APPROVED, AcademicCalendarStatus.PUBLISHED] },
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        },
        ...(filters.courseId ? { OR: [{ courseId: null }, { courseId: filters.courseId }] } : {}),
        ...(filters.branchId ? { OR: [{ branchId: null }, { branchId: filters.branchId }] } : {}),
      },
      include: {
        academicCalendar: { include: { academicYear: true } },
        course: true,
        branch: true,
        semester: true,
      },
      orderBy: { startDate: 'asc' },
    });

    return events.filter((ev) => {
      if (filters.scheduleSlot && ev.scheduleSlot && ev.scheduleSlot !== filters.scheduleSlot) {
        return false;
      }
      if (filters.semesterId) {
        const derivedSemNum =
          ev.yearNumber && ev.semesterInYear ? (ev.yearNumber - 1) * 2 + ev.semesterInYear : null;
        const matchesExplicitSem = !ev.semesterId || ev.semesterId === filters.semesterId;
        const matchesDerivedSem = !targetSemNumber || !derivedSemNum || derivedSemNum === targetSemNumber;
        if (ev.semesterId && ev.semesterId !== filters.semesterId) return false;
        if (!ev.semesterId && derivedSemNum && targetSemNumber && derivedSemNum !== targetSemNumber) return false;
        return matchesExplicitSem && matchesDerivedSem;
      }
      return true;
    });
  }

  async createPlannedExam(
    user: AuthUser,
    dto: {
      academicCalendarEventId?: string;
      examinationCode?: string;
      name: string;
      type: ExamType;
      scheduleSlot?: string;
      category?: string;
      academicYearId: string;
      semesterId: string;
      courseId: string;
      branchId: string;
      regStart: string;
      regEnd: string;
      examStart: string;
      examEnd: string;
      timetablePublishDate?: string;
      hallTicketReleaseDate?: string;
      instructions?: string;
      defaultMaxMarks?: number;
      defaultPassingMarks?: number;
      minAttendancePct?: number;
      condonationAllowed?: boolean;
      examFeePaise?: number;
      condonationFeePaise?: number;
      outsideCalendarOverride?: boolean;
      overrideJustification?: string;
      status?: ExamStatus;
      subjectIds?: string[];
      subjects?: Array<{ subjectId: string; maximumMarks?: number; passingMarks?: number }>;
    }
  ) {
    if (dto.examEnd < dto.examStart) {
      throw new BadRequestException(`Examination endDate (${dto.examEnd}) cannot precede examStart (${dto.examStart})`);
    }
    if (dto.regEnd < dto.regStart) {
      throw new BadRequestException(`Registration endDate (${dto.regEnd}) cannot precede regStart (${dto.regStart})`);
    }

    const canAuthorizeOverride = user.role === UserRole.SUPER_ADMIN || user.role === UserRole.EXAMINATION;
    const hasValidOverride =
      Boolean(dto.outsideCalendarOverride) &&
      Boolean(dto.overrideJustification?.trim()) &&
      canAuthorizeOverride;

    let resolvedCalendarEventId: string | null = dto.academicCalendarEventId || null;

    if (dto.academicCalendarEventId) {
      const ev = await this.prisma.academicCalendarEvent.findUnique({
        where: { id: dto.academicCalendarEventId },
        include: { academicCalendar: true },
      });
      if (!ev) throw new NotFoundException('Linked academic calendar event not found');
      const calApprovedOrPub =
        ev.academicCalendar.status === AcademicCalendarStatus.APPROVED ||
        ev.academicCalendar.status === AcademicCalendarStatus.PUBLISHED;
      const evApprovedOrPub =
        ev.status === CalendarEventStatus.APPROVED ||
        ev.status === CalendarEventStatus.PUBLISHED;
      if (!calApprovedOrPub || !evApprovedOrPub) {
        throw new BadRequestException('Only Approved or Published Academic Calendar events may be used for Examination Planning');
      }
      const outsideWindow = dto.examStart < ev.startDate || dto.examEnd > ev.endDate;
      if (outsideWindow && !hasValidOverride) {
        throw new BadRequestException(
          `Examination dates (${dto.examStart} to ${dto.examEnd}) fall outside the approved calendar period (${ev.startDate} to ${ev.endDate}). Revise the calendar or record an authorized Calendar Window Exception Override.`
        );
      }
    } else {
      const matchingWindows = await this.listApprovedCalendarWindows({
        academicYearId: dto.academicYearId,
        semesterId: dto.semesterId,
        examType: dto.type,
        scheduleSlot: dto.scheduleSlot,
        courseId: dto.courseId,
        branchId: dto.branchId,
      });
      const exactMatch = matchingWindows.find(
        (ev) => dto.examStart >= ev.startDate && dto.examEnd <= ev.endDate
      );
      if (exactMatch) {
        resolvedCalendarEventId = exactMatch.id;
      } else if (matchingWindows.length > 0 && !hasValidOverride) {
        const rangeHint = matchingWindows.map((w) => `${w.title} (${w.startDate} to ${w.endDate})`).join(', ');
        throw new BadRequestException(
          `Examination dates (${dto.examStart} to ${dto.examEnd}) fall outside the approved calendar window(s): ${rangeHint}. Adjust dates or provide an authorized Calendar Window Exception Override.`
        );
      } else if (matchingWindows.length === 0 && !hasValidOverride) {
        throw new BadRequestException(
          'No approved Academic Calendar window found for the selected Academic Year, Semester, and Examination Type. Approve/Publish the Academic Calendar first or record an authorized Calendar Window Exception Override.'
        );
      }
    }

    const defaultMax = dto.defaultMaxMarks ?? 100;
    const defaultPass = dto.defaultPassingMarks ?? 40;
    const subjectItems =
      dto.subjects && dto.subjects.length > 0
        ? dto.subjects.map((s) => ({
            subjectId: s.subjectId,
            maximumMarks: s.maximumMarks ?? defaultMax,
            passingMarks: s.passingMarks ?? defaultPass,
          }))
        : (dto.subjectIds ?? []).map((subjectId) => ({
            subjectId,
            maximumMarks: defaultMax,
            passingMarks: defaultPass,
          }));

    // Validate subjects belong to selected academic structure (branch & semester for Regular)
    if (subjectItems.length > 0) {
      const dbSubs = await this.prisma.subject.findMany({
        where: { id: { in: subjectItems.map((s) => s.subjectId) } },
      });
      if (dbSubs.length !== subjectItems.length) {
        throw new BadRequestException('One or more selected subjects do not exist');
      }
      if (dto.type === ExamType.REGULAR) {
        const mismatch = dbSubs.find((s) => s.semesterId !== dto.semesterId || s.branchId !== dto.branchId);
        if (mismatch) {
          throw new BadRequestException(
            `Subject ${mismatch.code} (${mismatch.name}) does not belong to the selected branch/semester academic structure`
          );
        }
      }
    }

    const [defaultMinPct, defaultExamFeePaise, defaultCondonationFeePaise] = await Promise.all([
      getMinAttendancePct(this.prisma),
      getExamFeePaise(this.prisma),
      getCondonationFeePaise(this.prisma),
    ]);

    const overrideUsed = Boolean(hasValidOverride && dto.outsideCalendarOverride);
    const created = await this.prisma.$transaction(async (tx) => {
      const exam = await tx.examination.create({
        data: {
          academicCalendarEventId: resolvedCalendarEventId,
          examinationCode: dto.examinationCode?.trim() || null,
          name: dto.name.trim(),
          type: dto.type,
          scheduleSlot: dto.scheduleSlot?.trim() || null,
          category: dto.category?.trim() || null,
          academicYearId: dto.academicYearId,
          semesterId: dto.semesterId,
          courseId: dto.courseId,
          branchId: dto.branchId,
          regStart: dto.regStart,
          regEnd: dto.regEnd,
          examStart: dto.examStart,
          examEnd: dto.examEnd,
          timetablePublishDate: dto.timetablePublishDate || null,
          hallTicketReleaseDate: dto.hallTicketReleaseDate || null,
          instructions: dto.instructions?.trim() || null,
          defaultMaxMarks: defaultMax,
          defaultPassingMarks: defaultPass,
          shifts: ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'],
          minAttendancePct: dto.type === ExamType.SUPPLEMENTARY ? 0 : dto.minAttendancePct ?? defaultMinPct,
          condonationAllowed: dto.condonationAllowed ?? dto.type === ExamType.REGULAR,
          examFeePaise: dto.examFeePaise ?? defaultExamFeePaise,
          condonationFeePaise: dto.condonationFeePaise ?? defaultCondonationFeePaise,
          outsideCalendarOverride: overrideUsed,
          overrideJustification: overrideUsed ? dto.overrideJustification?.trim() || null : null,
          overrideAuthorizedBy: overrideUsed ? user.name : null,
          overrideAuthorizedAt: overrideUsed ? new Date() : null,
          status: dto.status ?? (resolvedCalendarEventId ? ExamStatus.DRAFT : ExamStatus.REGISTRATION_OPEN),
          createdBy: user.name,
          subjects: { create: subjectItems },
        },
        include: {
          subjects: { include: { subject: true } },
          semester: true,
          branch: true,
          course: true,
          academicYear: true,
          calendarEvent: true,
        },
      });
      await tx.examinationAuditLog.create({
        data: {
          examinationId: exam.id,
          action: overrideUsed ? 'CALENDAR_WINDOW_EXCEPTION_OVERRIDE' : 'CREATE_EXAMINATION',
          newValues: {
            name: exam.name,
            examinationCode: exam.examinationCode,
            type: exam.type,
            scheduleSlot: exam.scheduleSlot,
            examStart: exam.examStart,
            examEnd: exam.examEnd,
            subjectCount: subjectItems.length,
            academicCalendarEventId: exam.academicCalendarEventId,
            outsideCalendarOverride: overrideUsed,
            overrideJustification: exam.overrideJustification,
            overrideAuthorizedBy: exam.overrideAuthorizedBy,
            overrideAuthorizedAt: exam.overrideAuthorizedAt,
          } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
      return exam;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_EXAMINATION',
      module: 'Examinations',
      entityId: created.id,
      details: `${created.type}: ${created.name} (${subjectItems.length} subject(s))`,
    });

    // Notify Admin & Controller of new examination creation; notify Students/Faculty only when registration opens
    await this.notifier.createAndDispatch({
      title: `Examination Planned: ${created.name}`,
      message: `${created.type} exam scheduled ${created.examStart} to ${created.examEnd} (${created.branch.code} · ${created.semester.label}). Status: ${created.status}.`,
      type: NotificationType.EXAM,
      targetRoles:
        created.status === ExamStatus.REGISTRATION_OPEN
          ? [UserRole.STUDENT, UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN]
          : [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
      targetExamId: created.id,
      targetCourseId: created.courseId,
      targetBranchId: created.branchId,
      targetSemesterId: created.semesterId,
      createdBy: user.name,
    });

    return created;
  }

  async updateExamination(
    user: AuthUser,
    examId: string,
    dto: {
      name?: string;
      examinationCode?: string;
      category?: string;
      instructions?: string;
      regStart?: string;
      regEnd?: string;
      examStart?: string;
      examEnd?: string;
      timetablePublishDate?: string;
      hallTicketReleaseDate?: string;
      defaultMaxMarks?: number;
      defaultPassingMarks?: number;
      status?: ExamStatus;
      outsideCalendarOverride?: boolean;
      overrideJustification?: string;
      clearRevisionFlag?: boolean;
    }
  ) {
    const existing = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { calendarEvent: true },
    });
    if (!existing) throw new NotFoundException('Examination not found');

    if (dto.status !== undefined && dto.status !== existing.status) {
      const allowed = ALLOWED_EXAM_TRANSITIONS[existing.status] ?? [existing.status];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Invalid examination lifecycle transition: ${existing.status} -> ${dto.status}`
        );
      }
    }

    // P4-02/P4-03 cross-module guard: an examination cannot be marked COMPLETED
    // while an open malpractice/UFM case is linked to a malpractice/withheld
    // mark that has not been published yet. Mirrors the publishResults guard;
    // already-published marks remain governed by the correction workflows.
    if (dto.status === ExamStatus.COMPLETED && existing.status !== ExamStatus.COMPLETED) {
      const [openCases, flaggedMarks] = await Promise.all([
        this.prisma.malpracticeCase.findMany({
          where: { examId, status: { not: MalpracticeCaseStatus.CLOSED } },
          select: { caseReference: true, studentId: true, subjectId: true },
        }),
        this.prisma.marksRecord.findMany({
          where: { examId, OR: [{ malpracticeFlag: true }, { withheldFlag: true }] },
          select: { studentId: true, subjectId: true, status: true },
        }),
      ]);
      const blocking = openCases.filter((c) => {
        const m = flaggedMarks.find((r) => r.studentId === c.studentId && r.subjectId === c.subjectId);
        return Boolean(m && m.status !== MarksWorkflowStatus.PUBLISHED);
      });
      if (blocking.length > 0) {
        throw new ConflictException(
          `Cannot complete examination: ${blocking.length} unresolved malpractice case(s) linked to malpractice/withheld marks: ${blocking
            .map((c) => c.caseReference)
            .join(', ')}. Record the authorized decision and close the case(s) first.`,
        );
      }
    }

    const nextStart = dto.examStart ?? existing.examStart;
    const nextEnd = dto.examEnd ?? existing.examEnd;
    if (nextEnd < nextStart) {
      throw new BadRequestException(`Examination endDate (${nextEnd}) cannot precede examStart (${nextStart})`);
    }
    if (existing.calendarEvent) {
      const outside = nextStart < existing.calendarEvent.startDate || nextEnd > existing.calendarEvent.endDate;
      const overrideOk = (dto.outsideCalendarOverride ?? existing.outsideCalendarOverride) &&
        Boolean((dto.overrideJustification ?? existing.overrideJustification)?.trim());
      if (outside && !overrideOk) {
        throw new BadRequestException(
          `Dates (${nextStart}..${nextEnd}) exceed approved calendar event window (${existing.calendarEvent.startDate}..${existing.calendarEvent.endDate})`
        );
      }
    }

    const overrideRecording = Boolean(
      dto.outsideCalendarOverride &&
      dto.overrideJustification?.trim() &&
      (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.EXAMINATION)
    );
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.examination.update({
        where: { id: examId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.examinationCode !== undefined ? { examinationCode: dto.examinationCode?.trim() || null } : {}),
          ...(dto.category !== undefined ? { category: dto.category?.trim() || null } : {}),
          ...(dto.instructions !== undefined ? { instructions: dto.instructions?.trim() || null } : {}),
          ...(dto.regStart !== undefined ? { regStart: dto.regStart } : {}),
          ...(dto.regEnd !== undefined ? { regEnd: dto.regEnd } : {}),
          examStart: nextStart,
          examEnd: nextEnd,
          ...(dto.timetablePublishDate !== undefined ? { timetablePublishDate: dto.timetablePublishDate || null } : {}),
          ...(dto.hallTicketReleaseDate !== undefined ? { hallTicketReleaseDate: dto.hallTicketReleaseDate || null } : {}),
          ...(dto.defaultMaxMarks !== undefined ? { defaultMaxMarks: dto.defaultMaxMarks } : {}),
          ...(dto.defaultPassingMarks !== undefined ? { defaultPassingMarks: dto.defaultPassingMarks } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.outsideCalendarOverride !== undefined ? { outsideCalendarOverride: dto.outsideCalendarOverride } : {}),
          ...(dto.overrideJustification !== undefined ? { overrideJustification: dto.overrideJustification?.trim() || null } : {}),
          ...(overrideRecording ? { overrideAuthorizedBy: user.name, overrideAuthorizedAt: new Date() } : {}),
          ...(dto.clearRevisionFlag ? { calendarRevisionFlagged: false, calendarRevisionNote: null } : {}),
        },
        include: { subjects: { include: { subject: true } }, semester: true, branch: true, course: true },
      });
      await tx.examinationAuditLog.create({
        data: {
          examinationId: examId,
          action: 'UPDATE_EXAMINATION',
          oldValues: { examStart: existing.examStart, examEnd: existing.examEnd, status: existing.status } as Prisma.InputJsonValue,
          newValues: { examStart: next.examStart, examEnd: next.examEnd, status: next.status } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
      return next;
    });

    if (dto.status === ExamStatus.REGISTRATION_OPEN && existing.status === ExamStatus.DRAFT) {
      await this.notifier.createAndDispatch({
        title: `${updated.name} — Registration Open`,
        message: `Registration is open (${updated.regStart} to ${updated.regEnd}). Exam dates: ${updated.examStart} to ${updated.examEnd}.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT, UserRole.FACULTY, UserRole.EXAMINATION],
        targetExamId: updated.id,
        targetCourseId: updated.courseId,
        targetBranchId: updated.branchId,
        targetSemesterId: updated.semesterId,
        createdBy: user.name,
      });
    }
    return updated;
  }

  async deleteDraftExam(user: AuthUser, examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { timetableVersions: true, registrations: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    if (exam.status !== ExamStatus.DRAFT) {
      throw new ConflictException('Only Draft examinations can be deleted');
    }
    if (exam.timetableVersions.some((v) => v.status === ExamTimetableVersionStatus.PUBLISHED)) {
      throw new ConflictException('Cannot delete an examination with a published timetable');
    }
    if (exam.registrations.length > 0) {
      throw new ConflictException('Cannot delete an examination that already has student registrations');
    }
    await this.prisma.examination.delete({ where: { id: examId } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_DRAFT_EXAMINATION',
      module: 'Examinations',
      entityId: examId,
      details: `Deleted draft examination "${exam.name}"`,
    });
    return { deleted: true, id: examId };
  }

  async addExamSubjects(
    user: AuthUser,
    examId: string,
    subjects: Array<{ subjectId: string; maximumMarks?: number; passingMarks?: number }>
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (!subjects.length) throw new BadRequestException('Provide at least one subject');

    const dbSubs = await this.prisma.subject.findMany({ where: { id: { in: subjects.map((s) => s.subjectId) } } });
    if (dbSubs.length !== subjects.length) throw new BadRequestException('One or more subjects not found');
    if (exam.type === ExamType.REGULAR) {
      const invalid = dbSubs.find((s) => s.branchId !== exam.branchId || s.semesterId !== exam.semesterId);
      if (invalid) {
        throw new BadRequestException(`Subject ${invalid.code} does not belong to ${exam.branchId} / ${exam.semesterId}`);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      for (const s of subjects) {
        await tx.examinationSubject.upsert({
          where: { examId_subjectId: { examId, subjectId: s.subjectId } },
          update: {
            maximumMarks: s.maximumMarks ?? exam.defaultMaxMarks,
            passingMarks: s.passingMarks ?? exam.defaultPassingMarks,
          },
          create: {
            examId,
            subjectId: s.subjectId,
            maximumMarks: s.maximumMarks ?? exam.defaultMaxMarks,
            passingMarks: s.passingMarks ?? exam.defaultPassingMarks,
          },
        });
      }
      await tx.examinationAuditLog.create({
        data: {
          examinationId: examId,
          action: 'ADD_EXAM_SUBJECTS',
          newValues: { subjectIds: subjects.map((s) => s.subjectId) } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
    });

    return this.getExamDetails(examId);
  }

  async removeExamSubject(user: AuthUser, examId: string, subjectId: string) {
    const publishedSession = await this.prisma.examinationTimetableSession.findFirst({
      where: {
        examinationId: examId,
        subjectId,
        timetableVersion: { status: ExamTimetableVersionStatus.PUBLISHED },
      },
    });
    if (publishedSession) {
      throw new ConflictException('Cannot remove a subject that is part of a published timetable');
    }
    await this.prisma.examinationSubject.deleteMany({ where: { examId, subjectId } });
    await this.prisma.examinationAuditLog.create({
      data: {
        examinationId: examId,
        action: 'REMOVE_EXAM_SUBJECT',
        oldValues: { subjectId } as Prisma.InputJsonValue,
        performedById: user.id,
        performedByName: user.name,
      },
    });
    return this.getExamDetails(examId);
  }

  async submitForTimetablePreparation(user: AuthUser, examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { subjects: true, timetableVersions: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    if (exam.subjects.length === 0) {
      throw new BadRequestException('Select at least one examination subject before preparing the timetable');
    }
    let version = exam.timetableVersions.find(
      (v) => v.status === ExamTimetableVersionStatus.DRAFT || v.status === ExamTimetableVersionStatus.REVISION_REQUIRED
    );
    if (!version) {
      const maxVer = exam.timetableVersions.reduce((m, v) => Math.max(m, v.versionNumber), 0);
      version = await this.prisma.examinationTimetableVersion.create({
        data: {
          examinationId: examId,
          versionNumber: maxVer + 1,
          status: ExamTimetableVersionStatus.DRAFT,
        },
      });
    }
    await this.prisma.examinationAuditLog.create({
      data: {
        examinationId: examId,
        timetableVersionId: version.id,
        action: 'SUBMIT_FOR_TIMETABLE_PREPARATION',
        newValues: { versionNumber: version.versionNumber, subjectCount: exam.subjects.length } as Prisma.InputJsonValue,
        performedById: user.id,
        performedByName: user.name,
      },
    });
    return this.getExamDetails(examId);
  }

  async getExamDetails(examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        calendarEvent: { include: { academicCalendar: true } },
        subjects: { include: { subject: true }, orderBy: { createdAt: 'asc' } },
        timetableVersions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            sessions: { include: { subject: true }, orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }] },
            approvals: { orderBy: { actionAt: 'desc' } },
          },
        },
        auditLogs: { orderBy: { performedAt: 'desc' }, take: 30 },
        _count: { select: { registrations: true } },
      },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    return exam;
  }

  async listTimetableVersions(examId: string) {
    return this.prisma.examinationTimetableVersion.findMany({
      where: { examinationId: examId },
      include: {
        sessions: { include: { subject: true }, orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }] },
        approvals: { orderBy: { actionAt: 'desc' } },
      },
      orderBy: { versionNumber: 'desc' },
    });
  }

  async createTimetableVersion(
    user: AuthUser,
    examId: string,
    dto: { revisionReason?: string; copyFromVersionId?: string }
  ) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { timetableVersions: { orderBy: { versionNumber: 'desc' }, include: { sessions: true } } },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    const published = exam.timetableVersions.find((v) => v.status === ExamTimetableVersionStatus.PUBLISHED);
    if (published && !dto.revisionReason?.trim()) {
      throw new BadRequestException('A mandatory revision reason is required when revising a published timetable');
    }

    const source =
      (dto.copyFromVersionId ? exam.timetableVersions.find((v) => v.id === dto.copyFromVersionId) : undefined) ??
      published ??
      exam.timetableVersions[0];

    const nextVerNo = (exam.timetableVersions[0]?.versionNumber ?? 0) + 1;
    const created = await this.prisma.$transaction(async (tx) => {
      const ver = await tx.examinationTimetableVersion.create({
        data: {
          examinationId: examId,
          versionNumber: nextVerNo,
          status: ExamTimetableVersionStatus.DRAFT,
          revisionReason: dto.revisionReason?.trim() || null,
        },
      });
      if (source && source.sessions.length > 0) {
        const examSubs = await tx.examinationSubject.findMany({ where: { examId } });
        const validExamSubIds = new Set(examSubs.map((es) => es.id));
        const copiedSubjectIds = new Set<string>();
        for (const s of source.sessions) {
          if (!validExamSubIds.has(s.examinationSubjectId)) continue;
          // Defensive: (timetableVersionId, subjectId) is unique — never copy a
          // second session for the same subject into the new version.
          if (copiedSubjectIds.has(s.subjectId)) continue;
          copiedSubjectIds.add(s.subjectId);
          await tx.examinationTimetableSession.create({
            data: {
              timetableVersionId: ver.id,
              examinationId: examId,
              examinationSubjectId: s.examinationSubjectId,
              subjectId: s.subjectId,
              examinationDate: s.examinationDate,
              startTime: s.startTime,
              endTime: s.endTime,
              reportingTime: s.reportingTime,
              durationMinutes: s.durationMinutes,
              sessionName: s.sessionName,
              instructions: s.instructions,
            },
          });
        }
      }
      await tx.examinationAuditLog.create({
        data: {
          examinationId: examId,
          timetableVersionId: ver.id,
          action: published ? 'CREATE_TIMETABLE_REVISION' : 'CREATE_TIMETABLE_DRAFT',
          newValues: { versionNumber: nextVerNo, revisionReason: dto.revisionReason ?? null } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
      return ver;
    });

    return this.getTimetableVersion(created.id);
  }

  async getTimetableVersion(versionId: string) {
    const ver = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: {
        examination: {
          include: {
            academicYear: true,
            course: true,
            branch: true,
            semester: true,
            calendarEvent: true,
            subjects: { include: { subject: true } },
          },
        },
        sessions: { include: { subject: true }, orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }] },
        approvals: { orderBy: { actionAt: 'desc' } },
      },
    });
    if (!ver) throw new NotFoundException('Timetable version not found');
    return ver;
  }

  async saveVersionSessions(
    user: AuthUser,
    versionId: string,
    sessions: Array<{
      subjectId: string;
      examinationDate: string;
      startTime: string;
      endTime: string;
      reportingTime: string;
      durationMinutes: number;
      sessionName: string;
      instructions?: string;
    }>
  ) {
    const version = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: {
        examination: { include: { subjects: true } },
        sessions: true,
      },
    });
    if (!version) throw new NotFoundException('Timetable version not found');
    if (
      version.status !== ExamTimetableVersionStatus.DRAFT &&
      version.status !== ExamTimetableVersionStatus.REJECTED &&
      version.status !== ExamTimetableVersionStatus.REVISION_REQUIRED
    ) {
      throw new ConflictException(
        `Cannot modify timetable sessions while version status is ${version.status}. Create a revision instead.`
      );
    }

    const examSubBySubject = new Map(version.examination.subjects.map((es) => [es.subjectId, es]));
    const toMins = (t: string) => {
      const m = /^(\d{2}):(\d{2})$/.exec(t.trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    };
    for (const s of sessions) {
      if (!examSubBySubject.has(s.subjectId)) {
        throw new BadRequestException(`Subject ${s.subjectId} is not mapped to this examination`);
      }
      const st = toMins(s.startTime);
      const en = toMins(s.endTime);
      if (!Number.isFinite(st) || !Number.isFinite(en) || en <= st) {
        throw new BadRequestException(`Session endTime (${s.endTime}) must be after startTime (${s.startTime})`);
      }
      if (!Number.isFinite(s.durationMinutes) || s.durationMinutes < 15) {
        throw new BadRequestException('Session durationMinutes must be at least 15 minutes');
      }
    }

    // ExaminationTimetableSession is unique on (timetableVersionId, subjectId):
    // exactly one session per subject in a timetable version. Reject duplicate
    // subjects with a clear 400 instead of letting Prisma throw a 500
    // unique-constraint error mid-transaction.
    const seenSubjectIds = new Set<string>();
    const duplicateSubjectIds = new Set<string>();
    for (const s of sessions) {
      if (seenSubjectIds.has(s.subjectId)) duplicateSubjectIds.add(s.subjectId);
      seenSubjectIds.add(s.subjectId);
    }
    if (duplicateSubjectIds.size > 0) {
      throw new BadRequestException(
        `Duplicate timetable session for subject(s): ${Array.from(duplicateSubjectIds).join(', ')}. Only one session per subject is allowed in a timetable version — remove the duplicate row(s).`
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.examinationTimetableSession.deleteMany({ where: { timetableVersionId: versionId } });
      for (const s of sessions) {
        const exSub = examSubBySubject.get(s.subjectId)!;
        await tx.examinationTimetableSession.create({
          data: {
            timetableVersionId: versionId,
            examinationId: version.examinationId,
            examinationSubjectId: exSub.id,
            subjectId: s.subjectId,
            examinationDate: s.examinationDate,
            startTime: s.startTime,
            endTime: s.endTime,
            reportingTime: s.reportingTime,
            durationMinutes: s.durationMinutes,
            sessionName: s.sessionName.trim(),
            instructions: s.instructions?.trim() || null,
          },
        });
      }
      if (version.status === ExamTimetableVersionStatus.REJECTED) {
        await tx.examinationTimetableVersion.update({
          where: { id: versionId },
          data: { status: ExamTimetableVersionStatus.DRAFT },
        });
      }
      await tx.examinationAuditLog.create({
        data: {
          examinationId: version.examinationId,
          timetableVersionId: versionId,
          action: 'UPDATE_TIMETABLE_SESSIONS',
          oldValues: version.sessions.map((x) => ({ subjectId: x.subjectId, date: x.examinationDate, start: x.startTime, end: x.endTime })) as Prisma.InputJsonValue,
          newValues: sessions.map((x) => ({ subjectId: x.subjectId, date: x.examinationDate, start: x.startTime, end: x.endTime })) as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
    });

    return this.getTimetableVersion(versionId);
  }

  async validateTimetableVersion(versionId: string) {
    const version = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: {
        examination: {
          include: {
            calendarEvent: true,
            subjects: { include: { subject: true } },
            registrations: { where: { status: { not: ExamRegistrationStatus.WITHDRAWN } } },
          },
        },
        sessions: { include: { subject: true } },
      },
    });
    if (!version) throw new NotFoundException('Timetable version not found');

    const exam = version.examination;
    const windowStart = exam.calendarEvent?.startDate ?? exam.examStart;
    const windowEnd = exam.calendarEvent?.endDate ?? exam.examEnd;

    const holidayEvents = await this.prisma.academicCalendarEvent.findMany({
      where: {
        eventType: AcademicCalendarEventType.HOLIDAY,
        status: CalendarEventStatus.PUBLISHED,
        academicCalendar: { academicYearId: exam.academicYearId, status: AcademicCalendarStatus.PUBLISHED },
        AND: [
          { OR: [{ branchId: null }, { branchId: exam.branchId }] },
          { OR: [{ semesterId: null }, { semesterId: exam.semesterId }] },
        ],
      },
      select: { startDate: true, endDate: true, title: true },
    });

    // Combine actual subject enrolments + exam registrations so student conflicts across electives & regular subjects are caught
    const students = await this.prisma.student.findMany({
      where: { branchId: exam.branchId, semesterId: exam.semesterId, status: 'ACTIVE' },
      include: { subjectEnrolments: { where: { active: true }, select: { subjectId: true } } },
    });

    const studentMap = new Map<string, Set<string>>();
    for (const st of students) {
      studentMap.set(st.id, new Set(st.subjectEnrolments.map((e) => e.subjectId)));
    }
    for (const r of exam.registrations) {
      const existing = studentMap.get(r.studentId) ?? new Set<string>();
      r.subjectIds.forEach((sid) => existing.add(sid));
      studentMap.set(r.studentId, existing);
    }

    const studentSubjectSets = Array.from(studentMap.entries()).map(([studentId, set]) => ({
      studentId,
      subjectIds: Array.from(set),
    }));

    const result = validateExaminationTimetable({
      sessions: version.sessions.map((s) => ({
        subjectId: s.subjectId,
        subjectCode: s.subject.code,
        examinationDate: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
      })),
      examSubjectIds: exam.subjects.map((es) => es.subjectId),
      windowStart,
      windowEnd,
      allowOutsideWindow: exam.outsideCalendarOverride && Boolean(exam.overrideJustification),
      holidayWindows: holidayEvents,
      studentSubjectSets,
    });

    // Cross-exam student overlap check across other active/published timetables in the same institutional schedule
    const otherSessionApi = (
      this.prisma as unknown as {
        examinationTimetableSession?: {
          findMany?: (args: unknown) => Promise<
            Array<{
              subjectId: string;
              examinationDate: string;
              startTime: string;
              endTime: string;
              subject?: { code?: string };
              timetableVersion?: { examinationId: string; status: ExamTimetableVersionStatus; examination?: { name?: string } };
            }>
          >;
        };
      }
    ).examinationTimetableSession;
    if (typeof otherSessionApi?.findMany === 'function' && version.sessions.length > 0) {
      const otherSessions = await otherSessionApi.findMany({
        where: {
          examinationId: { not: version.examinationId },
          examinationDate: { in: Array.from(new Set(version.sessions.map((s) => s.examinationDate))) },
          timetableVersion: {
            status: {
              in: [
                ExamTimetableVersionStatus.UNDER_REVIEW,
                ExamTimetableVersionStatus.APPROVED,
                ExamTimetableVersionStatus.PUBLISHED,
              ],
            },
          },
        },
        include: { subject: true, timetableVersion: { include: { examination: true } } },
      });
      const candidateIds = new Set(Array.from(studentMap.keys()));
      for (const cur of version.sessions) {
        for (const oth of otherSessions) {
          if (cur.examinationDate !== oth.examinationDate) continue;
          if (!examTimesOverlap(cur.startTime, cur.endTime, oth.startTime, oth.endTime)) continue;
          const overlappingStudents = studentSubjectSets.filter(
            (st) => candidateIds.has(st.studentId) && st.subjectIds.includes(cur.subjectId) && st.subjectIds.includes(oth.subjectId)
          ).length;
          if (overlappingStudents > 0) {
            result.errors.push({
              type: 'STUDENT_OVERLAP_CONFLICT',
              subjectId: cur.subjectId,
              subjectCode: cur.subject.code,
              conflictSubjectId: oth.subjectId,
              conflictSubjectCode: oth.subject?.code ?? oth.subjectId,
              date: cur.examinationDate,
              startTime: cur.startTime,
              endTime: cur.endTime,
              sharedStudents: overlappingStudents,
              reason: `${overlappingStudents} student(s) have cross-exam overlap between ${cur.subject.code} and ${oth.subject?.code ?? oth.subjectId} (${oth.timetableVersion?.examination?.name ?? 'other exam'}) on ${cur.examinationDate} (${cur.startTime}-${cur.endTime} vs ${oth.startTime}-${oth.endTime})`,
            });
          }
        }
      }
      result.valid = result.errors.length === 0;
    }

    // Room-capacity check per (date, session/time window) when ExamRoom records exist
    const capacityWarnings: Array<{ date: string; shift: string; requiredCandidates: number; usableCapacity: number }> = [];
    if (typeof (this.prisma as { examRoom?: { findMany?: unknown } }).examRoom?.findMany === 'function') {
      const rooms = await this.prisma.examRoom.findMany({ where: { status: 'Available' } });
      if (rooms.length > 0) {
        const totalRoomCapacity = rooms.reduce(
          (acc, r) => acc + Math.max(0, r.capacity - (r.unavailableSeats?.length ?? 0)),
          0
        );
        const bySlot = new Map<string, { date: string; shift: string; subjectIds: string[] }>();
        for (const s of version.sessions) {
          const key = `${s.examinationDate}::${s.startTime}-${s.endTime}`;
          const grp = bySlot.get(key) ?? { date: s.examinationDate, shift: `${s.sessionName} (${s.startTime}-${s.endTime})`, subjectIds: [] };
          grp.subjectIds.push(s.subjectId);
          bySlot.set(key, grp);
        }
        for (const grp of bySlot.values()) {
          const grpSubSet = new Set(grp.subjectIds);
          const candidateCount = studentSubjectSets.filter((st) => st.subjectIds.some((sid) => grpSubSet.has(sid))).length;
          if (candidateCount > totalRoomCapacity) {
            capacityWarnings.push({
              date: grp.date,
              shift: grp.shift,
              requiredCandidates: candidateCount,
              usableCapacity: totalRoomCapacity,
            });
          }
        }
      }
    }

    return {
      ...result,
      versionId,
      sessionCount: version.sessions.length,
      windowStart,
      windowEnd,
      checkedStudents: studentSubjectSets.length,
      capacityWarnings,
    };
  }

  async submitTimetableVersion(user: AuthUser, versionId: string) {
    const version = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: { examination: true, sessions: true },
    });
    if (!version) throw new NotFoundException('Timetable version not found');
    if (
      version.status !== ExamTimetableVersionStatus.DRAFT &&
      version.status !== ExamTimetableVersionStatus.REJECTED &&
      version.status !== ExamTimetableVersionStatus.REVISION_REQUIRED
    ) {
      throw new ConflictException(`Version v${version.versionNumber} is ${version.status} and cannot be submitted`);
    }
    if (version.sessions.length === 0) {
      throw new BadRequestException('Add at least one subject schedule before submitting for approval');
    }

    const validation = await this.validateTimetableVersion(versionId);
    if (!validation.valid) {
      throw new ConflictException({
        message: `Timetable validation failed (${validation.errors.length} error(s)): ${validation.errors[0]?.reason}`,
        validation,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.examinationTimetableVersion.update({
        where: { id: versionId },
        data: {
          status: ExamTimetableVersionStatus.UNDER_REVIEW,
          submittedById: user.id,
          submittedByName: user.name,
          submittedAt: new Date(),
          rejectedReason: null,
        },
      });
      await tx.examinationAuditLog.create({
        data: {
          examinationId: version.examinationId,
          timetableVersionId: versionId,
          action: 'SUBMIT_TIMETABLE_FOR_APPROVAL',
          newValues: { versionNumber: version.versionNumber, sessionCount: version.sessions.length } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
    });

    await this.notifier.createAndDispatch({
      title: `Timetable Approval Required: ${version.examination.name} (v${version.versionNumber})`,
      message: `${user.name} submitted Timetable v${version.versionNumber} (${version.sessions.length} subject sessions) for Admin review & approval.`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.SUPER_ADMIN],
      targetExamId: version.examinationId,
      targetCourseId: version.examination.courseId,
      targetBranchId: version.examination.branchId,
      targetSemesterId: version.examination.semesterId,
      createdBy: user.name,
    });

    return this.getTimetableVersion(versionId);
  }

  async listApprovalQueue() {
    return this.prisma.examinationTimetableVersion.findMany({
      where: {
        status: {
          in: [
            ExamTimetableVersionStatus.UNDER_REVIEW,
            ExamTimetableVersionStatus.APPROVED,
            ExamTimetableVersionStatus.REJECTED,
            ExamTimetableVersionStatus.REVISION_REQUIRED,
          ],
        },
      },
      include: {
        examination: { include: { academicYear: true, course: true, branch: true, semester: true, calendarEvent: true } },
        sessions: { include: { subject: true }, orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }] },
        approvals: { orderBy: { actionAt: 'desc' } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async reviewTimetableVersion(
    user: AuthUser,
    versionId: string,
    dto: { action: 'APPROVED' | 'REJECTED' | 'MODIFICATION_REQUESTED'; comments?: string }
  ) {
    const version = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: { examination: true },
    });
    if (!version) throw new NotFoundException('Timetable version not found');
    if (version.status !== ExamTimetableVersionStatus.UNDER_REVIEW) {
      throw new ConflictException(`Only UNDER_REVIEW timetables can be reviewed (current: ${version.status})`);
    }
    if (version.submittedById && version.submittedById === user.id) {
      throw new ForbiddenException('Separation of duties: submitter cannot approve or reject their own submission');
    }
    if (dto.action !== 'APPROVED' && !dto.comments?.trim()) {
      throw new BadRequestException('Comments/reason are required when rejecting or requesting timetable modifications');
    }

    const nextStatus =
      dto.action === 'APPROVED'
        ? ExamTimetableVersionStatus.APPROVED
        : dto.action === 'REJECTED'
          ? ExamTimetableVersionStatus.REJECTED
          : ExamTimetableVersionStatus.REVISION_REQUIRED;

    await this.prisma.$transaction(async (tx) => {
      await tx.examinationTimetableVersion.update({
        where: { id: versionId },
        data: {
          status: nextStatus,
          ...(dto.action === 'APPROVED'
            ? { approvedById: user.id, approvedByName: user.name, approvedAt: new Date(), rejectedReason: null }
            : { rejectedReason: dto.comments?.trim() }),
        },
      });
      await tx.examinationTimetableApproval.create({
        data: {
          timetableVersionId: versionId,
          approverId: user.id,
          approverName: user.name,
          approverRole: user.role,
          action: dto.action,
          comments: dto.comments?.trim() || null,
        },
      });
      await tx.examinationAuditLog.create({
        data: {
          examinationId: version.examinationId,
          timetableVersionId: versionId,
          action: `TIMETABLE_${dto.action}`,
          newValues: { status: nextStatus, comments: dto.comments?.trim() || null } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
    });

    await this.notifier.createAndDispatch({
      title: `Timetable ${dto.action === 'APPROVED' ? 'Approved' : 'Returned for Changes'}: ${version.examination.name} (v${version.versionNumber})`,
      message:
        dto.action === 'APPROVED'
          ? `Approved by ${user.name}. Ready for publication.`
          : `${user.name} marked v${version.versionNumber} as ${nextStatus}: ${dto.comments?.trim()}`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.EXAMINATION],
      targetExamId: version.examinationId,
      createdBy: user.name,
    });

    return this.getTimetableVersion(versionId);
  }

  async publishTimetableVersion(user: AuthUser, versionId: string) {
    const version = await this.prisma.examinationTimetableVersion.findUnique({
      where: { id: versionId },
      include: {
        examination: { include: { branch: true, semester: true } },
        sessions: { include: { subject: true } },
      },
    });
    if (!version) throw new NotFoundException('Timetable version not found');
    if (version.status !== ExamTimetableVersionStatus.APPROVED) {
      throw new ConflictException(`Timetable v${version.versionNumber} must be APPROVED before publishing`);
    }

    const validation = await this.validateTimetableVersion(versionId);
    if (!validation.valid) {
      throw new ConflictException({
        message: `Cannot publish invalid timetable: ${validation.errors[0]?.reason}`,
        validation,
      });
    }

    const priorPublished = await this.prisma.examinationTimetableVersion.findFirst({
      where: { examinationId: version.examinationId, status: ExamTimetableVersionStatus.PUBLISHED },
    });
    const isRevision = Boolean(priorPublished) || version.versionNumber > 1;

    await this.prisma.$transaction(async (tx) => {
      // Preserve old published versions cleanly as ARCHIVED (never overwrite historical session rows!)
      await tx.examinationTimetableVersion.updateMany({
        where: {
          examinationId: version.examinationId,
          status: ExamTimetableVersionStatus.PUBLISHED,
          id: { not: versionId },
        },
        data: { status: ExamTimetableVersionStatus.ARCHIVED },
      });

      await tx.examinationTimetableVersion.update({
        where: { id: versionId },
        data: {
          status: ExamTimetableVersionStatus.PUBLISHED,
          publishedById: user.id,
          publishedByName: user.name,
          publishedAt: new Date(),
        },
      });

      // Keep legacy ExamTimetableSlot synced without triggering FK violations if seating/attendance already reference a slot
      if (typeof (tx.examTimetableSlot as { findMany?: unknown }).findMany === 'function') {
        const existingSlots = await tx.examTimetableSlot.findMany({
          where: { examId: version.examinationId },
        });
        const existingBySubject = new Map(existingSlots.map((slot) => [slot.subjectId, slot]));
        const nextSubjectIds = new Set(version.sessions.map((s) => s.subjectId));
        for (const s of version.sessions) {
          const shiftLabel = `${s.sessionName} (${s.startTime} - ${s.endTime})`;
          const prevSlot = existingBySubject.get(s.subjectId);
          if (prevSlot) {
            await tx.examTimetableSlot.update({
              where: { id: prevSlot.id },
              data: { versionId, date: s.examinationDate, shift: shiftLabel, approved: true, published: true },
            });
          } else {
            await tx.examTimetableSlot.create({
              data: {
                examId: version.examinationId,
                versionId,
                subjectId: s.subjectId,
                date: s.examinationDate,
                shift: shiftLabel,
                approved: true,
                published: true,
              },
            });
          }
        }
        const obsoleteIds = existingSlots.filter((slot) => !nextSubjectIds.has(slot.subjectId)).map((slot) => slot.id);
        if (obsoleteIds.length > 0) {
          await tx.examTimetableSlot.deleteMany({
            where: {
              id: { in: obsoleteIds },
              seatingAllocations: { none: {} },
              examDayAttendance: { none: {} },
            },
          });
        }
      } else {
        await tx.examTimetableSlot.deleteMany({ where: { examId: version.examinationId } });
        for (const s of version.sessions) {
          await tx.examTimetableSlot.create({
            data: {
              examId: version.examinationId,
              subjectId: s.subjectId,
              date: s.examinationDate,
              shift: `${s.sessionName} (${s.startTime} - ${s.endTime})`,
              approved: true,
              published: true,
            },
          });
        }
      }

      await tx.examination.update({
        where: { id: version.examinationId },
        data: {
          calendarRevisionFlagged: false,
          calendarRevisionNote: null,
          ...(version.examination.status === ExamStatus.DRAFT
            ? { status: ExamStatus.REGISTRATION_OPEN }
            : {}),
        },
      });

      await tx.examinationAuditLog.create({
        data: {
          examinationId: version.examinationId,
          timetableVersionId: versionId,
          action: isRevision ? 'PUBLISH_REVISED_TIMETABLE' : 'PUBLISH_TIMETABLE',
          newValues: {
            versionNumber: version.versionNumber,
            revisionReason: version.revisionReason,
            sessions: version.sessions.map((x) => ({
              code: x.subject.code,
              date: x.examinationDate,
              time: `${x.startTime}-${x.endTime}`,
            })),
          } as Prisma.InputJsonValue,
          performedById: user.id,
          performedByName: user.name,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: isRevision ? 'PUBLISH_REVISED_EXAM_TIMETABLE' : 'PUBLISH_EXAM_TIMETABLE',
      module: 'Examinations',
      entityId: version.examinationId,
      details: `Published Timetable v${version.versionNumber} (${version.sessions.length} session(s)) for ${version.examination.name}`,
    });

    await this.notifier.createAndDispatch({
      title: isRevision
        ? `Revised Exam Timetable Published: ${version.examination.name} (v${version.versionNumber})`
        : `Official Exam Timetable Published: ${version.examination.name}`,
      message: isRevision
        ? `Timetable updated (${version.revisionReason ?? 'schedule revision'}). Check your Examination Schedule for updated dates & times.`
        : `Official schedule for ${version.examination.branch.code} ${version.examination.semester.label} (${version.sessions.length} subject(s)) is now published.`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.STUDENT, UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
      targetExamId: version.examinationId,
      targetCourseId: version.examination.courseId,
      targetBranchId: version.examination.branchId,
      targetSemesterId: version.examination.semesterId,
      createdBy: user.name,
    });

    return this.getTimetableVersion(versionId);
  }

  async adminExaminationOversight() {
    const [calendars, examinations, approvals] = await Promise.all([
      this.prisma.academicCalendar.findMany({
        include: {
          academicYear: true,
          course: true,
          branch: true,
          semester: true,
          events: true,
          applicabilities: { include: { course: true } },
          history: { orderBy: { createdAt: 'desc' }, take: 50 },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.examination.findMany({
        include: {
          academicYear: true,
          course: true,
          branch: true,
          semester: true,
          calendarEvent: true,
          subjects: { include: { subject: true } },
          timetableVersions: {
            orderBy: { versionNumber: 'desc' },
            include: {
              sessions: { include: { subject: true }, orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }] },
              approvals: { orderBy: { actionAt: 'desc' } },
            },
          },
          _count: { select: { registrations: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.listApprovalQueue(),
    ]);
    return { calendars, examinations, approvals };
  }

  async getFacultyPublishedSchedule(user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocations = await this.prisma.facultyAllocation.findMany({
      where: { facultyId: user.facultyId, status: 'Active' },
      select: { subjectId: true, branchId: true, semesterId: true, className: true },
    });
    const assignedSubjectIds = new Set(allocations.map((a) => a.subjectId));
    if (assignedSubjectIds.size === 0) return [];

    const exams = await this.prisma.examination.findMany({
      where: {
        timetableVersions: { some: { status: ExamTimetableVersionStatus.PUBLISHED } },
        subjects: { some: { subjectId: { in: Array.from(assignedSubjectIds) } } },
      },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        timetableVersions: {
          where: { status: { in: [ExamTimetableVersionStatus.PUBLISHED, ExamTimetableVersionStatus.ARCHIVED] } },
          orderBy: { versionNumber: 'desc' },
          include: {
            sessions: {
              where: { subjectId: { in: Array.from(assignedSubjectIds) } },
              include: { subject: true },
              orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }],
            },
          },
        },
      },
      orderBy: { examStart: 'asc' },
    });

    return exams
      .map((ex) => {
        const activeVersion = ex.timetableVersions.find((v) => v.status === ExamTimetableVersionStatus.PUBLISHED);
        if (!activeVersion || activeVersion.sessions.length === 0) return null;
        const previousVersion = ex.timetableVersions.find((v) => v.status === ExamTimetableVersionStatus.ARCHIVED) ?? null;
        return {
          examinationId: ex.id,
          examinationName: ex.name,
          examinationCode: ex.examinationCode,
          examType: ex.type,
          academicYear: ex.academicYear.label,
          courseName: ex.course.name,
          branchName: ex.branch.name,
          semesterLabel: ex.semester.label,
          instructions: ex.instructions,
          versionNumber: activeVersion.versionNumber,
          isRevised: activeVersion.versionNumber > 1 || Boolean(previousVersion),
          revisionReason: activeVersion.revisionReason,
          publishedAt: activeVersion.publishedAt,
          sessions: activeVersion.sessions.map((s) => ({
            ...s,
            assignedClasses: allocations.filter((a) => a.subjectId === s.subjectId).map((a) => a.className),
          })),
          previousVersion: previousVersion
            ? {
                versionNumber: previousVersion.versionNumber,
                publishedAt: previousVersion.publishedAt,
                sessions: previousVersion.sessions,
              }
            : null,
        };
      })
      .filter(Boolean);
  }

  async getStudentPublishedSchedule(user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: {
        subjectEnrolments: { where: { active: true }, select: { subjectId: true } },
      },
    });
    if (!student) throw new NotFoundException('Student profile not linked');

    const enrolledIds = new Set(student.subjectEnrolments.map((e) => e.subjectId));
    const exams = await this.prisma.examination.findMany({
      where: {
        timetableVersions: { some: { status: ExamTimetableVersionStatus.PUBLISHED } },
        OR: [
          { branchId: student.branchId, semesterId: student.semesterId },
          { type: ExamType.SUPPLEMENTARY, registrations: { some: { studentId: student.id } } },
        ],
      },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semester: true,
        registrations: { where: { studentId: student.id } },
        eligibilityRecords: { where: { studentId: student.id } },
        hallTickets: { where: { studentId: student.id } },
        timetableVersions: {
          where: { status: { in: [ExamTimetableVersionStatus.PUBLISHED, ExamTimetableVersionStatus.ARCHIVED] } },
          orderBy: { versionNumber: 'desc' },
          include: {
            sessions: {
              include: { subject: true },
              orderBy: [{ examinationDate: 'asc' }, { startTime: 'asc' }],
            },
          },
        },
        auditLogs: { orderBy: { performedAt: 'desc' }, take: 10 },
      },
      orderBy: { examStart: 'asc' },
    });

    return exams
      .map((ex) => {
        const activeVersion = ex.timetableVersions.find((v) => v.status === ExamTimetableVersionStatus.PUBLISHED);
        if (!activeVersion) return null;
        const reg = ex.registrations[0] ?? null;
        const applicableSubjectIds =
          reg && reg.subjectIds.length > 0
            ? new Set(reg.subjectIds)
            : enrolledIds;
        const mySessions = activeVersion.sessions.filter(
          (s) => applicableSubjectIds.size === 0 || applicableSubjectIds.has(s.subjectId)
        );
        const previousVersion = ex.timetableVersions.find((v) => v.status === ExamTimetableVersionStatus.ARCHIVED) ?? null;
        const hallTicket = ex.hallTickets[0] ?? null;

        return {
          examinationId: ex.id,
          examinationName: ex.name,
          examinationCode: ex.examinationCode,
          examType: ex.type,
          academicYear: ex.academicYear.label,
          courseName: ex.course.name,
          branchName: ex.branch.name,
          semesterLabel: ex.semester.label,
          instructions: ex.instructions,
          examStart: ex.examStart,
          examEnd: ex.examEnd,
          regStart: ex.regStart,
          regEnd: ex.regEnd,
          examFeePaise: ex.examFeePaise,
          versionNumber: activeVersion.versionNumber,
          isRevised: activeVersion.versionNumber > 1 || Boolean(previousVersion),
          revisionReason: activeVersion.revisionReason,
          publishedAt: activeVersion.publishedAt,
          registrationStatus: reg?.status ?? 'NOT_REGISTERED',
          applicationNo: reg?.applicationNo ?? null,
          feePaid: reg?.feePaid ?? false,
          eligibilitySummary:
            ex.eligibilityRecords.length === 0
              ? 'NOT_EVALUATED'
              : ex.eligibilityRecords.every((el) => el.status === 'ELIGIBLE' || el.status === 'APPROVED_OVERRIDE')
                ? 'ELIGIBLE'
                : 'ACTION_REQUIRED',
          hallTicketStatus: hallTicket?.status ?? 'NOT_GENERATED',
          sessions: mySessions,
          previousVersion: previousVersion
            ? {
                versionNumber: previousVersion.versionNumber,
                publishedAt: previousVersion.publishedAt,
                sessions: previousVersion.sessions.filter(
                  (s) => applicableSubjectIds.size === 0 || applicableSubjectIds.has(s.subjectId)
                ),
              }
            : null,
          auditHistory: ex.auditLogs,
        };
      })
      .filter(Boolean);
  }
}
