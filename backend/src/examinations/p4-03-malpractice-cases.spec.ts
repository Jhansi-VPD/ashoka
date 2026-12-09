import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApprovalStatus, MalpracticeCaseStatus, MarksWorkflowStatus, Prisma, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { ResultsController } from '../results/results.module';
import { MalpracticeCasesController } from './malpractice-cases.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const adminUser: AuthUser = { id: 'u-admin-1', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Principal', permissions: [] };
const facultyUser: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. Invigilator', permissions: [] };
const studentUser: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 'stu@ashoka.edu', role: UserRole.STUDENT, name: 'Student One', permissions: [] };
const otherStudent: AuthUser = { id: 'u-stu-2', studentId: 'stu-2', email: 'stu2@ashoka.edu', role: UserRole.STUDENT, name: 'Student Two', permissions: [] };

function baseCase(overrides: Record<string, any> = {}) {
  return {
    id: 'case-1',
    caseReference: 'MP-2026-ABC123',
    examId: 'exam-1',
    studentId: 'stu-1',
    subjectId: 'sub-1',
    slotId: 'slot-1',
    roomId: 'room-1',
    registrationId: 'reg-1',
    candidateAttendanceId: 'att-1',
    seatNumber: 'A2',
    sessionLabel: 'Odd Sem 2026',
    caseCategory: 'Unauthorized material',
    description: 'Chit found in hall',
    incidentDate: '2026-12-10',
    status: MalpracticeCaseStatus.DRAFT,
    reportedById: 'u-exam-1',
    reportedByName: 'Controller',
    reportedByRole: UserRole.EXAMINATION,
    assignedToId: null,
    assignedToName: null,
    assignedAt: null,
    reviewedById: null,
    reviewedByName: null,
    reviewedAt: null,
    studentResponse: null,
    studentResponseAt: null,
    recommendation: null,
    findings: null,
    decision: null,
    penaltyOutcome: null,
    decisionById: null,
    decisionByName: null,
    decisionDate: null,
    closedAt: null,
    createdById: 'u-exam-1',
    createdByName: 'Controller',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeHarness(opts: { caseRow?: any; duplicate?: any; evidence?: any } = {}) {
  const state = {
    caseRow: opts.caseRow ?? null as any,
    history: [] as any[],
    evidence: [...(opts.evidence ?? [])] as any[],
    lastListWhere: null as any,
  };

  const malpracticeCase: any = {
    findFirst: jest.fn(async () => opts.duplicate ?? null),
    findUnique: jest.fn(async ({ where }: any) => {
      if (where.caseReference) return null;
      return state.caseRow;
    }),
    findMany: jest.fn(async (args: any) => {
      state.lastListWhere = args?.where ?? null;
      return state.caseRow ? [state.caseRow] : [];
    }),
    create: jest.fn(async ({ data }: any) => {
      state.caseRow = baseCase({ ...data, id: 'case-1' });
      return state.caseRow;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      if (!state.caseRow || state.caseRow.id !== where.id || state.caseRow.status !== where.status) return { count: 0 };
      Object.assign(state.caseRow, data);
      return { count: 1 };
    }),
  };

  const tx: any = {
    examination: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 'exam-1' ? { id: 'exam-1', name: 'End Sem', sessionConfig: { name: 'Odd Sem 2026' } } : null),
    },
    student: {
      findUnique: jest.fn(async ({ where }: any) => (where.id === 'stu-1' ? { id: 'stu-1', rollNumber: '24CSE01', name: 'Student One' } : null)),
    },
    examTimetableSlot: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 'slot-1'
          ? { id: 'slot-1', examId: 'exam-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning' }
          : { id: 'slot-2', examId: 'exam-2', subjectId: 'sub-1', date: '2026-12-11', shift: 'Morning' }),
    },
    examinationSubject: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.examId_subjectId.subjectId === 'sub-1' && where.examId_subjectId.examId === 'exam-1' ? { id: 'es-1' } : null),
    },
    examRegistration: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return { id: 'reg-1', examId: 'exam-1', studentId: 'stu-1', subjectIds: ['sub-1'], status: 'CONFIRMED' };
        if (where.examId_studentId?.studentId === 'stu-1') {
          return { id: 'reg-1', examId: 'exam-1', studentId: 'stu-1', subjectIds: ['sub-1'], status: 'CONFIRMED' };
        }
        return null;
      }),
    },
    examCandidateAttendance: {
      findUnique: jest.fn(async () => ({ id: 'att-1', roomId: 'room-1', seatNumber: 'A2', status: 'MALPRACTICE' })),
    },
    seatingAllocation: {
      findUnique: jest.fn(async () => ({ id: 'seat-1', roomId: 'room-1', seatNumber: 'A2' })),
    },
    examRoom: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'room-1' ? { id: 'room-1' } : null)) },
    faculty: { findUnique: jest.fn(async ({ where }: any) => (where.id === 'fac-1' ? { id: 'fac-1', name: 'Prof. Officer' } : null)) },
    user: { findUnique: jest.fn(async () => null) },
    malpracticeCase,
    malpracticeCaseHistory: { create: jest.fn(async ({ data }: any) => { state.history.push(data); return data; }) },
    malpracticeCaseEvidence: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `ev-${state.evidence.length + 1}`, createdAt: new Date(), ...data };
        state.evidence.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => state.evidence.find((e) => e.id === where.id) ?? null),
    },
  };

  const prisma: any = {
    ...tx,
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };

  const audit: any = { log: jest.fn(async () => undefined) };
  const storage: any = {
    uploadValidatedBase64: jest.fn(async () => ({
      storageUri: 'malpractice-evidence/case-1/evidence.pdf',
      byteLength: 123,
      contentType: 'application/pdf',
      ext: 'pdf',
    })),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
    buildPrivateUri: (...parts: string[]) => parts.join('/'),
  };

  const ctrl = new MalpracticeCasesController(prisma, audit, storage);
  return { ctrl, state, tx, prisma, audit, storage };
}

describe('P4-03 Malpractice/UFM case management', () => {
  it('registers a case deriving subject/room/seat from slot, seating and attendance — without touching marks', async () => {
    const { ctrl, state } = makeHarness();
    const created: any = await ctrl.registerCase(examStaff, 'exam-1', {
      studentId: 'stu-1',
      slotId: 'slot-1',
      caseCategory: 'Unauthorized material',
      description: 'Chit found in hall',
    } as any);

    expect(created.caseReference).toMatch(/^MP-\d{4}-/);
    expect(created.subjectId).toBe('sub-1');
    expect(created.roomId).toBe('room-1');
    expect(created.seatNumber).toBe('A2');
    expect(created.registrationId).toBe('reg-1');
    expect(created.candidateAttendanceId).toBe('att-1');
    expect(created.sessionLabel).toBe('Odd Sem 2026');
    expect(created.status).toBe(MalpracticeCaseStatus.DRAFT);
    expect(state.history).toHaveLength(1);
    expect(state.history[0].action).toBe('REGISTERED');
    // Marks are never written by case registration.
    expect((state as any).tx?.marksRecord).toBeUndefined();
  });

  it('rejects duplicate open cases and cross-examination slots', async () => {
    const dup = makeHarness({ duplicate: { id: 'case-9', caseReference: 'MP-2026-DUP' } });
    await expect(
      dup.ctrl.registerCase(examStaff, 'exam-1', {
        studentId: 'stu-1', slotId: 'slot-1', caseCategory: 'X', description: 'Y',
      } as any),
    ).rejects.toThrow(ConflictException);

    const cross = makeHarness();
    await expect(
      cross.ctrl.registerCase(examStaff, 'exam-1', {
        studentId: 'stu-1', slotId: 'slot-2', caseCategory: 'X', description: 'Y',
      } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces the workflow: invalid jump, officer required, recommendation required', async () => {
    const { ctrl, state } = makeHarness({ caseRow: baseCase({ status: MalpracticeCaseStatus.DRAFT }) });
    await expect(ctrl.transitionCase(examStaff, 'case-1', { toStatus: MalpracticeCaseStatus.INVESTIGATION } as any))
      .rejects.toThrow(ConflictException);

    state.caseRow.status = MalpracticeCaseStatus.SUBMITTED;
    await ctrl.transitionCase(examStaff, 'case-1', { toStatus: MalpracticeCaseStatus.UNDER_REVIEW } as any);
    expect(state.caseRow.status).toBe(MalpracticeCaseStatus.UNDER_REVIEW);
    expect(state.caseRow.reviewedByName).toBe('Controller');

    // Investigation without an officer is rejected.
    await expect(ctrl.transitionCase(examStaff, 'case-1', { toStatus: MalpracticeCaseStatus.INVESTIGATION } as any))
      .rejects.toThrow(BadRequestException);

    await ctrl.transitionCase(examStaff, 'case-1', {
      toStatus: MalpracticeCaseStatus.INVESTIGATION, assignedToId: 'fac-1',
    } as any);
    expect(state.caseRow.assignedToId).toBe('fac-1');
    expect(state.caseRow.assignedToName).toBe('Prof. Officer');

    // Decision pending without a recommendation is rejected.
    await expect(ctrl.transitionCase(examStaff, 'case-1', { toStatus: MalpracticeCaseStatus.DECISION_PENDING } as any))
      .rejects.toThrow(BadRequestException);

    await ctrl.transitionCase(examStaff, 'case-1', {
      toStatus: MalpracticeCaseStatus.DECISION_PENDING, recommendation: 'Confirmed by invigilator statement',
    } as any);
    expect(state.caseRow.recommendationByName).toBe('Controller');

    // Send-back requires notes.
    await expect(ctrl.transitionCase(examStaff, 'case-1', { toStatus: MalpracticeCaseStatus.INVESTIGATION } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('only SUPER_ADMIN may close, and closing requires findings/decision/outcome', async () => {
    const { ctrl, state } = makeHarness({ caseRow: baseCase({ status: MalpracticeCaseStatus.DECISION_PENDING }) });

    await expect(
      ctrl.transitionCase(examStaff, 'case-1', {
        toStatus: MalpracticeCaseStatus.CLOSED, findings: 'F', decision: 'D', penaltyOutcome: 'O',
      } as any),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      ctrl.transitionCase(adminUser, 'case-1', { toStatus: MalpracticeCaseStatus.CLOSED, findings: 'F' } as any),
    ).rejects.toThrow(BadRequestException);

    const closed: any = await ctrl.transitionCase(adminUser, 'case-1', {
      toStatus: MalpracticeCaseStatus.CLOSED,
      findings: 'Student admitted possession of a chit',
      decision: 'Malpractice proved',
      penaltyOutcome: 'Subject result treated as malpractice as per institute decision (recorded by authority)',
      decisionRemarks: 'Committee ref UFM-2026-12',
    } as any);
    expect(closed.status).toBe(MalpracticeCaseStatus.CLOSED);
    expect(state.caseRow.decisionByName).toBe('Principal');
    expect(state.caseRow.closedAt).toBeTruthy();

    // CLOSED is terminal.
    await expect(ctrl.transitionCase(adminUser, 'case-1', { toStatus: MalpracticeCaseStatus.DRAFT } as any))
      .rejects.toThrow(ConflictException);
  });

  it('faculty reporter may submit own draft; unrelated faculty may not progress the case', async () => {
    const { ctrl, state } = makeHarness({
      caseRow: baseCase({ status: MalpracticeCaseStatus.DRAFT, reportedById: 'u-fac-1', reportedByName: 'Prof. Invigilator' }),
    });
    await ctrl.transitionCase(facultyUser, 'case-1', { toStatus: MalpracticeCaseStatus.SUBMITTED } as any);
    expect(state.caseRow.status).toBe(MalpracticeCaseStatus.SUBMITTED);

    const stranger: AuthUser = { ...facultyUser, id: 'u-fac-9', facultyId: 'fac-9', name: 'Other Faculty' };
    await expect(ctrl.transitionCase(stranger, 'case-1', { toStatus: MalpracticeCaseStatus.UNDER_REVIEW } as any))
      .rejects.toThrow(ForbiddenException);
  });

  it('student response is scoped to the case student and to reviewable statuses', async () => {
    const { ctrl, state } = makeHarness({ caseRow: baseCase({ status: MalpracticeCaseStatus.DRAFT }) });
    await expect(ctrl.recordStudentResponse(studentUser, 'case-1', { response: 'I did not use it' }))
      .rejects.toThrow(ConflictException);

    state.caseRow.status = MalpracticeCaseStatus.INVESTIGATION;
    await expect(ctrl.recordStudentResponse(otherStudent, 'case-1', { response: 'Not mine' }))
      .rejects.toThrow(ForbiddenException);

    await ctrl.recordStudentResponse(studentUser, 'case-1', { response: 'The chit was not mine' });
    expect(state.caseRow.studentResponse).toBe('The chit was not mine');
    expect(state.history.some((h) => h.action === 'STUDENT_RESPONSE')).toBe(true);
  });

  it('list is student-scoped and evidence access is case-scoped', async () => {
    const ev = { id: 'ev-1', caseId: 'case-1', fileName: 'hall-note.pdf', storageUri: 'malpractice-evidence/case-1/hall-note.pdf' };
    const { ctrl, state } = makeHarness({ caseRow: baseCase(), evidence: [ev] });

    await ctrl.listCases(studentUser, 'exam-1');
    const and = state.lastListWhere.AND as any[];
    expect(and.some((w) => w.studentId === 'stu-1')).toBe(true);

    const out: any = await ctrl.evidenceAccessUrl(examStaff, 'case-1', 'ev-1');
    expect(out.url).toContain('signed.example');
    await expect(ctrl.evidenceAccessUrl(examStaff, 'case-1', 'ev-other')).rejects.toThrow(NotFoundException);
    await expect(ctrl.evidenceAccessUrl(otherStudent, 'case-1', 'ev-1')).rejects.toThrow(ForbiddenException);
  });

  it('evidence cannot be added to a closed case; upload uses existing storage validation path', async () => {
    const closed = makeHarness({ caseRow: baseCase({ status: MalpracticeCaseStatus.CLOSED }) });
    await expect(
      closed.ctrl.uploadEvidence(examStaff, 'case-1', { fileName: 'x.pdf', contentBase64: 'JVBERi0xLjQK' } as any),
    ).rejects.toThrow(ConflictException);

    const open = makeHarness({ caseRow: baseCase() });
    const row: any = await open.ctrl.uploadEvidence(examStaff, 'case-1', {
      fileName: 'evidence.pdf', contentBase64: 'JVBERi0xLjQK', mimeType: 'application/pdf',
    } as any);
    expect(row.storageUri).toContain('malpractice-evidence/');
    expect(open.state.history.some((h) => h.action === 'EVIDENCE_UPLOADED')).toBe(true);
  });

  it('maps a concurrent-duplicate P2002 from the partial unique index to ConflictException', async () => {
    const { ctrl, tx } = makeHarness();
    tx.malpracticeCase.create = jest.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002', clientVersion: 'test',
      });
    });
    await expect(
      ctrl.registerCase(examStaff, 'exam-1', {
        studentId: 'stu-1', slotId: 'slot-1', caseCategory: 'X', description: 'Y',
      } as any),
    ).rejects.toThrow(ConflictException);
  });

  it('result publication is blocked by an open case linked to an unpublished malpractice/withheld mark', async () => {
    const marks = [{
      id: 'mr-1', examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-1',
      status: MarksWorkflowStatus.APPROVED, malpracticeFlag: true, withheldFlag: true,
      marksObtained: 0, maxMarks: 100, grade: 'MP', passed: false,
    }];
    const prisma: any = {
      examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem', branchId: 'br-1' })) },
      marksRecord: { findMany: jest.fn(async () => marks) },
      resultApproval: { findMany: jest.fn(async () => [{ status: ApprovalStatus.APPROVED }]) },
      malpracticeCase: {
        findMany: jest.fn(async () => [{ caseReference: 'MP-2026-ABC123', studentId: 'stu-1', subjectId: 'sub-1' }]),
      },
    };
    const results = new ResultsController(prisma, { log: jest.fn() } as any, {} as any, { dispatch: jest.fn() } as any);
    await expect(results.publishResults(adminUser, 'exam-1')).rejects.toThrow(/blocked by 1 unresolved malpractice/);
  });
});
