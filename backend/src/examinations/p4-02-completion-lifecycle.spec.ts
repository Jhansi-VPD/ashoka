import { BadRequestException, ConflictException } from '@nestjs/common';
import { ExamStatus, MarksWorkflowStatus, UserRole } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { ExamPlanningService } from './exam-planning.service';

const examStaff: AuthUser = { id: 'u-exam-1', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };

function makeHarness(opts: { status: ExamStatus; openCases?: any[]; flaggedMarks?: any[] } = { status: ExamStatus.DRAFT }) {
  const existing: any = {
    id: 'exam-1', name: 'End Sem', status: opts.status,
    examStart: '2026-12-10', examEnd: '2026-12-12',
    regStart: '2026-12-01', regEnd: '2026-12-05',
    outsideCalendarOverride: false, overrideJustification: null,
    calendarEvent: null,
  };
  const tx: any = {
    examination: {
      update: jest.fn(async ({ data }: any) => ({ ...existing, ...data, subjects: [] })),
    },
    examinationAuditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = {
    examination: { findUnique: jest.fn(async () => ({ ...existing })) },
    malpracticeCase: { findMany: jest.fn(async () => opts.openCases ?? []) },
    marksRecord: { findMany: jest.fn(async () => opts.flaggedMarks ?? []) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const service = new ExamPlanningService(prisma, { log: jest.fn() } as any, { createAndDispatch: jest.fn(async () => ({ id: 'n-1' })) } as any);
  return { service, prisma, tx };
}

describe('P4-02 COMPLETED lifecycle (final audit)', () => {
  it('rejects completion from DRAFT and REGISTRATION_OPEN (must reach TIMETABLE_SEATING_APPROVED)', async () => {
    const draft = makeHarness({ status: ExamStatus.DRAFT });
    await expect(draft.service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED }))
      .rejects.toThrow(BadRequestException);

    const regOpen = makeHarness({ status: ExamStatus.REGISTRATION_OPEN });
    await expect(regOpen.service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED }))
      .rejects.toThrow(/Invalid examination lifecycle transition/);

    const elig = makeHarness({ status: ExamStatus.ELIGIBILITY_EVALUATED });
    await expect(elig.service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED }))
      .rejects.toThrow(BadRequestException);
  });

  it('blocks completion while an open malpractice case links an unpublished malpractice mark (cross-module)', async () => {
    const { service } = makeHarness({
      status: ExamStatus.TIMETABLE_SEATING_APPROVED,
      openCases: [{ caseReference: 'MP-2026-TEST', studentId: 'stu-1', subjectId: 'sub-1' }],
      flaggedMarks: [{ studentId: 'stu-1', subjectId: 'sub-1', status: MarksWorkflowStatus.APPROVED }],
    });
    await expect(service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED }))
      .rejects.toThrow(ConflictException);
    await expect(service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED }))
      .rejects.toThrow(/unresolved malpractice/);
  });

  it('allows completion from TIMETABLE_SEATING_APPROVED when no blocking case exists', async () => {
    const { service, tx } = makeHarness({ status: ExamStatus.TIMETABLE_SEATING_APPROVED });
    const updated: any = await service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED });
    expect(updated.status).toBe(ExamStatus.COMPLETED);
    expect(tx.examinationAuditLog.create).toHaveBeenCalled();
  });

  it('allows completion when the linked mark is already PUBLISHED (correction workflow territory)', async () => {
    const { service } = makeHarness({
      status: ExamStatus.TIMETABLE_SEATING_APPROVED,
      openCases: [{ caseReference: 'MP-2026-TEST', studentId: 'stu-1', subjectId: 'sub-1' }],
      flaggedMarks: [{ studentId: 'stu-1', subjectId: 'sub-1', status: MarksWorkflowStatus.PUBLISHED }],
    });
    const updated: any = await service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.COMPLETED });
    expect(updated.status).toBe(ExamStatus.COMPLETED);
  });

  it('does not support reopening COMPLETED back to DRAFT', async () => {
    const { service } = makeHarness({ status: ExamStatus.COMPLETED });
    await expect(service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.DRAFT }))
      .rejects.toThrow(BadRequestException);
    const ok: any = await service.updateExamination(examStaff, 'exam-1', { status: ExamStatus.RESULTS_PUBLISHED });
    expect(ok.status).toBe(ExamStatus.RESULTS_PUBLISHED);
  });
});
