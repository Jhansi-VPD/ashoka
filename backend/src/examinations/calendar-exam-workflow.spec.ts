import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AcademicCalendarEventType,
  AcademicCalendarStatus,
  CalendarEventStatus,
  ExamStatus,
  ExamTimetableVersionStatus,
  ExamType,
  UserRole,
} from '@prisma/client';
import { AcademicCalendarController, AcademicCalendarService } from '../academic-calendar/academic-calendar.module';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ExamPlanningController } from './exam-planning.controller';
import { ExamPlanningService } from './exam-planning.service';

/**
 * In-memory stateful Prisma mock covering all 5 required end-to-end scenarios:
 * 1) Normal workflow (Admin Calendar -> Controller Planning/Exam/Timetable -> Admin Approve -> Publish -> Faculty & Student reflect)
 * 2) Rejection & Resubmission
 * 3) Controlled Revision preserving archived published version
 * 4) Admin Calendar Revision flagging linked Examination
 * 5) RBAC authorization & separation-of-duties checks
 */
function createInMemoryPrisma() {
  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const db = {
    academicYears: [{ id: 'ay-26', label: '2026-2027', isCurrent: true }],
    courses: [{ id: 'crs-btech', code: 'BTECH', name: 'B.Tech', departmentId: 'dept-cse' }],
    branches: [{ id: 'br-cse', code: 'CSE', name: 'Computer Science', courseId: 'crs-btech', departmentId: 'dept-cse' }],
    semesters: [{ id: 'sem-5', number: 5, label: 'Semester 5' }],
    subjects: [
      { id: 'sub-cn', code: 'CS501', name: 'Computer Networks', credits: 4, branchId: 'br-cse', semesterId: 'sem-5', isElective: false, maxMarks: 100 },
      { id: 'sub-db', code: 'CS502', name: 'Database Systems', credits: 4, branchId: 'br-cse', semesterId: 'sem-5', isElective: false, maxMarks: 100 },
    ],
    students: [
      { id: 'stu-s5', rollNumber: '24CSE501', name: 'Siddharth', branchId: 'br-cse', semesterId: 'sem-5', status: 'ACTIVE', courseId: 'crs-btech' },
    ],
    studentSubjectEnrolments: [
      { studentId: 'stu-s5', subjectId: 'sub-cn', active: true },
      { studentId: 'stu-s5', subjectId: 'sub-db', active: true },
    ],
    facultyAllocations: [
      { facultyId: 'fac-1', subjectId: 'sub-cn', branchId: 'br-cse', semesterId: 'sem-5', className: 'CSE-5A', status: 'Active' },
    ],
    calendars: [] as Array<Record<string, any>>,
    calendarEvents: [] as Array<Record<string, any>>,
    calendarHistory: [] as Array<Record<string, any>>,
    examinations: [] as Array<Record<string, any>>,
    examinationSubjects: [] as Array<Record<string, any>>,
    timetableVersions: [] as Array<Record<string, any>>,
    timetableSessions: [] as Array<Record<string, any>>,
    timetableApprovals: [] as Array<Record<string, any>>,
    timetableSlots: [] as Array<Record<string, any>>,
    examAuditLogs: [] as Array<Record<string, any>>,
    auditLogs: [] as Array<Record<string, any>>,
    notifications: [] as Array<Record<string, any>>,
    settings: [] as Array<Record<string, any>>,
  };

  const enrichCalendar = (cal: any) => ({
    ...cal,
    academicYear: db.academicYears.find((y) => y.id === cal.academicYearId) ?? null,
    course: db.courses.find((c) => c.id === cal.courseId) ?? null,
    branch: db.branches.find((b) => b.id === cal.branchId) ?? null,
    semester: db.semesters.find((s) => s.id === cal.semesterId) ?? null,
    events: db.calendarEvents
      .filter((e) => e.academicCalendarId === cal.id)
      .map((e) => ({
        ...e,
        course: db.courses.find((c) => c.id === e.courseId) ?? null,
        branch: db.branches.find((b) => b.id === e.branchId) ?? null,
        semester: db.semesters.find((s) => s.id === e.semesterId) ?? null,
        examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === e.id).map(enrichExam),
      })),
    history: db.calendarHistory.filter((h) => h.academicCalendarId === cal.id),
  });

  const enrichVersion = (v: any) => ({
    ...v,
    sessions: db.timetableSessions
      .filter((s) => s.timetableVersionId === v.id)
      .map((s) => ({ ...s, subject: db.subjects.find((sub) => sub.id === s.subjectId) })),
    approvals: db.timetableApprovals.filter((a) => a.timetableVersionId === v.id),
  });

  const enrichExam = (ex: any) => ({
    ...ex,
    academicYear: db.academicYears.find((y) => y.id === ex.academicYearId),
    course: db.courses.find((c) => c.id === ex.courseId),
    branch: db.branches.find((b) => b.id === ex.branchId),
    semester: db.semesters.find((s) => s.id === ex.semesterId),
    calendarEvent: db.calendarEvents.find((e) => e.id === ex.academicCalendarEventId) ?? null,
    subjects: db.examinationSubjects
      .filter((es) => es.examId === ex.id)
      .map((es) => ({ ...es, subject: db.subjects.find((s) => s.id === es.subjectId) })),
    timetableVersions: db.timetableVersions
      .filter((v) => v.examinationId === ex.id)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map(enrichVersion),
    registrations: [],
    eligibilityRecords: [],
    hallTickets: [],
    auditLogs: db.examAuditLogs.filter((l) => l.examinationId === ex.id),
    _count: { registrations: 0 },
  });

  const prisma: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prisma),
    institutionSetting: { findUnique: async () => null },
    academicYear: {
      findUnique: async ({ where }: any) => db.academicYears.find((y) => y.id === where.id) ?? null,
    },
    semester: {
      findMany: async () => db.semesters,
      findUnique: async ({ where }: any) => db.semesters.find((s) => s.id === where.id) ?? null,
    },
    auditLog: { create: async ({ data }: any) => { const r = { id: nextUuid(), ...data }; db.auditLogs.push(r); return r; } },
    subject: {
      findMany: async ({ where }: any = {}) =>
        db.subjects
          .filter((s) => (!where?.id?.in || where.id.in.includes(s.id)) && (!where?.branchId || s.branchId === where.branchId) && (!where?.semesterId || s.semesterId === where.semesterId))
          .map((s) => ({
            ...s,
            branch: db.branches.find((b) => b.id === s.branchId),
            semester: db.semesters.find((sem) => sem.id === s.semesterId),
            subjectEnrolments: db.studentSubjectEnrolments.filter((e) => e.subjectId === s.id && e.active),
            curriculumSubjects: [],
          })),
    },
    student: {
      findUnique: async ({ where }: any) => {
        const s = db.students.find((x) => x.id === where.id);
        return s ? { ...s, subjectEnrolments: db.studentSubjectEnrolments.filter((e) => e.studentId === s.id && e.active) } : null;
      },
      findMany: async () =>
        db.students.map((s) => ({
          ...s,
          subjectEnrolments: db.studentSubjectEnrolments.filter((e) => e.studentId === s.id && e.active),
        })),
    },
    facultyAllocation: {
      findMany: async ({ where }: any) =>
        db.facultyAllocations.filter((a) => (!where?.facultyId || a.facultyId === where.facultyId) && (!where?.status || a.status === where.status)),
    },
    academicCalendar: {
      findMany: async ({ where }: any = {}) =>
        db.calendars
          .filter((c) => !where?.status?.in || where.status.in.includes(c.status))
          .map(enrichCalendar),
      findUnique: async ({ where }: any) => {
        const cal = db.calendars.find((c) => c.id === where.id);
        return cal ? enrichCalendar(cal) : null;
      },
      create: async ({ data }: any) => {
        const cal = { id: nextUuid(), revisionNumber: 1, createdAt: new Date(), updatedAt: new Date(), ...data };
        db.calendars.push(cal);
        return cal;
      },
      update: async ({ where, data }: any) => {
        const cal = db.calendars.find((c) => c.id === where.id);
        if (!cal) return null;
        if (data.revisionNumber?.increment) {
          cal.revisionNumber += data.revisionNumber.increment;
          delete data.revisionNumber;
        }
        Object.assign(cal, data, { updatedAt: new Date() });
        return cal;
      },
    },
    academicCalendarEvent: {
      findMany: async ({ where }: any = {}) =>
        db.calendarEvents
          .filter((ev) => {
            if (where?.eventType?.in && !where.eventType.in.includes(ev.eventType)) return false;
            if (where?.eventType && typeof where.eventType === 'string' && ev.eventType !== where.eventType) return false;
            if (where?.status?.in && !where.status.in.includes(ev.status)) return false;
            if (where?.status && typeof where.status === 'string' && ev.status !== where.status) return false;
            const cal = db.calendars.find((c) => c.id === ev.academicCalendarId);
            if (where?.academicCalendar?.status?.in && (!cal || !where.academicCalendar.status.in.includes(cal.status))) return false;
            return true;
          })
          .map((ev) => {
            const cal = db.calendars.find((c) => c.id === ev.academicCalendarId);
            return {
              ...ev,
              academicCalendar: { ...cal, academicYear: db.academicYears.find((y) => y.id === cal?.academicYearId) },
              course: db.courses.find((c) => c.id === ev.courseId) ?? null,
              branch: db.branches.find((b) => b.id === ev.branchId) ?? null,
              semester: db.semesters.find((s) => s.id === ev.semesterId) ?? null,
              examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === ev.id).map(enrichExam),
            };
          }),
      findUnique: async ({ where }: any) => {
        const ev = db.calendarEvents.find((e) => e.id === where.id);
        if (!ev) return null;
        const cal = db.calendars.find((c) => c.id === ev.academicCalendarId);
        return {
          ...ev,
          academicCalendar: { ...cal, academicYear: db.academicYears.find((y) => y.id === cal?.academicYearId) },
          course: db.courses.find((c) => c.id === ev.courseId) ?? null,
          branch: db.branches.find((b) => b.id === ev.branchId) ?? null,
          semester: db.semesters.find((s) => s.id === ev.semesterId) ?? null,
          examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === ev.id).map(enrichExam),
        };
      },
      create: async ({ data }: any) => {
        const ev = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.calendarEvents.push(ev);
        return ev;
      },
      update: async ({ where, data }: any) => {
        const ev = db.calendarEvents.find((e) => e.id === where.id);
        if (ev) Object.assign(ev, data, { updatedAt: new Date() });
        return ev;
      },
      updateMany: async ({ where, data }: any) => {
        db.calendarEvents
          .filter((e) => e.academicCalendarId === where.academicCalendarId && (!where.status?.in || where.status.in.includes(e.status)))
          .forEach((e) => Object.assign(e, data));
      },
      delete: async ({ where }: any) => {
        db.calendarEvents = db.calendarEvents.filter((e) => e.id !== where.id);
      },
    },
    academicCalendarHistory: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        db.calendarHistory.push(row);
        return row;
      },
    },
    examination: {
      findMany: async ({ where, include }: any = {}) =>
        db.examinations
          .filter((ex) => {
            if (where?.timetableVersions?.some?.status) {
              const has = db.timetableVersions.some((v) => v.examinationId === ex.id && v.status === where.timetableVersions.some.status);
              if (!has) return false;
            }
            return true;
          })
          .map((ex) => {
            const enriched = enrichExam(ex);
            const tvInclude = include?.timetableVersions;
            if (tvInclude?.where?.status?.in) {
              enriched.timetableVersions = enriched.timetableVersions.filter((v: any) => tvInclude.where.status.in.includes(v.status));
            }
            const sessFilterIds = tvInclude?.include?.sessions?.where?.subjectId?.in;
            if (Array.isArray(sessFilterIds)) {
              enriched.timetableVersions = enriched.timetableVersions.map((v: any) => ({
                ...v,
                sessions: v.sessions.filter((s: any) => sessFilterIds.includes(s.subjectId)),
              }));
            }
            return enriched;
          }),
      findUnique: async ({ where }: any) => {
        const ex = db.examinations.find((e) => e.id === where.id);
        return ex ? enrichExam(ex) : null;
      },
      create: async ({ data }: any) => {
        const { subjects, ...rest } = data;
        const ex = { id: nextUuid(), calendarRevisionFlagged: false, outsideCalendarOverride: false, createdAt: new Date(), updatedAt: new Date(), ...rest };
        db.examinations.push(ex);
        for (const s of subjects?.create ?? []) {
          db.examinationSubjects.push({ id: nextUuid(), examId: ex.id, ...s, createdAt: new Date() });
        }
        return enrichExam(ex);
      },
      update: async ({ where, data }: any) => {
        const ex = db.examinations.find((e) => e.id === where.id);
        if (ex) Object.assign(ex, data, { updatedAt: new Date() });
        return ex ? enrichExam(ex) : null;
      },
      delete: async ({ where }: any) => {
        db.examinations = db.examinations.filter((e) => e.id !== where.id);
      },
    },
    examinationSubject: {
      findMany: async ({ where }: any) => db.examinationSubjects.filter((es) => es.examId === where.examId),
      upsert: async ({ where, update, create }: any) => {
        const found = db.examinationSubjects.find((es) => es.examId === where.examId_subjectId.examId && es.subjectId === where.examId_subjectId.subjectId);
        if (found) {
          Object.assign(found, update);
          return found;
        }
        const row = { id: nextUuid(), ...create, createdAt: new Date() };
        db.examinationSubjects.push(row);
        return row;
      },
      deleteMany: async ({ where }: any) => {
        db.examinationSubjects = db.examinationSubjects.filter((es) => !(es.examId === where.examId && es.subjectId === where.subjectId));
      },
    },
    examinationTimetableVersion: {
      findMany: async ({ where }: any = {}) =>
        db.timetableVersions
          .filter((v) => {
            if (where?.examinationId && v.examinationId !== where.examinationId) return false;
            if (where?.status?.in && !where.status.in.includes(v.status)) return false;
            return true;
          })
          .map((v) => ({ ...enrichVersion(v), examination: enrichExam(db.examinations.find((e) => e.id === v.examinationId)) })),
      findFirst: async ({ where }: any) =>
        db.timetableVersions.find((v) => v.examinationId === where.examinationId && v.status === where.status) ?? null,
      findUnique: async ({ where }: any) => {
        const v = db.timetableVersions.find((x) => x.id === where.id);
        if (!v) return null;
        return { ...enrichVersion(v), examination: enrichExam(db.examinations.find((e) => e.id === v.examinationId)) };
      },
      create: async ({ data }: any) => {
        const v = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.timetableVersions.push(v);
        return v;
      },
      update: async ({ where, data }: any) => {
        const v = db.timetableVersions.find((x) => x.id === where.id);
        if (v) Object.assign(v, data, { updatedAt: new Date() });
        return v;
      },
      updateMany: async ({ where, data }: any) => {
        db.timetableVersions
          .filter((v) => v.examinationId === where.examinationId && v.status === where.status && (!where.id?.not || v.id !== where.id.not))
          .forEach((v) => Object.assign(v, data));
      },
    },
    examinationTimetableSession: {
      findFirst: async ({ where }: any) =>
        db.timetableSessions.find(
          (s) => s.examinationId === where.examinationId && s.subjectId === where.subjectId &&
          db.timetableVersions.find((v) => v.id === s.timetableVersionId)?.status === where.timetableVersion?.status,
        ) ?? null,
      create: async ({ data }: any) => {
        const s = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.timetableSessions.push(s);
        return s;
      },
      deleteMany: async ({ where }: any) => {
        db.timetableSessions = db.timetableSessions.filter((s) => s.timetableVersionId !== where.timetableVersionId);
      },
    },
    examinationTimetableApproval: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), actionAt: new Date(), ...data };
        db.timetableApprovals.push(row);
        return row;
      },
    },
    examTimetableSlot: {
      deleteMany: async ({ where }: any) => {
        db.timetableSlots = db.timetableSlots.filter((s) => s.examId !== where.examId);
      },
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), ...data };
        db.timetableSlots.push(row);
        return row;
      },
    },
    examinationAuditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), performedAt: new Date(), ...data };
        db.examAuditLogs.push(row);
        return row;
      },
    },
  };

  return { prisma, db };
}

describe('Academic Calendar -> Exam Planning -> Timetable Workflow (Scenarios 1-5)', () => {
  const adminA: AuthUser = { id: 'usr-admin-1', email: 'admin@ashoka.edu', name: 'Vikram Desai', role: UserRole.SUPER_ADMIN, permissions: [] };
  const controller: AuthUser = { id: 'usr-exam-1', email: 'exam@ashoka.edu', name: 'Prof. Rajesh Verma', role: UserRole.EXAMINATION, permissions: [] };
  const facultyUser: AuthUser = { id: 'usr-fac-1', email: 'faculty@ashoka.edu', name: 'Dr. Priya Nair', role: UserRole.FACULTY, permissions: [], facultyId: 'fac-1' };
  const studentUser: AuthUser = { id: 'usr-stu-1', email: 'student@ashoka.edu', name: 'Siddharth', role: UserRole.STUDENT, permissions: [], studentId: 'stu-s5' };

  function buildServices() {
    const { prisma, db } = createInMemoryPrisma();
    const audit = { log: async () => ({}) } as any;
    const sentNotifs: Array<any> = [];
    const notifier = {
      createAndDispatch: async (payload: any) => {
        sentNotifs.push(payload);
        db.notifications.push(payload);
        return { notification: payload, deduplicated: false };
      },
    } as any;
    const calendarSvc = new AcademicCalendarService(prisma, audit, notifier);
    const planningSvc = new ExamPlanningService(prisma, audit, notifier);
    return { prisma, db, sentNotifs, calendarSvc, planningSvc };
  }

  it('Scenario 1: Admin publishes calendar -> Controller plans exam & timetable -> Admin approves -> Publish reflects in Faculty & Student', async () => {
    const { db, sentNotifs, calendarSvc, planningSvc } = buildServices();

    const draftCal = await calendarSvc.createCalendar(adminA, {
      name: 'AY 2026-27 Odd',
      academicYearId: 'ay-26',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      semesterId: 'sem-5',
      startDate: '2026-07-01',
      endDate: '2027-01-05',
    });
    expect(draftCal.status).toBe(AcademicCalendarStatus.DRAFT);

    // Unpublished calendar should not appear in Student published events or Planning events
    expect(await calendarSvc.getPublishedEventsForUser(studentUser, {})).toHaveLength(0);

    await calendarSvc.addEvent(adminA, draftCal.id, {
      title: 'Mid 1', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_1', yearNumber: 3, semesterInYear: 1, startDate: '2026-09-01', endDate: '2026-09-05', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.addEvent(adminA, draftCal.id, {
      title: 'Mid 2', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_2', yearNumber: 3, semesterInYear: 1, startDate: '2026-10-15', endDate: '2026-10-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    const calWithEvent = await calendarSvc.addEvent(adminA, draftCal.id, {
      title: 'Semester 5 — Semester-End Examination Period',
      eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
      scheduleSlot: 'SEMESTER_EXAM',
      yearNumber: 3,
      semesterInYear: 1,
      startDate: '2026-12-10',
      endDate: '2026-12-20',
      branchId: 'br-cse',
      semesterId: 'sem-5',
    });
    const examPeriodEvent = calWithEvent.events.find(
      (e: any) => e.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
    )!;

    await calendarSvc.submitForApproval(controller, draftCal.id);
    await calendarSvc.approveCalendar(adminA, draftCal.id);
    const publishedCal = await calendarSvc.publishCalendar(adminA, draftCal.id);
    expect(publishedCal.status).toBe(AcademicCalendarStatus.PUBLISHED);
    expect(publishedCal.events.every((e: any) => e.status === CalendarEventStatus.PUBLISHED)).toBe(true);
    expect(sentNotifs.some((n) => n.title.includes('Academic Calendar Published'))).toBe(true);

    // Exam Controller sees published exam period
    const planningEvents = await planningSvc.listPlanningEvents({});
    const semEndPlanning = planningEvents.find(
      (e: any) => e.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
    );
    expect(semEndPlanning).toBeTruthy();
    expect(semEndPlanning!.planningStatus).toBe('PLANNING_REQUIRED');

    // Exam dates outside window rejected unless justified
    await expect(
      planningSvc.createPlannedExam(controller, {
        academicCalendarEventId: examPeriodEvent.id,
        name: 'B.Tech CSE Sem 5 End-Sem',
        type: ExamType.REGULAR,
        academicYearId: 'ay-26',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        semesterId: 'sem-5',
        regStart: '2026-11-15',
        regEnd: '2026-12-05',
        examStart: '2026-12-08',
        examEnd: '2026-12-22',
        subjectIds: ['sub-cn', 'sub-db'],
      }),
    ).rejects.toThrow(/outside the approved calendar period/);

    const plannedExam = await planningSvc.createPlannedExam(controller, {
      academicCalendarEventId: examPeriodEvent.id,
      examinationCode: 'EX-CSE-5-01',
      name: 'B.Tech CSE Sem 5 End-Sem',
      type: ExamType.REGULAR,
      academicYearId: 'ay-26',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      semesterId: 'sem-5',
      regStart: '2026-11-15',
      regEnd: '2026-12-05',
      examStart: '2026-12-10',
      examEnd: '2026-12-20',
      subjectIds: ['sub-cn', 'sub-db'],
    });
    expect(plannedExam.status).toBe(ExamStatus.DRAFT);

    await planningSvc.submitForTimetablePreparation(controller, plannedExam.id);
    const details = await planningSvc.getExamDetails(plannedExam.id);
    const v1 = details.timetableVersions[0];
    expect(v1.status).toBe(ExamTimetableVersionStatus.DRAFT);

    // Overlapping student exam dates must block submission
    await planningSvc.saveVersionSessions(controller, v1.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
      { subjectId: 'sub-db', examinationDate: '2026-12-10', startTime: '10:00', endTime: '13:00', reportingTime: '09:30', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    await expect(planningSvc.submitTimetableVersion(controller, v1.id)).rejects.toBeInstanceOf(ConflictException);

    // Non-overlapping schedule passes validation and submission
    await planningSvc.saveVersionSessions(controller, v1.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
      { subjectId: 'sub-db', examinationDate: '2026-12-12', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    const submitted = await planningSvc.submitTimetableVersion(controller, v1.id);
    expect(submitted.status).toBe(ExamTimetableVersionStatus.UNDER_REVIEW);

    // Draft/Under Review timetables must NOT appear in Student or Faculty dashboards before publication
    expect(await planningSvc.getStudentPublishedSchedule(studentUser)).toHaveLength(0);
    expect(await planningSvc.getFacultyPublishedSchedule(facultyUser)).toHaveLength(0);

    // Admin approves & publishes
    const approved = await planningSvc.reviewTimetableVersion(adminA, v1.id, { action: 'APPROVED', comments: 'Looks valid' });
    expect(approved.status).toBe(ExamTimetableVersionStatus.APPROVED);
    const publishedVer = await planningSvc.publishTimetableVersion(controller, v1.id);
    expect(publishedVer.status).toBe(ExamTimetableVersionStatus.PUBLISHED);
    expect(db.timetableSlots).toHaveLength(2);

    // Student sees both subjects; Faculty sees ONLY assigned subject sub-cn
    const studentSched = await planningSvc.getStudentPublishedSchedule(studentUser);
    expect(studentSched).toHaveLength(1);
    expect(studentSched[0]!.sessions).toHaveLength(2);

    const facultySched = await planningSvc.getFacultyPublishedSchedule(facultyUser);
    expect(facultySched).toHaveLength(1);
    expect(facultySched[0]!.sessions.map((s: any) => s.subjectId)).toEqual(['sub-cn']);
  });

  it('Scenario 1b: Duplicate subject sessions are rejected with 400 instead of unique-constraint 500', async () => {
    const { calendarSvc, planningSvc } = buildServices();
    const cal = await calendarSvc.createCalendar(adminA, {
      name: 'AY 26', academicYearId: 'ay-26', startDate: '2026-07-01', endDate: '2027-01-05', branchId: 'br-cse', semesterId: 'sem-5', courseId: 'crs-btech',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 1', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_1', yearNumber: 3, semesterInYear: 1, startDate: '2026-09-01', endDate: '2026-09-05', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 2', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_2', yearNumber: 3, semesterInYear: 1, startDate: '2026-10-15', endDate: '2026-10-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Sem 5 End-Sem', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, scheduleSlot: 'SEMESTER_EXAM', yearNumber: 3, semesterInYear: 1, startDate: '2026-12-10', endDate: '2026-12-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.submitForApproval(controller, cal.id);
    await calendarSvc.approveCalendar(adminA, cal.id);
    await calendarSvc.publishCalendar(adminA, cal.id);
    const exam = await planningSvc.createPlannedExam(controller, {
      name: 'Sem 5 End-Sem', type: ExamType.REGULAR, academicYearId: 'ay-26', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', regStart: '2026-11-15', regEnd: '2026-12-05', examStart: '2026-12-10', examEnd: '2026-12-20', subjectIds: ['sub-cn', 'sub-db'],
    });
    const v1 = await planningSvc.createTimetableVersion(controller, exam.id, {});

    await expect(
      planningSvc.saveVersionSessions(controller, v1.id, [
        { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
        { subjectId: 'sub-cn', examinationDate: '2026-12-11', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning (duplicate)' },
      ])
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      planningSvc.saveVersionSessions(controller, v1.id, [
        { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
        { subjectId: 'sub-cn', examinationDate: '2026-12-11', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning (duplicate)' },
      ])
    ).rejects.toThrow(/Duplicate timetable session/);

    // Rejected save must not persist any partial sessions.
    const after = await planningSvc.getTimetableVersion(v1.id);
    expect(after.sessions).toHaveLength(0);
  });

  it('Scenario 2 & 3: Handles timetable rejection/resubmission and controlled revision preserving archived version', async () => {
    const { db, calendarSvc, planningSvc } = buildServices();
    const cal = await calendarSvc.createCalendar(adminA, {
      name: 'AY 26', academicYearId: 'ay-26', startDate: '2026-07-01', endDate: '2027-01-05', branchId: 'br-cse', semesterId: 'sem-5', courseId: 'crs-btech',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 1', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_1', yearNumber: 3, semesterInYear: 1, startDate: '2026-09-01', endDate: '2026-09-05', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 2', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_2', yearNumber: 3, semesterInYear: 1, startDate: '2026-10-15', endDate: '2026-10-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    const evRes = await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Sem 5 End-Sem', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, scheduleSlot: 'SEMESTER_EXAM', yearNumber: 3, semesterInYear: 1, startDate: '2026-12-10', endDate: '2026-12-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    const semEndEv = evRes.events.find((e: any) => e.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION)!;
    await calendarSvc.submitForApproval(controller, cal.id);
    await calendarSvc.approveCalendar(adminA, cal.id);
    await calendarSvc.publishCalendar(adminA, cal.id);
    const exam = await planningSvc.createPlannedExam(controller, {
      academicCalendarEventId: semEndEv.id, name: 'Sem 5 End-Sem', type: ExamType.REGULAR, academicYearId: 'ay-26', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', regStart: '2026-11-15', regEnd: '2026-12-05', examStart: '2026-12-10', examEnd: '2026-12-20', subjectIds: ['sub-cn', 'sub-db'],
    });
    const v1 = await planningSvc.createTimetableVersion(controller, exam.id, {});
    await planningSvc.saveVersionSessions(controller, v1.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    await planningSvc.submitTimetableVersion(controller, v1.id);

    // Scenario 2: Reject with reason -> modify -> resubmit -> approve -> publish
    const rejected = await planningSvc.reviewTimetableVersion(adminA, v1.id, { action: 'REJECTED', comments: 'Include CS502 Database Systems' });
    expect(rejected.status).toBe(ExamTimetableVersionStatus.REJECTED);
    await planningSvc.saveVersionSessions(controller, v1.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
      { subjectId: 'sub-db', examinationDate: '2026-12-15', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    await planningSvc.submitTimetableVersion(controller, v1.id);
    await planningSvc.reviewTimetableVersion(adminA, v1.id, { action: 'APPROVED', comments: 'Complete' });
    await planningSvc.publishTimetableVersion(controller, v1.id);

    // Scenario 3: Revise published timetable v1 -> v2 (reason mandatory)
    await expect(planningSvc.createTimetableVersion(controller, exam.id, {})).rejects.toThrow(/revision reason/i);
    const v2 = await planningSvc.createTimetableVersion(controller, exam.id, { revisionReason: 'Move CS501 from Dec 10 to Dec 17' });
    await planningSvc.saveVersionSessions(controller, v2.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-17', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
      { subjectId: 'sub-db', examinationDate: '2026-12-15', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    await planningSvc.submitTimetableVersion(controller, v2.id);
    await planningSvc.reviewTimetableVersion(adminA, v2.id, { action: 'APPROVED', comments: 'Revision approved' });
    await planningSvc.publishTimetableVersion(controller, v2.id);

    const v1After = db.timetableVersions.find((v) => v.id === v1.id);
    expect(v1After?.status).toBe(ExamTimetableVersionStatus.ARCHIVED);
    const stuSched = await planningSvc.getStudentPublishedSchedule(studentUser);
    expect(stuSched[0]!.isRevised).toBe(true);
    expect(stuSched[0]!.versionNumber).toBe(2);
    expect(stuSched[0]!.previousVersion?.versionNumber).toBe(1);
    expect(stuSched[0]!.sessions.find((s: any) => s.subjectId === 'sub-cn')?.examinationDate).toBe('2026-12-17');
  });

  it('Scenario 4: Admin revising a published exam period flags linked examinations for Controller review', async () => {
    const { calendarSvc, planningSvc } = buildServices();
    const cal = await calendarSvc.createCalendar(adminA, {
      name: 'AY 26', academicYearId: 'ay-26', startDate: '2026-07-01', endDate: '2027-01-05', branchId: 'br-cse', semesterId: 'sem-5', courseId: 'crs-btech',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 1', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_1', yearNumber: 3, semesterInYear: 1, startDate: '2026-09-01', endDate: '2026-09-05', branchId: 'br-cse', semesterId: 'sem-5',
    });
    await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Mid 2', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_2', yearNumber: 3, semesterInYear: 1, startDate: '2026-10-15', endDate: '2026-10-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    const evRes = await calendarSvc.addEvent(adminA, cal.id, {
      title: 'Sem 5 End-Sem', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, scheduleSlot: 'SEMESTER_EXAM', yearNumber: 3, semesterInYear: 1, startDate: '2026-12-10', endDate: '2026-12-20', branchId: 'br-cse', semesterId: 'sem-5',
    });
    const semEndEv = evRes.events.find((e: any) => e.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION)!;
    await calendarSvc.submitForApproval(controller, cal.id);
    await calendarSvc.approveCalendar(adminA, cal.id);
    await calendarSvc.publishCalendar(adminA, cal.id);
    const exam = await planningSvc.createPlannedExam(controller, {
      academicCalendarEventId: semEndEv.id, name: 'Sem 5 End-Sem', type: ExamType.REGULAR, academicYearId: 'ay-26', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', regStart: '2026-11-15', regEnd: '2026-12-05', examStart: '2026-12-10', examEnd: '2026-12-20', subjectIds: ['sub-cn'],
    });

    const revised = await calendarSvc.reviseCalendar(adminA, cal.id, {
      reason: 'University convocation shift',
      eventUpdates: [{ eventId: semEndEv.id, startDate: '2026-12-14', endDate: '2026-12-24' }],
    });
    expect(revised.flaggedExaminationIds).toContain(exam.id);
    const planning = await planningSvc.listPlanningEvents({});
    const flaggedSlot = planning.find((e: any) => e.id === semEndEv.id);
    expect(flaggedSlot?.planningStatus).toBe('REVISION_REQUIRED');
  });

  it('Scenario 5: Enforces RBAC blocking Student & Faculty from calendar/exam/timetable mutations and blocks self-approval', async () => {
    const reflector = new Reflector();
    const guard = new RolesGuard(reflector);
    const checkAccess = (ctrlClass: any, methodName: string, user: AuthUser) => {
      const ctx = {
        getHandler: () => ctrlClass.prototype[methodName],
        getClass: () => ctrlClass,
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
      } as unknown as ExecutionContext;
      return guard.canActivate(ctx);
    };

    expect(() => checkAccess(AcademicCalendarController, 'create', studentUser)).toThrow(ForbiddenException);
    expect(() => checkAccess(AcademicCalendarController, 'publish', facultyUser)).toThrow(ForbiddenException);
    expect(() => checkAccess(ExamPlanningController, 'saveSessions', facultyUser)).toThrow(ForbiddenException);
    expect(() => checkAccess(ExamPlanningController, 'publishVersion', studentUser)).toThrow(ForbiddenException);
    expect(checkAccess(ExamPlanningController, 'facultySchedule', facultyUser)).toBe(true);
    expect(checkAccess(ExamPlanningController, 'studentSchedule', studentUser)).toBe(true);

    // Separation of duties: submitter cannot approve their own submission
    const { calendarSvc, planningSvc } = buildServices();
    const cal = await calendarSvc.createCalendar(adminA, { name: 'AY 26', academicYearId: 'ay-26', startDate: '2026-07-01', endDate: '2027-01-05' });
    await calendarSvc.addEvent(adminA, cal.id, { title: 'Mid 1', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_1', yearNumber: 3, semesterInYear: 1, startDate: '2026-09-01', endDate: '2026-09-05' });
    await calendarSvc.addEvent(adminA, cal.id, { title: 'Mid 2', eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT, scheduleSlot: 'MID_2', yearNumber: 3, semesterInYear: 1, startDate: '2026-10-15', endDate: '2026-10-20' });
    const evRes = await calendarSvc.addEvent(adminA, cal.id, { title: 'Sem 5', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, scheduleSlot: 'SEMESTER_EXAM', yearNumber: 3, semesterInYear: 1, startDate: '2026-12-10', endDate: '2026-12-20' });
    const semEndEv = evRes.events.find((e: any) => e.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION)!;
    await calendarSvc.submitForApproval(controller, cal.id);
    await calendarSvc.approveCalendar(adminA, cal.id);
    await calendarSvc.publishCalendar(adminA, cal.id);
    const exam = await planningSvc.createPlannedExam(controller, {
      academicCalendarEventId: semEndEv.id, name: 'Exam', type: ExamType.REGULAR, academicYearId: 'ay-26', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', regStart: '2026-11-15', regEnd: '2026-12-05', examStart: '2026-12-10', examEnd: '2026-12-20', subjectIds: ['sub-cn'],
    });
    const v1 = await planningSvc.createTimetableVersion(controller, exam.id, {});
    await planningSvc.saveVersionSessions(controller, v1.id, [
      { subjectId: 'sub-cn', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30', reportingTime: '09:00', durationMinutes: 180, sessionName: 'Morning' },
    ]);
    await planningSvc.submitTimetableVersion(adminA, v1.id);
    await expect(
      planningSvc.reviewTimetableVersion(adminA, v1.id, { action: 'APPROVED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
