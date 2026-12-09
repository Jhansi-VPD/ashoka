import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExamRegistrationStatus, ExamStatus, LabRecordStatus, PracticalSessionStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { PracticalsController } from './practicals.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const facultyUser: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Examiner', permissions: [] };
const student1: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 's1@ashoka.edu', role: UserRole.STUDENT, name: 'Student One', permissions: [] };

const pdfBase64 = Buffer.from('%PDF-1.4\n%labrecord').toString('base64');

function makeHarness(opts: { roomCapacity?: number; blockedSeats?: number; roomClash?: boolean; examinerClash?: boolean; sessionDeadline?: string | null } = {}) {
  const state = {
    batch: null as any,
    allocations: [] as any[],
    sessions: [] as any[],
    labRecords: [] as any[],
    history: [] as any[],
    examStatus: ExamStatus.REGISTRATION_OPEN as ExamStatus,
  };
  // null = stu-4 (no registration)
  const regs: Record<string, any> = {
    'stu-1': { id: 'reg-1', examId: 'exam-1', studentId: 'stu-1', status: ExamRegistrationStatus.CONFIRMED, subjectIds: ['sub-1'] },
    'stu-2': { id: 'reg-2', examId: 'exam-1', studentId: 'stu-2', status: ExamRegistrationStatus.CONFIRMED, subjectIds: ['sub-1'] },
    'stu-3': { id: 'reg-3', examId: 'exam-1', studentId: 'stu-3', status: ExamRegistrationStatus.CONFIRMED, subjectIds: ['sub-1'] },
    'stu-5': { id: 'reg-5', examId: 'exam-1', studentId: 'stu-5', status: ExamRegistrationStatus.CONFIRMED, subjectIds: ['sub-1'] },
  };
  const tx: any = {
    examination: {
      findUnique: jest.fn(async () => ({ id: 'exam-1', branchId: 'br-1', status: state.examStatus })),
    },
    examinationSubject: {
      findUnique: jest.fn(async ({ where }: any) => (where.examId_subjectId.subjectId === 'sub-1' ? { id: 'es-1' } : null)),
    },
    examinationSession: { findUnique: jest.fn(async () => ({ id: 'session-1' })) },
    examRegistration: {
      findUnique: jest.fn(async ({ where }: any) => regs[where.examId_studentId.studentId] ?? null),
      findMany: jest.fn(async () => Object.values(regs)),
    },
    eligibilityRecord: {
      findUnique: jest.fn(async ({ where }: any) => ({
        status: where.examId_studentId_subjectId.studentId === 'stu-3' ? 'ATTENDANCE_SHORTAGE' : 'ELIGIBLE',
      })),
    },
    facultyAllocation: { findMany: jest.fn(async () => [{ subjectId: 'sub-1' }]) },
    faculty: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'fac-1' ? { id: 'fac-1' } : null)) },
    examRoom: {
      findUnique: jest.fn(async ({ where }: any) => (where.id === 'room-1'
        ? { id: 'room-1', capacity: opts.roomCapacity ?? 10, blockedSeats: Array.from({ length: opts.blockedSeats ?? 0 }, (_, i) => `B${i}`), status: 'Available' }
        : null)),
    },
    invigilationDuty: {
      findFirst: jest.fn(async () => (opts.examinerClash ? { id: 'duty-1' } : null)),
    },
    practicalBatch: {
      create: jest.fn(async ({ data }: any) => {
        state.batch = { id: 'batch-1', status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date(), ...data };
        return state.batch;
      }),
      findUnique: jest.fn(async () => {
        if (!state.batch) return null;
        const students = state.allocations.filter((a) => a.batchId === state.batch.id && a.active);
        return { ...state.batch, students, sessions: state.sessions.filter((s) => s.batchId === state.batch.id), _count: { students: students.length } };
      }),
      findMany: jest.fn(async () => (state.batch ? [state.batch] : [])),
    },
    practicalBatchStudent: {
      count: jest.fn(async ({ where }: any) =>
        state.allocations.filter((a) => a.batchId === where.batchId && where.active === true ? a.active : true).length),
      findFirst: jest.fn(async ({ where }: any) =>
        state.allocations.find((a) => a.examId === where.examId && a.subjectId === where.subjectId && a.studentId === where.studentId && a.active) ?? null),
      findUnique: jest.fn(async ({ where }: any) =>
        state.allocations.find((a) => a.batchId === where.batchId_studentId.batchId && a.studentId === where.batchId_studentId.studentId) ?? null),
      findMany: jest.fn(async () => state.allocations.filter((a) => a.active)),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `alloc-${state.allocations.length + 1}`, active: true, allocatedAt: new Date(), removedAt: null, removedById: null, removedByName: null, removedReason: null, ...data };
        state.allocations.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = state.allocations.find((a) => a.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    practicalSession: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `psess-${state.sessions.length + 1}`, status: PracticalSessionStatus.SCHEDULED, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.sessions.push(row);
        return row;
      }),
      findFirst: jest.fn(async () => (opts.roomClash ? { id: 'psess-clash' } : null)),
      findUnique: jest.fn(async ({ where }: any) => state.sessions.find((s) => s.id === where.id) ?? null),
      findMany: jest.fn(async () => state.sessions),
      update: jest.fn(async ({ where, data }: any) => {
        const row = state.sessions.find((s) => s.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    labRecordSubmission: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return state.labRecords.find((r) => r.id === where.id) ?? null;
        const k = where.examId_studentId_subjectId;
        return state.labRecords.find((r) => r.examId === k.examId && r.studentId === k.studentId && r.subjectId === k.subjectId) ?? null;
      }),
      findMany: jest.fn(async () => state.labRecords),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `lab-${state.labRecords.length + 1}`, version: 1, status: LabRecordStatus.SUBMITTED, reviewRemarks: null, reviewedById: null, reviewedByName: null, reviewedAt: null, submittedAt: new Date(), updatedAt: new Date(), ...data };
        state.labRecords.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = state.labRecords.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = state.labRecords.find((r) => r.id === where.id);
        if (!row || row.status !== where.status) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    labRecordHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  // Session lookup used by lab-record submission (deadline source)
  tx.practicalSession.findUnique.mockImplementation(async ({ where }: any) =>
    state.sessions.find((s) => s.id === where.id) ?? (opts.sessionDeadline !== undefined
      ? { id: 'psess-1', examId: 'exam-1', subjectId: 'sub-1', batchId: 'batch-1', submissionDeadline: opts.sessionDeadline }
      : null));

  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const storage: any = {
    uploadValidatedBase64: jest.fn(async (i: any) => ({
      storageUri: `lab-records/stu-1/${i.fileName}`, byteLength: 100, contentType: 'application/pdf', ext: 'pdf',
    })),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
  };
  const ctrl = new PracticalsController(prisma, audit, storage);
  return { ctrl, state, tx, audit, storage };
}

async function seededBatch(ctrl: PracticalsController, maxStudents = 2) {
  return ctrl.createBatch(examStaff, 'exam-1', { subjectId: 'sub-1', name: 'Batch A', maxStudents } as any);
}

describe('P5-02 Practical Batch Scheduling & Lab Records', () => {
  it('creates batches and allocates eligible students up to explicit batch capacity', async () => {
    const { ctrl, state } = makeHarness();
    const batch: any = await seededBatch(ctrl, 2);
    expect(batch.maxStudents).toBe(2);
    const res: any = await ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1', 'stu-2'] });
    expect(res.allocated).toBe(2);
    expect(state.allocations.filter((a) => a.active)).toHaveLength(2);
    // Capacity enforced.
    await expect(ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-5'] }))
      .rejects.toThrow(/capacity exceeded/);
  });

  it('rejects ineligible/unregistered students and duplicate active allocations', async () => {
    const { ctrl } = makeHarness();
    const batch: any = await seededBatch(ctrl, 10);
    await expect(ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-3'] }))
      .rejects.toThrow(/eligibility blocked/);
    await expect(ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-4'] }))
      .rejects.toThrow(/not registered/);
    await ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] });
    await expect(ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] }))
      .rejects.toThrow(ConflictException);
  });

  it('auto-allocates eligible unallocated students in registration order up to capacity', async () => {
    const { ctrl, state } = makeHarness();
    const batch: any = await seededBatch(ctrl, 2);
    const res: any = await ctrl.autoAllocate(examStaff, 'exam-1', batch.id);
    expect(res.allocated).toBe(2);
    expect(res.studentIds).toEqual(['stu-1', 'stu-2']);
    expect(state.allocations.filter((a) => a.active)).toHaveLength(2);
  });

  it('preserves allocation history on removal and reactivates the same row on re-allocation', async () => {
    const { ctrl, state } = makeHarness();
    const batch: any = await seededBatch(ctrl, 5);
    await ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] });
    const removed: any = await ctrl.removeStudent(examStaff, 'exam-1', batch.id, 'stu-1', { reason: 'Shifted batch' });
    expect(removed.active).toBe(false);
    expect(removed.removedReason).toBe('Shifted batch');
    expect(state.allocations).toHaveLength(1); // history preserved, not deleted
    await ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] });
    expect(state.allocations).toHaveLength(1); // reactivated same row
    expect(state.allocations[0].active).toBe(true);
    expect(state.allocations[0].removedAt).toBeNull();
  });

  it('blocks batch adjustments for COMPLETED examinations', async () => {
    const { ctrl, state } = makeHarness();
    const batch: any = await seededBatch(ctrl, 5);
    state.examStatus = ExamStatus.COMPLETED;
    await expect(ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] }))
      .rejects.toThrow(ConflictException);
  });

  it('validates laboratory capacity (room capacity minus blocked seats) and room/examiner conflicts', async () => {
    const ok = makeHarness({ roomCapacity: 3, blockedSeats: 1 }); // effective capacity 2
    const batchOk: any = await seededBatch(ok.ctrl, 10);
    await ok.ctrl.allocateStudents(examStaff, 'exam-1', batchOk.id, { studentIds: ['stu-1', 'stu-2'] });
    const session: any = await ok.ctrl.createSession(examStaff, 'exam-1', {
      batchId: batchOk.id, roomId: 'room-1', date: '2026-12-15', shift: 'Morning',
    } as any);
    expect(session.status).toBe(PracticalSessionStatus.SCHEDULED);

    const over = makeHarness({ roomCapacity: 3, blockedSeats: 1 });
    const batchOver: any = await seededBatch(over.ctrl, 10);
    await over.ctrl.allocateStudents(examStaff, 'exam-1', batchOver.id, { studentIds: ['stu-1', 'stu-2', 'stu-5'] });
    await expect(over.ctrl.createSession(examStaff, 'exam-1', {
      batchId: batchOver.id, roomId: 'room-1', date: '2026-12-15', shift: 'Morning',
    } as any)).rejects.toThrow(/capacity exceeded/);

    const clash = makeHarness({ roomClash: true });
    const batchClash: any = await seededBatch(clash.ctrl, 10);
    await expect(clash.ctrl.createSession(examStaff, 'exam-1', {
      batchId: batchClash.id, roomId: 'room-1', date: '2026-12-15', shift: 'Morning',
    } as any)).rejects.toThrow(ConflictException);

    const examClash = makeHarness({ examinerClash: true });
    const batchEx: any = await seededBatch(examClash.ctrl, 10);
    await expect(examClash.ctrl.createSession(examStaff, 'exam-1', {
      batchId: batchEx.id, roomId: 'room-1', date: '2026-12-15', shift: 'Morning', examinerFacultyId: 'fac-1',
    } as any)).rejects.toThrow(ConflictException);
  });

  it('lab record: student submits, duplicate blocked, review verifies; returned can be resubmitted as v2', async () => {
    const { ctrl, state } = makeHarness();
    const batch: any = await seededBatch(ctrl, 5);
    await ctrl.allocateStudents(examStaff, 'exam-1', batch.id, { studentIds: ['stu-1'] });

    const rec: any = await ctrl.submitLabRecord(student1, 'exam-1', {
      subjectId: 'sub-1', practicalBatchId: batch.id, fileName: 'record.pdf', contentBase64: pdfBase64,
    } as any);
    expect(rec.status).toBe(LabRecordStatus.SUBMITTED);
    expect(rec.version).toBe(1);
    expect(rec.storageUri).toBeUndefined();
    expect(rec.checksumSha256).toMatch(/^[0-9a-f]{64}$/);

    await expect(ctrl.submitLabRecord(student1, 'exam-1', {
      subjectId: 'sub-1', fileName: 'record.pdf', contentBase64: pdfBase64,
    } as any)).rejects.toThrow(ConflictException);

    // Student cannot review own record (service-level guard).
    await expect(ctrl.reviewLabRecord(student1, 'exam-1', rec.id, { toStatus: LabRecordStatus.VERIFIED } as any))
      .rejects.toThrow(ForbiddenException);

    // Return requires remarks; then resubmission produces version 2.
    await expect(ctrl.reviewLabRecord(facultyUser, 'exam-1', rec.id, { toStatus: LabRecordStatus.RETURNED } as any))
      .rejects.toThrow(BadRequestException);
    await ctrl.reviewLabRecord(facultyUser, 'exam-1', rec.id, {
      toStatus: LabRecordStatus.RETURNED, remarks: 'Rewrite observation section',
    } as any);
    const v2: any = await ctrl.submitLabRecord(student1, 'exam-1', {
      subjectId: 'sub-1', fileName: 'record-v2.pdf', contentBase64: pdfBase64,
    } as any);
    expect(v2.version).toBe(2);
    expect(v2.status).toBe(LabRecordStatus.SUBMITTED);
    await ctrl.reviewLabRecord(facultyUser, 'exam-1', rec.id, { toStatus: LabRecordStatus.VERIFIED } as any);
    expect(state.labRecords[0].status).toBe(LabRecordStatus.VERIFIED);
    expect(state.history.length).toBeGreaterThanOrEqual(3);
  });

  it('lab record rejects submissions after the session deadline', async () => {
    const { ctrl } = makeHarness({ sessionDeadline: '2020-01-01' });
    await expect(ctrl.submitLabRecord(student1, 'exam-1', {
      subjectId: 'sub-1', sessionId: 'psess-1', fileName: 'late.pdf', contentBase64: pdfBase64,
    } as any)).rejects.toThrow(/deadline \(2020-01-01\) has passed/);
  });

  it('RBAC guard: batches/sessions are staff-only; lab submit is student-only', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => PracticalsController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    for (const handler of [
      PracticalsController.prototype.createBatch,
      PracticalsController.prototype.allocateStudents,
      PracticalsController.prototype.createSession,
      PracticalsController.prototype.autoAllocate,
    ]) {
      expect(() => guard.canActivate(makeCtx(handler, UserRole.FACULTY))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(makeCtx(handler, UserRole.STUDENT))).toThrow(ForbiddenException);
      expect(guard.canActivate(makeCtx(handler, UserRole.EXAMINATION))).toBe(true);
    }
    expect(() => guard.canActivate(makeCtx(PracticalsController.prototype.submitLabRecord, UserRole.EXAMINATION)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(PracticalsController.prototype.submitLabRecord, UserRole.STUDENT))).toBe(true);
    expect(() => guard.canActivate(makeCtx(PracticalsController.prototype.reviewLabRecord, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
  });
});
