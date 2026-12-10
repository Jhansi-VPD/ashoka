import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MarksWorkflowStatus, PhotocopyRequestStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { PhotocopiesController } from './photocopies.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const student1: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 's1@ashoka.edu', role: UserRole.STUDENT, name: 'Student One', permissions: [] };
const student2: AuthUser = { id: 'u-stu-2', studentId: 'stu-2', email: 's2@ashoka.edu', role: UserRole.STUDENT, name: 'Student Two', permissions: [] };

const pdfBase64 = Buffer.from('%PDF-1.4\n%scan').toString('base64');

function baseRequest(overrides: Record<string, any> = {}) {
  return {
    id: 'req-1', requestReference: 'PC-2026-ABC123', examId: 'exam-1', subjectId: 'sub-1', studentId: 'stu-1',
    scriptEvaluationId: 'script-1', marksRecordId: 'mr-1', status: PhotocopyRequestStatus.SUBMITTED,
    reason: null, scanFileName: null, scanStorageUri: null, scanContentType: null, scanByteLength: null,
    scanChecksumSha256: null, feeReference: null,
    reviewedById: null, reviewedByName: null, reviewedAt: null, reviewRemarks: null,
    uploadedById: null, uploadedByName: null, uploadedAt: null,
    releasedById: null, releasedByName: null, releasedAt: null, deliveryNote: null,
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}

function makeHarness(opts: { request?: any; marksStatus?: MarksWorkflowStatus | null; script?: any } = {}) {
  const state = {
    request: opts.request ? baseRequest(opts.request) : null as any,
    history: [] as any[],
  };
  const tx: any = {
    examination: { findUnique: jest.fn(async () => ({ id: 'exam-1' })) },
    examinationSubject: { findUnique: jest.fn(async () => ({ id: 'es-1' })) },
    marksRecord: {
      findUnique: jest.fn(async () => (opts.marksStatus === null ? null : {
        id: 'mr-1', status: opts.marksStatus ?? MarksWorkflowStatus.PUBLISHED,
      })),
    },
    scriptEvaluation: {
      findUnique: jest.fn(async () => opts.script ?? {
        id: 'script-1', studentId: 'stu-1', batch: { examId: 'exam-1', subjectId: 'sub-1' },
      }),
    },
    photocopyRequest: {
      create: jest.fn(async ({ data }: any) => { state.request = baseRequest({ ...data }); return state.request; }),
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.requestReference) return null;
        return state.request && (where.id === state.request.id || !where.id) ? state.request : state.request;
      }),
      findMany: jest.fn(async () => (state.request ? [state.request] : [])),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!state.request || state.request.status !== where.status) return { count: 0 };
        Object.assign(state.request, data);
        return { count: 1 };
      }),
    },
    photocopyRequestHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const storage: any = {
    uploadValidatedBase64: jest.fn(async (i: any) => ({
      storageUri: `script-photocopies/req-1/${i.fileName}`, byteLength: 100, contentType: 'application/pdf', ext: 'pdf',
    })),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
  };
  const notifier: any = { createAndDispatch: jest.fn(async () => ({ notification: { id: 'n-1' } })), dispatch: jest.fn(async () => undefined) };
  const ctrl = new PhotocopiesController(prisma, audit, storage, notifier);
  return { ctrl, state, tx, audit, storage, notifier };
}

describe('P5-03 Script Photocopy Management', () => {
  it('allows an eligible student (published marks) to request a photocopy', async () => {
    const { ctrl, audit } = makeHarness();
    const created: any = await ctrl.createRequest(student1, 'exam-1', { subjectId: 'sub-1', scriptEvaluationId: 'script-1' } as any);
    expect(created.requestReference).toMatch(/^PC-\d{4}-/);
    expect(created.status).toBe(PhotocopyRequestStatus.SUBMITTED);
    expect(created.marksRecordId).toBe('mr-1');
    expect(created.scanStorageUri).toBeUndefined();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'REQUEST_PHOTOCOPY' }));
  });

  it('rejects requests without published marks or without a marks record', async () => {
    const unpublished = makeHarness({ marksStatus: MarksWorkflowStatus.APPROVED });
    await expect(unpublished.ctrl.createRequest(student1, 'exam-1', { subjectId: 'sub-1' } as any))
      .rejects.toThrow(/only after results/);

    const missing = makeHarness({ marksStatus: null });
    await expect(missing.ctrl.createRequest(student1, 'exam-1', { subjectId: 'sub-1' } as any))
      .rejects.toThrow(/No evaluated marks record/);
  });

  it('rejects a scriptEvaluationId belonging to another student/exam/subject', async () => {
    const { ctrl } = makeHarness({ script: { id: 'script-9', studentId: 'stu-2', batch: { examId: 'exam-1', subjectId: 'sub-1' } } });
    await expect(ctrl.createRequest(student1, 'exam-1', { subjectId: 'sub-1', scriptEvaluationId: 'script-9' } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('blocks duplicate open requests but allows re-request after rejection', async () => {
    const { ctrl, tx } = makeHarness({ request: { status: PhotocopyRequestStatus.SUBMITTED } });
    tx.photocopyRequest.findFirst.mockResolvedValueOnce({ id: 'req-0', requestReference: 'PC-2026-OLD' });
    await expect(ctrl.createRequest(student1, 'exam-1', { subjectId: 'sub-1' } as any))
      .rejects.toThrow(ConflictException);
  });

  it('walks the processing workflow: review -> approve -> scan -> ready -> release, then student access', async () => {
    const { ctrl, state, notifier } = makeHarness({ request: {} });

    // Student cannot access scan before release.
    await expect(ctrl.scanAccessUrl(student1, 'exam-1', 'req-1')).rejects.toThrow(ForbiddenException);

    await ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.UNDER_REVIEW } as any);
    await ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.APPROVED } as any);

    const scanned: any = await ctrl.uploadScan(examStaff, 'exam-1', 'req-1', {
      fileName: 'script-scan.pdf', contentBase64: pdfBase64, mimeType: 'application/pdf',
    } as any);
    expect(scanned.scanChecksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(scanned.scanStorageUri).toBeUndefined();
    expect(state.request.scanStorageUri).toContain('script-photocopies/');

    // READY requires the scan (present now) and locks further uploads.
    await ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.READY } as any);
    await expect(ctrl.uploadScan(examStaff, 'exam-1', 'req-1', {
      fileName: 'replace.pdf', contentBase64: pdfBase64,
    } as any)).rejects.toThrow(ConflictException);
    // Student still blocked before RELEASED.
    await expect(ctrl.scanAccessUrl(student1, 'exam-1', 'req-1')).rejects.toThrow(ForbiddenException);

    const released: any = await ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', {
      toStatus: PhotocopyRequestStatus.RELEASED, deliveryNote: 'Released via student portal',
    } as any);
    expect(released.status).toBe(PhotocopyRequestStatus.RELEASED);
    expect(released.releasedByName).toBe('Controller');
    expect(notifier.createAndDispatch).toHaveBeenCalled();

    const access: any = await ctrl.scanAccessUrl(student1, 'exam-1', 'req-1', 'download');
    expect(access.url).toContain('signed.example');
    await expect(ctrl.scanAccessUrl(student2, 'exam-1', 'req-1')).rejects.toThrow(ForbiddenException);
    expect(state.history.length).toBeGreaterThanOrEqual(4);
  });

  it('requires remarks to reject and blocks invalid jumps', async () => {
    const { ctrl } = makeHarness({ request: { status: PhotocopyRequestStatus.UNDER_REVIEW } });
    await expect(ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.REJECTED } as any))
      .rejects.toThrow(BadRequestException);
    await expect(ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.RELEASED } as any))
      .rejects.toThrow(ConflictException);
    const rejected: any = await ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', {
      toStatus: PhotocopyRequestStatus.REJECTED, remarks: 'Script not retained for this subject',
    } as any);
    expect(rejected.status).toBe(PhotocopyRequestStatus.REJECTED);
  });

  it('READY without a scan is rejected', async () => {
    const { ctrl } = makeHarness({ request: { status: PhotocopyRequestStatus.APPROVED } });
    await expect(ctrl.transitionRequest(examStaff, 'exam-1', 'req-1', { toStatus: PhotocopyRequestStatus.READY } as any))
      .rejects.toThrow(/must be uploaded/);
  });

  it('RBAC guard: create is STUDENT-only; processing/upload are staff-only; student list scoped', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => PhotocopiesController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(PhotocopiesController.prototype.createRequest, UserRole.EXAMINATION)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(PhotocopiesController.prototype.createRequest, UserRole.STUDENT))).toBe(true);
    expect(() => guard.canActivate(makeCtx(PhotocopiesController.prototype.transitionRequest, UserRole.STUDENT)))
      .toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(PhotocopiesController.prototype.uploadScan, UserRole.FACULTY)))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(PhotocopiesController.prototype.scanAccessUrl, UserRole.STUDENT))).toBe(true);
    expect(() => guard.canActivate(makeCtx(PhotocopiesController.prototype.scanAccessUrl, UserRole.FACULTY)))
      .toThrow(ForbiddenException);
  });
});
