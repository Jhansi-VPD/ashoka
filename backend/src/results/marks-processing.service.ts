import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { MarksWorkflowStatus, PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { computeCombinedSubjectMarks, computeGrade, computeGradePoint } from '../common/domain.util';
import { getGradeBands } from '../common/settings.util';

export const FINALIZED_MARKS_STATUSES: MarksWorkflowStatus[] = [
  MarksWorkflowStatus.REVIEWED,
  MarksWorkflowStatus.APPROVED,
  MarksWorkflowStatus.PUBLISHED,
];

export interface MarksProcessingInput {
  user: { id: string; name: string; facultyId?: string | null };
  examId: string;
  studentId: string;
  subjectId: string;
  externalMarks?: number | null;
  marksObtained?: number | null;
  maxMarks?: number | null;
  resultCase?: 'PRESENT' | 'ABSENT' | 'WITHHELD' | 'EXEMPTED' | string | null;
  remarks?: string | null;
  targetStatus?: MarksWorkflowStatus;
  importBatchId?: string;
  malpracticeFlag?: boolean;
  withheldFlag?: boolean;
  batchId?: string | null;
  enteredByFacultyId?: string | null;
  requireDraftOrSentBack?: boolean;
}

type PrismaClientLike = PrismaClient;

/**
 * Single source of truth for external-marks computation across every marks-entry
 * workflow (faculty batch save, faculty single upsert, admin bulk import, script
 * evaluation submission). Applies Internal Assessment blending, grade bands and the
 * finalized-marks guard so all paths stay numerically and workflow consistent.
 */
@Injectable()
export class MarksProcessingService {
  constructor(private readonly prisma: PrismaService) {}

  async process(input: MarksProcessingInput, client: PrismaClientLike = this.prisma) {
    const existing = await client.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: input.examId, studentId: input.studentId, subjectId: input.subjectId } },
    });
    if (existing && FINALIZED_MARKS_STATUSES.includes(existing.status)) {
      throw new ConflictException('Verified, approved, or published marks cannot be directly overwritten; use controlled correction');
    }
    if (
      input.requireDraftOrSentBack &&
      existing &&
      existing.status !== MarksWorkflowStatus.DRAFT &&
      existing.status !== MarksWorkflowStatus.SENT_BACK
    ) {
      throw new ConflictException('Submitted or finalized marks are locked; use correction request workflow');
    }

    const settingsClient = (client as unknown as { institutionSetting?: unknown })?.institutionSetting
      ? (client as unknown as PrismaService)
      : this.prisma;

    const [exam, examSub, sub, iaResult, bands] = await Promise.all([
      client.examination.findUnique({ where: { id: input.examId } }),
      client.examinationSubject.findUnique({
        where: { examId_subjectId: { examId: input.examId, subjectId: input.subjectId } },
      }),
      client.subject.findUnique({ where: { id: input.subjectId } }),
      client.internalAssessmentResult.findFirst({
        where: { studentId: input.studentId, subjectId: input.subjectId },
        orderBy: { calculatedAt: 'desc' },
      }),
      getGradeBands(settingsClient),
    ]);
    if (!exam) throw new BadRequestException('Examination not found');

    const max = input.maxMarks ?? examSub?.maximumMarks ?? sub?.maxMarks ?? exam.defaultMaxMarks ?? 100;
    const extMax = examSub?.externalMaxMarks ?? max;
    const intMax = examSub?.internalMaxMarks ?? (iaResult?.maxMarks ?? 40);
    const intWeight = examSub?.internalWeightPct ?? 40;
    const extWeight = examSub?.externalWeightPct ?? 60;
    const rCase = input.resultCase ?? 'PRESENT';

    let finalTotal: number;
    let internalApplied: number | null = null;
    let externalApplied: number | null = null;

    if (typeof input.externalMarks === 'number') {
      if (input.externalMarks < 0 || input.externalMarks > extMax) {
        throw new BadRequestException(`External marks must be between 0 and ${extMax}`);
      }
      const combined = computeCombinedSubjectMarks({
        internalMarks: iaResult?.totalMarks ?? null,
        internalMaxMarks: intMax,
        externalMarks: input.externalMarks,
        externalMaxMarks: extMax,
        internalWeightPct: intWeight,
        externalWeightPct: extWeight,
        maxMarks: max,
      });
      finalTotal = combined.combinedMarks;
      internalApplied = combined.internalApplied;
      externalApplied = combined.externalApplied;
    } else if (typeof input.marksObtained === 'number') {
      if (input.marksObtained < 0 || input.marksObtained > max) {
        throw new BadRequestException(`Marks must be between 0 and ${max}`);
      }
      finalTotal = input.marksObtained;
      internalApplied = iaResult?.totalMarks ?? null;
    } else {
      throw new BadRequestException('Either externalMarks or marksObtained is required');
    }

    const gradeObj =
      rCase === 'ABSENT'
        ? { grade: 'AB', passed: false }
        : input.malpracticeFlag
          ? { grade: 'MP', passed: false }
          : rCase === 'WITHHELD' || input.withheldFlag
            ? { grade: 'WH', passed: false }
            : computeGrade(finalTotal, max, bands);
    const gradePoints = computeGradePoint(gradeObj.grade);
    const credits = sub?.credits ?? 3;
    const nextStatus = input.targetStatus ?? MarksWorkflowStatus.DRAFT;

    const saved = await client.marksRecord.upsert({
      where: { examId_studentId_subjectId: { examId: input.examId, studentId: input.studentId, subjectId: input.subjectId } },
      update: {
        internalMarks: internalApplied,
        externalMarks: externalApplied,
        marksObtained: finalTotal,
        maxMarks: max,
        grade: gradeObj.grade,
        gradePoints,
        credits,
        passed: gradeObj.passed,
        resultCase: rCase,
        status: nextStatus,
        ...(input.batchId !== undefined ? { batchId: input.batchId } : {}),
        ...(input.enteredByFacultyId !== undefined ? { enteredByFacultyId: input.enteredByFacultyId } : {}),
        ...(input.malpracticeFlag !== undefined ? { malpracticeFlag: input.malpracticeFlag } : {}),
        ...(input.withheldFlag !== undefined ? { withheldFlag: input.withheldFlag } : {}),
        enteredById: input.user.id,
        enteredByName: input.user.name,
        ...(input.remarks !== undefined && input.remarks !== null ? { remarks: input.remarks } : {}),
        ...(input.importBatchId ? { importBatchId: input.importBatchId } : {}),
      },
      create: {
        examId: input.examId,
        studentId: input.studentId,
        subjectId: input.subjectId,
        ...(input.batchId !== undefined ? { batchId: input.batchId } : {}),
        ...(input.enteredByFacultyId !== undefined ? { enteredByFacultyId: input.enteredByFacultyId } : {}),
        ...(input.malpracticeFlag !== undefined ? { malpracticeFlag: input.malpracticeFlag } : {}),
        ...(input.withheldFlag !== undefined ? { withheldFlag: input.withheldFlag } : {}),
        internalMarks: internalApplied,
        externalMarks: externalApplied,
        marksObtained: finalTotal,
        maxMarks: max,
        grade: gradeObj.grade,
        gradePoints,
        credits,
        passed: gradeObj.passed,
        resultCase: rCase,
        status: nextStatus,
        enteredById: input.user.id,
        enteredByName: input.user.name,
        ...(input.remarks !== undefined && input.remarks !== null ? { remarks: input.remarks } : {}),
        ...(input.importBatchId ? { importBatchId: input.importBatchId } : {}),
      },
    });

    return saved;
  }
}
