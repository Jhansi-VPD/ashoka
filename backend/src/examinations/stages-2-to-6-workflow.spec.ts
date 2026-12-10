import { ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ApprovalStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  FeeCategory,
  MarksWorkflowStatus,
  SessionStatus,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { SETTING_KEYS } from '../common/settings.util';
import { RequestsController } from '../requests/requests.module';
import { ResultsController } from '../results/results.module';
import { CondonationService, ExaminationsController } from './examinations.module';

function createStagesPrismaMock() {
  let seq = 1;
  const nextId = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const db = {
    courses: [{ id: 'crs-btech', code: 'BTECH', name: 'B.Tech' }],
    branches: [{ id: 'br-cse', code: 'CSE', name: 'Computer Science' }],
    semesters: [{ id: 'sem-5', number: 5, label: 'Semester 5' }],
    subjects: [
      { id: 'sub-cn', code: 'CS501', name: 'Computer Networks', credits: 4, maxMarks: 100 },
      { id: 'sub-db', code: 'CS502', name: 'Database Systems', credits: 3, maxMarks: 100 },
    ],
    students: [
      { id: 'stu-1', rollNumber: '24CSE501', name: 'Siddharth', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', batchId: 'bat-1', status: 'ACTIVE' },
      { id: 'stu-2', rollNumber: '24CSE502', name: 'Ananya', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', batchId: 'bat-1', status: 'ACTIVE' },
    ],
    enrolments: [
      { studentId: 'stu-1', subjectId: 'sub-cn', active: true },
      { studentId: 'stu-1', subjectId: 'sub-db', active: true },
      { studentId: 'stu-2', subjectId: 'sub-cn', active: true },
      { studentId: 'stu-2', subjectId: 'sub-db', active: true },
    ],
    facultyAllocations: [
      { id: 'alloc-1', facultyId: 'fac-1', subjectId: 'sub-cn', branchId: 'br-cse', semesterId: 'sem-5', className: 'CSE-5A', status: 'Active' },
    ],
    examinations: [
      {
        id: 'exam-1',
        name: 'Sem 5 End-Sem Dec 2026',
        type: ExamType.REGULAR,
        academicYearId: 'ay-26',
        semesterId: 'sem-5',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        regStart: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
        regEnd: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        examStart: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        examEnd: new Date(Date.now() + 24 * 86400000).toISOString().slice(0, 10),
        minAttendancePct: 75,
        examFeePaise: 0,
        condonationAllowed: true,
        condonationFeePaise: 150000,
        defaultMaxMarks: 100,
        status: ExamStatus.REGISTRATION_OPEN,
      },
    ],
    examinationSubjects: [
      { id: 'es-1', examId: 'exam-1', subjectId: 'sub-cn', maximumMarks: 100, passingMarks: 40, internalMaxMarks: 40, externalMaxMarks: 60, internalWeightPct: 40, externalWeightPct: 60 },
      { id: 'es-2', examId: 'exam-1', subjectId: 'sub-db', maximumMarks: 100, passingMarks: 40, internalMaxMarks: 40, externalMaxMarks: 60, internalWeightPct: 40, externalWeightPct: 60 },
    ],
    feeStructures: [] as Array<Record<string, any>>,
    studentFeeRecords: [
      { id: 'fee-1', studentId: 'stu-1', category: FeeCategory.SEMESTER_FEE, semesterId: 'sem-5', outstandingPaise: 1500000, status: 'UNPAID' },
    ] as Array<Record<string, any>>,
    feeExtensionRequests: [] as Array<Record<string, any>>,
    attendanceRules: [{ isActive: true, roundingMethod: 'Round Nearest', practicalCountingMode: 'PERIOD_WISE', minimumAttendancePercentage: 75 }],
    attendanceStatusTypes: [{ isActive: true, code: 'PRESENT', countsAsAttended: true, weight: 1 }],
    attendanceRecords: [
      { id: 'ar-1', studentId: 'stu-1', status: 'PRESENT', session: { subjectId: 'sub-cn', periodCount: 10, status: SessionStatus.SUBMITTED } },
      { id: 'ar-2', studentId: 'stu-1', status: 'PRESENT', session: { subjectId: 'sub-db', periodCount: 10, status: SessionStatus.SUBMITTED } },
      { id: 'ar-3', studentId: 'stu-2', status: 'PRESENT', session: { subjectId: 'sub-cn', periodCount: 10, status: SessionStatus.SUBMITTED } },
      { id: 'ar-4', studentId: 'stu-2', status: 'PRESENT', session: { subjectId: 'sub-db', periodCount: 10, status: SessionStatus.SUBMITTED } },
    ] as Array<Record<string, any>>,
    settings: [] as Array<Record<string, any>>,
    registrations: [] as Array<Record<string, any>>,
    eligibilityRecords: [] as Array<Record<string, any>>,
    examRooms: [
      { id: 'room-1', roomNumber: 'R101', building: 'Main', floor: 'Floor 1', rowsCount: 2, columnsCount: 4, capacity: 8, status: 'Available' },
    ],
    timetableSlots: [
      { id: 'slot-1', examId: 'exam-1', subjectId: 'sub-cn', date: '2026-12-10', shift: 'Morning', approved: true, published: true },
    ],
    seatingPlans: [] as Array<Record<string, any>>,
    seatingAllocations: [] as Array<Record<string, any>>,
    hallTickets: [] as Array<Record<string, any>>,
    hallTicketBatches: [] as Array<Record<string, any>>,
    iaResults: [
      { id: 'ia-1', studentId: 'stu-1', subjectId: 'sub-cn', semesterId: 'sem-5', totalMarks: 34, maxMarks: 40, calculatedAt: new Date() },
    ],
    marksRecords: [] as Array<Record<string, any>>,
    marksMemos: [] as Array<Record<string, any>>,
    resultApprovals: [] as Array<Record<string, any>>,
    notifications: [] as Array<Record<string, any>>,
  };

  const prisma: any = {
    examination: {
      findUnique: async ({ where, include }: any) => {
        const ex = db.examinations.find((e) => e.id === where.id);
        if (!ex) return null;
        if (!include) return ex;
        return {
          ...ex,
          subjects: include.subjects
            ? db.examinationSubjects
                .filter((s) => s.examId === ex.id)
                .map((s) => ({ ...s, subject: db.subjects.find((sub) => sub.id === s.subjectId) }))
            : undefined,
        };
      },
      findMany: async ({ where }: any = {}) => {
        const list = where?.subjects?.some?.subjectId?.in
          ? db.examinations.filter((e) =>
              db.examinationSubjects.some((es) => es.examId === e.id && where.subjects.some.subjectId.in.includes(es.subjectId)),
            )
          : db.examinations;
        return list.map((e) => ({
          ...e,
          subjects: db.examinationSubjects.filter((es) => es.examId === e.id).map((es) => ({ ...es, subject: db.subjects.find((s) => s.id === es.subjectId) })),
          registrations: db.registrations.filter((r) => r.examId === e.id).map((r) => ({ ...r, student: db.students.find((s) => s.id === r.studentId) })),
          marksRecords: db.marksRecords.filter((m) => m.examId === e.id),
        }));
      },
      update: async ({ where, data }: any) => {
        const idx = db.examinations.findIndex((e) => e.id === where.id);
        db.examinations[idx] = { ...db.examinations[idx], ...data };
        return db.examinations[idx];
      },
    },
    examinationSubject: {
      findUnique: async ({ where }: any) =>
        db.examinationSubjects.find((es) => es.examId === where.examId_subjectId.examId && es.subjectId === where.examId_subjectId.subjectId) ?? null,
    },
    student: {
      findUnique: async ({ where, include }: any) => {
        const st = db.students.find((s) => (where.id ? s.id === where.id : s.rollNumber === where.rollNumber));
        if (!st) return null;
        return {
          ...st,
          course: db.courses[0],
          branch: db.branches[0],
          subjectEnrolments: include?.subjectEnrolments ? db.enrolments.filter((e) => e.studentId === st.id && e.active) : undefined,
        };
      },
      findMany: async ({ where }: any = {}) =>
        db.students.filter((s) => (!where?.branchId || s.branchId === where.branchId) && (!where?.semesterId || s.semesterId === where.semesterId)),
    },
    subject: {
      findUnique: async ({ where }: any) => db.subjects.find((s) => (where.id ? s.id === where.id : s.code === where.code)) ?? null,
    },
    facultyAllocation: {
      findFirst: async ({ where }: any) =>
        db.facultyAllocations.find((a) => a.facultyId === where.facultyId && a.subjectId === where.subjectId && a.status === 'Active') ?? null,
      findMany: async ({ where }: any) =>
        db.facultyAllocations
          .filter((a) => (!where.facultyId || a.facultyId === where.facultyId) && (!where.subjectId?.in || where.subjectId.in.includes(a.subjectId)))
          .map((a) => ({ ...a, subject: db.subjects.find((s) => s.id === a.subjectId), branch: db.branches[0], semester: db.semesters[0] })),
    },
    feeStructure: {
      findFirst: async () => db.feeStructures[0] ?? null,
      create: async ({ data }: any) => {
        const fs = { id: nextId(), ...data };
        db.feeStructures.push(fs);
        return fs;
      },
    },
    studentFeeRecord: {
      findFirst: async ({ where }: any) =>
        db.studentFeeRecords.find(
          (f) => f.studentId === where.studentId && (!where.category || f.category === where.category) && (!where.semesterId || f.semesterId === where.semesterId),
        ) ?? null,
      findMany: async ({ where }: any = {}) =>
        db.studentFeeRecords.filter((f) => (!where?.studentId || f.studentId === where.studentId) && (!where?.outstandingPaise?.gt || f.outstandingPaise > 0)),
      create: async ({ data }: any) => {
        const rec = { id: nextId(), ...data, status: data.outstandingPaise === 0 ? 'PAID' : 'UNPAID' };
        db.studentFeeRecords.push(rec);
        return rec;
      },
    },
    feeExtensionRequest: {
      create: async ({ data }: any) => {
        const rec = { id: nextId(), ...data, createdAt: new Date() };
        db.feeExtensionRequests.push(rec);
        return { ...rec, student: db.students.find((s) => s.id === rec.studentId), examination: db.examinations[0] };
      },
      findFirst: async ({ where }: any) => {
        const list = db.feeExtensionRequests.filter(
          (r) => r.studentId === where.studentId && (!where.status || r.status === where.status),
        );
        return list[list.length - 1] ?? null;
      },
      findUnique: async ({ where }: any) => db.feeExtensionRequests.find((r) => r.id === where.id) ?? null,
      findMany: async ({ where }: any = {}) =>
        db.feeExtensionRequests.filter((r) => !where?.studentId || r.studentId === where.studentId),
      update: async ({ where, data }: any) => {
        const idx = db.feeExtensionRequests.findIndex((r) => r.id === where.id);
        db.feeExtensionRequests[idx] = { ...db.feeExtensionRequests[idx], ...data };
        return {
          ...db.feeExtensionRequests[idx],
          student: db.students.find((s) => s.id === db.feeExtensionRequests[idx].studentId),
          examination: db.examinations[0],
        };
      },
    },
    examRegistration: {
      findUnique: async ({ where }: any) =>
        db.registrations.find((r) => r.examId === where.examId_studentId.examId && r.studentId === where.examId_studentId.studentId) ?? null,
      findMany: async ({ where }: any) =>
        db.registrations
          .filter((r) => r.examId === where.examId && (!where.status || (typeof where.status === 'string' ? r.status === where.status : r.status !== where.status.not)))
          .map((r) => ({ ...r, student: db.students.find((s) => s.id === r.studentId) })),
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data, registeredAt: new Date() };
        db.registrations.push(r);
        return r;
      },
      update: async ({ where, data }: any) => {
        const idx = db.registrations.findIndex((r) => r.id === where.id);
        db.registrations[idx] = { ...db.registrations[idx], ...data };
        return db.registrations[idx];
      },
    },
    eligibilityRecord: {
      findMany: async ({ where }: any) => db.eligibilityRecords.filter((e) => e.examId === where.examId && (!where.studentId || e.studentId === where.studentId)),
      findUnique: async ({ where }: any) =>
        db.eligibilityRecords.find(
          (e) =>
            e.examId === where.examId_studentId_subjectId.examId &&
            e.studentId === where.examId_studentId_subjectId.studentId &&
            e.subjectId === where.examId_studentId_subjectId.subjectId,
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
    attendanceRule: { findFirst: async () => db.attendanceRules[0] },
    attendanceStatusType: { findMany: async () => db.attendanceStatusTypes },
    attendanceRecord: { findMany: async () => db.attendanceRecords },
    institutionSetting: { findUnique: async ({ where }: any) => db.settings.find((s) => s.key === where.key) ?? null },
    examTimetableSlot: {
      findMany: async ({ where }: any) =>
        db.timetableSlots
          .filter((s) => s.examId === where.examId && (!where.id || s.id === where.id))
          .map((s) => ({
            ...s,
            subject: db.subjects.find((sub) => sub.id === s.subjectId),
            seatingAllocations: db.seatingAllocations.filter((a) => a.slotId === s.id).map((a) => ({ ...a, room: db.examRooms[0] })),
          })),
    },
    examRoom: {
      findMany: async () => db.examRooms,
      findUnique: async ({ where }: any) => db.examRooms.find((r) => r.id === where.id) ?? null,
    },
    seatingPlan: {
      findFirst: async ({ where }: any) => db.seatingPlans.filter((p) => p.examId === where.examId).slice(-1)[0] ?? null,
      create: async ({ data }: any) => {
        const p = { id: nextId(), ...data, createdAt: new Date() };
        db.seatingPlans.push(p);
        return p;
      },
      updateMany: async () => ({ count: db.seatingPlans.length }),
    },
    seatingAllocation: {
      deleteMany: async ({ where }: any) => {
        db.seatingAllocations = db.seatingAllocations.filter((a) => a.examId !== where.examId);
        return { count: 1 };
      },
      create: async ({ data }: any) => {
        const a = { id: nextId(), approved: false, ...data };
        db.seatingAllocations.push(a);
        return a;
      },
      findUnique: async ({ where }: any) => {
        const a = db.seatingAllocations.find((x) => x.id === where.id);
        return a ? { ...a, slot: db.timetableSlots.find((s) => s.id === a.slotId) } : null;
      },
      findFirst: async ({ where }: any) =>
        db.seatingAllocations.find((a) => a.slotId === where.slotId && a.seatNumber === where.seatNumber && a.id !== where.id.not) ?? null,
      findMany: async ({ where }: any) =>
        db.seatingAllocations
          .filter((a) => (!where.examId || a.examId === where.examId) && (!where.roomId || a.roomId === where.roomId))
          .map((a) => ({
            ...a,
            slot: { ...db.timetableSlots.find((s) => s.id === a.slotId), subject: db.subjects[0] },
            room: db.examRooms[0],
            exam: db.examinations[0],
          })),
      update: async ({ where, data }: any) => {
        const idx = db.seatingAllocations.findIndex((a) => a.id === where.id);
        db.seatingAllocations[idx] = { ...db.seatingAllocations[idx], ...data };
        return db.seatingAllocations[idx];
      },
      updateMany: async () => {
        db.seatingAllocations = db.seatingAllocations.map((a) => ({ ...a, approved: true }));
        return { count: db.seatingAllocations.length };
      },
    },
    hallTicketBatch: {
      create: async ({ data }: any) => {
        const b = { id: nextId(), eligibleCount: 0, ineligibleCount: 0, generatedCount: 0, skippedExistingCount: 0, ...data, createdAt: new Date() };
        db.hallTicketBatches.push(b);
        return b;
      },
      update: async ({ where, data }: any) => {
        const idx = db.hallTicketBatches.findIndex((b) => b.id === where.id);
        db.hallTicketBatches[idx] = { ...db.hallTicketBatches[idx], ...data };
        return db.hallTicketBatches[idx];
      },
      updateMany: async ({ where, data }: any) => {
        db.hallTicketBatches = db.hallTicketBatches.map((b) => (b.examId === where.examId ? { ...b, ...data } : b));
        return { count: 1 };
      },
      findMany: async () => db.hallTicketBatches,
    },
    hallTicket: {
      findUnique: async ({ where }: any) =>
        db.hallTickets.find((h) => h.examId === where.examId_studentId.examId && h.studentId === where.examId_studentId.studentId) ?? null,
      findMany: async () => db.hallTickets,
      create: async ({ data }: any) => {
        const h = { id: nextId(), status: 'Generated', ...data, generatedAt: new Date() };
        db.hallTickets.push(h);
        return h;
      },
      updateMany: async ({ where, data }: any) => {
        let c = 0;
        db.hallTickets = db.hallTickets.map((h) => {
          if (h.examId === where.examId) {
            c++;
            return { ...h, ...data };
          }
          return h;
        });
        return { count: c };
      },
    },
    internalAssessmentResult: {
      findFirst: async ({ where }: any) => db.iaResults.find((r) => r.studentId === where.studentId && r.subjectId === where.subjectId) ?? null,
      findMany: async ({ where }: any) => db.iaResults.filter((r) => where.subjectId.in.includes(r.subjectId)),
    },
    marksRecord: {
      findUnique: async ({ where }: any) =>
        db.marksRecords.find(
          (m) =>
            m.examId === where.examId_studentId_subjectId.examId &&
            m.studentId === where.examId_studentId_subjectId.studentId &&
            m.subjectId === where.examId_studentId_subjectId.subjectId,
        ) ?? null,
      findMany: async ({ where }: any) =>
        db.marksRecords
          .filter(
            (m) =>
              (!where.examId || m.examId === where.examId) &&
              (!where.studentId || m.studentId === where.studentId) &&
              (!where.status || m.status === where.status) &&
              (!where.subjectId?.in || where.subjectId.in.includes(m.subjectId)),
          )
          .map((m) => ({
            ...m,
            subject: db.subjects.find((s) => s.id === m.subjectId),
            student: db.students.find((s) => s.id === m.studentId),
            exam: db.examinations.find((e) => e.id === m.examId),
          })),
      upsert: async ({ where, update, create }: any) => {
        const k = where.examId_studentId_subjectId;
        const idx = db.marksRecords.findIndex((m) => m.examId === k.examId && m.studentId === k.studentId && m.subjectId === k.subjectId);
        if (idx >= 0) {
          db.marksRecords[idx] = { ...db.marksRecords[idx], ...update };
          return db.marksRecords[idx];
        }
        const m = { id: nextId(), ...create };
        db.marksRecords.push(m);
        return m;
      },
      update: async ({ where, data }: any) => {
        const idx = db.marksRecords.findIndex((m) => m.id === where.id);
        db.marksRecords[idx] = { ...db.marksRecords[idx], ...data };
        return db.marksRecords[idx];
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        db.marksRecords = db.marksRecords.map((m) => {
          if (m.examId === where.examId) {
            count++;
            return { ...m, ...data };
          }
          return m;
        });
        return { count };
      },
    },
    marksMemo: {
      findUnique: async ({ where }: any) =>
        db.marksMemos.find((m) => m.examId === where.examId_studentId.examId && m.studentId === where.examId_studentId.studentId) ?? null,
      findMany: async ({ where }: any) =>
        db.marksMemos
          .filter((m) => (!where.examId || m.examId === where.examId) && (!where.studentId || m.studentId === where.studentId))
          .map((m) => ({ ...m, exam: db.examinations[0] })),
      upsert: async ({ where, update, create }: any) => {
        const k = where.examId_studentId;
        const idx = db.marksMemos.findIndex((m) => m.examId === k.examId && m.studentId === k.studentId);
        if (idx >= 0) {
          db.marksMemos[idx] = { ...db.marksMemos[idx], ...update };
          return db.marksMemos[idx];
        }
        const m = { id: nextId(), version: 1, publishedAt: new Date(), ...create };
        db.marksMemos.push(m);
        return m;
      },
    },
    resultApproval: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), submittedAt: new Date(), ...data };
        db.resultApprovals.push(r);
        return r;
      },
      findMany: async () => [...db.resultApprovals].reverse(),
      updateMany: async ({ where, data }: any) => {
        db.resultApprovals = db.resultApprovals.map((r) => (r.examId === where.examId && r.status === where.status ? { ...r, ...data } : r));
        return { count: 1 };
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const n = { id: nextId(), createdAt: new Date(), ...data };
        db.notifications.push(n);
        return n;
      },
    },
    // P4-03: publish guard queries open malpractice cases (none in this harness)
    malpracticeCase: {
      findMany: async () => [] as any[],
    },
    $transaction: async (fn: any) => fn(prisma),
  };

  return { db, prisma };
}

describe('Unified Examination Workflow (Stages 2 to 6)', () => {
  const adminUser: AuthUser = { id: 'u-admin', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Dr. Ramesh Kumar', permissions: [] };
  const controllerUser: AuthUser = { id: 'u-exam', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Exam Controller', permissions: [] };
  const facultyUser: AuthUser = { id: 'u-fac', email: 'faculty@ashoka.edu', role: UserRole.FACULTY, name: 'Dr. Meera', facultyId: 'fac-1', permissions: [] };
  const student1: AuthUser = { id: 'u-stu-1', email: 'stu1@ashoka.edu', role: UserRole.STUDENT, name: 'Siddharth', studentId: 'stu-1', permissions: [] };
  const student2: AuthUser = { id: 'u-stu-2', email: 'stu2@ashoka.edu', role: UserRole.STUDENT, name: 'Ananya', studentId: 'stu-2', permissions: [] };

  function makeHarness() {
    const { db, prisma } = createStagesPrismaMock();
    const audit: any = { log: jest.fn(async () => undefined) };
    const storage: any = {
      buildPrivateUri: (...parts: string[]) => parts.join('/'),
      putObject: jest.fn(async () => undefined),
      getSignedUrl: jest.fn(async (uri: string) => `signed://${uri}`),
    };
    const dispatcher: any = { dispatch: jest.fn(async () => ({ delivered: true })) };
    const condonation = new CondonationService(prisma, audit);
    const examPlanning: any = {};
    const requests = new RequestsController(prisma, audit, storage, condonation, dispatcher);
    const examinations = new ExaminationsController(prisma, audit, storage, condonation, examPlanning, dispatcher);
    const results = new ResultsController(prisma, audit, storage, dispatcher, {} as any);
    return { db, requests, examinations, results, dispatcher };
  }

  it('enforces Stage 2 precheck, Fee Extension without fee bypass, and close-and-verify report', async () => {
    const { db, requests, examinations } = makeHarness();

    // Student 1 with unpaid semester fee is blocked prior to registration
    const precheckBefore = await examinations.precheckRegistrationEligibility(student1, 'exam-1');
    expect(precheckBefore.eligibleToRegister).toBe(false);
    expect(precheckBefore.feeCleared).toBe(false);
    await expect(examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] })).rejects.toThrow(ConflictException);

    // Student 1 submits a Fee Extension Request -> Admin approves deadline extension
    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const ext = await requests.createFeeExtension(student1, {
      examId: 'exam-1',
      reason: 'Scholarship disbursement scheduled next week',
      requestedPaymentDate: futureDate,
    });
    const reviewed = await requests.reviewFeeExtension(adminUser, ext.id, {
      decision: 'APPROVED',
      extendedDeadline: futureDate,
      remarks: 'Pay before hall-ticket generation',
    });
    expect(reviewed.status).toBe(ApprovalStatus.APPROVED);
    expect(reviewed.extendedDeadline).toBe(futureDate);

    // Extension NEVER bypasses Accounts fee clearance; precheck still shows feeCleared=false while unblocked for tentative registration
    const precheckExt = await examinations.precheckRegistrationEligibility(student1, 'exam-1');
    expect(precheckExt.feeCleared).toBe(false);
    expect(precheckExt.hasApprovedExtension).toBe(true);
    expect(precheckExt.eligibleToRegister).toBe(true);

    const reg1 = await examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] });
    expect(reg1.status).toBe(ExamRegistrationStatus.PENDING_PAYMENT);
    expect(reg1.verificationStatus).toBe('PAYMENT_PENDING');

    // Student 2 (zero unpaid fees) registers directly as CONFIRMED
    const reg2 = await examinations.register(student2, 'exam-1', { subjectIds: ['sub-cn'] });
    expect(reg2.status).toBe(ExamRegistrationStatus.CONFIRMED);

    // Now Accounts confirms Student 1 payment (outstanding becomes 0) -> Close & Verify succeeds for both!
    db.studentFeeRecords[0].outstandingPaise = 0;
    db.studentFeeRecords[0].status = 'PAID';
    const closedReport = await examinations.closeAndVerifyRegistrations(controllerUser, 'exam-1');
    expect(closedReport.closed).toBe(true);
    expect(closedReport.summary.verifiedCount).toBe(2);
    expect(closedReport.summary.notRegisteredCount).toBe(0);
  });

  it('enforces Stage 3 same-subject non-adjacent seating, rejects conflicting manual edits, and generates Hall Ticket batches', async () => {
    const { db, examinations, dispatcher } = makeHarness();
    db.studentFeeRecords = []; // Clear fees for Stage 3 test
    await examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] });
    await examinations.register(student2, 'exam-1', { subjectIds: ['sub-cn'] });

    const seated = await examinations.generateSeating(controllerUser, 'exam-1', { policy: 'CONSECUTIVE' });
    expect(seated.allocations).toHaveLength(2);
    const check = await examinations.validateExamSeating('exam-1');
    expect(check.valid).toBe(true);
    expect(check.adjacencyConflicts).toHaveLength(0);

    // Same subject students placed at A1 (col 1) and A3 (col 3); moving student 2 to R101-A2 violates horizontal non-adjacency!
    const secondAlloc = seated.allocations[1];
    await expect(
      examinations.reassignSeat('exam-1', secondAlloc.id, { roomId: 'room-1', seatNumber: 'R101-A2' }),
    ).rejects.toThrow(ConflictException);

    // First bulk batch generation creates 2 tickets; running a second time skips duplicates!
    const batch1 = await examinations.generateHallTickets(controllerUser, 'exam-1', {});
    expect(batch1.generated).toBe(2);
    expect(batch1.skippedExisting).toBe(0);

    const batch2 = await examinations.generateHallTickets(controllerUser, 'exam-1', {});
    expect(batch2.generated).toBe(0);
    expect(batch2.skippedExisting).toBe(2);

    const pub = await examinations.publishHallTickets(controllerUser, 'exam-1');
    expect(pub.published).toBe(true);
    expect(pub.count).toBe(2);
    expect(dispatcher.dispatch).toHaveBeenCalled();
  });

  it('enforces Stage 5 & 6 Faculty allocation marks entry, IA combination, weighted SGPA, and Admin-only publication', async () => {
    const { db, examinations, results } = makeHarness();
    db.studentFeeRecords = [];
    await examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] });

    // Unallocated subject 'sub-db' MUST be forbidden for facultyUser
    await expect(
      results.saveFacultyExternalMarks(facultyUser, 'exam-1', {
        subjectId: 'sub-db',
        rows: [{ studentId: 'stu-1', externalMarks: 50 }],
        submit: true,
      }),
    ).rejects.toThrow(ForbiddenException);

    // Faculty enters External 48/60 for sub-cn; Student 1 has IA 34/40 -> combined = (34/40)*40 + (48/60)*60 = 82 (A+, GP=9)
    const saved = await results.saveFacultyExternalMarks(facultyUser, 'exam-1', {
      subjectId: 'sub-cn',
      rows: [{ studentId: 'stu-1', externalMarks: 48 }],
      submit: true,
    });
    expect(saved.savedCount).toBe(1);
    expect(saved.status).toBe(MarksWorkflowStatus.SUBMITTED);
    expect(db.marksRecords[0].internalMarks).toBe(34);
    expect(db.marksRecords[0].externalMarks).toBe(48);
    expect(db.marksRecords[0].marksObtained).toBe(82);
    expect(db.marksRecords[0].grade).toBe('A+');
    expect(db.marksRecords[0].gradePoints).toBe(9);

    // Examination Controller verifies completeness & submits to Admin
    const submitted = await results.verifyAndSubmitForAdminApproval(controllerUser, 'exam-1');
    expect(submitted.verified).toBe(true);
    expect(submitted.totalStudents).toBe(1);

    // RBAC check: Controller CANNOT approve or publish final results! Only Admin can!
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => ResultsController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(ResultsController.prototype.approveBatch, UserRole.EXAMINATION))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ResultsController.prototype.publishResults, UserRole.EXAMINATION))).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ResultsController.prototype.publishResults, UserRole.SUPER_ADMIN))).toBe(true);

    // Admin approves & publishes -> SGPA memo created, Students AND Faculty receive notifications!
    await results.approveBatch(adminUser, 'exam-1', { comments: 'Approved by Principal' });
    const pub = await results.publishResults(adminUser, 'exam-1');
    expect(pub.publishedStudents).toBe(1);
    expect(db.marksMemos[0].sgpa).toBe(9);
    expect(db.marksMemos[0].earnedCredits).toBe(4);
    expect(db.notifications.some((n) => n.targetRoles.includes(UserRole.STUDENT))).toBe(true);
    expect(db.notifications.some((n) => n.targetRoles.includes(UserRole.FACULTY))).toBe(true);

    const facRes = await results.getFacultyPublishedResults(facultyUser);
    expect(facRes.subjectSummaries[0].passRatePct).toBe(100);
    expect(facRes.records).toHaveLength(1);
  });

  it('blocks regular exam registration on zero conducted sessions unless attendance.zeroSessionPolicy is ELIGIBLE', async () => {
    const { db, examinations } = makeHarness();
    db.studentFeeRecords = [];
    db.attendanceRecords = [];

    const preBlocked = await examinations.precheckRegistrationEligibility(student1, 'exam-1');
    expect(preBlocked.eligibleToRegister).toBe(false);
    expect(preBlocked.attendanceEligible).toBe(false);
    await expect(examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] })).rejects.toThrow(ConflictException);

    db.settings.push({ key: SETTING_KEYS.zeroSessionPolicy, value: 'ELIGIBLE' });
    const preAllowed = await examinations.precheckRegistrationEligibility(student1, 'exam-1');
    expect(preAllowed.eligibleToRegister).toBe(true);
    const reg = await examinations.register(student1, 'exam-1', { subjectIds: ['sub-cn'] });
    expect(reg.status).toBe(ExamRegistrationStatus.CONFIRMED);
  });
});
