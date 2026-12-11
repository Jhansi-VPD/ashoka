import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { QuestionPaperStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { QuestionPapersController } from './question-papers.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const setterFaculty: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Setter', permissions: [] };
const newSetter: AuthUser = { id: 'u-fac-2', facultyId: 'fac-2', email: 'fac2@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. New', permissions: [] };

const pdfBase64 = Buffer.from('%PDF-1.4\n%fake-content').toString('base64');

function makeHarness(opts: { allocatedForFac2?: boolean; versionStatus?: QuestionPaperStatus } = {}) {
  const state = {
    paper: {
      id: 'paper-1', examId: 'exam-1', subjectId: 'sub-1', slotId: 'slot-1', title: null,
      setterFacultyId: 'fac-1', status: QuestionPaperStatus.DRAFT,
      createdById: 'u-fac-1', createdByName: 'Prof. Setter', createdAt: new Date(), updatedAt: new Date(),
    } as any,
    versions: [] as any[],
    history: [] as any[],
  };
  if (opts.versionStatus) {
    state.versions.push({
      id: 'ver-1', paperId: 'paper-1', versionNumber: 1, fileName: 'v1.pdf', storageUri: 'question-papers/paper-1/v1.pdf',
      contentType: 'application/pdf', byteLength: 100, checksumSha256: 'abc', status: opts.versionStatus,
      remarks: null, rejectedReason: opts.versionStatus === QuestionPaperStatus.REJECTED ? 'Out of syllabus' : null,
      blueprint: null, createdAt: new Date(), updatedAt: new Date(),
    });
    state.paper.status = opts.versionStatus;
  }
  const paperWithRelations = () => ({
    ...state.paper,
    subject: { id: 'sub-1', code: 'CS301', name: 'Algorithms' },
    slot: null,
    setterFaculty: state.paper.setterFacultyId === 'fac-2'
      ? { id: 'fac-2', name: 'Prof. New', facultyCode: 'FAC-002' }
      : { id: 'fac-1', name: 'Prof. Setter', facultyCode: 'FAC-001' },
    versions: [...state.versions].sort((a, b) => b.versionNumber - a.versionNumber),
    history: [...state.history],
  });
  const tx: any = {
    examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', branchId: 'br-1', name: 'Sem 3' })) },
    faculty: {
      findUnique: jest.fn(async ({ where }: any) => (where.id === 'fac-1'
        ? { id: 'fac-1', name: 'Prof. Setter' }
        : where.id === 'fac-2' ? { id: 'fac-2', name: 'Prof. New' } : null)),
    },
    facultyAllocation: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.facultyId === 'fac-2') return opts.allocatedForFac2 === false ? null : { id: 'alloc-2' };
        return { id: 'alloc-1' };
      }),
    },
    questionPaper: {
      findUnique: jest.fn(async () => paperWithRelations()),
      update: jest.fn(async ({ data }: any) => { Object.assign(state.paper, data); return state.paper; }),
    },
    questionPaperVersion: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `ver-${state.versions.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.versions.push(row);
        return row;
      }),
      findFirst: jest.fn(async () => [...state.versions].sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null),
      findUnique: jest.fn(async () => [...state.versions].sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null),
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
    uploadValidatedBase64: jest.fn(async (i: any) => ({ storageUri: `question-papers/paper-1/${i.fileName}`, byteLength: 100, contentType: 'application/pdf', ext: 'pdf' })),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
  };
  const dispatcher: any = { createAndDispatch: jest.fn(async () => ({})), dispatch: jest.fn(async () => ({})) };
  const ctrl = new QuestionPapersController(prisma, audit, storage, dispatcher);
  return { ctrl, state, tx, audit, storage, dispatcher };
}

describe('Question Paper Enhancements (Enhancement P2)', () => {
  it('staff assign a setter with allocation gate, audit history and faculty notification', async () => {
    const { ctrl, state, dispatcher, audit } = makeHarness();
    const updated: any = await ctrl.assignSetter(examStaff, 'exam-1', 'paper-1', { facultyId: 'fac-2' } as any);
    expect(updated.setterFaculty.id).toBe('fac-2');
    expect(state.paper.setterFacultyId).toBe('fac-2');
    const hist = state.history.find((h) => h.action === 'SETTER_ASSIGNED');
    expect(hist.metadata.previousSetterFacultyId).toBe('fac-1');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'ASSIGN_QUESTION_SETTER' }));
    expect(dispatcher.createAndDispatch).toHaveBeenCalledWith(expect.objectContaining({ targetFacultyIds: ['fac-2'] }));

    await expect(ctrl.assignSetter(examStaff, 'exam-1', 'paper-1', { facultyId: 'fac-2' } as any)).rejects.toThrow(ConflictException);
    await expect(ctrl.assignSetter(setterFaculty, 'exam-1', 'paper-1', { facultyId: 'fac-1' } as any)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.assignSetter(examStaff, 'exam-1', 'paper-1', { facultyId: 'fac-404' } as any)).rejects.toThrow(NotFoundException);

    const denied = makeHarness({ allocatedForFac2: false });
    await expect(denied.ctrl.assignSetter(examStaff, 'exam-1', 'paper-1', { facultyId: 'fac-2' } as any)).rejects.toThrow(BadRequestException);
  });

  it('stores a sanitized blueprint with marks distribution and rejects malformed blueprints before upload', async () => {
    const { ctrl, state, storage } = makeHarness();
    const v: any = await ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper.pdf', contentBase64: pdfBase64,
      blueprint: [
        { questionNo: 'Q1', marks: 20, coCode: 'CO1', bloomLevel: 'Remember', evil: 'drop-me' },
        { questionNo: 2, marks: 30, coCode: 'CO2' },
      ],
    } as any);
    expect(v.blueprint).toEqual([
      { questionNo: 'Q1', marks: 20, coCode: 'CO1', bloomLevel: 'Remember' },
      { questionNo: '2', marks: 30, coCode: 'CO2' },
    ]);
    const hist = state.history.find((h) => h.action === 'VERSION_UPLOADED');
    expect(hist.metadata.blueprintTotalMarks).toBe(50);

    const bad = makeHarness();
    await expect(bad.ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper.pdf', contentBase64: pdfBase64, blueprint: [{ marks: 10 }],
    } as any)).rejects.toThrow(BadRequestException);
    expect(bad.storage.uploadValidatedBase64).not.toHaveBeenCalled();
    expect(storage.uploadValidatedBase64).toHaveBeenCalledTimes(1);
  });

  it('allows resubmission after REJECTED as a new DRAFT version (full re-review still required)', async () => {
    const { ctrl, state } = makeHarness({ versionStatus: QuestionPaperStatus.REJECTED });
    const v: any = await ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', {
      fileName: 'paper-v2.pdf', contentBase64: pdfBase64,
    } as any);
    expect(v.versionNumber).toBe(2);
    expect(v.status).toBe(QuestionPaperStatus.DRAFT);
    expect(state.paper.status).toBe(QuestionPaperStatus.DRAFT);
  });

  it('notifies Examination Cell on submit and the setter on revision requests', async () => {
    const { ctrl, dispatcher } = makeHarness();
    await ctrl.uploadVersion(setterFaculty, 'exam-1', 'paper-1', { fileName: 'p.pdf', contentBase64: pdfBase64 } as any);
    dispatcher.createAndDispatch.mockClear();

    await ctrl.transitionPaper(setterFaculty, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.SUBMITTED } as any);
    expect(dispatcher.createAndDispatch).toHaveBeenCalledWith(expect.objectContaining({ targetRoles: ['EXAMINATION'] }));
    dispatcher.createAndDispatch.mockClear();

    await ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', { toStatus: QuestionPaperStatus.UNDER_REVIEW } as any);
    await ctrl.transitionPaper(examStaff, 'exam-1', 'paper-1', {
      toStatus: QuestionPaperStatus.REVISION_REQUIRED, remarks: 'Fix Q3 ambiguity',
    } as any);
    expect(dispatcher.createAndDispatch).toHaveBeenCalledWith(expect.objectContaining({
      targetFacultyIds: ['fac-1'],
      message: expect.stringContaining('Fix Q3 ambiguity'),
    }));
    expect(newSetter.role).toBe(UserRole.FACULTY);
  });
});
