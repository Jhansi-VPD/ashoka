import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AcademicCalendarEventType,
  AcademicCalendarStatus,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { AcademicCalendarService } from './academic-calendar.module';

function createAcademicCalendarPrismaMock() {
  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-7000-${String(seq++).padStart(12, '0')}`;

  const db = {
    academicYears: [{ id: 'ay-26', label: '2026-2027', isCurrent: true }],
    courses: [
      { id: 'crs-btech', code: 'BTECH', name: 'B.Tech' },
      { id: 'crs-mtech', code: 'MTECH', name: 'M.Tech' },
    ],
    branches: [
      { id: 'br-cse', code: 'CSE', name: 'Computer Science', courseId: 'crs-btech', departmentId: 'dept-cse' },
      { id: 'br-vlsi', code: 'VLSI', name: 'VLSI Design', courseId: 'crs-mtech', departmentId: 'dept-ece' },
    ],
    semesters: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `sem-${n}`, number: n, label: `Semester ${n}` })),
    students: [
      { id: 'stu-btech', rollNumber: '26BT001', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-1' },
      { id: 'stu-mtech', rollNumber: '26MT001', courseId: 'crs-mtech', branchId: 'br-vlsi', semesterId: 'sem-1' },
    ],
    facultyAllocations: [
      { facultyId: 'fac-btech', branchId: 'br-cse', semesterId: 'sem-1', status: 'Active' },
    ],
    settings: [{ key: 'institutionName', value: 'Ashoka Institute of Technology & Management' }],
    calendars: [] as Array<Record<string, any>>,
    applicabilities: [] as Array<Record<string, any>>,
    events: [] as Array<Record<string, any>>,
    history: [] as Array<Record<string, any>>,
    examinations: [] as Array<Record<string, any>>,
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
    institutionSetting: {
      findUnique: async ({ where }: any) => db.settings.find((s) => s.key === where.key) ?? null,
    },
    semester: {
      findMany: async () => db.semesters,
      findUnique: async ({ where }: any) => db.semesters.find((s) => s.id === where.id) ?? null,
    },
    academicYear: {
      findUnique: async ({ where }: any) => db.academicYears.find((y) => y.id === where.id) ?? null,
    },
    branch: {
      findMany: async ({ where }: any = {}) =>
        db.branches.filter((b) => !where?.id?.in || where.id.in.includes(b.id)),
    },
    student: {
      findUnique: async ({ where }: any) => db.students.find((s) => s.id === where.id) ?? null,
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
        const cal = { id: nextUuid(), revisionNumber: 1, applicableRegulations: [], createdAt: new Date(), updatedAt: new Date(), ...data };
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
        for (const r of data) {
          db.applicabilities.push({ id: nextUuid(), createdAt: new Date(), ...r });
        }
      },
      findMany: async ({ where }: any) =>
        db.applicabilities.filter((a) => !where?.academicCalendarId || a.academicCalendarId === where.academicCalendarId),
    },
    academicCalendarEvent: {
      findMany: async ({ where }: any = {}) =>
        db.events
          .filter((e) => !where?.academicCalendarId || e.academicCalendarId === where.academicCalendarId)
          .map((e) => ({
            ...e,
            examinations: db.examinations.filter((ex) => ex.academicCalendarEventId === e.id),
          })),
      create: async ({ data }: any) => {
        const ev = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.events.push(ev);
        return ev;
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
  };

  return { prisma, db };
}

describe('AcademicCalendarService foundational examination portal workflow', () => {
  const adminUser: AuthUser = { id: 'usr-admin', email: 'admin@ashoka.edu', name: 'Vikram Desai', role: UserRole.SUPER_ADMIN, permissions: [] };
  const examUser: AuthUser = { id: 'usr-exam', email: 'exam@ashoka.edu', name: 'Prof. Rajesh Verma', role: UserRole.EXAMINATION, permissions: [] };
  const accountsUser: AuthUser = { id: 'usr-acc', email: 'accounts@ashoka.edu', name: 'Meera Kulkarni', role: UserRole.ACCOUNTS, permissions: [] };
  const btechStudent: AuthUser = { id: 'usr-st-bt', email: 'st1@ashoka.edu', name: 'Aarav', role: UserRole.STUDENT, permissions: [], studentId: 'stu-btech' };
  const mtechStudent: AuthUser = { id: 'usr-st-mt', email: 'st2@ashoka.edu', name: 'Riya', role: UserRole.STUDENT, permissions: [], studentId: 'stu-mtech' };
  const btechFaculty: AuthUser = { id: 'usr-fac-bt', email: 'fac@ashoka.edu', name: 'Dr. Priya', role: UserRole.FACULTY, permissions: [], facultyId: 'fac-btech' };

  function setup(shouldThrowNotif = false) {
    const { prisma, db } = createAcademicCalendarPrismaMock();
    const auditLogs: any[] = [];
    const audit = { log: async (entry: any) => auditLogs.push(entry) } as any;
    const dispatched: any[] = [];
    const notifier = {
      createAndDispatch: async (payload: any) => {
        if (shouldThrowNotif) throw new Error('Simulated notification gateway failure');
        dispatched.push(payload);
        return { notification: { id: 'notif-1', ...payload }, deduplicated: false };
      },
    } as any;
    const svc = new AcademicCalendarService(prisma, audit, notifier);
    return { svc, db, auditLogs, dispatched };
  }

  it('saves structured draft silently, allows edit without duplicates, publishes idempotently to all dashboards, and supports printable grouping', async () => {
    const { svc, db, dispatched } = setup();

    // 1. Create Draft with 1st & 2nd Year Semester 1 + Semester 2 schedules, Holiday, and Exam Window
    const draft = await svc.createCalendar(adminUser, {
      name: 'Official Academic Calendar 2026-2027',
      academicYearId: 'ay-26',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      applicableRegulations: ['R23', 'R26'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-09-01', endDate: '2026-09-05' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2026-10-20', endDate: '2026-10-24' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 1 Examination', startDate: '2026-11-16', endDate: '2026-11-28' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2027-02-01', endDate: '2027-02-05' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2027-03-15', endDate: '2027-03-19' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 2 Examination', startDate: '2027-04-20', endDate: '2027-05-05' },
      ],
      holidays: [
        { title: 'Republic Day', startDate: '2027-01-26', endDate: '2027-01-26', holidayType: 'National', description: 'National Holiday' },
      ],
      examWindows: [
        { title: 'Semester 1 End-Sem Window', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, courseId: 'crs-btech', yearNumber: 1, semesterId: 'sem-1', startDate: '2026-11-16', endDate: '2026-12-05' },
      ],
    });

    expect(draft.status).toBe(AcademicCalendarStatus.DRAFT);
    expect(dispatched).toHaveLength(0);

    // Draft & Submitted calendars hidden from non-Admin/Exam dashboards; enforce Submit -> Approve -> Publish
    expect(await svc.getPublishedCalendars(btechStudent, {})).toHaveLength(0);
    await expect(svc.getCalendarForUser(draft.id, btechStudent)).rejects.toThrow(ForbiddenException);
    await expect(svc.getCalendarForUser(draft.id, accountsUser)).rejects.toThrow(ForbiddenException);
    await expect(svc.publishCalendar(adminUser, draft.id)).rejects.toThrow(/Approved/i);

    // Reopen & edit draft: preserves Semester 1 & Semester 2 contexts distinctly (8 total events + 1 added Year 4 Project window)
    const edited = await svc.saveStructuredDraft(adminUser, draft.id, {
      name: 'Official Academic Calendar 2026-2027 Revised Draft',
      academicYearId: 'ay-26',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      applicableRegulations: ['R23', 'R26'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-09-02', endDate: '2026-09-06' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2026-10-20', endDate: '2026-10-24' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 1 Examination', startDate: '2026-11-16', endDate: '2026-11-28' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2027-02-01', endDate: '2027-02-05' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2027-03-15', endDate: '2027-03-19' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 2, regulationName: 'R23', scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 2 Examination', startDate: '2027-04-20', endDate: '2027-05-05' },
      ],
      holidays: [
        { title: 'Republic Day', startDate: '2027-01-26', endDate: '2027-01-26', holidayType: 'National' },
      ],
      examWindows: [
        { title: 'Semester 1 End-Sem Window', eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION, courseId: 'crs-btech', yearNumber: 1, semesterId: 'sem-1', startDate: '2026-11-16', endDate: '2026-12-05' },
        { title: 'Major Project Evaluation', eventType: AcademicCalendarEventType.PROJECT_EVALUATION, courseId: 'crs-btech', yearNumber: 4, semesterId: 'sem-8', startDate: '2027-05-10', endDate: '2027-05-20' },
      ],
    });
    expect(edited.events.filter((e: any) => e.scheduleSlot === 'MID_1')).toHaveLength(2);
    expect(dispatched).toHaveLength(0);

    // 2. Submit -> Approve -> Publish Calendar -> notifications go to Student, Faculty, Admin, Exam Controller, Accounts
    await svc.submitForApproval(examUser, draft.id);
    await svc.approveCalendar(adminUser, draft.id, 'Verified all dates');
    const published = await svc.publishCalendar(adminUser, draft.id);
    expect(published.status).toBe(AcademicCalendarStatus.PUBLISHED);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].targetCalendarId).toBe(draft.id);
    expect(dispatched[0].targetRoles).toEqual(
      expect.arrayContaining([
        UserRole.STUDENT,
        UserRole.FACULTY,
        UserRole.SUPER_ADMIN,
        UserRole.EXAMINATION,
        UserRole.ACCOUNTS,
      ]),
    );

    // 3. Duplicate publish retry does NOT emit a second notification
    const retryPub = await svc.publishCalendar(adminUser, draft.id);
    expect((retryPub as any).alreadyPublished).toBe(true);
    expect(dispatched).toHaveLength(1);

    // 4. B.Tech student/faculty, Exam Controller, and Accounts can open & print; M.Tech student is scoped out
    expect(await svc.getPublishedCalendars(btechStudent, {})).toHaveLength(1);
    expect(await svc.getPublishedCalendars(btechFaculty, {})).toHaveLength(1);
    expect(await svc.getPublishedCalendars(examUser, {})).toHaveLength(1);
    expect(await svc.getPublishedCalendars(accountsUser, {})).toHaveLength(1);
    expect(await svc.getPublishedCalendars(mtechStudent, {})).toHaveLength(0);
    await expect(svc.getCalendarForUser(draft.id, mtechStudent)).rejects.toThrow(ForbiddenException);

    // 5. Print model produces grouped Course/Year/Sem1+Sem2 schedules + holidays + examWindows
    const printData = await svc.getPrintCalendar(draft.id, btechStudent);
    expect(printData.institutionName).toContain('Ashoka');
    expect(printData.groupedSchedules).toHaveLength(1);
    expect(printData.groupedSchedules[0].semester1).toHaveLength(3);
    expect(printData.groupedSchedules[0].semester2).toHaveLength(3);
    expect(printData.holidays).toHaveLength(1);
    expect(printData.examWindows).toHaveLength(2);
    expect(db.history.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects out-of-bounds dates, Mid 2 before Mid 1 conflicts, and Holiday overlaps', async () => {
    const { svc } = setup();

    await expect(
      svc.createCalendar(adminUser, {
        name: 'Bad Range',
        academicYearId: 'ay-26',
        startDate: '2026-10-01',
        endDate: '2026-09-01',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.createCalendar(adminUser, {
        name: 'Out of Bounds Holiday',
        academicYearId: 'ay-26',
        startDate: '2026-07-01',
        endDate: '2027-05-31',
        holidays: [{ title: 'Summer Break', startDate: '2027-06-15', holidayType: 'Institutional' }],
      }),
    ).rejects.toThrow(BadRequestException);

    // Mid 2 before Mid 1
    const conflictDraft = await svc.createCalendar(adminUser, {
      name: 'Mid Order Conflict',
      academicYearId: 'ay-26',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-09-10', endDate: '2026-09-15' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2026-09-12', endDate: '2026-09-18' },
      ],
    });
    await expect(svc.submitForApproval(adminUser, conflictDraft.id)).rejects.toThrow(/Mid 2/);

    // Holiday overlap
    const holidayConflictDraft = await svc.createCalendar(adminUser, {
      name: 'Holiday Overlap',
      academicYearId: 'ay-26',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 2, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-08-15', endDate: '2026-08-18' },
      ],
      holidays: [{ title: 'Independence Day', startDate: '2026-08-15', holidayType: 'National' }],
    });
    await expect(svc.submitForApproval(adminUser, holidayConflictDraft.id)).rejects.toThrow(/Holiday/);
  });

  it('commits publication gracefully and logs warning if notification dispatch throws', async () => {
    const { svc, auditLogs } = setup(true);

    const draft = await svc.createCalendar(adminUser, {
      name: 'Resilient Publish',
      academicYearId: 'ay-26',
      startDate: '2026-07-01',
      endDate: '2027-05-31',
      applicableCourseIds: ['crs-btech'],
      yearSchedules: [
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '2026-09-01', endDate: '2026-09-05' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '2026-10-20', endDate: '2026-10-24' },
        { courseId: 'crs-btech', yearNumber: 1, semesterInYear: 1, regulationName: 'R23', scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 1 Examination', startDate: '2026-11-16', endDate: '2026-11-28' },
      ],
      holidays: [{ title: 'Founder Day', startDate: '2026-09-15', holidayType: 'Institutional' }],
    });

    await svc.submitForApproval(examUser, draft.id);
    await svc.approveCalendar(adminUser, draft.id);
    const res = await svc.publishCalendar(adminUser, draft.id);
    expect(res.status).toBe(AcademicCalendarStatus.PUBLISHED);
    expect((res as any).notificationWarning).toContain('Simulated notification gateway failure');
    expect(auditLogs.some((a) => a.action === 'CALENDAR_NOTIFICATION_FAILED')).toBe(true);
  });
});
