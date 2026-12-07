import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ApprovalStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  SessionStatus,
  StudentStatus,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { SETTING_KEYS } from '../common/settings.util';
import { AdminController } from '../admin/admin.module';
import { CurriculumController } from '../curriculum/curriculum.module';
import { FeesController } from '../fees/fees.module';
import { ResultsController } from '../results/results.module';
import { StudentsController } from '../students/students.module';
import { CondonationService, ExaminationsController } from './examinations.module';

function createV2PrismaMock() {
  let seq = 1;
  const nextId = () => `00000000-0000-4000-9000-${String(seq++).padStart(12, '0')}`;

  const db = {
    settings: [] as Array<{ key: string; value: unknown }>,
    subjects: [
      { id: 'sub-el1', code: 'CS511', name: 'Cloud Computing', credits: 3, maxMarks: 100 },
      { id: 'sub-el2', code: 'CS512', name: 'Cyber Security', credits: 3, maxMarks: 100 },
      { id: 'sub-math', code: 'MA301', name: 'Mathematics', credits: 4, maxMarks: 100 },
      { id: 'sub-phy', code: 'PH301', name: 'Physics', credits: 4, maxMarks: 100 },
    ],
    semesters: [{ id: 'sem-5', number: 5, label: 'Semester 5' }],
    branches: [{ id: 'br-cse', code: 'CSE', name: 'Computer Science' }],
    courses: [{ id: 'crs-btech', code: 'BTECH', name: 'B.Tech' }],
    batches: [{ id: 'bat-1', name: 'Batch A' }],
    students: [
      {
        id: 'stu-1',
        rollNumber: '24CSE501',
        name: 'Aarav Rao',
        institutionalEmail: 'aarav@ashoka.edu',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        semesterId: 'sem-5',
        batchId: 'bat-1',
        academicYearId: 'ay-26',
        status: StudentStatus.ACTIVE,
        aadhaarMasked: 'XXXX-XXXX-4821',
      },
    ],
    subjectEnrolments: [
      { id: 'se-1', academicEnrolmentId: 'ae-1', studentId: 'stu-1', subjectId: 'sub-el1', enrollmentType: 'ELECTIVE', active: true },
    ] as Array<Record<string, any>>,
    electiveSelections: [
      { id: 'sel-1', studentId: 'stu-1', subjectId: 'sub-el1', status: 'CONFIRMED' },
    ] as Array<Record<string, any>>,
    electiveChangeRequests: [] as Array<Record<string, any>>,
    electiveChangeHistory: [] as Array<Record<string, any>>,
    attendanceAdjustments: [] as Array<Record<string, any>>,
    attendanceRules: [{ isActive: true, roundingMethod: 'Round Nearest', practicalCountingMode: 'PERIOD_WISE', minimumAttendancePercentage: 75 }],
    attendanceStatusTypes: [{ isActive: true, code: 'PRESENT', countsAsAttended: true, weight: 1 }],
    attendanceRecords: [
      // sub-el1: 4 / 5 = 80%
      { id: 'ar-1', studentId: 'stu-1', status: 'PRESENT', session: { subjectId: 'sub-el1', periodCount: 4, status: SessionStatus.SUBMITTED } },
      { id: 'ar-2', studentId: 'stu-1', status: 'ABSENT', session: { subjectId: 'sub-el1', periodCount: 1, status: SessionStatus.SUBMITTED } },
      // sub-math: 9 / 10 = 90%
      { id: 'ar-3', studentId: 'stu-1', status: 'PRESENT', session: { subjectId: 'sub-math', periodCount: 9, status: SessionStatus.SUBMITTED } },
      { id: 'ar-4', studentId: 'stu-1', status: 'ABSENT', session: { subjectId: 'sub-math', periodCount: 1, status: SessionStatus.SUBMITTED } },
      // sub-phy: 6 / 10 = 60% (< 75%)
      { id: 'ar-5', studentId: 'stu-1', status: 'PRESENT', session: { subjectId: 'sub-phy', periodCount: 6, status: SessionStatus.SUBMITTED } },
      { id: 'ar-6', studentId: 'stu-1', status: 'ABSENT', session: { subjectId: 'sub-phy', periodCount: 4, status: SessionStatus.SUBMITTED } },
    ],
    examinations: [
      {
        id: 'exam-5',
        name: 'Sem 5 Exam',
        type: ExamType.REGULAR,
        academicYearId: 'ay-26',
        semesterId: 'sem-5',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        regStart: '2026-11-20',
        regEnd: '2026-12-05',
        examStart: '2026-12-10',
        examEnd: '2026-12-20',
        minAttendancePct: 75,
        examFeePaise: 0,
        condonationAllowed: true,
        condonationFeePaise: 150000,
        status: ExamStatus.REGISTRATION_OPEN,
      },
    ],
    examRegistrations: [
      {
        id: 'reg-1',
        examId: 'exam-5',
        studentId: 'stu-1',
        applicationNo: 'APP-101',
        subjectIds: ['sub-el1', 'sub-math', 'sub-phy'],
        feePaid: true,
        status: ExamRegistrationStatus.CONFIRMED,
        registeredAt: new Date(),
      },
    ] as Array<Record<string, any>>,
    studentFeeRecords: [] as Array<Record<string, any>>,
    eligibilityRecords: [] as Array<Record<string, any>>,
    timetableSlots: [
      { id: 'sl-math', examId: 'exam-5', subjectId: 'sub-math', date: '2026-12-10', shift: 'Morning', published: true },
      { id: 'sl-phy', examId: 'exam-5', subjectId: 'sub-phy', date: '2026-12-12', shift: 'Morning', published: true },
    ],
    hallTicketBatches: [] as Array<Record<string, any>>,
    hallTickets: [] as Array<Record<string, any>>,
    shiftConfigs: [] as Array<Record<string, any>>,
    studentStatusHistory: [] as Array<Record<string, any>>,
    studentArchives: [] as Array<Record<string, any>>,
    marksMemos: [
      { id: 'memo-1', examId: 'exam-5', studentId: 'stu-1', memoNumber: 'MEMO-1', sgpa: 8.5, totalCredits: 20, earnedCredits: 20, backlogCount: 0, totalMarks: 420, maxMarks: 500, overallPass: true, publishedAt: new Date() },
    ],
    marksRecords: [] as Array<Record<string, any>>,
    certificates: [{ id: 'cert-1', studentId: 'stu-1', certificateNo: 'CERT-1', title: 'Provisional Certificate', type: 'Provisional' }],
    notifications: [] as Array<Record<string, any>>,
  };

  const prisma: any = {
    institutionSetting: {
      findUnique: async ({ where }: any) => db.settings.find((s) => s.key === where.key) ?? null,
    },
    student: {
      findUnique: async ({ where }: any) => {
        const s = db.students.find((x) => x.id === where.id);
        if (!s) return null;
        return {
          ...s,
          course: db.courses[0],
          branch: db.branches[0],
          semester: db.semesters[0],
          batch: db.batches[0],
          academicYear: { id: 'ay-26', label: '2026-2027' },
          archiveRecord: db.studentArchives.find((a) => a.studentId === s.id) ?? null,
          statusHistory: db.studentStatusHistory.filter((h) => h.studentId === s.id),
          enrolments: [],
          examRegistrations: db.examRegistrations.filter((r) => r.studentId === s.id).map((r) => ({ ...r, exam: db.examinations[0] })),
          marksRecords: [],
          marksMemos: db.marksMemos.filter((m) => m.studentId === s.id).map((m) => ({ ...m, exam: db.examinations[0] })),
          certificates: db.certificates.filter((c) => c.studentId === s.id),
          documentSubmissions: [],
          receipts: [],
        };
      },
      update: async ({ where, data }: any) => {
        const idx = db.students.findIndex((x) => x.id === where.id);
        db.students[idx] = { ...db.students[idx], ...data };
        return db.students[idx];
      },
    },
    studentStatusHistory: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data, changedAt: new Date() };
        db.studentStatusHistory.push(r);
        return r;
      },
    },
    studentArchiveRecord: {
      upsert: async ({ where, update, create }: any) => {
        const idx = db.studentArchives.findIndex((a) => a.studentId === where.studentId);
        if (idx >= 0) {
          db.studentArchives[idx] = { ...db.studentArchives[idx], ...update };
          return db.studentArchives[idx];
        }
        const rec = { id: nextId(), ...create, createdAt: new Date() };
        db.studentArchives.push(rec);
        return rec;
      },
    },
    attendanceRule: { findFirst: async () => db.attendanceRules[0] },
    attendanceStatusType: { findMany: async () => db.attendanceStatusTypes },
    attendanceRecord: {
      findMany: async ({ where }: any) =>
        db.attendanceRecords.filter(
          (r) => r.studentId === where.studentId || !where.studentId
        ).filter((r) => !where.session?.subjectId || r.session.subjectId === where.session.subjectId),
    },
    attendanceAdjustment: {
      findMany: async () => db.attendanceAdjustments,
      upsert: async ({ where, create }: any) => {
        const exists = db.attendanceAdjustments.find(
          (a) =>
            a.electiveChangeRequestId === where.electiveChangeRequestId_targetSubjectId.electiveChangeRequestId &&
            a.targetSubjectId === where.electiveChangeRequestId_targetSubjectId.targetSubjectId
        );
        if (exists) return exists;
        const r = { id: nextId(), ...create, approvedAt: new Date() };
        db.attendanceAdjustments.push(r);
        return r;
      },
    },
    studentSubjectEnrolment: {
      findFirst: async ({ where }: any) =>
        db.subjectEnrolments.find((e) => e.studentId === where.studentId && e.subjectId === where.subjectId && e.active === true) ?? null,
      update: async ({ where, data }: any) => {
        const idx = db.subjectEnrolments.findIndex((e) => e.id === where.id);
        db.subjectEnrolments[idx] = { ...db.subjectEnrolments[idx], ...data };
        return db.subjectEnrolments[idx];
      },
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data };
        db.subjectEnrolments.push(r);
        return r;
      },
    },
    studentElectiveSelection: {
      updateMany: async () => ({ count: 1 }),
    },
    electiveGroup: { findUnique: async () => null },
    electiveChangeRequest: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), status: ApprovalStatus.PENDING, submittedAt: new Date(), ...data };
        db.electiveChangeRequests.push(r);
        return r;
      },
      findUnique: async ({ where }: any) => db.electiveChangeRequests.find((r) => r.id === where.id) ?? null,
      findMany: async () =>
        db.electiveChangeRequests.map((r) => ({
          ...r,
          student: { ...db.students[0], course: db.courses[0], branch: db.branches[0], semester: db.semesters[0], batch: db.batches[0] },
          semester: db.semesters[0],
          currentSubject: db.subjects.find((s) => s.id === r.currentSubjectId),
          requestedSubject: db.subjects.find((s) => s.id === r.requestedSubjectId),
          history: db.electiveChangeHistory.filter((h) => h.requestId === r.id),
        })),
      update: async ({ where, data }: any) => {
        const idx = db.electiveChangeRequests.findIndex((r) => r.id === where.id);
        db.electiveChangeRequests[idx] = { ...db.electiveChangeRequests[idx], ...data };
        return { ...db.electiveChangeRequests[idx], history: db.electiveChangeHistory.filter((h) => h.requestId === where.id) };
      },
    },
    electiveChangeRequestHistory: {
      create: async ({ data }: any) => {
        const h = { id: nextId(), createdAt: new Date(), ...data };
        db.electiveChangeHistory.push(h);
        return h;
      },
    },
    examination: {
      findUnique: async ({ where }: any) => db.examinations.find((e) => e.id === where.id) ?? null,
    },
    examRegistration: {
      findFirst: async ({ where }: any) =>
        db.examRegistrations.find((r) => r.studentId === where.studentId)
          ? { ...db.examRegistrations[0], exam: db.examinations[0] }
          : null,
      findMany: async () => db.examRegistrations,
      update: async ({ where, data }: any) => {
        const idx = db.examRegistrations.findIndex((r) => r.id === where.id);
        db.examRegistrations[idx] = { ...db.examRegistrations[idx], ...data };
        return db.examRegistrations[idx];
      },
    },
    studentFeeRecord: { findMany: async () => db.studentFeeRecords },
    eligibilityRecord: {
      findUnique: async ({ where }: any) =>
        db.eligibilityRecords.find(
          (e) =>
            e.examId === where.examId_studentId_subjectId.examId &&
            e.studentId === where.examId_studentId_subjectId.studentId &&
            e.subjectId === where.examId_studentId_subjectId.subjectId
        ) ?? null,
      upsert: async ({ where, update, create }: any) => {
        const k = where.examId_studentId_subjectId;
        const idx = db.eligibilityRecords.findIndex((e) => e.examId === k.examId && e.studentId === k.studentId && e.subjectId === k.subjectId);
        if (idx >= 0) {
          db.eligibilityRecords[idx] = { ...db.eligibilityRecords[idx], ...update };
          return db.eligibilityRecords[idx];
        }
        const rec = { id: nextId(), ...create };
        db.eligibilityRecords.push(rec);
        return rec;
      },
    },
    examinationShiftConfiguration: {
      findMany: async () => db.shiftConfigs,
      create: async ({ data }: any) => {
        const s = { id: nextId(), ...data, createdAt: new Date() };
        db.shiftConfigs.push(s);
        return s;
      },
    },
    hallTicketBatch: {
      create: async ({ data }: any) => {
        const b = { id: nextId(), ...data, createdAt: new Date() };
        db.hallTicketBatches.push(b);
        return b;
      },
      update: async ({ where, data }: any) => {
        const idx = db.hallTicketBatches.findIndex((b) => b.id === where.id);
        db.hallTicketBatches[idx] = { ...db.hallTicketBatches[idx], ...data };
        return db.hallTicketBatches[idx];
      },
    },
    hallTicket: {
      findUnique: async ({ where }: any) =>
        db.hallTickets.find((h) => h.examId === where.examId_studentId.examId && h.studentId === where.examId_studentId.studentId) ?? null,
      create: async ({ data }: any) => {
        const h = { id: nextId(), status: 'Generated', ...data };
        db.hallTickets.push(h);
        return h;
      },
    },
    examTimetableSlot: {
      findMany: async ({ where }: any) =>
        db.timetableSlots
          .filter((s) => !where.subjectId?.in || where.subjectId.in.includes(s.subjectId))
          .map((s) => ({ ...s, subject: db.subjects.find((sub) => sub.id === s.subjectId), seatingAllocations: [] })),
    },
    marksMemo: { findMany: async () => db.marksMemos },
    notification: {
      create: async ({ data }: any) => {
        const n = { id: nextId(), ...data, createdAt: new Date() };
        db.notifications.push(n);
        return n;
      },
    },
    $transaction: async (fn: any) => fn(prisma),
  };
  return { db, prisma };
}

describe('Tech Spec v2.0 Workflows (5-Role Consolidation, Shift Configs, Partial HT Policy, Passed-Out Archive)', () => {
  const adminUser: AuthUser = { id: 'u-adm', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Admin', permissions: ['user.manage'] };
  const controllerUser: AuthUser = { id: 'u-ec', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: ['electives.change.review'] };
  const stuUser: AuthUser = { id: 'u-s1', email: 'aarav@ashoka.edu', role: UserRole.STUDENT, name: 'Aarav Rao', studentId: 'stu-1', permissions: [] };

  function makeHarness() {
    const { db, prisma } = createV2PrismaMock();
    const audit: any = { log: jest.fn(async () => undefined) };
    const storage: any = {
      buildPrivateUri: (...parts: string[]) => parts.join('/'),
      putObject: jest.fn(async () => undefined),
    };
    const notifier: any = { dispatch: jest.fn(async () => ({ delivered: true })) };
    const iaService: any = {};
    const condonation = new CondonationService(prisma, audit);
    const curriculum = new CurriculumController(prisma, audit, iaService, notifier);
    const students = new StudentsController(prisma, audit);
    const exams = new ExaminationsController(prisma, audit, storage, condonation, {} as any, notifier);
    return { db, curriculum, students, exams, storage };
  }

  it('routes elective change requests to EXAMINATION (with SUPER_ADMIN oversight) & registration context, and respects Carry-Forward vs Separate History', async () => {
    const { db, curriculum } = makeHarness();

    const req = await curriculum.submitElectiveChangeRequest(stuUser, {
      currentSubjectId: 'sub-el1',
      requestedSubjectId: 'sub-el2',
      reason: 'Align with cyber security track',
    });
    expect(req.attendancePctSnapshot).toBe(80);
    expect(req.workflowStatus).toBe('SUBMITTED');
    expect(db.electiveChangeHistory).toHaveLength(1);

    const queue = await curriculum.listElectiveChangeRequests();
    expect(queue).toHaveLength(1);
    expect(queue[0].liveAttendance?.percentage).toBe(80);
    expect(queue[0].examRegistrationContext?.registrationStatus).toBe(ExamRegistrationStatus.CONFIRMED);

    // Enable Carry-Forward policy explicitly in InstitutionSetting & verify AttendanceAdjustment is written safely without mutating AttendanceRecord
    db.settings.push({ key: SETTING_KEYS.electiveAttendanceTransitionPolicy, value: 'CARRY_FORWARD' });
    const reviewed = await curriculum.reviewElectiveChangeRequest(controllerUser, req.id, {
      approve: true,
      remarks: 'Approved by Examination Controller',
    });
    expect(reviewed.workflowStatus).toBe('APPROVED');
    expect(db.subjectEnrolments.find((e) => e.subjectId === 'sub-el1')?.active).toBe(false);
    expect(db.subjectEnrolments.find((e) => e.subjectId === 'sub-el2')?.active).toBe(true);
    expect(db.examRegistrations[0].subjectIds).toContain('sub-el2');
    expect(db.attendanceAdjustments).toHaveLength(1);
    expect(db.attendanceAdjustments[0].creditedWeightedSessions).toBe(4);
  });

  it('enforces 5-role operational boundaries and supports configurable Shifts + Partial vs Full Hall Ticket Policy', async () => {
    const { db, exams, storage } = makeHarness();

    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, cls: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => cls,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test', permissions: [] } }) }),
      }) as unknown as ExecutionContext;
    // Electives: EXAMINATION owns review, SUPER_ADMIN retains oversight; STUDENT forbidden
    expect(guard.canActivate(makeCtx(CurriculumController.prototype.reviewElectiveChangeRequest, CurriculumController, UserRole.EXAMINATION))).toBe(true);
    expect(guard.canActivate(makeCtx(CurriculumController.prototype.reviewElectiveChangeRequest, CurriculumController, UserRole.SUPER_ADMIN))).toBe(true);
    expect(() => guard.canActivate(makeCtx(CurriculumController.prototype.reviewElectiveChangeRequest, CurriculumController, UserRole.STUDENT))).toThrow(ForbiddenException);
    // Exam execution vs Admin final approval boundaries
    expect(guard.canActivate(makeCtx(ExaminationsController.prototype.generateHallTickets, ExaminationsController, UserRole.EXAMINATION))).toBe(true);
    expect(() => guard.canActivate(makeCtx(ExaminationsController.prototype.generateHallTickets, ExaminationsController, UserRole.SUPER_ADMIN))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ResultsController.prototype.publishResults, ResultsController, UserRole.EXAMINATION))).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ResultsController.prototype.publishResults, ResultsController, UserRole.SUPER_ADMIN))).toBe(true);
    // Accounts settlement vs Super Admin financial oversight boundaries
    expect(guard.canActivate(makeCtx(FeesController.prototype.resolveReconciliation, FeesController, UserRole.ACCOUNTS))).toBe(true);
    expect(() => guard.canActivate(makeCtx(FeesController.prototype.resolveReconciliation, FeesController, UserRole.SUPER_ADMIN))).toThrow(ForbiddenException);
    // Admin governance restricted to SUPER_ADMIN
    expect(guard.canActivate(makeCtx(AdminController.prototype.listUsers, AdminController, UserRole.SUPER_ADMIN))).toBe(true);
    expect(() => guard.canActivate(makeCtx(AdminController.prototype.listUsers, AdminController, UserRole.FACULTY))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(AdminController.prototype.listUsers, AdminController, UserRole.ACCOUNTS))).toThrow(ForbiddenException);

    // Custom Shift creation
    const shift = await exams.createShift({ shiftCode: 'FN', label: 'Morning 10-1', startTime: '10:00', endTime: '13:00', reportingTime: '09:30' });
    expect(shift.label).toBe('Morning 10-1');

    // Limit registered subjects to Math (90%) + Physics (60%)
    db.examRegistrations[0].subjectIds = ['sub-math', 'sub-phy'];

    // Default BLOCK_ALL policy holds entire Hall Ticket when Physics is below 75%
    const heldRes = await exams.generateHallTickets(controllerUser, 'exam-5', {});
    expect(heldRes.generated).toBe(0);
    expect(heldRes.blocked).toBe(1);

    // Configurable PARTIAL_ELIGIBLE_SUBJECTS policy issues Hall Ticket filtered only to Math (excluding Physics)
    db.settings.push({ key: SETTING_KEYS.hallTicketShortagePolicy, value: 'PARTIAL_ELIGIBLE_SUBJECTS' });
    const partialRes = await exams.generateHallTickets(controllerUser, 'exam-5', {});
    expect(partialRes.generated).toBe(1);
    const pdfBuffer = storage.putObject.mock.calls[0][1] as Buffer;
    expect(pdfBuffer.toString('utf8')).toContain('MA301');
    expect(pdfBuffer.toString('utf8')).not.toContain('PH301');
  });

  it('preserves full read-only history & creates StudentArchiveRecord when student transitions to PASSED_OUT', async () => {
    const { db, students } = makeHarness();
    const updated = await students.updateLifecycleStatus(adminUser, 'stu-1', {
      status: StudentStatus.PASSED_OUT,
      reason: 'Completed B.Tech 2026',
    });
    expect(updated.status).toBe(StudentStatus.PASSED_OUT);
    expect(db.studentArchives).toHaveLength(1);
    expect(db.studentArchives[0].finalCgpa).toBe(8.5);
    expect(db.studentArchives[0].totalCreditsEarned).toBe(20);

    // Passed-out student can still read own historical archive; cross-student access is blocked
    const ownArchive = await students.getHistoricalArchive(stuUser, 'stu-1');
    expect(ownArchive.marksMemos).toHaveLength(1);
    expect(ownArchive.certificates).toHaveLength(1);
    await expect(students.getHistoricalArchive({ ...stuUser, studentId: 'other-stu' }, 'stu-1')).rejects.toThrow(ForbiddenException);
  });
});
