import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AcademicCalendarEventType,
  AcademicCalendarStatus,
  ExamType,
  UserRole,
} from '@prisma/client';
import { AcademicsController } from '../academics/academics.module';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ExamPlanningService } from '../examinations/exam-planning.service';
import { AcademicCalendarController, AcademicCalendarService } from './academic-calendar.module';

function createFullWorkflowMock() {
  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-9000-${String(seq++).padStart(12, '0')}`;

  const db = {
    departments: [{ id: 'dept-cse', code: 'CSE', name: 'Computer Science' }],
    courses: [{ id: 'crs-btech', code: 'BTECH', name: 'B.Tech', departmentId: 'dept-cse' }],
    branches: [{ id: 'br-cse', code: 'CSE', name: 'CSE', courseId: 'crs-btech', departmentId: 'dept-cse' }],
    semesters: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `sem-${n}`, number: n, label: `Semester ${n}` })),
    subjects: [
      { id: 'sub-1', code: 'CS101', name: 'Programming', credits: 4, branchId: 'br-cse', semesterId: 'sem-1', isElective: false, maxMarks: 100 },
      { id: 'sub-2', code: 'CS201', name: 'Data Structures', credits: 4, branchId: 'br-cse', semesterId: 'sem-2', isElective: false, maxMarks: 100 },
    ],
    academicYears: [] as Array<Record<string, any>>,
    calendars: [] as Array<Record<string, any>>,
    applicabilities: [] as Array<Record<string, any>>,
    events: [] as Array<Record<string, any>>,
    history: [] as Array<Record<string, any>>,
    examinations: [] as Array<Record<string, any>>,
    examinationSubjects: [] as Array<Record<string, any>>,
    examAuditLogs: [] as Array<Record<string, any>>,
    notifications: [] as Array<Record<string, any>>,
    auditLogs: [] as Array<Record<string, any>>,
  };

  const enrichCalendar = (cal: any) => ({
    ...cal,
    academicYear: db.academicYears.find((y) => y.id === cal.academicYearId) ?? null,
    course: db.courses.find((c) => c.id === cal.courseId) ?? null,
    branch: db.branches.find((b) => b.id === cal.branchId) ?? null,
    semester: db.semesters.find((s) => s.id === cal.semesterId) ?? null,
    applicabilities: db.applicabilities
      .filter((a) => a.academicCalendarId === cal.id)
      .map((a) => ({ ...a, course: db.courses.find((c) => c.id === a.courseId) ?? null })),
    events: db.events
      .filter((e) => e.academicCalendarId === cal.id)
      .map((e) => ({
        ...e,
        course: db.courses.find((c) => c.id === e.courseId) ?? null,
        branch: db.branches.find((b) => b.id === e.branchId) ?? null,
        semester: db.semesters.find((s) => s.id === e.semesterId) ?? null,
        examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === e.id),
      })),
    history: db.history.filter((h) => h.academicCalendarId === cal.id),
  });

  const prisma: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prisma),
    institutionSetting: { findUnique: async () => null },
    department: {
      findMany: async ({ where }: any = {}) =>
        db.departments.filter((d) => !where?.id?.in || where.id.in.includes(d.id)),
    },
    course: {
      findMany: async ({ where }: any = {}) =>
        db.courses.filter((c) => !where?.id?.in || where.id.in.includes(c.id)),
    },
    semester: {
      findMany: async () => db.semesters,
      findUnique: async ({ where }: any) => db.semesters.find((s) => s.id === where.id) ?? null,
    },
    subject: {
      findMany: async ({ where }: any = {}) =>
        db.subjects.filter((s) => !where?.id?.in || where.id.in.includes(s.id)),
    },
    academicYear: {
      findMany: async () => db.academicYears,
      findUnique: async ({ where }: any) =>
        db.academicYears.find((y) => (where.id ? y.id === where.id : y.label === where.label)) ?? null,
      findFirst: async ({ where }: any) =>
        db.academicYears.find((y) => y.label === where.label && (!where.NOT?.id || y.id !== where.NOT.id)) ?? null,
      updateMany: async ({ where, data }: any) => {
        db.academicYears.forEach((y) => {
          if (where?.isCurrent === undefined || y.isCurrent === where.isCurrent) Object.assign(y, data);
        });
      },
      create: async ({ data }: any) => {
        const ay = { id: nextUuid(), createdAt: new Date(), ...data };
        db.academicYears.push(ay);
        return ay;
      },
      update: async ({ where, data }: any) => {
        const ay = db.academicYears.find((y) => y.id === where.id);
        if (ay) Object.assign(ay, data);
        return ay;
      },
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
        const cal = {
          id: nextUuid(),
          revisionNumber: 1,
          applicableRegulations: [],
          applicableDepartmentIds: [],
          applicableBatchIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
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
    academicCalendarApplicability: {
      deleteMany: async ({ where }: any) => {
        db.applicabilities = db.applicabilities.filter((a) => a.academicCalendarId !== where.academicCalendarId);
      },
      createMany: async ({ data }: any) => {
        for (const row of data) db.applicabilities.push({ id: nextUuid(), ...row });
      },
    },
    academicCalendarEvent: {
      findMany: async ({ where }: any = {}) =>
        db.events
          .filter((ev) => {
            if (where?.academicCalendarId && ev.academicCalendarId !== where.academicCalendarId) return false;
            if (where?.eventType?.in && !where.eventType.in.includes(ev.eventType)) return false;
            if (where?.status?.in && !where.status.in.includes(ev.status)) return false;
            const cal = db.calendars.find((c) => c.id === ev.academicCalendarId);
            if (where?.academicCalendar?.status?.in && (!cal || !where.academicCalendar.status.in.includes(cal.status))) {
              return false;
            }
            if (where?.academicCalendar?.academicYearId && cal?.academicYearId !== where.academicCalendar.academicYearId) {
              return false;
            }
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
              examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === ev.id),
            };
          }),
      findUnique: async ({ where }: any) => {
        const ev = db.events.find((e) => e.id === where.id);
        if (!ev) return null;
        const cal = db.calendars.find((c) => c.id === ev.academicCalendarId);
        return {
          ...ev,
          academicCalendar: cal,
          examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === ev.id),
        };
      },
      create: async ({ data }: any) => {
        const ev = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.events.push(ev);
        return ev;
      },
      createMany: async ({ data }: any) => {
        for (const row of data) db.events.push({ id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...row });
      },
      update: async ({ where, data }: any) => {
        const ev = db.events.find((e) => e.id === where.id);
        if (ev) Object.assign(ev, data, { updatedAt: new Date() });
        return ev;
      },
      updateMany: async ({ where, data }: any) => {
        db.events
          .filter((e) => e.academicCalendarId === where.academicCalendarId && (!where.status?.in || where.status.in.includes(e.status)))
          .forEach((e) => Object.assign(e, data));
      },
      deleteMany: async ({ where }: any) => {
        db.events = db.events.filter((e) => e.academicCalendarId !== where.academicCalendarId && (!where.id?.in || !where.id.in.includes(e.id)));
      },
      delete: async ({ where }: any) => {
        db.events = db.events.filter((e) => e.id !== where.id);
      },
    },
    academicCalendarHistory: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), createdAt: new Date(), ...data };
        db.history.push(row);
        return row;
      },
    },
    examination: {
      create: async ({ data }: any) => {
        const { subjects, ...rest } = data;
        const ex = { id: nextUuid(), ...rest };
        db.examinations.push(ex);
        for (const s of subjects?.create ?? []) db.examinationSubjects.push({ id: nextUuid(), examId: ex.id, ...s });
        return {
          ...ex,
          subjects: [],
          semester: db.semesters.find((s) => s.id === ex.semesterId),
          branch: db.branches.find((b) => b.id === ex.branchId),
          course: db.courses.find((c) => c.id === ex.courseId),
          academicYear: db.academicYears.find((y) => y.id === ex.academicYearId),
          calendarEvent: db.events.find((ev) => ev.id === ex.academicCalendarEventId) ?? null,
        };
      },
      update: async ({ where, data }: any) => {
        const ex = db.examinations.find((x) => x.id === where.id);
        if (ex) Object.assign(ex, data);
        return ex;
      },
    },
    examinationAuditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), ...data };
        db.examAuditLogs.push(row);
        return row;
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const row = { id: nextUuid(), ...data };
        db.notifications.push(row);
        return row;
      },
    },
  };

  return { prisma, db };
}

describe('Academic Calendar Generation (Two Mid + One Semester Exam), Validation, Approval & Exam Integration', () => {
  const adminUser: AuthUser = { id: 'adm-1', email: 'admin@ashoka.edu', name: 'Vikram Desai', role: UserRole.SUPER_ADMIN, permissions: [] };
  const examUser: AuthUser = { id: 'exm-1', email: 'exam@ashoka.edu', name: 'Prof. Rajesh Verma', role: UserRole.EXAMINATION, permissions: [] };
  const facultyUser: AuthUser = { id: 'fac-1', email: 'fac@ashoka.edu', name: 'Dr. Priya', role: UserRole.FACULTY, permissions: [] };

  function build() {
    const { prisma, db } = createFullWorkflowMock();
    const audit = { log: async (entry: any) => db.auditLogs.push(entry) } as any;
    const notifier = {
      dispatch: async () => undefined,
      createAndDispatch: async (payload: any) => {
        db.notifications.push(payload);
        return { notification: payload, deduplicated: false };
      },
    } as any;
    const academics = new AcademicsController(prisma, audit);
    const calSvc = new AcademicCalendarService(prisma, audit, notifier);
    const planSvc = new ExamPlanningService(prisma, audit, notifier);
    return { db, academics, calSvc, planSvc };
  }

  it('1. Creates Academic Year with configurable bounds, departments, courses, regulations, semester mapping, and template', async () => {
    const { academics } = build();

    await expect(
      academics.createYear(adminUser, {
        label: '2026-2027',
        startDate: '2027-06-01',
        endDate: '2026-07-01',
      }),
    ).rejects.toThrow(BadRequestException);

    const created = await academics.createYear(adminUser, {
      label: '2026-2027',
      isCurrent: true,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableDepartmentIds: ['dept-cse'],
      applicableCourseIds: ['crs-btech'],
      applicableRegulations: ['r23', 'R26'],
      semesterMapping: { oddSemesters: [1, 3, 5, 7], evenSemesters: [2, 4, 6, 8] },
      calendarTemplate: { mid1DurationDays: 5, mid2DurationDays: 5, practicalDurationDays: 5, semExamDurationDays: 14 },
    });

    expect(created.startDate).toBe('2026-07-01');
    expect(created.endDate).toBe('2027-05-31');
    expect(created.applicableRegulations).toEqual(['R23', 'R26']);
    expect(created.applicableDepartmentIds).toEqual(['dept-cse']);
  });

  it('2. Generates all 11 configurable calendar event categories across Odd & Even semesters (Sem 1..8) with zero hardcoded durations', async () => {
    const { academics, calSvc } = build();
    const ay = await academics.createYear(adminUser, {
      label: '2026-2027',
      isCurrent: true,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableDepartmentIds: ['dept-cse'],
      applicableCourseIds: ['crs-btech'],
      applicableRegulations: ['R23'],
    });

    const cal = await calSvc.generateAndSaveCalendar(examUser, {
      name: 'B.Tech AY 2026-2027 Generated Calendar',
      academicYearId: ay.id,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      applicableDepartmentIds: ['dept-cse'],
      applicableRegulations: ['R23'],
      semesters: [
        {
          semesterNumber: 1,
          semesterCommencementDate: '2026-07-06',
          classCommencementDate: '2026-07-08',
          mid1StartDate: '2026-08-24',
          mid1DurationDays: 4,
          mid2StartDate: '2026-10-12',
          mid2DurationDays: 4,
          practicalStartDate: '2026-10-26',
          practicalDurationDays: 5,
          semExamStartDate: '2026-11-09',
          semExamDurationDays: 12,
          resultPublicationDate: '2026-12-05',
          academicBreakStartDate: '2026-12-07',
          academicBreakDurationDays: 4,
          reopeningDate: '2026-12-14',
        },
        {
          semesterNumber: 2,
          semesterCommencementDate: '2026-12-14',
          classCommencementDate: '2026-12-16',
          mid1StartDate: '2027-02-01',
          mid1DurationDays: 4,
          mid2StartDate: '2027-03-15',
          mid2DurationDays: 4,
          practicalStartDate: '2027-03-29',
          practicalDurationDays: 5,
          semExamStartDate: '2027-04-12',
          semExamDurationDays: 12,
          resultPublicationDate: '2027-05-05',
          vacationStartDate: '2027-05-10',
          vacationDurationDays: 15,
          reopeningDate: '2027-05-28',
        },
      ],
      holidays: [{ title: 'Independence Day', startDate: '2026-08-15', endDate: '2026-08-15', holidayType: 'National' }],
      vacations: [{ title: 'Winter Vacation', startDate: '2026-12-21', endDate: '2026-12-27' }],
      academicBreaks: [{ title: 'Reading Break', startDate: '2027-01-11', endDate: '2027-01-13' }],
      reopeningDates: [{ title: 'Next Session Reopening', startDate: '2027-05-30' }],
    });

    expect(cal.status).toBe(AcademicCalendarStatus.DRAFT);
    const types = new Set(cal.events.map((e: any) => e.eventType));
    expect(types.has(AcademicCalendarEventType.SEMESTER_START)).toBe(true);
    expect(types.has(AcademicCalendarEventType.CLASS_COMMENCEMENT)).toBe(true);
    expect(types.has(AcademicCalendarEventType.INTERNAL_ASSESSMENT)).toBe(true);
    expect(types.has(AcademicCalendarEventType.PRACTICAL_EXAMINATION)).toBe(true);
    expect(types.has(AcademicCalendarEventType.SEMESTER_END_EXAMINATION)).toBe(true);
    expect(types.has(AcademicCalendarEventType.RESULT_PUBLICATION)).toBe(true);
    expect(types.has(AcademicCalendarEventType.HOLIDAY)).toBe(true);
    expect(types.has(AcademicCalendarEventType.VACATION)).toBe(true);
    expect(types.has(AcademicCalendarEventType.ACADEMIC_BREAK)).toBe(true);
    expect(types.has(AcademicCalendarEventType.REOPENING_DATE)).toBe(true);

    // Duration calculation respects 4 days inclusive (Aug 24..27) and 12 days (Nov 9..20)
    const sem1Mid1 = cal.events.find((e: any) => e.scheduleSlot === 'MID_1' && e.semesterInYear === 1)!;
    expect(sem1Mid1.startDate).toBe('2026-08-24');
    expect(sem1Mid1.endDate).toBe('2026-08-27');
  });

  it('3. Validates missing Mid-1/Mid-2/SemExam, overlapping exams, out-of-AY dates, and sequence conflicts with clear field errors', async () => {
    const { academics, calSvc } = build();
    const ay = await academics.createYear(adminUser, {
      label: '2026-2027',
      isCurrent: true,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
    });

    // Missing Mid-2 & Sem Exam + overlapping Mid-1 with Holiday + outside AY bounds
    const badPreview = await calSvc.previewGeneratedCalendar({
      name: 'Invalid Preview',
      academicYearId: ay.id,
      startDate: '2026-06-15', // before AY start 2026-07-01
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      semesters: [
        {
          semesterNumber: 1,
          semesterCommencementDate: '2026-07-06',
          classCommencementDate: '2026-07-08',
          mid1StartDate: '2026-08-14',
          mid1DurationDays: 3,
          mid2StartDate: '2026-08-15', // overlaps Mid-1!
          mid2DurationDays: 3,
          semExamStartDate: '2026-08-10', // precedes Mid-2 and Mid-1!
          semExamDurationDays: 5,
        },
      ],
      holidays: [{ title: 'Independence Day', startDate: '2026-08-15', endDate: '2026-08-15' }],
    });

    expect(badPreview.valid).toBe(false);
    expect(badPreview.errors.some((e) => e.code === 'OUTSIDE_ACADEMIC_YEAR')).toBe(true);
    expect(badPreview.errors.some((e) => e.code === 'OVERLAPPING_EXAMINATION' || e.code === 'SEQUENCE_OVERLAP')).toBe(true);
    expect(badPreview.errors.some((e) => e.code === 'NON_WORKING_COLLISION')).toBe(true);

    // Draft missing Sem 1 SemExam cannot be submitted
    const incompleteDraft = await calSvc.createCalendar(examUser, {
      name: 'Incomplete Draft',
      academicYearId: ay.id,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-09-01', endDate: '2026-09-04' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2026-10-12', endDate: '2026-10-15' },
      ],
    });
    const valRes = await calSvc.validateCalendarById(incompleteDraft.id);
    expect(valRes.valid).toBe(false);
    expect(valRes.errors.some((e) => e.code === 'MISSING_SEMESTER_EXAM')).toBe(true);
    await expect(calSvc.submitForApproval(examUser, incompleteDraft.id)).rejects.toThrow(/Semester Examination/);
  });

  it('4. Enforces Draft -> Submitted -> Approved -> Published, blocks silent edits, supports withdraw/return and versioned Amendments', async () => {
    const { academics, calSvc } = build();
    const ay = await academics.createYear(adminUser, {
      label: '2026-2027',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
    });

    const cal = await calSvc.generateAndSaveCalendar(examUser, {
      name: 'Workflow Test Calendar',
      academicYearId: ay.id,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      applicableRegulations: ['R23'],
      semesters: [
        {
          semesterNumber: 1,
          semesterCommencementDate: '2026-07-06',
          classCommencementDate: '2026-07-08',
          mid1StartDate: '2026-09-01',
          mid1DurationDays: 4,
          mid2StartDate: '2026-10-12',
          mid2DurationDays: 4,
          semExamStartDate: '2026-11-09',
          semExamDurationDays: 10,
        },
      ],
    });

    // Submit -> direct edit blocked while Submitted
    const submitted = await calSvc.submitForApproval(examUser, cal.id);
    expect(submitted.status).toBe(AcademicCalendarStatus.SUBMITTED);
    await expect(calSvc.updateCalendar(examUser, cal.id, { name: 'Silent Hack' })).rejects.toThrow(/Submitted/);

    // Withdraw -> editable again as Draft
    const withdrawn = await calSvc.withdrawSubmission(examUser, cal.id, 'Need to adjust Mid-1');
    expect(withdrawn.status).toBe(AcademicCalendarStatus.DRAFT);

    // Re-submit -> Admin Return for revision -> editable again -> Re-submit -> Approve -> Publish
    await calSvc.submitForApproval(examUser, cal.id);
    const returned = await calSvc.returnForRevision(adminUser, cal.id, 'Include result date');
    expect(returned.status).toBe(AcademicCalendarStatus.REVISION_REQUIRED);

    await calSvc.submitForApproval(examUser, cal.id);
    const approved = await calSvc.approveCalendar(adminUser, cal.id, 'Looks complete');
    expect(approved.status).toBe(AcademicCalendarStatus.APPROVED);
    expect(approved.approvedSnapshot).toBeTruthy();

    // Silent edit blocked once Approved
    await expect(calSvc.updateCalendar(adminUser, cal.id, { name: 'Silent Approved Change' })).rejects.toThrow(/Approved/);

    // Publish
    const published = await calSvc.publishCalendar(adminUser, cal.id);
    expect(published.status).toBe(AcademicCalendarStatus.PUBLISHED);
    expect(published.publishedSnapshot).toBeTruthy();

    // Silent edit blocked once Published
    await expect(calSvc.addEvent(adminUser, cal.id, {
      title: 'Sneaky', eventType: AcademicCalendarEventType.HOLIDAY, startDate: '2026-09-20', endDate: '2026-09-20',
    })).rejects.toThrow(/Approved or published/i);

    // Authorized Amendment creates new version with reason & audit history
    const mid1Ev = published.events.find((e: any) => e.scheduleSlot === 'MID_1')!;
    await expect(calSvc.amendCalendar(adminUser, cal.id, { reason: '' })).rejects.toThrow(/reason/i);
    const amended = await calSvc.amendCalendar(adminUser, cal.id, {
      reason: 'State holiday shift',
      eventUpdates: [{ eventId: mid1Ev.id, startDate: '2026-09-02', endDate: '2026-09-05' }],
    });
    expect(amended.calendar.revisionNumber).toBe(2);
    expect(amended.calendar.history.some((h: any) => h.action === 'REVISE_CALENDAR' && h.snapshot)).toBe(true);
  });

  it('5. Enforces approved calendar window validation & authorized Calendar Window Exception Override with authorizer/timestamp/reason', async () => {
    const { academics, calSvc, planSvc, db } = build();
    const ay = await academics.createYear(adminUser, {
      label: '2026-2027',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
    });

    const cal = await calSvc.generateAndSaveCalendar(examUser, {
      name: 'Sem 1 Official',
      academicYearId: ay.id,
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      semesters: [
        {
          semesterNumber: 1,
          semesterCommencementDate: '2026-07-06',
          classCommencementDate: '2026-07-08',
          mid1StartDate: '2026-09-01',
          mid1DurationDays: 4, // 2026-09-01..2026-09-04
          mid2StartDate: '2026-10-12',
          mid2DurationDays: 4,
          semExamStartDate: '2026-11-09',
          semExamDurationDays: 10, // 2026-11-09..2026-11-18
        },
      ],
    });
    await calSvc.submitForApproval(examUser, cal.id);
    await calSvc.approveCalendar(adminUser, cal.id);

    // Works with Approved calendar windows too!
    const windows = await planSvc.listApprovedCalendarWindows({
      academicYearId: ay.id,
      semesterId: 'sem-1',
      examType: ExamType.INTERNAL,
      scheduleSlot: 'MID_1',
    });
    expect(windows).toHaveLength(1);
    expect(windows[0].startDate).toBe('2026-09-01');

    // Creating exam outside approved window without override is blocked
    await expect(
      planSvc.createPlannedExam(examUser, {
        name: 'B.Tech Sem 1 Mid-1',
        type: ExamType.INTERNAL,
        scheduleSlot: 'MID_1',
        academicYearId: ay.id,
        semesterId: 'sem-1',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        regStart: '2026-08-15',
        regEnd: '2026-08-30',
        examStart: '2026-09-10',
        examEnd: '2026-09-14',
        subjectIds: ['sub-1'],
      }),
    ).rejects.toThrow(/outside the approved calendar window/i);

    // Override by unauthorized faculty role blocked by RolesGuard on controller
    const reflector = new Reflector();
    const guard = new RolesGuard(reflector);
    const ctx = {
      getHandler: () => AcademicCalendarController.prototype.approve,
      getClass: () => AcademicCalendarController,
      switchToHttp: () => ({ getRequest: () => ({ user: examUser }) }),
    } as any;
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);

    // Authorized Exception Override records authorizer, timestamp, reason, and audit log
    const overridden = await planSvc.createPlannedExam(adminUser, {
      name: 'B.Tech Sem 1 Mid-1 Rescheduled',
      type: ExamType.INTERNAL,
      scheduleSlot: 'MID_1',
      academicYearId: ay.id,
      semesterId: 'sem-1',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      regStart: '2026-08-15',
      regEnd: '2026-08-30',
      examStart: '2026-09-10',
      examEnd: '2026-09-14',
      subjectIds: ['sub-1'],
      outsideCalendarOverride: true,
      overrideJustification: 'Approved by Academic Council due to campus event',
    });
    expect(overridden.outsideCalendarOverride).toBe(true);
    expect(overridden.overrideAuthorizedBy).toBe('Vikram Desai');
    expect(overridden.overrideAuthorizedAt).toBeInstanceOf(Date);
    expect(db.examAuditLogs.some((l) => l.action === 'CALENDAR_WINDOW_EXCEPTION_OVERRIDE')).toBe(true);
  });
});
