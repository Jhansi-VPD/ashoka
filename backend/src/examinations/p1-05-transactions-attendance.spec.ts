import { BadRequestException, ConflictException } from '@nestjs/common';
import { ExamDayStatus, MarksWorkflowStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { EvaluationController } from '../evaluation/evaluation.module';
import { InvigilationController } from '../invigilation/invigilation.module';
import { MarksProcessingService } from '../results/marks-processing.service';
import { CondonationService, ExaminationsController } from './examinations.module';

describe('P1-05: Atomic Transactions, Invigilation Conflict Guards & Attendance Propagation', () => {
  const examUser: AuthUser = {
    id: 'u-exam-1',
    email: 'exam@ashoka.edu',
    role: UserRole.EXAMINATION,
    name: 'Controller',
    permissions: [],
  };
  const facultyUser: AuthUser = {
    id: 'u-fac-1',
    facultyId: 'fac-1',
    email: 'fac1@ashoka.edu',
    role: UserRole.FACULTY,
    name: 'Prof. Invigilator',
    permissions: [],
  };

  it('1. Rolls back generateSeating completely when a mid-transaction write fails', async () => {
    const dbPlans: any[] = [];
    const dbAllocs: any[] = [{ id: 'old-alloc-1', examId: 'exam-1', slotId: 'slot-1', studentId: 'stu-0' }];

    const prisma: any = {
      examTimetableSlot: {
        findMany: jest.fn(async () => [{ id: 'slot-1', examId: 'exam-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning' }]),
      },
      examRoom: {
        findMany: jest.fn(async () => [
          { id: 'room-1', roomNumber: '101', rowsCount: 5, columnsCount: 6, capacity: 30, unavailableSeats: [], blockedSeats: [], status: 'Available' },
        ]),
      },
      examRegistration: {
        findMany: jest.fn(async () => [
          { studentId: 'stu-1', subjectIds: ['sub-1'], student: { rollNumber: '24CSE01', branchId: 'br-1' } },
          { studentId: 'stu-2', subjectIds: ['sub-1'], student: { rollNumber: '24CSE02', branchId: 'br-1' } },
        ]),
      },
      institutionSetting: { findUnique: jest.fn(async () => null) },
      // generateSeating skips eligibility-blocked students; none blocked in this fixture.
      eligibilityRecord: { findMany: jest.fn(async () => []) },
      seatingPlan: {
        findFirst: jest.fn(async () => null),
      },
      $transaction: jest.fn(async (fn: any) => {
        const snapPlans = [...dbPlans];
        const snapAllocs = [...dbAllocs];
        let createCount = 0;
        const tx: any = {
          seatingPlan: {
            findFirst: jest.fn(async () => null),
            updateMany: jest.fn(async () => ({ count: 0 })),
            create: jest.fn(async ({ data }: any) => {
              const p = { id: 'plan-new', ...data };
              dbPlans.push(p);
              return p;
            }),
          },
          seatingGenerationLog: { create: jest.fn(async () => ({})) },
          seatingAllocation: {
            deleteMany: jest.fn(async () => {
              dbAllocs.length = 0;
              return { count: 1 };
            }),
            create: jest.fn(async ({ data }: any) => {
              createCount++;
              if (createCount === 2) throw new Error('Injected DB failure on 2nd seat');
              const a = { id: `alloc-${createCount}`, ...data };
              dbAllocs.push(a);
              return a;
            }),
          },
        };
        try {
          return await fn(tx);
        } catch (err) {
          dbPlans.length = 0;
          dbPlans.push(...snapPlans);
          dbAllocs.length = 0;
          dbAllocs.push(...snapAllocs);
          throw err;
        }
      }),
    };

    const ctrl = new ExaminationsController(
      prisma,
      { log: jest.fn() } as any,
      {} as any,
      new CondonationService(prisma, { log: jest.fn() } as any),
      {} as any,
      {} as any,
    );

    await expect(ctrl.generateSeating(examUser, 'exam-1', { policy: 'CONSECUTIVE' })).rejects.toThrow('Injected DB failure');
    expect(dbPlans).toHaveLength(0);
    expect(dbAllocs).toHaveLength(1);
    expect(dbAllocs[0].id).toBe('old-alloc-1');
  });

  it('2. Rejects double-booked faculty duty on same date and shift with HTTP 409 ConflictException', async () => {
    const duties: any[] = [];
    const prisma: any = {
      examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem' })) },
      examRoom: { findUnique: jest.fn(async () => ({ id: 'room-1', roomNumber: '101', centreId: 'c-1' })) },
      faculty: { findUnique: jest.fn(async () => ({ id: 'fac-1', name: 'Prof. Invigilator' })) },
      $transaction: jest.fn(async (fn: any) => {
        const tx: any = {
          invigilationDuty: {
            findFirst: jest.fn(async ({ where }: any) =>
              duties.find(
                (d) =>
                  d.facultyId === where.facultyId &&
                  d.date === where.date &&
                  d.shift === where.shift &&
                  d.status !== 'DECLINED'
              ) ?? null
            ),
            create: jest.fn(async ({ data }: any) => {
              const d = { id: `duty-${duties.length + 1}`, ...data };
              duties.push(d);
              return d;
            }),
          },
          notification: { create: jest.fn(async ({ data }: any) => ({ id: 'n-1', ...data })) },
          // Examiner Workflow Enhancement: duty assignment also verifies no
          // practical/viva examiner clash; mock reports no clash.
          practicalSession: { findFirst: jest.fn(async () => null) },
        };
        return fn(tx);
      }),
    };

    const ctrl = new InvigilationController(prisma, { log: jest.fn() } as any, new MarksProcessingService(prisma));
    await ctrl.assignDuty(
      examUser,
      { examId: 'exam-1', roomId: 'room-1', facultyId: 'fac-1', date: '2026-12-12', shift: 'Morning', role: 'ROOM_INVIGILATOR' },
      { ip: '127.0.0.1' } as any
    );

    await expect(
      ctrl.assignDuty(
        examUser,
        { examId: 'exam-1', roomId: 'room-2', facultyId: 'fac-1', date: '2026-12-12', shift: 'Morning', role: 'CHIEF_INVIGILATOR' },
        { ip: '127.0.0.1' } as any
      )
    ).rejects.toThrow(ConflictException);
    expect(duties).toHaveLength(1);
  });

  it('3. Rejects invalid or repeated respondToDuty status transitions', async () => {
    const duty = {
      id: 'duty-1',
      facultyId: 'fac-1',
      status: 'ASSIGNED',
      date: '2026-12-12',
      shift: 'Morning',
      room: { roomNumber: '101' },
      exam: { name: 'End Sem' },
    };
    const prisma: any = {
      invigilationDuty: {
        findUnique: jest.fn(async () => ({ ...duty })),
      },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          invigilationDuty: {
            update: jest.fn(async ({ data }: any) => {
              duty.status = data.status;
              return { ...duty };
            }),
          },
          notification: { create: jest.fn(async () => ({})) },
        })
      ),
    };

    const ctrl = new InvigilationController(prisma, { log: jest.fn() } as any, new MarksProcessingService(prisma));

    // Declining without reason rejected with BadRequestException
    await expect(
      ctrl.respondToDuty(facultyUser, 'duty-1', { decision: 'DECLINED' }, { ip: '127.0.0.1' } as any)
    ).rejects.toThrow(BadRequestException);

    // ASSIGNED -> ACCEPTED succeeds once
    const accepted = await ctrl.respondToDuty(facultyUser, 'duty-1', { decision: 'ACCEPTED' }, { ip: '127.0.0.1' } as any);
    expect(accepted.status).toBe('ACCEPTED');

    // Repeated ACCEPTED -> ACCEPTED or ACCEPTED -> DECLINED rejected with ConflictException
    await expect(
      ctrl.respondToDuty(facultyUser, 'duty-1', { decision: 'ACCEPTED' }, { ip: '127.0.0.1' } as any)
    ).rejects.toThrow(ConflictException);
    await expect(
      ctrl.respondToDuty(facultyUser, 'duty-1', { decision: 'DECLINED', declineReason: 'Late' }, { ip: '127.0.0.1' } as any)
    ).rejects.toThrow(ConflictException);
  });

  it('4 & 5. Propagates ABSENT & MALPRACTICE from hall attendance and exam-day attendance to MarksRecord and protects finalized marks', async () => {
    const marksMap = new Map<string, any>();
    const attRows: any[] = [];
    const prisma: any = {
      examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem', defaultMaxMarks: 100 })) },
      examinationSubject: { findUnique: jest.fn(async () => null) },
      subject: { findUnique: jest.fn(async () => ({ id: 'sub-1', code: 'CS301', credits: 4, maxMarks: 100 })) },
      internalAssessmentResult: { findFirst: jest.fn(async () => null) },
      institutionSetting: { findUnique: jest.fn(async () => null) },
      invigilationDuty: {
        findUnique: jest.fn(async () => ({
          id: 'duty-1',
          examId: 'exam-1',
          slotId: 'slot-1',
          roomId: 'room-1',
          subjectId: null, // tests fallback to slot.subjectId
          facultyId: 'fac-1',
          date: '2026-12-12',
          room: { roomNumber: '101' },
          exam: { name: 'End Sem', defaultMaxMarks: 100 },
          slot: { id: 'slot-1', subjectId: 'sub-1' },
        })),
      },
      $transaction: jest.fn(async (fn: any) => {
        const snapMarks = new Map(Array.from(marksMap.entries()).map(([k, v]) => [k, { ...v }]));
        const snapAtt = [...attRows];
        const tx: any = {
          examTimetableSlot: { findUnique: jest.fn(async () => ({ id: 'slot-1', subjectId: 'sub-1' })) },
          examination: prisma.examination,
          examinationSubject: prisma.examinationSubject,
          subject: prisma.subject,
          internalAssessmentResult: prisma.internalAssessmentResult,
          institutionSetting: prisma.institutionSetting,
          marksRecord: {
            findUnique: jest.fn(async ({ where }: any) => {
              const k = where.examId_studentId_subjectId;
              return marksMap.get(`${k.examId}:${k.studentId}:${k.subjectId}`) ?? null;
            }),
            upsert: jest.fn(async ({ where, update, create }: any) => {
              const k = where.examId_studentId_subjectId;
              const key = `${k.examId}:${k.studentId}:${k.subjectId}`;
              const next = marksMap.has(key) ? { ...marksMap.get(key), ...update } : { id: `mr-${key}`, ...create };
              marksMap.set(key, next);
              return next;
            }),
          },
          examCandidateAttendance: {
            upsert: jest.fn(async ({ create }: any) => {
              attRows.push(create);
              return create;
            }),
          },
          hallAttendanceSubmission: {
            upsert: jest.fn(async ({ create }: any) => ({ id: 'sub-att-1', ...create })),
          },
        };
        try {
          return await fn(tx);
        } catch (err) {
          marksMap.clear();
          snapMarks.forEach((v, k) => marksMap.set(k, v));
          attRows.length = 0;
          attRows.push(...snapAtt);
          throw err;
        }
      }),
    };

    const marksProcessing = new MarksProcessingService(prisma);
    const invigCtrl = new InvigilationController(prisma, { log: jest.fn() } as any, marksProcessing);

    // Hall attendance propagates ABSENT (stu-1) & MALPRACTICE (stu-2)
    await invigCtrl.submitHallAttendance(
      facultyUser,
      'duty-1',
      {
        entries: [
          { studentId: 'stu-1', seatNumber: 'A1', status: ExamDayStatus.ABSENT },
          { studentId: 'stu-2', seatNumber: 'A2', status: ExamDayStatus.MALPRACTICE, incidentNote: 'Unauthorized notes' },
          { studentId: 'stu-3', seatNumber: 'A3', status: ExamDayStatus.PRESENT },
        ],
      },
      { ip: '127.0.0.1' } as any
    );

    expect(marksMap.get('exam-1:stu-1:sub-1')?.grade).toBe('AB');
    expect(marksMap.get('exam-1:stu-1:sub-1')?.resultCase).toBe('ABSENT');
    expect(marksMap.get('exam-1:stu-2:sub-1')?.grade).toBe('MP');
    expect(marksMap.get('exam-1:stu-2:sub-1')?.malpracticeFlag).toBe(true);
    expect(marksMap.get('exam-1:stu-3:sub-1')).toBeUndefined();

    // Also test Exam-Day Attendance propagation & finalized marks protection rollback
    marksMap.set('exam-1:stu-locked:sub-1', {
      id: 'mr-locked',
      status: MarksWorkflowStatus.PUBLISHED,
      marksObtained: 90,
    });
    const examCtrl = new ExaminationsController(
      prisma,
      { log: jest.fn() } as any,
      {} as any,
      new CondonationService(prisma, { log: jest.fn() } as any),
      {} as any,
      {} as any,
      marksProcessing
    );
    const attBefore = attRows.length;
    await expect(
      examCtrl.recordExamDayAttendance(examUser, 'exam-1', {
        slotId: 'slot-1',
        roomId: 'room-1',
        studentId: 'stu-locked',
        seatNumber: 'B1',
        status: ExamDayStatus.ABSENT,
      })
    ).rejects.toThrow(ConflictException);
    expect(attRows).toHaveLength(attBefore); // attendance write rolled back when MarksRecord was PUBLISHED
  });

  it('6. Excludes ABSENT students when assigning script evaluation batches', async () => {
    const createdScripts: any[] = [];
    const prisma: any = {
      examination: { findUnique: jest.fn(async () => ({ id: 'exam-1', name: 'End Sem' })) },
      subject: { findUnique: jest.fn(async () => ({ id: 'sub-1', code: 'CS301', name: 'Algo', maxMarks: 100 })) },
      faculty: { findUnique: jest.fn(async () => ({ id: 'fac-1', name: 'Evaluator' })) },
      examCandidateAttendance: { findMany: jest.fn(async () => [{ studentId: 'stu-absent' }]) },
      marksRecord: { findMany: jest.fn(async () => []) },
      student: {
        findMany: jest.fn(async ({ where }: any) => {
          expect(where.id.notIn).toContain('stu-absent');
          return [{ id: 'stu-present', rollNumber: '24CSE01' }].filter((s) => !where.id.notIn.includes(s.id));
        }),
      },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          evaluationBatch: { create: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })) },
          scriptEvaluation: {
            create: jest.fn(async ({ data }: any) => {
              createdScripts.push(data);
              return data;
            }),
          },
          notification: { create: jest.fn(async () => ({})) },
        })
      ),
    };

    const evalCtrl = new EvaluationController(prisma, { log: jest.fn() } as any, new MarksProcessingService(prisma));
    await evalCtrl.assignBatch(
      examUser,
      { examId: 'exam-1', subjectId: 'sub-1', facultyId: 'fac-1', role: 'EVALUATOR', scriptCount: 1, deadline: '2026-12-20' },
      { ip: '127.0.0.1' } as any
    );

    expect(createdScripts).toHaveLength(1);
    expect(createdScripts[0].studentId).toBe('stu-present');
    expect(createdScripts[0].studentId).not.toBe('stu-absent');
  });
});
