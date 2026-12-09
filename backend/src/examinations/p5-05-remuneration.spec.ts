import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  RemunerationBasis,
  RemunerationClaimStatus,
  RemunerationDutyType,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { RemunerationController } from './remuneration.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const accountsUser: AuthUser = { id: 'u-acc-1', email: 'acc@ashoka.edu', role: UserRole.ACCOUNTS, name: 'Accounts Officer', permissions: [] };
const adminUser: AuthUser = { id: 'u-admin-1', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Principal', permissions: [] };
const faculty1: AuthUser = { id: 'u-fac-1', facultyId: '11111111-1111-4111-8111-111111111111', email: 'f1@ashoka.edu', role: UserRole.FACULTY, name: 'Faculty One', permissions: [] };
const faculty2: AuthUser = { id: 'u-fac-2', facultyId: '22222222-2222-4222-8222-222222222222', email: 'f2@ashoka.edu', role: UserRole.FACULTY, name: 'Faculty Two', permissions: [] };

function baseDuty(overrides: Record<string, any> = {}) {
  return {
    id: 'duty-1', examId: 'exam-1', facultyId: '11111111-1111-4111-8111-111111111111', subjectId: 'sub-1', slotId: 'slot-1',
    roomId: 'room-1', role: 'ROOM_INVIGILATOR', status: 'ACCEPTED', date: '2026-12-10', shift: 'Morning',
    slot: { subjectId: 'sub-1' },
    ...overrides,
  };
}
function baseHall(overrides: Record<string, any> = {}) {
  return { id: 'hall-1', slotId: 'slot-1', roomId: 'room-1', submittedByFacultyId: '11111111-1111-4111-8111-111111111111', ...overrides };
}
function evaluatedScripts(count: number) {
  return Array.from({ length: count }, () => ({ status: 'SUBMITTED', totalMarks: 50 }));
}
function baseBatch(overrides: Record<string, any> = {}) {
  return {
    id: 'batch-1', examId: 'exam-1', subjectId: 'sub-1', facultyId: '11111111-1111-4111-8111-111111111111', role: 'EVALUATOR',
    status: 'COMPLETED', conflictFlagged: false, deadline: '2026-12-20', submittedAt: new Date('2026-12-19'),
    scripts: evaluatedScripts(40),
    ...overrides,
  };
}
function baseSession(overrides: Record<string, any> = {}) {
  return {
    id: 'sess-1', examId: 'exam-1', subjectId: 'sub-1', examinerFacultyId: '11111111-1111-4111-8111-111111111111',
    date: '2026-12-15', shift: 'Morning', status: 'COMPLETED',
    ...overrides,
  };
}
function baseClaim(overrides: Record<string, any> = {}) {
  return {
    id: 'claim-1', claimReference: 'RM-2026-ABC123', examId: 'exam-1', facultyId: '11111111-1111-4111-8111-111111111111', subjectId: 'sub-1',
    dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', dutyRole: 'ROOM_INVIGILATOR', dutyDate: '2026-12-10',
    status: RemunerationClaimStatus.SUBMITTED, quantity: 1, unitPaiseSnapshot: null, amountPaise: 75000,
    calculationBasis: RemunerationBasis.MANUAL, rateReference: null, claimNotes: null, reviewRemarks: null,
    reviewedById: null, reviewedByName: null, reviewedAt: null,
    reversedById: null, reversedByName: null, reversedAt: null, reversalReason: null,
    createdById: 'u-fac-1', createdByName: 'Faculty One', createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  };
}

function makeHarness(opts: {
  duty?: any; hall?: any; batch?: any; session?: any; claim?: any; settings?: Record<string, number>;
} = {}) {
  const state = {
    duty: baseDuty(opts.duty ?? {}),
    hall: opts.hall === null ? null : baseHall(opts.hall ?? {}),
    batch: baseBatch(opts.batch ?? {}),
    session: baseSession(opts.session ?? {}),
    claim: opts.claim ? baseClaim(opts.claim) : (null as any),
    history: [] as any[],
  };
  const settings = opts.settings ?? {};
  const tx: any = {
    examination: { findUnique: jest.fn(async () => ({ id: 'exam-1' })) },
    faculty: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
    invigilationDuty: { findUnique: jest.fn(async () => state.duty) },
    hallAttendanceSubmission: { findUnique: jest.fn(async () => state.hall) },
    evaluationBatch: { findUnique: jest.fn(async () => state.batch) },
    practicalSession: { findUnique: jest.fn(async () => state.session) },
    institutionSetting: {
      findUnique: jest.fn(async ({ where }: any) =>
        settings[where.key] !== undefined ? { key: where.key, value: settings[where.key] } : null),
    },
    examinerRemunerationClaim: {
      create: jest.fn(async ({ data }: any) => { state.claim = baseClaim({ ...data }); return state.claim; }),
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.claimReference) return null;
        return state.claim;
      }),
      findMany: jest.fn(async () => (state.claim ? [state.claim] : [])),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!state.claim || state.claim.status !== where.status) return { count: 0 };
        Object.assign(state.claim, data);
        return { count: 1 };
      }),
    },
    examinerRemunerationClaimHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
    notification: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const ctrl = new RemunerationController(prisma, audit);
  return { ctrl, state, tx, audit };
}

describe('P5-05 Examiner Remuneration Management', () => {
  it('invigilation eligibility requires ACCEPTED duty + hall attendance submitted by that examiner', async () => {
    const { ctrl } = makeHarness({ settings: { 'examinerRemuneration.invigilationPerDutyPaise': 75000 } });
    const elig: any = await ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111');
    expect(elig.eligible).toBe(true);
    expect(elig.quantity).toBe(1);
    expect(elig.dutyRole).toBe('ROOM_INVIGILATOR');
    expect(elig.configuredRatePaise).toBe(75000);
    expect(elig.suggestedAmountPaise).toBe(75000);

    const noRate = makeHarness();
    const elig2: any = await noRate.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111');
    expect(elig2.eligible).toBe(true);
    expect(elig2.configuredRatePaise).toBeNull();
    expect(elig2.suggestedAmountPaise).toBeNull();
  });

  it('invigilation ineligible: no hall record, hall by another examiner, no slot, not ACCEPTED, other examiner, other exam', async () => {
    const noHall = makeHarness({ hall: null });
    expect((await noHall.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const otherHall = makeHarness({ hall: { submittedByFacultyId: 'fac-9' } });
    const e2: any = await otherHall.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111');
    expect(e2.eligible).toBe(false);
    expect(e2.reason).toContain('hall attendance');

    const noSlot = makeHarness({ duty: { slotId: null } });
    expect((await noSlot.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const assigned = makeHarness({ duty: { status: 'ASSIGNED' } });
    expect((await assigned.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const otherExaminer = makeHarness({ duty: { facultyId: '22222222-2222-4222-8222-222222222222' } });
    expect((await otherExaminer.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const otherExam = makeHarness({ duty: { examId: 'exam-2' } });
    const e6: any = await otherExam.ctrl.eligibility(examStaff, 'exam-1', 'INVIGILATION', 'duty-1', '11111111-1111-4111-8111-111111111111');
    expect(e6.eligible).toBe(false);
    expect(e6.reason).toContain('does not belong');
  });

  it('evaluation eligibility: COMPLETED batch quantity is the evaluated-script count; suggested amount uses configured rate', async () => {
    const { ctrl } = makeHarness({ settings: { 'examinerRemuneration.evaluationPerScriptPaise': 500 } });
    const elig: any = await ctrl.eligibility(faculty1, 'exam-1', 'EVALUATION', 'batch-1');
    expect(elig.eligible).toBe(true);
    expect(elig.quantity).toBe(40);
    expect(elig.suggestedAmountPaise).toBe(20000);

    const pending = makeHarness({ batch: { status: 'IN_PROGRESS' } });
    expect((await pending.ctrl.eligibility(examStaff, 'exam-1', 'EVALUATION', 'batch-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const conflict = makeHarness({ batch: { conflictFlagged: true } });
    const e3: any = await conflict.ctrl.eligibility(examStaff, 'exam-1', 'EVALUATION', 'batch-1', '11111111-1111-4111-8111-111111111111');
    expect(e3.eligible).toBe(false);
    expect(e3.reason).toContain('conflict');

    const partial = makeHarness({ batch: { scripts: [...evaluatedScripts(3), { status: 'PENDING', totalMarks: null }] } });
    const e4: any = await partial.ctrl.eligibility(examStaff, 'exam-1', 'EVALUATION', 'batch-1', '11111111-1111-4111-8111-111111111111');
    expect(e4.quantity).toBe(3);
  });

  it('practical examiner eligibility requires COMPLETED session naming the examiner', async () => {
    const { ctrl } = makeHarness();
    const elig: any = await ctrl.eligibility(examStaff, 'exam-1', 'PRACTICAL_EXAMINER', 'sess-1', '11111111-1111-4111-8111-111111111111');
    expect(elig.eligible).toBe(true);
    expect(elig.quantity).toBe(1);

    const scheduled = makeHarness({ session: { status: 'SCHEDULED' } });
    expect((await scheduled.ctrl.eligibility(examStaff, 'exam-1', 'PRACTICAL_EXAMINER', 'sess-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const other = makeHarness({ session: { examinerFacultyId: '22222222-2222-4222-8222-222222222222' } });
    expect((await other.ctrl.eligibility(examStaff, 'exam-1', 'PRACTICAL_EXAMINER', 'sess-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);

    const none = makeHarness({ session: { examinerFacultyId: null } });
    expect((await none.ctrl.eligibility(examStaff, 'exam-1', 'PRACTICAL_EXAMINER', 'sess-1', '11111111-1111-4111-8111-111111111111') as any).eligible).toBe(false);
  });

  it('create with configured rate computes amount = rate x quantity and snapshots the unit rate', async () => {
    const { ctrl, state } = makeHarness({ settings: { 'examinerRemuneration.evaluationPerScriptPaise': 500 } });
    const created: any = await ctrl.createClaim(faculty1, 'exam-1', {
      dutyType: RemunerationDutyType.EVALUATION, dutyId: 'batch-1',
    } as any);
    expect(created.status).toBe(RemunerationClaimStatus.SUBMITTED);
    expect(created.calculationBasis).toBe(RemunerationBasis.RATE_CONFIGURED);
    expect(created.unitPaiseSnapshot).toBe(500);
    expect(created.quantity).toBe(40);
    expect(created.amountPaise).toBe(20000);
    expect(state.history).toHaveLength(1);
  });

  it('create with manual amount uses staff/creator-entered amount; invalid manual amount rejected', async () => {
    const { ctrl } = makeHarness();
    const created: any = await ctrl.createClaim(examStaff, 'exam-1', {
      facultyId: '11111111-1111-4111-8111-111111111111', dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 12345,
    } as any);
    expect(created.calculationBasis).toBe(RemunerationBasis.MANUAL);
    expect(created.amountPaise).toBe(12345);
    expect(created.unitPaiseSnapshot).toBeNull();

    const bad = makeHarness();
    await expect(bad.ctrl.createClaim(examStaff, 'exam-1', {
      facultyId: '11111111-1111-4111-8111-111111111111', dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 0,
    } as any)).rejects.toThrow(BadRequestException);
  });

  it('create without configured rate and without manual amount is rejected (no invented rate)', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.createClaim(faculty1, 'exam-1', {
      dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1',
    } as any)).rejects.toThrow(/No institution-approved remuneration rate/);
  });

  it('create for ineligible duty is rejected', async () => {
    const { ctrl } = makeHarness({ hall: null });
    await expect(ctrl.createClaim(faculty1, 'exam-1', {
      dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 1000,
    } as any)).rejects.toThrow(/not eligible/);
  });

  it('duplicate active claim for the same duty is rejected', async () => {
    const { ctrl, tx } = makeHarness();
    tx.examinerRemunerationClaim.findFirst.mockResolvedValueOnce({ id: 'claim-0', claimReference: 'RM-2026-OLD' });
    await expect(ctrl.createClaim(examStaff, 'exam-1', {
      facultyId: '11111111-1111-4111-8111-111111111111', dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 1000,
    } as any)).rejects.toThrow(ConflictException);
  });

  it('faculty creation is forced to own facultyId; staff creation requires facultyId', async () => {
    const { ctrl } = makeHarness();
    const created: any = await ctrl.createClaim(faculty1, 'exam-1', {
      facultyId: '22222222-2222-4222-8222-222222222222', dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 5000,
    } as any);
    expect(created.facultyId).toBe('11111111-1111-4111-8111-111111111111');

    const staff = makeHarness();
    await expect(staff.ctrl.createClaim(examStaff, 'exam-1', {
      dutyType: RemunerationDutyType.INVIGILATION, dutyId: 'duty-1', amountPaise: 5000,
    } as any)).rejects.toThrow(/facultyId is required/);
  });

  it('workflow role gates: EXAMINATION verifies, ACCOUNTS approves money, SUPER_ADMIN reverses', async () => {
    const verify = makeHarness({ claim: {} });
    const underReview: any = await verify.ctrl.transitionClaim(examStaff, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.UNDER_REVIEW,
    } as any);
    expect(underReview.status).toBe(RemunerationClaimStatus.UNDER_REVIEW);

    const accVerify = makeHarness({ claim: {} });
    await expect(accVerify.ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.UNDER_REVIEW,
    } as any)).rejects.toThrow(ForbiddenException);

    const staffApprove = makeHarness({ claim: { status: RemunerationClaimStatus.UNDER_REVIEW } });
    await expect(staffApprove.ctrl.transitionClaim(examStaff, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.APPROVED,
    } as any)).rejects.toThrow(ForbiddenException);

    const accApprove = makeHarness({ claim: { status: RemunerationClaimStatus.UNDER_REVIEW } });
    const approved: any = await accApprove.ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.APPROVED, remarks: 'Amount verified',
    } as any);
    expect(approved.status).toBe(RemunerationClaimStatus.APPROVED);
    expect(approved.reviewedByName).toBe('Accounts Officer');

    const rejected = makeHarness({ claim: { status: RemunerationClaimStatus.UNDER_REVIEW } });
    await expect(rejected.ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.REJECTED,
    } as any)).rejects.toThrow(BadRequestException);
    const rej: any = await rejected.ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.REJECTED, remarks: 'Hall record mismatch',
    } as any);
    expect(rej.status).toBe(RemunerationClaimStatus.REJECTED);

    const reverseAcc = makeHarness({ claim: { status: RemunerationClaimStatus.APPROVED } });
    await expect(reverseAcc.ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.REVERSED, remarks: 'Wrong amount',
    } as any)).rejects.toThrow(ForbiddenException);
    await expect(reverseAcc.ctrl.transitionClaim(adminUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.REVERSED,
    } as any)).rejects.toThrow(BadRequestException);
    const reversed: any = await reverseAcc.ctrl.transitionClaim(adminUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.REVERSED, remarks: 'Wrong amount',
    } as any);
    expect(reversed.status).toBe(RemunerationClaimStatus.REVERSED);
    expect(reversed.reversalReason).toBe('Wrong amount');
  });

  it('invalid jumps are rejected (SUBMITTED cannot skip verification to APPROVED)', async () => {
    const { ctrl } = makeHarness({ claim: {} });
    await expect(ctrl.transitionClaim(accountsUser, 'exam-1', 'claim-1', {
      toStatus: RemunerationClaimStatus.APPROVED,
    } as any)).rejects.toThrow(ConflictException);
  });

  it('RBAC guard: transition is staff-only; student has no access; faculty/ACCOUNTS listing allowed', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => RemunerationController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(RemunerationController.prototype.transitionClaim, UserRole.FACULTY)))
      .toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(RemunerationController.prototype.createClaim, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(RemunerationController.prototype.listClaims, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(RemunerationController.prototype.createClaim, UserRole.FACULTY))).toBe(true);
    expect(guard.canActivate(makeCtx(RemunerationController.prototype.listClaims, UserRole.ACCOUNTS))).toBe(true);
    expect(guard.canActivate(makeCtx(RemunerationController.prototype.summary, UserRole.ACCOUNTS))).toBe(true);
  });

  it('faculty listing/detail/summary are forced to own records; other faculty cannot view', async () => {
    const { ctrl, tx } = makeHarness({ claim: { status: RemunerationClaimStatus.APPROVED, amountPaise: 20000 } });
    await ctrl.listClaims(faculty1, 'exam-1');
    const where = (tx.examinerRemunerationClaim.findMany.mock.calls[0][0] as any).where;
    expect(JSON.stringify(where)).toContain('11111111-1111-4111-8111-111111111111');

    await expect(ctrl.getClaim(faculty2, 'exam-1', 'claim-1')).rejects.toThrow(ForbiddenException);

    const summary: any = await ctrl.summary(accountsUser, 'exam-1');
    expect(summary.totalClaims).toBe(1);
    expect(summary.approvedTotalPaise).toBe(20000);
    expect(summary.byStatus.APPROVED).toEqual({ count: 1, amountPaise: 20000 });
    expect(summary.byDutyType.INVIGILATION).toEqual({ count: 1, amountPaise: 20000 });
  });

  it('malformed (non-UUID) faculty id resolves to a no-match filter instead of a DB UUID error', async () => {
    const { ctrl, tx } = makeHarness({ claim: {} });
    const malformed: AuthUser = { ...faculty1, facultyId: 'not-a-uuid' };
    await ctrl.listClaims(malformed, 'exam-1');
    const where = (tx.examinerRemunerationClaim.findMany.mock.calls[0][0] as any).where;
    expect(JSON.stringify(where)).toContain('00000000-0000-0000-0000-000000000000');
  });
});
