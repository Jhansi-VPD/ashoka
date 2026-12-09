import { ConflictException } from '@nestjs/common';
import { MarksWorkflowStatus } from '@prisma/client';
import { ResultsController } from '../results/results.module';
import { CondonationService, ExaminationsController } from './examinations.module';

describe('Phase 1 P0 Stabilization Checks (P0-01, P0-03, P0-04)', () => {
  it('P0-01: getExamResults attaches memoVersion without altering PUBLISHED marks status', async () => {
    const prisma: any = {
      marksRecord: {
        findMany: jest.fn(async () => [
          {
            id: 'mrk-1',
            examId: 'exam-1',
            studentId: 'stu-1',
            subjectId: 'sub-1',
            marksObtained: 82,
            maxMarks: 100,
            grade: 'A+',
            resultCase: 'PRESENT',
            status: MarksWorkflowStatus.PUBLISHED,
            student: { rollNumber: '24CSE01', name: 'Aarav' },
            subject: { id: 'sub-1', code: 'CS301', name: 'Algorithms' },
          },
          {
            id: 'mrk-2',
            examId: 'exam-1',
            studentId: 'stu-2',
            subjectId: 'sub-1',
            marksObtained: 68,
            maxMarks: 100,
            grade: 'B+',
            resultCase: 'PRESENT',
            status: MarksWorkflowStatus.DRAFT,
            student: { rollNumber: '24CSE02', name: 'Diya' },
            subject: { id: 'sub-1', code: 'CS301', name: 'Algorithms' },
          },
        ]),
      },
      marksMemo: {
        findMany: jest.fn(async () => [{ studentId: 'stu-1', version: 2 }]),
      },
    };
    const results = new ResultsController(prisma, {} as any, {} as any, {} as any, {} as any);
    const out = await results.getExamResults('exam-1');

    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ status: MarksWorkflowStatus.PUBLISHED, memoVersion: 2 });
    expect(out[1]).toMatchObject({ status: MarksWorkflowStatus.DRAFT, memoVersion: 1 });
  });

  it('P0-03: reassignSeat scopes seat conflicts per (slotId, roomId, seatNumber)', async () => {
    const allocations = [
      {
        id: 'alloc-1',
        examId: 'exam-1',
        slotId: 'slot-1',
        roomId: 'room-1',
        studentId: 'stu-1',
        seatNumber: 'A1',
        rowLabel: 'A',
        colNumber: 1,
        slot: { id: 'slot-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning' },
      },
      {
        id: 'alloc-2',
        examId: 'exam-1',
        slotId: 'slot-1',
        roomId: 'room-2',
        studentId: 'stu-2',
        seatNumber: 'A2',
        rowLabel: 'A',
        colNumber: 2,
        slot: { id: 'slot-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning' },
      },
      {
        id: 'alloc-3',
        examId: 'exam-1',
        slotId: 'slot-1',
        roomId: 'room-2',
        studentId: 'stu-3',
        seatNumber: 'A3',
        rowLabel: 'A',
        colNumber: 3,
        slot: { id: 'slot-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning' },
      },
    ];
    const rooms = [
      { id: 'room-1', roomNumber: '101', columnsCount: 6, rowsCount: 5, capacity: 30, unavailableSeats: [], status: 'Available' },
      { id: 'room-2', roomNumber: '102', columnsCount: 6, rowsCount: 5, capacity: 30, unavailableSeats: [], status: 'Available' },
    ];
    const prisma: any = {
      examRoom: {
        findUnique: jest.fn(async ({ where }: any) => rooms.find((r) => r.id === where.id) ?? null),
      },
      seatingAllocation: {
        findUnique: jest.fn(async ({ where }: any) => allocations.find((a) => a.id === where.id) ?? null),
        findFirst: jest.fn(async ({ where }: any) =>
          allocations.find(
            (a) =>
              a.slotId === where.slotId &&
              (!where.roomId || a.roomId === where.roomId) &&
              a.seatNumber === where.seatNumber &&
              (!where.id?.not || a.id !== where.id.not),
          ) ?? null,
        ),
        findMany: jest.fn(async ({ where }: any) =>
          allocations.filter((a) => a.examId === where.examId && a.roomId === where.roomId),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = allocations.findIndex((a) => a.id === where.id);
          allocations[idx] = { ...allocations[idx], ...data };
          return allocations[idx];
        }),
      },
      systemSetting: { findUnique: jest.fn(async () => null) },
    };

    const controller = new ExaminationsController(
      prisma,
      { log: jest.fn() } as any,
      {} as any,
      new CondonationService(prisma, { log: jest.fn() } as any),
      {} as any,
      {} as any,
    );

    // Assigning seat 'A1' in room-2 succeeds even though room-1 already occupies 'A1' in slot-1
    const moved = await controller.reassignSeat('exam-1', 'alloc-2', { roomId: 'room-2', seatNumber: 'A1' });
    expect(moved.roomId).toBe('room-2');
    expect(moved.seatNumber).toBe('A1');

    // Assigning the same seat 'A1' in room-2 to a second student fails with ConflictException
    await expect(
      controller.reassignSeat('exam-1', 'alloc-3', { roomId: 'room-2', seatNumber: 'A1' }),
    ).rejects.toThrow(ConflictException);
  });

  it('P0-04: listRegistrations preserves subjectIds and student details', async () => {
    const prisma: any = {
      examRegistration: {
        findMany: jest.fn(async () => [
          {
            id: 'reg-1',
            examId: 'exam-1',
            studentId: 'stu-1',
            applicationNo: 'APP-2026-0001',
            subjectIds: ['sub-1', 'sub-2', 'sub-3'],
            feePaid: true,
            status: 'CONFIRMED',
            student: { id: 'stu-1', rollNumber: '24CSE01', name: 'Aarav', status: 'ACTIVE' },
          },
        ]),
      },
    };
    const controller = new ExaminationsController(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    const rows = await controller.listRegistrations('exam-1');

    expect(rows).toHaveLength(1);
    expect(rows[0].subjectIds).toEqual(['sub-1', 'sub-2', 'sub-3']);
    expect(rows[0].student.rollNumber).toBe('24CSE01');
  });
});
