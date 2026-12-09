import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GraceMarkRequestStatus, MarksWorkflowStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { GraceMarksController } from './grace-marks.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const adminUser: AuthUser = { id: 'u-admin-1', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Principal', permissions: [] };
const student1: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 's1@ashoka.edu', role: UserRole.STUDENT, name: 'Student One', permissions: [] };

function baseMarks(overrides: Record<string, any> = {}) {
  return {
    id: 'mr-1', examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-1',
    marksObtained: 37, maxMarks: 100, grade: 'F', gradePoints: 0, passed: false,
    resultCase: 'PRESENT', malpracticeFlag: false, withheldFlag: false,
    status: MarksWorkflowStatus.DRAFT, originalMarks: null, remarks: null,
    ...overrides,
  };
}
function baseRequest(overrides: Record<string, any> = {}) {
  return {
    id: 'grace-1', requestReference: 'GM-2026-ABC123', examId: 'exam-1', subjectId: 'sub-1', studentId: 'stu-1',
    marksRecordId: 'mr-1', status: GraceMarkRequestStatus.REQUESTED, regulationReference: null,
    passingMarksSnapshot: 40, originalMarks: 37, requiredGraceMarks: 3, requestedGraceMarks: 3,
    adjustedMarks: null, resultingGrade: null, resultingPassed: null, reason: null,
    reviewRemarks: null, reviewedById: null, reviewedByName: null, reviewedAt: null,
    appliedById: null, appliedByName: null, appliedAt: null,
    reversedById: null, reversedByName: null, reversedAt: null, reversalReason: null,
    createdById: 'u-exam-1', createdByName: 'Controller', createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  };
}

function makeHarness(opts: { marks?: any; request?: any; passingMarks?: number } = {}) {
  const state = {
    marks: (opts.marks === null ? null : baseMarks(opts.marks ?? {})) as any,
    request: opts.request ? baseRequest(opts.request) : null as any,
    history: [] as any[],
  };
  const tx: any = {
    examination: {
      findUnique: jest.fn(async () => ({ id: 'exam-1', defaultPassingMarks: 40, defaultMaxMarks: 100 })),
    },
    examinationSubject: {
      findUnique: jest.fn(async () => ({ passingMarks: opts.passingMarks ?? 40, maximumMarks: 100 })),
    },
    marksRecord: {
      findUnique: jest.fn(async () => state.marks),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!state.marks || state.marks.id !== where.id || state.marks.marksObtained !== where.marksObtained || state.marks.status !== where.status) {
          return { count: 0 };
        }
        Object.assign(state.marks, data);
        return { count: 1 };
      }),
    },
    institutionSetting: { findUnique: jest.fn(async () => null) },
    graceMarkRequest: {
      create: jest.fn(async ({ data }: any) => { state.request = baseRequest({ ...data }); return state.request; }),
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.requestReference) return null;
        return state.request;
      }),
      findMany: jest.fn(async () => (state.request ? [state.request] : [])),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!state.request || state.request.status !== where.status) return { count: 0 };
        Object.assign(state.request, data);
        return { count: 1 };
      }),
    },
    graceMarkRequestHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const ctrl = new GraceMarksController(prisma, audit);
  return { ctrl, state, tx, audit };
}

describe('P5-04 Grace Marks Management', () => {
  it('eligibility derives shortfall from existing passing marks (37/100, pass 40 -> grace 3)', async () => {
    const { ctrl } = makeHarness();
    const elig: any = await ctrl.eligibility(examStaff, 'exam-1', 'stu-1', 'sub-1');
    expect(elig.eligible).toBe(true);
    expect(elig.requiredGraceMarks).toBe(3);
    expect(elig.originalMarks).toBe(37);
    expect(elig.passingMarks).toBe(40);
  });

  it('ineligible: already passing, malpractice/withheld flags, non-present case, published marks', async () => {
    const passing = makeHarness({ marks: { marksObtained: 55, grade: 'B', passed: true } });
    const e1: any = await passing.ctrl.eligibility(examStaff, 'exam-1', 'stu-1', 'sub-1');
    expect(e1.eligible).toBe(false);
    await expect(passing.ctrl.createRequest(examStaff, 'exam-1', { studentId: 'stu-1', subjectId: 'sub-1' } as any))
      .rejects.toThrow(/not eligible/);

    const mp = makeHarness({ marks: { malpracticeFlag: true, withheldFlag: true, resultCase: 'WITHHELD' } });
    const e2: any = await mp.ctrl.eligibility(examStaff, 'exam-1', 'stu-1', 'sub-1');
    expect(e2.eligible).toBe(false);
    expect(e2.reason).toContain('malpractice');

    const pub = makeHarness({ marks: { status: MarksWorkflowStatus.PUBLISHED } });
    await expect(pub.ctrl.createRequest(examStaff, 'exam-1', { studentId: 'stu-1', subjectId: 'sub-1' } as any))
      .rejects.toThrow(/correction workflow/);
  });

  it('caps requested grace at the exact shortfall and at max marks', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.createRequest(examStaff, 'exam-1', {
      studentId: 'stu-1', subjectId: 'sub-1', requestedGraceMarks: 10,
    } as any)).rejects.toThrow(/exceeds the shortfall/);
    const ok: any = await ctrl.createRequest(examStaff, 'exam-1', {
      studentId: 'stu-1', subjectId: 'sub-1', requestedGraceMarks: 2,
    } as any);
    expect(ok.requestedGraceMarks).toBe(2);
    expect(ok.requiredGraceMarks).toBe(3);
  });

  it('duplicate active request is rejected', async () => {
    const { ctrl, tx } = makeHarness();
    tx.graceMarkRequest.findFirst.mockResolvedValueOnce({ id: 'grace-0', requestReference: 'GM-2026-OLD' });
    await expect(ctrl.createRequest(examStaff, 'exam-1', { studentId: 'stu-1', subjectId: 'sub-1' } as any))
      .rejects.toThrow(ConflictException);
  });

  it('approval is SUPER_ADMIN-only; staff approval attempt is forbidden', async () => {
    const { ctrl } = makeHarness({ request: {} });
    await expect(ctrl.transitionRequest(examStaff, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.APPROVED } as any))
      .rejects.toThrow(ForbiddenException);
    const approved: any = await ctrl.transitionRequest(adminUser, 'exam-1', 'grace-1', {
      toStatus: GraceMarkRequestStatus.APPROVED, remarks: 'Regulation verified',
    } as any);
    expect(approved.status).toBe(GraceMarkRequestStatus.APPROVED);
    expect(approved.reviewedByName).toBe('Principal');
  });

  it('apply adjusts marks to exactly the passing threshold, recomputes grade, preserves original', async () => {
    const { ctrl, state } = makeHarness({ request: { status: GraceMarkRequestStatus.APPROVED } });
    const applied: any = await ctrl.transitionRequest(examStaff, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.APPLIED } as any);
    expect(applied.status).toBe(GraceMarkRequestStatus.APPLIED);
    expect(applied.adjustedMarks).toBe(40);
    expect(applied.resultingGrade).toBe('C');
    expect(applied.resultingPassed).toBe(true);
    expect(state.marks.marksObtained).toBe(40);
    expect(state.marks.originalMarks).toBe(37);
    expect(state.marks.grade).toBe('C');
    expect(state.marks.passed).toBe(true);
  });

  it('apply is blocked when marks have moved on (status or value changed)', async () => {
    const moved = makeHarness({ request: { status: GraceMarkRequestStatus.APPROVED }, marks: { status: MarksWorkflowStatus.SUBMITTED } });
    await expect(moved.ctrl.transitionRequest(examStaff, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.APPLIED } as any))
      .rejects.toThrow(ConflictException);

    const changed = makeHarness({ request: { status: GraceMarkRequestStatus.APPROVED }, marks: { marksObtained: 39 } });
    await expect(changed.ctrl.transitionRequest(examStaff, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.APPLIED } as any))
      .rejects.toThrow(/changed since the request/);
  });

  it('reversal by SUPER_ADMIN restores original marks and recomputes grade', async () => {
    const { ctrl, state } = makeHarness({
      request: { status: GraceMarkRequestStatus.APPLIED, adjustedMarks: 40, resultingGrade: 'C', resultingPassed: true },
      marks: { marksObtained: 40, grade: 'C', passed: true, originalMarks: 37 },
    });
    await expect(ctrl.transitionRequest(examStaff, 'exam-1', 'grace-1', {
      toStatus: GraceMarkRequestStatus.REVERSED, remarks: 'Applied in error',
    } as any)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.transitionRequest(adminUser, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.REVERSED } as any))
      .rejects.toThrow(BadRequestException);
    const reversed: any = await ctrl.transitionRequest(adminUser, 'exam-1', 'grace-1', {
      toStatus: GraceMarkRequestStatus.REVERSED, remarks: 'Applied in error',
    } as any);
    expect(reversed.status).toBe(GraceMarkRequestStatus.REVERSED);
    expect(state.marks.marksObtained).toBe(37);
    expect(state.marks.grade).toBe('F');
    expect(state.marks.passed).toBe(false);
    expect(state.marks.originalMarks).toBe(37);
  });

  it('invalid jumps are rejected', async () => {
    const { ctrl } = makeHarness({ request: {} });
    await expect(ctrl.transitionRequest(adminUser, 'exam-1', 'grace-1', { toStatus: GraceMarkRequestStatus.APPLIED } as any))
      .rejects.toThrow(ConflictException);
  });

  it('RBAC guard: create/transition are staff-only; eligibility/list allow student (own scope in service)', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => GraceMarksController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(GraceMarksController.prototype.createRequest, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(GraceMarksController.prototype.transitionRequest, UserRole.FACULTY)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(GraceMarksController.prototype.listRequests, UserRole.STUDENT))).toBe(true);
    expect(guard.canActivate(makeCtx(GraceMarksController.prototype.createRequest, UserRole.EXAMINATION))).toBe(true);
  });

  it('student listing is forced to own records', async () => {
    const { ctrl, tx } = makeHarness({ request: {} });
    await ctrl.listRequests(student1, 'exam-1');
    const where = (tx.graceMarkRequest.findMany.mock.calls[0][0] as any).where;
    expect(JSON.stringify(where)).toContain('stu-1');
  });
});
