import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ExaminerWorkspaceController } from './examiner-workspace.controller';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
const faculty1: AuthUser = { id: 'u-fac-1', facultyId: 'fac-1', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Prof. One', permissions: [] };
const facultyUnlinked: AuthUser = { id: 'u-fac-x', facultyId: null, email: 'unlinked@ashoka.edu', role: UserRole.FACULTY, name: 'Unlinked', permissions: [] };
const studentUser: AuthUser = { id: 'u-stu-1', studentId: 'stu-1', email: 'stu@ashoka.edu', role: UserRole.STUDENT, name: 'Student', permissions: [] };

const EXAM1 = { id: 'exam-1', name: 'Sem 3 End Sem', examinationCode: 'SEM3-2026', status: 'REGISTRATION_OPEN' };
const EXAM2 = { id: 'exam-2', name: 'Sem 5 End Sem', examinationCode: 'SEM5-2026', status: 'DRAFT' };
const SUB1 = { id: 'sub-1', code: 'CS301', name: 'Algorithms' };
const SUB2 = { id: 'sub-2', code: 'CS501', name: 'Databases' };
const FAC1_ROW = { id: 'fac-1', name: 'Prof. One', facultyCode: 'FAC-001' };
const FAC2_ROW = { id: 'fac-2', name: 'Prof. Two', facultyCode: 'FAC-002' };

const scripts = (evaluated: number, total: number) => Array.from({ length: total }, (_, i) => ({
  id: `scr-${i}`, status: i < evaluated ? 'SAVED' : 'PENDING', totalMarks: i < evaluated ? 40 : null,
}));

const BATCHES = [
  {
    id: 'batch-1', examId: 'exam-1', subjectId: 'sub-1', facultyId: 'fac-1', role: 'EVALUATOR',
    scriptCount: 4, deadline: '2026-01-01', status: 'ASSIGNED', conflictFlagged: false,
    exam: EXAM1, subject: SUB1, faculty: { ...FAC1_ROW, isExternalExaminer: false }, scripts: scripts(2, 4),
  },
  {
    id: 'batch-2', examId: 'exam-1', subjectId: 'sub-1', facultyId: 'fac-1', role: 'EVALUATOR',
    scriptCount: 3, deadline: '2099-01-01', status: 'COMPLETED', conflictFlagged: false,
    exam: EXAM1, subject: SUB1, faculty: { ...FAC1_ROW, isExternalExaminer: false }, scripts: scripts(3, 3),
  },
  {
    id: 'batch-3', examId: 'exam-2', subjectId: 'sub-2', facultyId: 'fac-2', role: 'EVALUATOR',
    scriptCount: 5, deadline: '2099-02-01', status: 'ASSIGNED', conflictFlagged: false,
    exam: EXAM2, subject: SUB2, faculty: { ...FAC2_ROW, isExternalExaminer: true }, scripts: scripts(0, 5),
  },
];

const DUTIES = [
  {
    id: 'duty-1', examId: 'exam-1', facultyId: 'fac-1', date: '2099-03-01', shift: 'MORNING',
    role: 'ROOM_INVIGILATOR', status: 'ASSIGNED', exam: EXAM1, subject: SUB1, room: { id: 'room-1', roomNumber: '101' },
  },
  {
    id: 'duty-2', examId: 'exam-1', facultyId: 'fac-1', date: '2026-01-01', shift: 'MORNING',
    role: 'ROOM_INVIGILATOR', status: 'ACCEPTED', exam: EXAM1, subject: SUB1, room: { id: 'room-1', roomNumber: '101' },
  },
  {
    id: 'duty-3', examId: 'exam-2', facultyId: 'fac-2', date: '2099-03-02', shift: 'AFTERNOON',
    role: 'ROOM_INVIGILATOR', status: 'ACCEPTED', exam: EXAM2, subject: SUB2, room: { id: 'room-2', roomNumber: '102' },
  },
];

const SESSIONS = [
  {
    id: 'session-1', examId: 'exam-1', subjectId: 'sub-1', examinerFacultyId: 'fac-1', externalExaminerFacultyId: null,
    date: '2099-04-01', shift: 'MORNING', startTime: '09:00', endTime: '12:00', submissionDeadline: '2099-04-10',
    status: 'SCHEDULED', exam: EXAM1, subject: SUB1, room: { id: 'room-1', roomNumber: 'LAB-1' },
    examinerFaculty: { ...FAC1_ROW }, externalExaminerFaculty: null,
  },
];

const PAPERS = [
  {
    id: 'paper-1', examId: 'exam-1', subjectId: 'sub-1', setterFacultyId: 'fac-1', createdById: 'u-fac-1', status: 'REVISION_REQUIRED',
    exam: EXAM1, subject: SUB1, setterFaculty: FAC1_ROW,
    versions: [{ id: 'v1', versionNumber: 1, status: 'REVISION_REQUIRED', submittedAt: null, blueprint: null }],
  },
  {
    id: 'paper-2', examId: 'exam-1', subjectId: 'sub-1', setterFacultyId: 'fac-1', createdById: 'u-fac-1', status: 'APPROVED',
    exam: EXAM1, subject: SUB1, setterFaculty: FAC1_ROW,
    versions: [{ id: 'v2', versionNumber: 1, status: 'APPROVED', submittedAt: null, blueprint: null }],
  },
];

const CLAIMS = [
  { id: 'claim-1', facultyId: 'fac-1', examId: 'exam-1', status: 'SUBMITTED', amountPaise: 10000, dutyType: 'EVALUATION', claimReference: 'RM-1', quantity: 4, calculationBasis: 'MANUAL', faculty: FAC1_ROW },
  { id: 'claim-2', facultyId: 'fac-1', examId: 'exam-1', status: 'APPROVED', amountPaise: 20000, dutyType: 'INVIGILATION', claimReference: 'RM-2', quantity: 1, calculationBasis: 'MANUAL', faculty: FAC1_ROW },
  { id: 'claim-3', facultyId: 'fac-2', examId: 'exam-2', status: 'SUBMITTED', amountPaise: 5000, dutyType: 'EVALUATION', claimReference: 'RM-3', quantity: 5, calculationBasis: 'MANUAL', faculty: FAC2_ROW },
];

function makeHarness() {
  const filterBy = (rows: any[], where: any, key: string) =>
    rows.filter((r) => !where?.[key] || r[key] === where[key]);

  const prisma: any = {
    faculty: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id === 'fac-1') return { ...FAC1_ROW, designation: 'Professor', departmentId: 'dept-1', isExternalExaminer: false, externalInstitution: null, status: 'Active' };
        if (where.id === 'fac-2') return { ...FAC2_ROW, designation: 'External Examiner', departmentId: 'dept-1', isExternalExaminer: true, externalInstitution: 'Other University', status: 'Active' };
        return null;
      }),
      findMany: jest.fn(async () => [
        { ...FAC1_ROW, designation: 'Professor', isExternalExaminer: false, externalInstitution: null },
        { ...FAC2_ROW, designation: 'External Examiner', isExternalExaminer: true, externalInstitution: 'Other University' },
      ]),
    },
    examination: {
      findUnique: jest.fn(async ({ where }: any) => [EXAM1, EXAM2].find((e) => e.id === where.id) ?? null),
    },
    subject: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
    evaluationBatch: { findMany: jest.fn(async ({ where }: any = {}) => filterBy(BATCHES, where, 'facultyId').filter((b: any) => !where?.examId || b.examId === where.examId)) },
    invigilationDuty: { findMany: jest.fn(async ({ where }: any = {}) => filterBy(DUTIES, where, 'facultyId').filter((d: any) => !where?.examId || d.examId === where.examId)) },
    practicalSession: {
      findMany: jest.fn(async ({ where }: any = {}) => {
        let rows = [...SESSIONS];
        if (where?.examId) rows = rows.filter((s) => s.examId === where.examId);
        if (where?.OR) {
          const ids = where.OR.flatMap((c: any) => [c.examinerFacultyId, c.externalExaminerFacultyId]).filter(Boolean);
          rows = rows.filter((s) => ids.includes(s.examinerFacultyId) || ids.includes(s.externalExaminerFacultyId));
        }
        return rows;
      }),
    },
    questionPaper: { findMany: jest.fn(async ({ where }: any = {}) => filterBy(PAPERS, where?.OR?.[0] ? { setterFacultyId: where.OR[0].setterFacultyId } : where, 'setterFacultyId')) },
    examFacultyAuthorization: {
      findMany: jest.fn(async ({ where }: any = {}) => (where?.facultyId === 'fac-1' || where?.examId === 'exam-1'
        ? [{ id: 'auth-1', examId: 'exam-1', facultyId: 'fac-1', exam: EXAM1, subject: SUB1, faculty: FAC1_ROW }]
        : [])),
    },
    facultyAllocation: {
      findMany: jest.fn(async () => [{ id: 'alloc-1', facultyId: 'fac-1', subjectId: 'sub-1', subject: SUB1 }]),
    },
    revaluationRequest: {
      findMany: jest.fn(async () => [{ id: 'rev-1', status: 'Assigned', examId: 'exam-1', subjectId: 'sub-1', revaluationDeadline: '2099-05-01', requestedAt: new Date() }]),
    },
    examinerRemunerationClaim: { findMany: jest.fn(async ({ where }: any = {}) => filterBy(CLAIMS, where, 'facultyId').filter((c: any) => !where?.examId || c.examId === where.examId)) },
    practicalEvaluationRecord: {
      findMany: jest.fn(async ({ where }: any = {}) => (where?.examinerFacultyId === 'fac-1' || where?.examId === 'exam-1'
        ? [{ id: 'per-1', examId: 'exam-1', subjectId: 'sub-1', practicalSessionId: 'session-1', examinerFacultyId: 'fac-1', status: 'DRAFT', attendanceStatus: 'PRESENT' }]
        : [])),
    },
    labRecordSubmission: {
      findMany: jest.fn(async () => [
        { id: 'lab-1', examId: 'exam-1', subjectId: 'sub-1', studentId: 'stu-1', fileName: 'lab1.pdf', submittedAt: new Date() },
        { id: 'lab-2', examId: 'exam-1', subjectId: 'sub-1', studentId: 'stu-2', fileName: 'lab2.pdf', submittedAt: new Date() },
        { id: 'lab-3', examId: 'exam-1', subjectId: 'sub-9', studentId: 'stu-3', fileName: 'lab3.pdf', submittedAt: new Date() },
      ]),
      count: jest.fn(async ({ where }: any = {}) => (where?.examId === 'exam-1' ? 2 : 0)),
    },
    scriptPacket: {
      findMany: jest.fn(async ({ where }: any = {}) => (where?.examId === 'exam-1'
        ? [
            { id: 'pk-1', examId: 'exam-1', batchId: 'batch-1', packetReference: 'PKT-1', scriptCount: 2, status: 'DISPATCHED', dispatchedAt: new Date(), receivedAt: null, returnedAt: null, flagReason: null, batch: { id: 'batch-1', facultyId: 'fac-1', subjectId: 'sub-1' } },
            { id: 'pk-2', examId: 'exam-1', batchId: 'batch-1', packetReference: 'PKT-2', scriptCount: 2, status: 'RECEIVED', dispatchedAt: new Date(), receivedAt: new Date(), returnedAt: null, flagReason: null, batch: { id: 'batch-1', facultyId: 'fac-1', subjectId: 'sub-1' } },
          ]
        : [])),
    },
    marksRecord: {
      findMany: jest.fn(async ({ where }: any = {}) => {
        const all = [
          { examId: 'exam-1', enteredByFacultyId: 'fac-1', status: 'DRAFT' },
          { examId: 'exam-1', enteredByFacultyId: 'fac-1', status: 'SUBMITTED' },
          { examId: 'exam-2', enteredByFacultyId: 'fac-2', status: 'DRAFT' },
        ];
        return all.filter((m) => (!where?.examId || m.examId === where.examId) && (!where?.status?.in || where.status.in.includes(m.status)));
      }),
    },
    notification: {
      findMany: jest.fn(async ({ where }: any = {}) => {
        if (where?.targetFacultyIds?.has === 'fac-1') {
          return [{ id: 'n-1', title: 'Direct', message: 'm1', type: 'EXAM', targetExamId: 'exam-1', createdAt: new Date('2026-01-02') }];
        }
        return [
          { id: 'n-1', title: 'Direct', message: 'm1', type: 'EXAM', targetExamId: 'exam-1', targetFacultyIds: ['fac-1'], createdAt: new Date('2026-01-02') },
          { id: 'n-2', title: 'Role-wide', message: 'm2', type: 'EXAM', targetExamId: 'exam-1', targetFacultyIds: [], createdAt: new Date('2026-01-03') },
          { id: 'n-3', title: 'Other faculty', message: 'm3', type: 'EXAM', targetExamId: 'exam-2', targetFacultyIds: ['fac-2'], createdAt: new Date('2026-01-04') },
        ];
      }),
    },
    facultySubjectExpertise: {
      findMany: jest.fn(async () => [{ id: 'exp-1', facultyId: 'fac-1', subjectId: 'sub-1', level: 'PRIMARY', areas: ['graphs'], isPreferred: true, subject: SUB1 }]),
      upsert: jest.fn(async (args: any) => ({ id: 'exp-1', ...args.create })),
    },
    examinerAvailability: {
      findMany: jest.fn(async () => []),
      upsert: jest.fn(async (args: any) => ({ id: 'av-1', ...args.create })),
    },
  };
  const audit: any = { log: jest.fn(async () => undefined) };
  const dispatcher: any = { createAndDispatch: jest.fn(async () => ({})), dispatch: jest.fn(async () => ({})) };
  const ctrl = new ExaminerWorkspaceController(prisma, audit, dispatcher);
  return { ctrl, prisma, audit, dispatcher };
}

describe('Examiner Workspace (Enhancement P1/P6/P8)', () => {
  it('aggregates real assignment records into KPIs, workload, deadlines and tasks for the examiner', async () => {
    const { ctrl } = makeHarness();
    const ws: any = await ctrl.getWorkspace(faculty1);
    expect(ws.mode).toBe('EXAMINER');
    expect(ws.faculty.id).toBe('fac-1');
    expect(ws.kpis.pendingScripts).toBe(2);
    expect(ws.kpis.overdueBatches).toBe(1);
    expect(ws.kpis.pendingEvaluationBatches).toBe(1);
    expect(ws.kpis.upcomingDuties).toBe(1);
    expect(ws.kpis.awaitingDutyResponse).toBe(1);
    expect(ws.kpis.pendingQuestionPapers).toBe(1);
    expect(ws.kpis.upcomingPracticalSessions).toBe(1);
    expect(ws.kpis.pendingPracticalMarkDrafts).toBe(1);
    expect(ws.kpis.labRecordsAwaitingReview).toBe(2);
    expect(ws.kpis.pendingRevaluations).toBe(1);
    expect(ws.kpis.remunerationClaimsPending).toBe(1);
    expect(ws.workload.scriptsAssigned).toBe(7);
    expect(ws.workload.scriptsEvaluated).toBe(5);
    expect(ws.workload.remunerationClaimsByStatus).toEqual({ SUBMITTED: 1, APPROVED: 1 });
    const exam1 = ws.assignedExaminations.find((e: any) => e.id === 'exam-1');
    expect(exam1.roles).toEqual(expect.arrayContaining(['EVALUATION_EVALUATOR', 'INVIGILATION', 'QUESTION_SETTER', 'MARKS_ENTRY', 'PRACTICAL_EXAMINER']));
    expect(ws.assignedExaminations.map((e: any) => e.id)).not.toContain('exam-2');
    expect(ws.deadlines.map((d: any) => d.date)).toContain('2026-01-01');
    expect(ws.upcomingSchedule.length).toBeGreaterThanOrEqual(2);
    const notifIds = ws.notifications.map((n: any) => n.id);
    expect(notifIds).toEqual(expect.arrayContaining(['n-1', 'n-2']));
    expect(notifIds).not.toContain('n-3');
  });

  it('forces FACULTY callers to their own facultyId even when another is requested', async () => {
    const { ctrl } = makeHarness();
    const ws: any = await ctrl.getWorkspace(faculty1, 'fac-2');
    expect(ws.faculty.id).toBe('fac-1');
  });

  it('rejects an unlinked faculty profile and outlier roles at the service layer', async () => {
    const { ctrl } = makeHarness();
    await expect(ctrl.getWorkspace(facultyUnlinked)).rejects.toThrow(ForbiddenException);
    await expect(ctrl.getWorkspace(studentUser)).rejects.toThrow(ForbiddenException);
  });

  it('staff without a selector get the all-examiners workload summary; staff with one get that examiner only', async () => {
    const { ctrl } = makeHarness();
    const all: any = await ctrl.getWorkspace(examStaff);
    expect(all.mode).toBe('ALL_EXAMINERS');
    expect(all.totals.pendingScripts).toBe(7);
    expect(all.totals.upcomingDuties).toBe(2);
    const one: any = await ctrl.getWorkspace(examStaff, 'fac-2');
    expect(one.faculty.id).toBe('fac-2');
    expect(one.faculty.isExternalExaminer).toBe(true);
    expect(one.assignedExaminations.map((e: any) => e.id)).toEqual(['exam-2']);
  });

  it('examiner reports are examination-scoped and summarize workload, packets and claims without leaking other exams', async () => {
    const { ctrl } = makeHarness();
    const rep: any = await ctrl.examinerReports(examStaff, 'exam-1');
    expect(rep.exam.id).toBe('exam-1');
    expect(rep.examinerWorkload.evaluationProgress.map((b: any) => b.batchId).sort()).toEqual(['batch-1', 'batch-2']);
    expect(rep.examinerWorkload.evaluationProgress.find((b: any) => b.batchId === 'batch-1')).toMatchObject({ status: 'OVERDUE', pendingCount: 2, evaluatedCount: 2 });
    expect(rep.scriptPackets.byStatus).toEqual({ DISPATCHED: 1, RECEIVED: 1 });
    expect(rep.scriptPackets.totalScriptsInPackets).toBe(4);
    expect(rep.remunerationClaims.byStatus.SUBMITTED).toEqual({ count: 1, amountPaise: 10000 });
    expect(rep.remunerationClaims.byStatus.APPROVED).toEqual({ count: 1, amountPaise: 20000 });
    expect(rep.note).toContain('not proof of payment');
    const sub = rep.subjectWiseAllocation.find((s: any) => s.subjectId === 'sub-1');
    expect(sub.evaluators.length).toBe(2);
    expect(sub.setters.map((s: any) => s.id)).toContain('fac-1');
    expect(sub.authorizedForMarks.map((s: any) => s.id)).toContain('fac-1');
    expect(rep.pendingMarksSubmissions).toEqual([{ facultyId: 'fac-1', draft: 1, submitted: 1 }]);
    expect(rep.examinerWorkload.labRecordsAwaitingReview).toBe(2);
    await expect(ctrl.examinerReports(examStaff, 'exam-404')).rejects.toThrow('Examination not found in this scope');
  });

  it('records expertise (staff) and own availability with composite-key upserts', async () => {
    const { ctrl, prisma } = makeHarness();
    const exp: any = await ctrl.upsertExpertise(examStaff, 'exam-1', { facultyId: 'fac-1', subjectId: 'sub-1', level: 'PRIMARY' } as any);
    expect(exp.facultyId).toBe('fac-1');
    const expWhere = prisma.facultySubjectExpertise.upsert.mock.calls[0][0].where;
    expect(expWhere.facultyId_subjectId).toEqual({ facultyId: 'fac-1', subjectId: 'sub-1' });

    const av: any = await ctrl.upsertMyAvailability(faculty1, { examId: 'exam-1', date: '2099-01-10', shift: 'MORNING' } as any);
    expect(av.facultyId).toBe('fac-1');
    expect(av.available).toBe(true);
    await expect(ctrl.upsertMyAvailability(faculty1, { examId: 'exam-1', date: '10/01/2099', shift: 'MORNING' } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('RBAC guard: workspace/reports/expertise/availability roles are enforced', () => {
    const guard = new RolesGuard(new Reflector());
    const makeCtx = (handler: any, role: UserRole): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => ExaminerWorkspaceController,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'T' } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.getWorkspace, UserRole.STUDENT))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.examinerReports, UserRole.FACULTY))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.upsertExpertise, UserRole.FACULTY))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.upsertMyAvailability, UserRole.EXAMINATION))).toThrow(ForbiddenException);
    expect(guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.getWorkspace, UserRole.FACULTY))).toBe(true);
    expect(guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.examinerReports, UserRole.EXAMINATION))).toBe(true);
    expect(guard.canActivate(makeCtx(ExaminerWorkspaceController.prototype.upsertExpertise, UserRole.SUPER_ADMIN))).toBe(true);
  });
});
