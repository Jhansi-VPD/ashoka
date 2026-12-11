import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { PracticalMarksController } from './practical-marks.controller';

const EXAM_ID = '11111111-1111-4111-8111-111111111111';
const EXAM2_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const SESSION2_ID = '44444444-4444-4444-8444-444444444444';
const STU1 = '55555555-5555-4555-8555-555555555555';
const STU2 = '66666666-6666-4666-8666-666666666666';
const STU_OUTSIDER = '77777777-7777-4777-8777-777777777777';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const internalExaminer: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Internal', permissions: [] };
const externalExaminer: AuthUser = { id: 'u-fac-9', facultyId: 'fac-9', email: 'ext@ashoka.edu', role: UserRole.FACULTY, name: 'Dr. External', permissions: [] };
const otherFaculty: AuthUser = { id: 'u-fac-2', facultyId: 'fac-2', email: 'fac2@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Other', permissions: [] };

function makeHarness(opts: { sessionStatus?: string } = {}) {
  const sessions: Record<string, any> = {
    [SESSION_ID]: {
      id: SESSION_ID, examId: EXAM_ID, subjectId: 'sub-1', batchId: 'batch-1', roomId: 'room-1',
      examinerFacultyId: 'fac-1', externalExaminerFacultyId: 'fac-9',
      date: '2099-04-01', shift: 'MORNING', startTime: '09:00', endTime: '12:00',
      submissionDeadline: '2099-04-10', status: opts.sessionStatus ?? 'SCHEDULED',
      subject: { id: 'sub-1', code: 'CS301L', name: 'Algorithms Lab' },
      room: { id: 'room-1', roomNumber: 'LAB-1' },
      exam: { id: EXAM_ID, name: 'Sem 3' },
    },
    [SESSION2_ID]: {
      id: SESSION2_ID, examId: EXAM2_ID, subjectId: 'sub-1', batchId: 'batch-1', roomId: 'room-1',
      examinerFacultyId: 'fac-1', externalExaminerFacultyId: null,
      date: '2099-04-01', shift: 'MORNING', status: 'SCHEDULED',
      subject: { id: 'sub-1', code: 'CS301L', name: 'Algorithms Lab' },
      room: { id: 'room-1', roomNumber: 'LAB-1' },
      exam: { id: EXAM2_ID, name: 'Other Exam' },
    },
  };
  const members = new Set([STU1, STU2]);
  const state = { records: new Map<string, any>(), history: [] as any[] };
  let seq = 0;
  const keyOf = (examId: string, studentId: string, subjectId: string) => `${examId}|${studentId}|${subjectId}`;

  const tx: any = {
    practicalSession: { findUnique: jest.fn(async ({ where }: any) => sessions[where.id] ?? null) },
    practicalBatchStudent: {
      findFirst: jest.fn(async ({ where }: any) => (members.has(where.studentId) && where.active === true ? { id: 'pbs-1' } : null)),
      findMany: jest.fn(async () => [
        { student: { id: STU1, rollNumber: 'R1', name: 'Ananya' } },
        { student: { id: STU2, rollNumber: 'R2', name: 'Rohan' } },
      ]),
    },
    practicalEvaluationRecord: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return [...state.records.values()].find((r) => r.id === where.id) ?? null;
        const k = where.examId_studentId_subjectId;
        return state.records.get(keyOf(k.examId, k.studentId, k.subjectId)) ?? null;
      }),
      findMany: jest.fn(async () => [...state.records.values()]),
      create: jest.fn(async ({ data }: any) => {
        seq += 1;
        const row = { id: `per-${seq}`, evaluatedAt: null, submittedById: null, submittedByName: null, submittedAt: null, verifiedById: null, verifiedByName: null, verifiedAt: null, returnRemarks: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.records.set(keyOf(data.examId, data.studentId, data.subjectId), row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = [...state.records.values()].find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = [...state.records.values()].find((r) => r.id === where.id);
        if (!row || row.status !== where.status) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => {
        const row = [...state.records.values()].find((r) => r.id === where.id);
        if (!row) throw new Error('not found');
        return {
          ...row,
          student: { id: row.studentId, rollNumber: 'R1', name: 'Ananya' },
          examinerFaculty: { id: row.examinerFacultyId, name: row.examinerFacultyId === 'fac-9' ? 'Dr. External' : 'Prof. Internal', facultyCode: 'F', isExternalExaminer: row.examinerFacultyId === 'fac-9' },
          subject: { id: 'sub-1', code: 'CS301L', name: 'Algorithms Lab' },
        };
      }),
    },
    practicalEvaluationRecordHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const dispatcher: any = { createAndDispatch: jest.fn(async () => ({})), dispatch: jest.fn(async () => ({})) };
  const ctrl = new PracticalMarksController(prisma, audit, dispatcher);
  return { ctrl, state, tx, audit, dispatcher };
}

const validDto = { attendanceStatus: 'PRESENT', practicalMaxMarks: 40, practicalMarks: 32, vivaMaxMarks: 20, vivaMarks: 15 };

describe('Practical & Viva Marks (Enhancement P5)', () => {
  it('internal examiner enters draft practical+viva marks validated against entered maxima', async () => {
    const { ctrl, state } = makeHarness();
    const rec: any = await ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, validDto as any);
    expect(rec.status).toBe('DRAFT');
    expect(rec.practicalMarks).toBe(32);
    expect(rec.vivaMarks).toBe(15);
    expect(rec.examinerFacultyId).toBe('fac-1');
    expect(state.records.size).toBe(1);

    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { ...validDto, practicalMarks: 41 } as any))
      .rejects.toThrow(BadRequestException);
    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { practicalMarks: 10 } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('external examiner may enter marks and is attributed as examiner', async () => {
    const { ctrl, state } = makeHarness();
    const rec: any = await ctrl.upsertEvaluation(externalExaminer, EXAM_ID, SESSION_ID, STU2, validDto as any);
    expect(rec.examinerFacultyId).toBe('fac-9');
    expect(state.records.size).toBe(1);
  });

  it('unassigned faculty cannot enter or read marks; outsider students and cross-exam sessions are rejected', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.upsertEvaluation(otherFaculty, EXAM_ID, SESSION_ID, STU1, validDto as any)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.listEvaluations(otherFaculty, EXAM_ID, SESSION_ID)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU_OUTSIDER, validDto as any)).rejects.toThrow(BadRequestException);
    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION2_ID, STU1, validDto as any)).rejects.toThrow('not found in this examination');
    await expect(ctrl.listEvaluations(examStaff, EXAM_ID, SESSION2_ID)).rejects.toThrow('not found in this examination');
  });

  it('absent students carry no marks', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { attendanceStatus: 'ABSENT', practicalMarks: 5, practicalMaxMarks: 40 } as any))
      .rejects.toThrow(BadRequestException);
    const rec: any = await ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { attendanceStatus: 'ABSENT' } as any);
    expect(rec.attendanceStatus).toBe('ABSENT');
    expect(rec.practicalMarks).toBeNull();
    const submitted: any = await ctrl.submitEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1);
    expect(submitted.status).toBe('SUBMITTED');
  });

  it('submit locks the record; staff verify or return with remarks; returned records are editable again', async () => {
    const { ctrl } = makeHarness();
    await ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, validDto as any);
    const submitted: any = await ctrl.submitEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1);
    expect(submitted.status).toBe('SUBMITTED');
    expect(submitted.evaluatedAt).toBeTruthy();

    await expect(ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, validDto as any)).rejects.toThrow(ConflictException);
    await expect(ctrl.submitEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1)).rejects.toThrow(ConflictException);
    await expect(ctrl.verifyEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { toStatus: 'VERIFIED' } as any)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.verifyEvaluation(examStaff, EXAM_ID, SESSION_ID, STU1, { toStatus: 'RETURNED' } as any)).rejects.toThrow(BadRequestException);

    const returned: any = await ctrl.verifyEvaluation(examStaff, EXAM_ID, SESSION_ID, STU1, { toStatus: 'RETURNED', remarks: 'Viva maxima mismatch' } as any);
    expect(returned.status).toBe('DRAFT');
    expect(returned.returnRemarks).toBe('Viva maxima mismatch');

    await ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { ...validDto, vivaMarks: 16 } as any);
    await ctrl.submitEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1);
    const verified: any = await ctrl.verifyEvaluation(examStaff, EXAM_ID, SESSION_ID, STU1, { toStatus: 'VERIFIED' } as any);
    expect(verified.status).toBe('VERIFIED');
  });

  it('present record without any component marks cannot be submitted; cancelled sessions reject entry', async () => {
    const { ctrl } = makeHarness();
    await ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, { attendanceStatus: 'PRESENT' } as any);
    await expect(ctrl.submitEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1)).rejects.toThrow(BadRequestException);

    const cancelled = makeHarness({ sessionStatus: 'CANCELLED' });
    await expect(cancelled.ctrl.upsertEvaluation(internalExaminer, EXAM_ID, SESSION_ID, STU1, validDto as any)).rejects.toThrow(ConflictException);
  });

  it('RBAC guard: verify is staff-only at the guard layer too', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => PracticalMarksController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'T' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(PracticalMarksController.prototype.verifyEvaluation, UserRole.FACULTY))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(PracticalMarksController.prototype.verifyEvaluation, UserRole.STUDENT))).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(PracticalMarksController.prototype.verifyEvaluation, UserRole.EXAMINATION))).toBe(true);
    expect(guard.canActivate(makeCtx(PracticalMarksController.prototype.upsertEvaluation, UserRole.FACULTY))).toBe(true);
  });
});
