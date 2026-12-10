import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExaminationSessionStatus, Prisma, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ExaminationSessionsController } from './examination-sessions.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };

function baseSession(overrides: Record<string, any> = {}) {
  return {
    id: 'session-1', name: 'Odd Semester 2026', description: null, sessionType: 'SEMESTER',
    academicYearId: 'ay-1', semesterId: 'sem-3',
    startDate: new Date('2026-07-01'), endDate: new Date('2026-12-31'),
    status: ExaminationSessionStatus.DRAFT, createdById: 'u-exam-1', createdByName: 'Controller',
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}

function makeHarness(opts: { session?: any; examCount?: number; exam?: any; dupOnCreate?: boolean } = {}) {
  const state = {
    session: opts.session ? baseSession(opts.session) : null as any,
    exam: opts.exam ?? { id: 'exam-1', sessionId: null, status: 'DRAFT' },
    examCount: opts.examCount ?? 0,
  };
  const prisma: any = {
    academicYear: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'ay-1' ? { id: 'ay-1' } : null)) },
    semester: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'sem-3' ? { id: 'sem-3' } : null)) },
    examinationSession: {
      create: jest.fn(async ({ data }: any) => {
        if (opts.dupOnCreate) {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });
        }
        state.session = baseSession({ ...data, startDate: new Date(data.startDate), endDate: new Date(data.endDate) });
        return state.session;
      }),
      findUnique: jest.fn(async () => state.session),
      findMany: jest.fn(async () => (state.session ? [state.session] : [])),
      update: jest.fn(async ({ data }: any) => { Object.assign(state.session, data); return state.session; }),
      delete: jest.fn(async () => state.session),
    },
    examination: {
      findUnique: jest.fn(async () => state.exam),
      update: jest.fn(async ({ data }: any) => { Object.assign(state.exam, data); return state.exam; }),
      count: jest.fn(async () => state.examCount),
    },
  };
  const audit: any = { log: jest.fn(async () => undefined) };
  const ctrl = new ExaminationSessionsController(prisma, audit);
  return { ctrl, state, prisma, audit };
}

const createPayload = {
  name: 'Odd Semester 2026', academicYearId: 'ay-1', semesterId: 'sem-3',
  startDate: '2026-07-01', endDate: '2026-12-31',
} as any;

describe('P4-01 Examination Session Master', () => {
  it('creates a DRAFT session and audits it', async () => {
    const { ctrl, audit } = makeHarness();
    const created: any = await ctrl.createSession(examStaff, createPayload);
    expect(created.status).toBe(ExaminationSessionStatus.DRAFT);
    expect(created.name).toBe('Odd Semester 2026');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE_EXAMINATION_SESSION' }));
  });

  it('rejects inverted date ranges and duplicate session names (P2002 -> 409)', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.createSession(examStaff, { ...createPayload, endDate: '2026-01-01' })).rejects.toThrow(BadRequestException);
    const dup = makeHarness({ dupOnCreate: true });
    await expect(dup.ctrl.createSession(examStaff, createPayload)).rejects.toThrow(ConflictException);
  });

  it('blocks deletion while examinations are associated, allows it when unlinked', async () => {
    const blocked = makeHarness({ session: {}, examCount: 2 });
    await expect(blocked.ctrl.deleteSession(examStaff, 'session-1')).rejects.toThrow(ConflictException);

    const free = makeHarness({ session: {}, examCount: 0 });
    await expect(free.ctrl.deleteSession(examStaff, 'session-1')).resolves.toEqual(
      expect.objectContaining({ message: expect.stringContaining('deleted') }),
    );
  });

  it('enforces lifecycle: activate from DRAFT, deactivate blocked by in-flight examinations', async () => {
    const { ctrl, state } = makeHarness({ session: {}, examCount: 1 });
    const active: any = await ctrl.activateSession(examStaff, 'session-1');
    expect(active.status).toBe(ExaminationSessionStatus.ACTIVE);
    await expect(ctrl.activateSession(examStaff, 'session-1')).rejects.toThrow(ConflictException);
    await expect(ctrl.deactivateSession(examStaff, 'session-1')).rejects.toThrow(ConflictException);
    state.examCount = 0;
    const inactive: any = await ctrl.deactivateSession(examStaff, 'session-1');
    expect(inactive.status).toBe(ExaminationSessionStatus.INACTIVE);
  });

  it('associates examinations, blocks locked/already-associated, and guards detach', async () => {
    const locked = makeHarness({ session: { status: ExaminationSessionStatus.LOCKED } });
    await expect(locked.ctrl.associateExamWithSession(examStaff, 'exam-1', { sessionId: 'session-1' })).rejects.toThrow(ConflictException);

    const { ctrl, state } = makeHarness({ session: {} });
    const linked: any = await ctrl.associateExamWithSession(examStaff, 'exam-1', { sessionId: 'session-1' });
    expect(linked.sessionId).toBe('session-1');
    // Re-associating the SAME session is idempotent; a different one conflicts.
    await expect(ctrl.associateExamWithSession(examStaff, 'exam-1', { sessionId: 'session-1' })).resolves.toBeTruthy();
    state.exam.sessionId = 'session-other';
    await expect(ctrl.associateExamWithSession(examStaff, 'exam-1', { sessionId: 'session-1' })).rejects.toThrow(ConflictException);

    state.exam.status = 'REGISTRATION_OPEN';
    await expect(ctrl.detachExamFromSession(examStaff, 'exam-1')).rejects.toThrow(ConflictException);
    state.exam.status = 'DRAFT';
    const detached: any = await ctrl.detachExamFromSession(examStaff, 'exam-1');
    expect(detached.sessionId).toBeNull();
  });

  it('rejects invalid status filters on listing', async () => {
    const { ctrl } = makeHarness({ session: {} });
    await expect(ctrl.listSessions('NOPE')).rejects.toThrow(BadRequestException);
  });

  it('enforces RBAC: create is EXAMINATION-only, list forbids STUDENT', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => ExaminationSessionsController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(ExaminationSessionsController.prototype.createSession, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ExaminationSessionsController.prototype.createSession, UserRole.EXAMINATION))).toBe(true);
    expect(() => guard.canActivate(makeCtx(ExaminationSessionsController.prototype.listSessions, UserRole.FACULTY)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ExaminationSessionsController.prototype.listSessions, UserRole.SUPER_ADMIN))).toBe(true);
    expect(() => guard.canActivate(makeCtx(ExaminationSessionsController.prototype.deleteSession, UserRole.SUPER_ADMIN)))
      .toThrow(ForbiddenException);
  });
});
