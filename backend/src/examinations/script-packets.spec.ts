import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ScriptPacketsController } from './script-packets.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const faculty1: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. One', permissions: [] };
const faculty2: AuthUser = { id: 'u-fac-2', facultyId: 'fac-2', email: 'fac2@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Two', permissions: [] };

function makeHarness() {
  const batches: Record<string, any> = {
    'batch-1': {
      id: 'batch-1', examId: 'exam-1', subjectId: 'sub-1', facultyId: 'fac-1', role: 'EVALUATOR',
      scriptCount: 10, deadline: '2099-01-01', status: 'ASSIGNED',
      subject: { id: 'sub-1', code: 'CS301' },
      faculty: { id: 'fac-1', name: 'Prof. One', facultyCode: 'FAC-001' },
    },
    'batch-2': {
      id: 'batch-2', examId: 'exam-1', subjectId: 'sub-1', facultyId: 'fac-2', role: 'EVALUATOR',
      scriptCount: 5, deadline: '2099-01-01', status: 'ASSIGNED',
      subject: { id: 'sub-1', code: 'CS301' },
      faculty: { id: 'fac-2', name: 'Prof. Two', facultyCode: 'FAC-002' },
    },
  };
  const state = { packets: [] as any[], history: [] as any[] };
  let seq = 0;
  const withBatch = (p: any) => ({ ...p, batch: batches[p.batchId] });
  const tx: any = {
    evaluationBatch: { findUnique: jest.fn(async ({ where }: any) => batches[where.id] ?? null) },
    faculty: {
      findUnique: jest.fn(async ({ where }: any) => (where.id === 'fac-1' ? { name: 'Prof. One' } : where.id === 'fac-2' ? { name: 'Prof. Two' } : null)),
    },
    scriptPacket: {
      findMany: jest.fn(async ({ where }: any = {}) => state.packets.filter((p) => !where?.batchId || p.batchId === where.batchId).map(withBatch)),
      findUnique: jest.fn(async ({ where }: any) => {
        const p = state.packets.find((x) => x.id === where.id);
        return p ? withBatch(p) : null;
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => {
        const p = state.packets.find((x) => x.id === where.id);
        if (!p) throw new Error('not found');
        return { ...withBatch(p), history: state.history.filter((h) => h.packetId === p.id) };
      }),
      create: jest.fn(async ({ data }: any) => {
        seq += 1;
        const row = { id: `pk-${seq}`, ...data, dispatchedById: null, dispatchedByName: null, dispatchedAt: null, receivedByFacultyId: null, receivedByName: null, receivedAt: null, returnedById: null, returnedByName: null, returnedAt: null, flagReason: null, createdAt: new Date(), updatedAt: new Date() };
        state.packets.push(row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const p = state.packets.find((x) => x.id === where.id);
        if (!p || p.status !== where.status) return { count: 0 };
        const { receivedByFaculty, ...rest } = data;
        Object.assign(p, rest);
        if (receivedByFaculty?.connect?.id) p.receivedByFacultyId = receivedByFaculty.connect.id;
        return { count: 1 };
      }),
    },
    scriptPacketHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const dispatcher: any = { createAndDispatch: jest.fn(async () => ({})), dispatch: jest.fn(async () => ({})) };
  const ctrl = new ScriptPacketsController(prisma, audit, dispatcher);
  return { ctrl, state, tx, audit, dispatcher, prisma };
}

describe('Script Packet Custody (Enhancement P4)', () => {
  it('creates packets within the batch script total and rejects over-allocation and duplicates', async () => {
    const { ctrl, state } = makeHarness();
    const p1: any = await ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-A', scriptCount: 6 } as any);
    expect(p1.status).toBe('CREATED');
    expect(p1.examId).toBe('exam-1');
    expect(state.history[0].action).toBe('CREATED');

    await expect(ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-B', scriptCount: 5 } as any))
      .rejects.toThrow(ConflictException);
    await expect(ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-A', scriptCount: 1 } as any))
      .rejects.toThrow(ConflictException);
    await expect(ctrl.createPacket(examStaff, 'batch-404', { packetReference: 'PKT-C', scriptCount: 1 } as any))
      .rejects.toThrow('Evaluation batch not found');
  });

  it('walks CREATED -> DISPATCHED (staff) -> RECEIVED (assigned examiner) -> RETURNED (staff) with history and notification', async () => {
    const { ctrl, state, dispatcher } = makeHarness();
    const p: any = await ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-A', scriptCount: 4 } as any);

    await expect(ctrl.transitionPacket(faculty1, p.id, { toStatus: 'DISPATCHED' } as any)).rejects.toThrow(ForbiddenException);

    const dispatched: any = await ctrl.transitionPacket(examStaff, p.id, { toStatus: 'DISPATCHED' } as any);
    expect(dispatched.status).toBe('DISPATCHED');
    expect(dispatched.dispatchedByName).toBe('Controller');
    expect(dispatched.dispatchedAt).toBeTruthy();
    expect(dispatcher.createAndDispatch).toHaveBeenCalledWith(expect.objectContaining({
      targetFacultyIds: ['fac-1'],
      title: expect.stringContaining('PKT-A'),
    }));

    const received: any = await ctrl.transitionPacket(faculty1, p.id, { toStatus: 'RECEIVED' } as any);
    expect(received.status).toBe('RECEIVED');
    expect(state.packets[0].receivedByFacultyId).toBe('fac-1');
    expect(state.packets[0].receivedByName).toBe('Prof. One');

    const returned: any = await ctrl.transitionPacket(examStaff, p.id, { toStatus: 'RETURNED' } as any);
    expect(returned.status).toBe('RETURNED');
    expect(returned.returnedAt).toBeTruthy();
    expect(state.history.map((h) => h.toStatus)).toEqual(['CREATED', 'DISPATCHED', 'RECEIVED', 'RETURNED']);
  });

  it('flags missing/damaged packets only with a reason and rejects invalid jumps', async () => {
    const { ctrl } = makeHarness();
    const p: any = await ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-A', scriptCount: 2 } as any);
    await expect(ctrl.transitionPacket(examStaff, p.id, { toStatus: 'RETURNED' } as any)).rejects.toThrow(ConflictException);
    await expect(ctrl.transitionPacket(examStaff, p.id, { toStatus: 'FLAGGED' } as any)).rejects.toThrow(BadRequestException);
    const flagged: any = await ctrl.transitionPacket(faculty1, p.id, { toStatus: 'FLAGGED', flagReason: 'Seal broken, 1 script missing' } as any);
    expect(flagged.status).toBe('FLAGGED');
    expect(flagged.flagReason).toContain('Seal broken');
    await expect(ctrl.transitionPacket(faculty1, p.id, { toStatus: 'DISPATCHED' } as any)).rejects.toThrow(ForbiddenException);
    const redispatched: any = await ctrl.transitionPacket(examStaff, p.id, { toStatus: 'DISPATCHED' } as any);
    expect(redispatched.status).toBe('DISPATCHED');
    expect(redispatched.flagReason).toBeNull();
  });

  it('scopes packet reads to the owning examiner; other examiners get no access', async () => {
    const { ctrl } = makeHarness();
    const p: any = await ctrl.createPacket(examStaff, 'batch-1', { packetReference: 'PKT-A', scriptCount: 2 } as any);
    await expect(ctrl.listPackets(faculty2, 'batch-1')).rejects.toThrow(ForbiddenException);
    await expect(ctrl.getPacket(faculty2, p.id)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.transitionPacket(faculty2, p.id, { toStatus: 'FLAGGED', flagReason: 'x' } as any)).rejects.toThrow(ForbiddenException);
    const mine: any = await ctrl.listPackets(faculty1, 'batch-1');
    expect(mine.length).toBe(1);
    const staffView: any = await ctrl.getPacket(examStaff, p.id);
    expect(staffView.packetReference).toBe('PKT-A');
  });

  it('RBAC guard: packet creation is staff-only', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => ScriptPacketsController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'T' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(ScriptPacketsController.prototype.createPacket, UserRole.FACULTY))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ScriptPacketsController.prototype.createPacket, UserRole.STUDENT))).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ScriptPacketsController.prototype.createPacket, UserRole.EXAMINATION))).toBe(true);
    expect(guard.canActivate(makeCtx(ScriptPacketsController.prototype.transitionPacket, UserRole.FACULTY))).toBe(true);
  });
});
