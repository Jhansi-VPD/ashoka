import { ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MarksWorkflowStatus, UserRole } from '@prisma/client';
import { AssessmentsController } from '../assessments/assessments.module';
import { InternalAssessmentService } from '../assignments/assignments.module';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { EvaluationController } from '../evaluation/evaluation.module';
import { MarksProcessingService } from '../results/marks-processing.service';
import { ResultsController } from '../results/results.module';

function mockExecContext(user: AuthUser, handler: Function, controllerClass: Function): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler,
    getClass: () => controllerClass,
  } as unknown as ExecutionContext;
}

describe('P1-02: Internal Assessment Sync, Unified External Marks & Corrections', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  const facultyUser: AuthUser = {
    id: 'u-fac-1',
    facultyId: 'fac-1',
    email: 'fac1@ashoka.edu',
    role: UserRole.FACULTY,
    name: 'Dr. Faculty',
    permissions: [],
  };
  const examUser: AuthUser = {
    id: 'u-exam-1',
    email: 'exam@ashoka.edu',
    role: UserRole.EXAMINATION,
    name: 'Controller',
    permissions: [],
  };
  const superAdminUser: AuthUser = {
    id: 'u-admin-1',
    email: 'admin@ashoka.edu',
    role: UserRole.SUPER_ADMIN,
    name: 'Principal / Super Admin',
    permissions: [],
  };
  const studentUser: AuthUser = {
    id: 'u-stu-1',
    studentId: 'stu-1',
    email: 'stu1@ashoka.edu',
    role: UserRole.STUDENT,
    name: 'Student One',
    permissions: [],
  };

  it('1. Assessment submission & LOCKED transition automatically sync InternalAssessmentResult', async () => {
    const components: any[] = [];
    const entries: any[] = [];
    const iaResults: any[] = [];
    const histories: any[] = [];
    const assessments = [
      {
        id: 'ass-1',
        title: 'Mid Term 1',
        type: 'MID_TERM',
        facultyId: 'fac-1',
        subjectId: 'sub-1',
        batchId: 'batch-1',
        maxMarks: 30,
        passMarks: 12,
        weightagePct: 50,
        status: 'CONDUCTED',
        subject: { id: 'sub-1', code: 'CS301', name: 'Algorithms', semesterId: 'sem-5' },
        batch: { id: 'batch-1', name: 'Batch A' },
      },
    ];
    const assessmentMarks = [
      {
        id: 'am-1',
        assessmentId: 'ass-1',
        studentId: 'stu-1',
        marksObtained: 24,
        isAbsent: false,
        isMalpractice: false,
        isWithheld: false,
        remarks: null,
        status: 'DRAFT',
      },
    ];

    const prisma: any = {
      assessment: {
        findUnique: jest.fn(async ({ where, include }: any) => {
          const a = assessments.find((x) => x.id === where.id);
          if (!a) return null;
          return {
            ...a,
            ...(include?.marks ? { marks: assessmentMarks } : {}),
          };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = assessments.findIndex((x) => x.id === where.id);
          assessments[idx] = { ...assessments[idx], ...data };
          return assessments[idx];
        }),
      },
      assessmentMark: {
        findMany: jest.fn(async ({ where }: any) => assessmentMarks.filter((m) => m.assessmentId === where.assessmentId)),
        updateMany: jest.fn(async ({ data }: any) => {
          assessmentMarks.forEach((m) => Object.assign(m, data));
          return { count: assessmentMarks.length };
        }),
      },
      student: {
        findMany: jest.fn(async () => [{ id: 'stu-1', rollNumber: '24CSE01' }]),
      },
      internalAssessmentComponent: {
        findUnique: jest.fn(async ({ where }: any) => {
          const k = where.subjectId_semesterId_name;
          return components.find((c) => c.subjectId === k.subjectId && c.semesterId === k.semesterId && c.name === k.name) ?? null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          components.filter((c) => c.subjectId === where.subjectId && c.semesterId === where.semesterId)
        ),
        create: jest.fn(async ({ data }: any) => {
          const created = { id: `comp-${components.length + 1}`, ...data };
          components.push(created);
          return created;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = components.findIndex((c) => c.id === where.id);
          components[idx] = { ...components[idx], ...data };
          return components[idx];
        }),
      },
      academicYear: {
        findFirst: jest.fn(async () => ({ id: 'ay-1', isCurrent: true })),
      },
      internalAssessmentRule: {
        findFirst: jest.fn(async () => null),
      },
      internalAssessmentEntry: {
        findFirst: jest.fn(async ({ where }: any) =>
          entries.find(
            (e) =>
              e.componentId === where.componentId &&
              e.studentId === where.studentId &&
              e.sourceAssignmentId === where.sourceAssignmentId
          ) ?? null
        ),
        findMany: jest.fn(async ({ where }: any) =>
          entries.filter(
            (e) => e.studentId === where.studentId && e.subjectId === where.subjectId && e.semesterId === where.semesterId
          )
        ),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `iae-${entries.length + 1}`, ...data };
          entries.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = entries.findIndex((e) => e.id === where.id);
          entries[idx] = { ...entries[idx], ...data };
          return entries[idx];
        }),
      },
      internalAssessmentResult: {
        findUnique: jest.fn(async ({ where }: any) => {
          const k = where.studentId_subjectId_semesterId;
          return iaResults.find((r) => r.studentId === k.studentId && r.subjectId === k.subjectId && r.semesterId === k.semesterId) ?? null;
        }),
        upsert: jest.fn(async ({ where, update, create }: any) => {
          const k = where.studentId_subjectId_semesterId;
          const idx = iaResults.findIndex((r) => r.studentId === k.studentId && r.subjectId === k.subjectId && r.semesterId === k.semesterId);
          if (idx >= 0) {
            iaResults[idx] = { ...iaResults[idx], ...update };
            return iaResults[idx];
          }
          const created = { id: `iar-${iaResults.length + 1}`, ...create };
          iaResults.push(created);
          return created;
        }),
      },
      internalAssessmentHistory: {
        create: jest.fn(async ({ data }: any) => {
          histories.push(data);
          return data;
        }),
      },
      notification: { create: jest.fn(async ({ data }: any) => ({ id: 'notif-1', ...data })) },
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    };

    const iaService = new InternalAssessmentService(prisma, { log: jest.fn() } as any);
    const ctrl = new AssessmentsController(prisma, { log: jest.fn() } as any, { dispatch: jest.fn() } as any, iaService);

    await ctrl.submitAssessmentMarks(facultyUser, 'ass-1', { ip: '127.0.0.1' } as any);
    expect(iaResults).toHaveLength(1);
    expect(iaResults[0].totalMarks).toBe(24);
    expect(iaResults[0].maxMarks).toBe(30);
    expect(entries).toHaveLength(1);

    // Updating mark and moving assessment to LOCKED updates cleanly without duplicating manual entry
    assessmentMarks[0].marksObtained = 27;
    await ctrl.transitionStatus(facultyUser, 'ass-1', { status: 'LOCKED' } as any, { ip: '127.0.0.1' } as any);
    expect(entries).toHaveLength(1);
    expect(iaResults[0].totalMarks).toBe(27);
  });

  it('2. Rejects duplicate manual InternalAssessmentEntry records when sourceAssignmentId is null', async () => {
    const entries: any[] = [];
    const prisma: any = {
      internalAssessmentComponent: { findMany: jest.fn(async () => [{ id: 'comp-1', name: 'IA1', componentType: 'QUIZ', maxMarks: 20 }]) },
      internalAssessmentRule: { findFirst: jest.fn(async () => null) },
      internalAssessmentEntry: {
        findFirst: jest.fn(async ({ where }: any) =>
          entries.find(
            (e) =>
              e.componentId === where.componentId &&
              e.studentId === where.studentId &&
              e.sourceAssignmentId === where.sourceAssignmentId
          ) ?? null
        ),
        findMany: jest.fn(async () => entries),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `iae-${entries.length + 1}`, ...data };
          entries.push(row);
          return row;
        }),
      },
      internalAssessmentResult: {
        findUnique: jest.fn(async () => null),
        upsert: jest.fn(async ({ create }: any) => ({ id: 'iar-1', ...create })),
      },
      internalAssessmentHistory: { create: jest.fn(async () => ({})) },
    };

    const iaService = new InternalAssessmentService(prisma, { log: jest.fn() } as any);
    await iaService.syncAssignmentMarkIdempotent(
      { componentId: 'comp-1', studentId: 'stu-1', subjectId: 'sub-1', semesterId: 'sem-5', maxMarks: 20, marksAwarded: 16 },
      'Dr. Faculty'
    );
    await expect(
      iaService.syncAssignmentMarkIdempotent(
        { componentId: 'comp-1', studentId: 'stu-1', subjectId: 'sub-1', semesterId: 'sem-5', maxMarks: 20, marksAwarded: 18 },
        'Dr. Faculty'
      )
    ).rejects.toThrow(ConflictException);
    expect(entries).toHaveLength(1);
  });

  it('3 & 4. All three external marks-entry paths compute identical IA-blended totals and apply custom grade bands', async () => {
    const makeEnv = () => {
      const store = new Map<string, any>();
      const customBands = [
        { minPct: 85, grade: 'S', passed: true },
        { minPct: 70, grade: 'A', passed: true },
        { minPct: 50, grade: 'B', passed: true },
        { minPct: 0, grade: 'F', passed: false },
      ];
      const examSub = {
        examId: 'exam-1',
        subjectId: 'sub-1',
        maximumMarks: 100,
        passingMarks: 40,
        internalMaxMarks: 40,
        externalMaxMarks: 60,
        internalWeightPct: 40,
        externalWeightPct: 60,
      };
      const prisma: any = {
        examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem', branchId: 'br-1', defaultMaxMarks: 100 })) },
        examinationSubject: { findUnique: jest.fn(async () => examSub) },
        subject: { findUnique: jest.fn(async () => ({ id: 'sub-1', code: 'CS301', credits: 4, maxMarks: 100 })) },
        facultyAllocation: { findFirst: jest.fn(async () => ({ id: 'alloc-1' })) },
        examFacultyAuthorization: { findUnique: jest.fn(async () => ({ id: 'auth-1' })) },
        internalAssessmentResult: { findFirst: jest.fn(async () => ({ totalMarks: 32, maxMarks: 40 })) }, // 80% IA
        institutionSetting: { findUnique: jest.fn(async ({ where }: any) => (where.key === 'grading.gradeBands' ? { value: customBands } : null)) },
        marksRecord: {
          findUnique: jest.fn(async ({ where }: any) => {
            const k = where.examId_studentId_subjectId;
            return store.get(`${k.examId}:${k.studentId}:${k.subjectId}`) ?? null;
          }),
          upsert: jest.fn(async ({ where, create, update }: any) => {
            const k = where.examId_studentId_subjectId;
            const key = `${k.examId}:${k.studentId}:${k.subjectId}`;
            const prev = store.get(key);
            const next = prev ? { ...prev, ...update } : { id: `mr-${key}`, ...create };
            store.set(key, next);
            return next;
          }),
        },
        evaluationBatch: {
          findUnique: jest.fn(async () => ({
            id: 'batch-1',
            examId: 'exam-1',
            subjectId: 'sub-1',
            facultyId: 'fac-1',
            status: 'IN_PROGRESS',
            conflictFlagged: false,
            subject: { code: 'CS301' },
            exam: { name: 'End Sem' },
            scripts: [{ id: 'sc-1', studentId: 'stu-1', barcode: 'BAR-1', maxMarks: 60, totalMarks: 54, status: 'SAVED' }],
          })),
          update: jest.fn(async () => ({})),
        },
        scriptEvaluation: { updateMany: jest.fn(async () => ({})) },
        notification: { create: jest.fn(async ({ data }: any) => ({ id: 'notif-1', ...data })) },
        $transaction: jest.fn(async (fn: any) => fn(prisma)),
      };
      const marksProcessing = new MarksProcessingService(prisma);
      const resultsCtrl = new ResultsController(prisma, { log: jest.fn() } as any, {} as any, { dispatch: jest.fn() } as any, marksProcessing);
      const evalCtrl = new EvaluationController(prisma, { log: jest.fn() } as any, marksProcessing);
      return { store, marksProcessing, resultsCtrl, evalCtrl };
    };

    // Expected blend: (32/40)*40 + (54/60)*60 = 32 + 54 = 86 -> hits minPct 85 => Grade 'S'
    const env1 = makeEnv();
    const res1 = await env1.resultsCtrl.upsertMark(facultyUser, 'exam-1', {
      studentId: 'stu-1',
      subjectId: 'sub-1',
      externalMarks: 54,
    });

    const env2 = makeEnv();
    await env2.resultsCtrl.saveFacultyExamMarks(
      facultyUser,
      'exam-1',
      { subjectId: 'sub-1', rows: [{ studentId: 'stu-1', externalMarks: 54 }] },
      { ip: '127.0.0.1' } as any
    );
    const res2 = env2.store.get('exam-1:stu-1:sub-1');

    const env3 = makeEnv();
    await env3.evalCtrl.submitEvaluationBatch(facultyUser, 'batch-1', { ip: '127.0.0.1' } as any);
    const res3 = env3.store.get('exam-1:stu-1:sub-1');

    expect(res1.marksObtained).toBe(86);
    expect(res1.grade).toBe('S');
    expect(res2.marksObtained).toBe(res1.marksObtained);
    expect(res2.grade).toBe(res1.grade);
    expect(res3.marksObtained).toBe(res1.marksObtained);
    expect(res3.grade).toBe(res1.grade);
  });

  it('5. Blocks overwriting marks in REVIEWED, APPROVED, or PUBLISHED status with ConflictException (409)', async () => {
    for (const lockedStatus of [MarksWorkflowStatus.REVIEWED, MarksWorkflowStatus.APPROVED, MarksWorkflowStatus.PUBLISHED]) {
      const prisma: any = {
        marksRecord: {
          findUnique: jest.fn(async () => ({ id: 'mr-1', status: lockedStatus, marksObtained: 80 })),
        },
        facultyAllocation: { findFirst: jest.fn(async () => ({ id: 'alloc-1' })) },
        examFacultyAuthorization: { findUnique: jest.fn(async () => ({ id: 'auth-1' })) },
        examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', branchId: 'br-1' })) },
        examinationSubject: { findUnique: jest.fn(async () => null) },
        subject: { findUnique: jest.fn(async () => ({ id: 'sub-1', code: 'CS301', maxMarks: 100 })) },
      };
      const svc = new MarksProcessingService(prisma);
      const resultsCtrl = new ResultsController(prisma, { log: jest.fn() } as any, {} as any, {} as any, svc);

      await expect(
        svc.process({ user: facultyUser, examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-1', marksObtained: 55 })
      ).rejects.toThrow(ConflictException);

      await expect(
        resultsCtrl.saveFacultyExamMarks(
          facultyUser,
          'exam-1',
          { subjectId: 'sub-1', rows: [{ studentId: 'stu-1', marksObtained: 55 }] },
          { ip: '127.0.0.1' } as any
        )
      ).rejects.toThrow(ConflictException);
    }
  });

  it('6 & 7. Enforces FACULTY authorization on POST /examinations/:id/marks/correction-request and stores reviewable EXAM requests', async () => {
    expect(
      guard.canActivate(mockExecContext(facultyUser, ResultsController.prototype.requestMarksCorrection, ResultsController))
    ).toBe(true);
    expect(() =>
      guard.canActivate(mockExecContext(studentUser, ResultsController.prototype.requestMarksCorrection, ResultsController))
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(mockExecContext(examUser, ResultsController.prototype.requestMarksCorrection, ResultsController))
    ).toThrow(ForbiddenException);

    const requests: any[] = [];
    const marksRecords = [
      { id: 'mr-1', examId: 'exam-1', subjectId: 'sub-1', studentId: 'stu-1', marksObtained: 72, maxMarks: 100, grade: 'A', resultCase: 'PRESENT', credits: 4 },
    ];
    const prisma: any = {
      examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem', branchId: 'br-1' })) },
      facultyAllocation: {
        findFirst: jest.fn(async ({ where }: any) => (where.facultyId === 'fac-1' && where.subjectId === 'sub-1' ? { id: 'alloc-1' } : null)),
      },
      marksRecord: {
        findUnique: jest.fn(async ({ where }: any) => {
          const k = where.examId_studentId_subjectId;
          return marksRecords.find((m) => m.examId === k.examId && m.studentId === k.studentId && m.subjectId === k.subjectId) ?? null;
        }),
        findFirst: jest.fn(async () => marksRecords[0]),
        findMany: jest.fn(async () => marksRecords),
        updateMany: jest.fn(async ({ data }: any) => {
          Object.assign(marksRecords[0], data);
          return { count: 1 };
        }),
      },
      marksMemo: { updateMany: jest.fn(async () => ({ count: 1 })) },
      marksCorrectionRequest: {
        findFirst: jest.fn(async ({ where }: any) =>
          requests.find((r) => r.examId === where.examId && r.studentId === where.studentId && r.status === where.status) ?? null
        ),
        findUnique: jest.fn(async ({ where }: any) => requests.find((r) => r.id === where.id) ?? null),
        create: jest.fn(async ({ data }: any) => {
          const created = { id: `corr-${requests.length + 1}`, ...data, faculty: { id: 'fac-1', userId: 'u-fac-1' }, assessment: null };
          requests.push(created);
          return created;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = requests.findIndex((r) => r.id === where.id);
          requests[idx] = { ...requests[idx], ...data };
          return requests[idx];
        }),
      },
      institutionSetting: { findUnique: jest.fn(async () => null) },
      notification: { create: jest.fn(async ({ data }: any) => ({ id: 'notif-1', ...data })) },
    };

    const resultsCtrl = new ResultsController(prisma, { log: jest.fn() } as any, {} as any, { dispatch: jest.fn() } as any, new MarksProcessingService(prisma));

    // Unallocated subject rejected with ForbiddenException
    await expect(
      resultsCtrl.requestMarksCorrection(facultyUser, 'exam-1', { ip: '127.0.0.1' } as any, {
        subjectId: 'sub-other',
        studentId: 'stu-1',
        requestedMarks: 80,
        reason: 'Retotaling',
      })
    ).rejects.toThrow(ForbiddenException);

    // Non-existent mark record rejected with NotFoundException
    await expect(
      resultsCtrl.requestMarksCorrection(facultyUser, 'exam-1', { ip: '127.0.0.1' } as any, {
        subjectId: 'sub-1',
        studentId: 'stu-missing',
        requestedMarks: 80,
        reason: 'Retotaling',
      })
    ).rejects.toThrow(NotFoundException);

    // Valid correction request stored as PENDING and reviewable via AssessmentsController
    const corr = await resultsCtrl.requestMarksCorrection(facultyUser, 'exam-1', { ip: '127.0.0.1' } as any, {
      subjectId: 'sub-1',
      studentId: 'stu-1',
      requestedMarks: 84,
      reason: 'Q3 totaling error verified against script',
    });
    expect(corr.targetType).toBe('EXAM');
    expect(corr.status).toBe('PENDING');

    const assessmentsCtrl = new AssessmentsController(prisma, { log: jest.fn() } as any, { dispatch: jest.fn() } as any);
    await expect(
      assessmentsCtrl.reviewCorrectionRequest(
        examUser,
        corr.id,
        { decision: 'APPROVED', reviewRemarks: 'Attempt by Exam role' },
        { ip: '127.0.0.1' } as any
      )
    ).rejects.toThrow(ForbiddenException);

    const reviewed = await assessmentsCtrl.reviewCorrectionRequest(
      superAdminUser,
      corr.id,
      { decision: 'APPROVED', reviewRemarks: 'Approved by Super Admin' },
      { ip: '127.0.0.1' } as any
    );
    expect(reviewed.status).toBe('APPROVED');
    expect(marksRecords[0].marksObtained).toBe(84);
  });
});
