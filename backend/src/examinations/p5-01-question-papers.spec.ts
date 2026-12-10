import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { QuestionPaperStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { QuestionPapersController } from './question-papers.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const adminUser: AuthUser = { id: 'u-admin-1', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Principal', permissions: [] };
const setterFaculty: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Setter', permissions: [] };
const otherFaculty: AuthUser = { id: 'u-fac-2', facultyId: 'fac-2', email: 'fac2@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Other', permissions: [] };
const studentUser: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 'stu@ashoka.edu', role: UserRole.STUDENT, name: 'Student', permissions: [] };

const pdfBase64 = Buffer.from('%PDF-1.4\n%fake-content').toString('base64');

function basePaper(overrides: Record<string, any> = {}) {
  return {
    id: 'paper-1', examId: 'exam-1', subjectId: 'sub-1', slotId: 'slot-1', title: null,
    setterFacultyId: 'fac-1', status: QuestionPaperStatus.DRAFT,
    createdById: 'u-fac-1', createdByName: 'Prof. Setter',
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}
function baseVersion(overrides: Record<string, any> = {}) {
  return {
    id: 'ver-1', paperId: 'paper-1', versionNumber: 1, fileName: 'paper.pdf',
    storageUri: 'question-papers/paper-1/paper.pdf', contentType: 'application/pdf', byteLength: 100,
    checksumSha256: 'abc123', status: QuestionPaperStatus.DRAFT, remarks: null,
    submittedById: null, submittedByName: null, submittedAt: null,
    reviewedById: null, reviewedByName: null, reviewedAt: null,
    approvedById: null, approvedByName: null, approvedAt: null, rejectedReason: null,
    createdById: 'u-fac-1', createdByName: 'Prof. Setter',
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}

function makeHarness(opts: { paper?: any; versions?: any[]; allocated?: boolean; uploadError?: Error } = {}) {
  const state = {
    paper: opts.paper ? basePaper(opts.paper) : null as any,
    versions: (opts.versions ?? []) as any[],
    history: [] as any[],
  };
  const tx: any = {
    examination: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'exam-1' ? { id: 'exam-1', branchId: 'br-1' } : null)) },
    examinationSubject: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.examId_subjectId.subjectId === 'sub-1' ? { id: 'es-1' } : null),
    },
    examTimetableSlot: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 'slot-1' ? { id: 'slot-1', examId: 'exam-1', subjectId: 'sub-1' } : { id: 'slot-2', examId: 'exam-2', subjectId: 'sub-1' }),
    },
    facultyAllocation: {
      findFirst: jest.fn(async () => (opts.allocated === false ? null : { id: 'alloc-1' })),
    },
    questionPaper: {
      create: jest.fn(async ({ data }: any) => { state.paper = basePaper({ ...data }); return state.paper; }),
      findUnique: jest.fn(async () => {
        if (!state.paper) return null;
        return { ...state.paper, versions: [...state.versions].sort((a, b) => b.versionNumber - a.versionNumber), history: state.history };
      }),
      findMany: jest.fn(async () => (state.paper ? [{ ...state.paper, versions: state.versions }] : [])),
      update: jest.fn(async ({ data }: any) => { Object.assign(state.paper, data); return state.paper; }),
    },
    questionPaperVersion: {
      create: jest.fn(async ({ data }: any) => {
        const row = baseVersion({ ...data, id: `ver-${state.versions.length + 1}` });
        state.versions.push(row);
        return row;
      }),
      findFirst: jest.fn(async () => [...state.versions].sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null),
      findUnique: jest.fn(async ({ where }: any) => state.versions.find((v) => v.id === where.id) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const v = state.versions.find((x) => x.id === where.id);
        if (!v || v.status !== where.status) return { count: 0 };
        Object.assign(v, data);
        return { count: 1 };
      }),
    },
    questionPaperHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async () => undefined) };
  const storage: any = {
    uploadValidatedBase64: jest.fn(async (i: any) => {
      if (opts.uploadError) throw opts.uploadError;
      return { storageUri: `question-papers/paper-1/${i.fileName}`, byteLength: 100, contentType: 'application/pdf', ext: 'pdf' };
    }),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
  };
  const ctrl = new QuestionPapersController(prisma, audit, storage);
  return { ctrl, state, tx, audit, storage, prisma };
}

describe('P5-01 Question Paper Security & Moderation', () => {
  it('creates a paper for an allocated faculty setter and rejects unallocated faculty', async () => {
    const ok = makeHarness();
    const created: any = await ok.ctrl.createPaper(setterFaculty, 'exam-1', { subjectId: 'sub-1', slotId: 'slot-1' } as any);
    expect(created.setterFacultyId).toBe('fac-1');
    expect(created.status).toBe(QuestionPaperStatus.DRAFT);
    expect(ok.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE_QUESTION_PAPER' }));

    const denied = makeHarness({ allocated: false });
    await expect(denied.ctrl.createPaper(setterFaculty, 'exam-1', { subjectId: 'sub-1' } as any))
      .rejects.toThrow(ForbiddenException);
  });

  it('rejects cross-examination slots and subjects outside the examination', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.createPaper(setterFaculty, 'exam-1', { subjectId: 'sub-1', slotId: 'slot-2' } as any))
      .rejects.toThrow(BadRequestException);
    await expect(ctrl.createPaper(setterFaculty, 'exam-1', { subjectId: 'sub-x' } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('uploads version 1 with checksum, blocks uploads while SUBMITTED, and never returns storageUri', async () => {
    const { ctrl, state } = makeHarness({ paper: {}, versions: [] });
    const v1: any = await ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper.pdf', contentBase64: pdfBase64, mimeType: 'application/pdf',
    } as any);
    expect(v1.versionNumber).toBe(1);
    expect(v1.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(v1.storageUri).toBeUndefined();
    expect(state.versions[0].storageUri).toContain('question-papers/');

    state.versions[0].status = QuestionPaperStatus.SUBMITTED;
    await expect(ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper2.pdf', contentBase64: pdfBase64,
    } as any)).rejects.toThrow(ConflictException);
  });

  it('propagates storage validation failures (invalid file) as BadRequest', async () => {
    const { ctrl } = makeHarness({ paper: {}, versions: [], uploadError: new BadRequestException('Invalid PDF file content') });
    await expect(ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'bad.pdf', contentBase64: pdfBase64,
    } as any)).rejects.toThrow(BadRequestException);
  });

  it('enforces the moderation workflow and role gates', async () => {
    const { ctrl, state, audit } = makeHarness({ paper: {}, versions: [baseVersion()] });

    // Setter submits.
    await ctrl.transitionPaper(setterFaculty, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.SUBMITTED } as any);
    expect(state.versions[0].status).toBe(QuestionPaperStatus.SUBMITTED);
    expect(state.versions[0].submittedByName).toBe('Prof. Setter');

    // Setter cannot self-moderate.
    await expect(ctrl.transitionPaper(setterFaculty, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.UNDER_REVIEW } as any))
      .rejects.toThrow(ForbiddenException);

    // Controller starts review.
    const reviewing: any = await ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.UNDER_REVIEW } as any);
    expect(reviewing.status).toBe(QuestionPaperStatus.UNDER_REVIEW);
    expect(state.versions[0].reviewedByName).toBe('Controller');

    // Revision requires remarks.
    await expect(ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.REVISION_REQUIRED } as any))
      .rejects.toThrow(BadRequestException);
    await ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', {
      toStatus: QuestionPaperStatus.REVISION_REQUIRED, remarks: 'Fix Q3 ambiguity',
    } as any);
    expect(state.versions[0].remarks).toBe('Fix Q3 ambiguity');

    // New version allowed after revision request; numbering increments.
    const v2: any = await ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper-v2.pdf', contentBase64: pdfBase64,
    } as any);
    expect(v2.versionNumber).toBe(2);

    // Walk v2 to approval: EXAMINATION cannot finally approve.
    await ctrl.transitionPaper(setterFaculty, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.SUBMITTED } as any);
    await ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.UNDER_REVIEW } as any);
    await expect(ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.APPROVED } as any))
      .rejects.toThrow(ForbiddenException);
    const approved: any = await ctrl.transitionPaper(adminUser, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.APPROVED } as any);
    expect(approved.status).toBe(QuestionPaperStatus.APPROVED);
    const v2row = state.versions.find((v) => v.versionNumber === 2);
    expect(v2row.approvedByName).toBe('Principal');
    expect(v2row.approvedAt).toBeTruthy();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'TRANSITION_QUESTION_PAPER' }));
    expect(state.history.length).toBeGreaterThanOrEqual(5);
  });

  it('rejects invalid jumps and terminal-state transitions', async () => {
    const { ctrl } = makeHarness({ paper: {}, versions: [baseVersion()] });
    await expect(ctrl.transitionPaper(adminUser, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.APPROVED } as any))
      .rejects.toThrow(ConflictException);
  });

  it('scopes access: other faculty forbidden, cross-exam 404, cross-paper version 404', async () => {
    const { ctrl } = makeHarness({ paper: {}, versions: [baseVersion()] });
    await expect(ctrl.getPaper(otherFaculty, 'exam-1', 'paper-1')).rejects.toThrow(ForbiddenException);
    await expect(ctrl.getPaper(examStaff, 'exam-2', 'paper-1')).rejects.toThrow(NotFoundException);
    const out: any = await ctrl.versionAccessUrl(setterFaculty, 'exam-1', 'paper-1', 'ver-1', 'download');
    expect(out.url).toContain('signed.example');
    await expect(ctrl.versionAccessUrl(examStaff, 'exam-1', 'paper-1', 'ver-999')).rejects.toThrow(NotFoundException);
    await expect(ctrl.versionAccessUrl(otherFaculty, 'exam-1', 'paper-1', 'ver-1')).rejects.toThrow(ForbiddenException);
  });

  it('RBAC guard: students and ACCOUNTS cannot use any question-paper endpoint', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => QuestionPapersController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'Test' } }) }),
      }) as unknown as ExecutionContext;
    for (const handler of [
      QuestionPapersController.prototype.createPaper,
      QuestionPapersController.prototype.listPapers,
      QuestionPapersController.prototype.getPaper,
      QuestionPapersController.prototype.uploadVersion,
      QuestionPapersController.prototype.transitionPaper,
      QuestionPapersController.prototype.versionAccessUrl,
    ]) {
      expect(() => guard.canActivate(makeCtx(handler, UserRole.STUDENT))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(makeCtx(handler, UserRole.ACCOUNTS))).toThrow(ForbiddenException);
    }
    expect(guard.canActivate(makeCtx(QuestionPapersController.prototype.listPapers, UserRole.FACULTY))).toBe(true);
    expect(guard.canActivate(makeCtx(QuestionPapersController.prototype.listPapers, UserRole.EXAMINATION))).toBe(true);
  });

  it('student user object is rejected by service scoping as well (defense in depth)', async () => {
    const { ctrl } = makeHarness({ paper: {}, versions: [baseVersion()] });
    await expect(ctrl.getPaper(studentUser, 'exam-1', 'paper-1')).rejects.toThrow(ForbiddenException);
    await expect(ctrl.listPapers(studentUser, 'exam-1')).rejects.toThrow(ForbiddenException);
  });
});
