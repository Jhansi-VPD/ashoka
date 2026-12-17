import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApprovalStatus,
  ExamRegistrationStatus,
  ExamStatus,
  FeeCategory,
  MalpracticeCaseStatus,
  MarksWorkflowStatus,
  NotificationType,
  RevaluationType,
  UserRole,
} from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { classifyBulkResults, computeCgpa, computeCombinedSubjectMarks, computeGrade, computeGradePoint, computeWeightedSgpa, toCsv } from '../common/domain.util';
import { buildXlsxWorkbook } from '../common/excel.util';
import { buildMultiDocumentPdf, buildPdfDocument, buildZipArchive, type PdfDocumentInput } from '../common/pdf.util';
import { getGradeBands, getRevaluationDiffThreshold, getRevaluationFeePaise, getRevaluationWindowDays } from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { MarksProcessingService } from './marks-processing.service';

class AuthorizeFacultyExamDto {
  @IsString() subjectId!: string;
  @IsString() facultyId!: string;
  @IsOptional() @IsString() batchId?: string;
}

class SubmitFacultyMarksDto {
  @IsString() subjectId!: string;
}

class FacultyExamMarkRowDto {
  @IsString() studentId!: string;
  @IsOptional() @IsNumber() @Min(0) marksObtained?: number;
  @IsOptional() @IsNumber() @Min(0) externalMarks?: number;
  @IsOptional() @IsBoolean() isAbsent?: boolean;
  @IsOptional() @IsBoolean() isMalpractice?: boolean;
  @IsOptional() @IsBoolean() isWithheld?: boolean;
  @IsOptional() @IsString() remarks?: string;
}

class SaveFacultyExamMarksDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsString() batchId?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => FacultyExamMarkRowDto) rows!: FacultyExamMarkRowDto[];
}

class AssignRevaluationDto {
  @IsString() facultyId!: string;
  @IsOptional() @IsString() deadline?: string;
}

class FacultyRevalSubmitDto {
  @IsNumber() @Min(0) revisedMarks!: number;
  @IsString() remarks!: string;
  @IsOptional() questionBreakdown?: unknown;
}

class AdminVerificationDecisionDto {
  @IsIn(['ASSESSMENT', 'EXAM']) targetType!: 'ASSESSMENT' | 'EXAM';
  @IsString() targetId!: string; // assessmentId or examId
  @IsString() subjectId!: string;
  @IsOptional() @IsString() batchId?: string;
  @IsIn(['VERIFIED', 'APPROVED', 'REJECTED', 'SENT_BACK']) action!: 'VERIFIED' | 'APPROVED' | 'REJECTED' | 'SENT_BACK';
  @IsOptional() @IsString() comment?: string;
}

class EnterMarkDto {
  @IsString() studentId!: string;
  @IsString() subjectId!: string;
  @IsOptional() @IsInt() @Min(0) marksObtained?: number;
  @IsOptional() @IsNumber() @Min(0) externalMarks?: number;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxMarks?: number;
  @IsOptional() @IsString() resultCase?: 'PRESENT' | 'ABSENT' | 'WITHHELD' | 'EXEMPTED';
  @IsOptional() @IsString() remarks?: string;
}

class FacultyMarkEntryItemDto {
  @IsString() studentId!: string;
  @IsNumber() @Min(0) externalMarks!: number;
  @IsOptional() @IsString() resultCase?: 'PRESENT' | 'ABSENT' | 'WITHHELD' | 'EXEMPTED';
  @IsOptional() @IsString() remarks?: string;
}

class FacultyBatchMarksDto {
  @IsString() subjectId!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => FacultyMarkEntryItemDto) rows!: FacultyMarkEntryItemDto[];
  @IsOptional() @IsBoolean() submit?: boolean;
}

class ResultDecisionDto {
  @IsOptional() @IsString() comments?: string;
}

class DownloadMemosDto {
  @IsOptional() @IsIn(['pdf', 'zip']) format?: 'pdf' | 'zip';
}

class BulkMarkRowDto {
  @IsString() rollNumber!: string;
  @IsString() subjectCode!: string;
  @IsInt() marksObtained!: number;
}

class BulkImportDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => BulkMarkRowDto) rows!: BulkMarkRowDto[];
}

class CorrectPublishedDto {
  @IsString() studentId!: string;
  @IsString() subjectId!: string;
  @IsInt() @Min(0) correctedMarks!: number;
  @IsString() reason!: string;
}

class CreateExamCorrectionRequestDto {
  @IsString() subjectId!: string;
  @IsString() studentId!: string;
  @IsNumber() @Min(0) @Max(500) requestedMarks!: number;
  @IsOptional() @IsString() requestedFlag?: string;
  @IsString() reason!: string;
}

class RevaluationRequestDto {
  @IsString() examId!: string;
  @IsString() subjectId!: string;
  @IsEnum(RevaluationType) type!: RevaluationType;
  @IsOptional() @IsString() reason?: string;
}

class RevaluationReviewDto {
  @IsEnum(['Approved', 'Rejected']) decision!: 'Approved' | 'Rejected';
  @IsOptional() @IsString() remarks?: string;
}

class RevaluationCompleteDto {
  @IsInt() @Min(0) revisedMarks!: number;
}

@ApiTags('Results')
@ApiBearerAuth()
@Controller()
export class ResultsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly dispatcher: NotificationDispatchService,
    private readonly marksProcessing?: MarksProcessingService
  ) {}

  private async assertFacultySubjectAccess(user: AuthUser, subjectId: string, examId: string) {
    if (user.role !== UserRole.FACULTY) return;
    if (!user.facultyId) throw new ForbiddenException('Faculty profile not linked');
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: {
        facultyId: user.facultyId,
        subjectId,
        status: 'Active',
        ...(exam ? { branchId: exam.branchId } : {}),
      },
    });
    if (!alloc) {
      throw new ForbiddenException('Faculty is only permitted to enter external marks for their allocated subjects');
    }
  }

  private async upsertComputedMarkRecord(input: {
    user: AuthUser;
    examId: string;
    studentId: string;
    subjectId: string;
    externalMarks?: number;
    marksObtained?: number;
    maxMarks?: number;
    resultCase?: 'PRESENT' | 'ABSENT' | 'WITHHELD' | 'EXEMPTED';
    remarks?: string;
    targetStatus?: MarksWorkflowStatus;
    importBatchId?: string;
    batchId?: string | null;
    enteredByFacultyId?: string | null;
    malpracticeFlag?: boolean;
    withheldFlag?: boolean;
  }) {
    // Shared marks-processing pipeline (IA blending + finalized guard + grade bands) used by
    // PUT /examinations/:id/faculty-marks, POST /examinations/:id/faculty-marks,
    // POST /examinations/:id/marks and the evaluation script-submission path.
    // Falls back to inline implementation when marksProcessing service is not available
    // (e.g., direct controller instantiation in tests without the full module).
    if (this.marksProcessing !== undefined && typeof this.marksProcessing.process === 'function') {
      return this.marksProcessing.process({
        user: { id: input.user.id, name: input.user.name, facultyId: (input.user as { facultyId?: string | null }).facultyId ?? null },
        examId: input.examId,
        studentId: input.studentId,
        subjectId: input.subjectId,
        externalMarks: input.externalMarks,
        marksObtained: input.marksObtained,
        maxMarks: input.maxMarks,
        resultCase: input.resultCase,
        remarks: input.remarks,
        targetStatus: input.targetStatus,
        importBatchId: input.importBatchId,
      });
    }

    // Inline fallback implementation (original logic, kept for backward compatibility)
    const existing = await this.prisma.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: input.examId, studentId: input.studentId, subjectId: input.subjectId } },
    });
    if (
      existing &&
      (existing.status === MarksWorkflowStatus.REVIEWED ||
        existing.status === MarksWorkflowStatus.APPROVED ||
        existing.status === MarksWorkflowStatus.PUBLISHED)
    ) {
      throw new ConflictException('Verified, approved, or published marks cannot be directly overwritten; use controlled correction');
    }

    const [exam, examSub, sub, iaResult, bands] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: input.examId } }),
      this.prisma.examinationSubject.findUnique({
        where: { examId_subjectId: { examId: input.examId, subjectId: input.subjectId } },
      }),
      this.prisma.subject.findUnique({ where: { id: input.subjectId } }),
      this.prisma.internalAssessmentResult.findFirst({
        where: { studentId: input.studentId, subjectId: input.subjectId },
        orderBy: { calculatedAt: 'desc' },
      }),
      getGradeBands(this.prisma),
    ]);
    if (!exam) throw new NotFoundException('Examination not found');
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
        : rCase === 'WITHHELD'
          ? { grade: 'WH', passed: false }
          : computeGrade(finalTotal, max, bands);
    const gradePoints = computeGradePoint(gradeObj.grade);
    const credits = sub?.credits ?? 3;
    const nextStatus = input.targetStatus ?? MarksWorkflowStatus.DRAFT;

    return this.prisma.marksRecord.upsert({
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
        enteredById: input.user.id,
        enteredByName: input.user.name,
        ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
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
        ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
        ...(input.importBatchId ? { importBatchId: input.importBatchId } : {}),
      },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.FACULTY)
  @Post('examinations/:id/marks')
  async upsertMark(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: EnterMarkDto) {
    await this.assertFacultySubjectAccess(user, dto.subjectId, examId);
    const saved = await this.upsertComputedMarkRecord({
      user,
      examId,
      studentId: dto.studentId,
      subjectId: dto.subjectId,
      externalMarks: dto.externalMarks,
      marksObtained: dto.marksObtained,
      maxMarks: dto.maxMarks,
      resultCase: dto.resultCase,
      remarks: dto.remarks,
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ENTER_MARKS',
      module: 'Results',
      entityId: saved.id,
      details: `Exam ${examId}, Student ${dto.studentId}, Marks ${saved.marksObtained}/${saved.maxMarks} (IA=${saved.internalMarks ?? '-'}, Ext=${saved.externalMarks ?? '-'})`,
    });
    return saved;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION)
  @Post('examinations/:id/faculty-marks')
  async saveFacultyExternalMarks(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: FacultyBatchMarksDto
  ) {
    await this.assertFacultySubjectAccess(user, dto.subjectId, examId);
    const saved = [];
    for (const row of dto.rows) {
      saved.push(
        await this.upsertComputedMarkRecord({
          user,
          examId,
          studentId: row.studentId,
          subjectId: dto.subjectId,
          externalMarks: row.externalMarks,
          resultCase: row.resultCase,
          remarks: row.remarks,
          targetStatus: dto.submit ? MarksWorkflowStatus.SUBMITTED : MarksWorkflowStatus.DRAFT,
        })
      );
    }
    if (dto.submit && saved.length > 0) {
      const notif = await this.prisma.notification.create({
        data: {
          title: 'External Marks Submitted for Verification',
          message: `${user.name} submitted ${saved.length} external mark entry/entries for verification.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.EXAMINATION],
          targetExamId: examId,
          createdBy: user.name,
        },
      });
      await this.dispatcher.dispatch(notif.id);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto.submit ? 'SUBMIT_EXTERNAL_MARKS' : 'SAVE_EXTERNAL_MARKS',
      module: 'Results',
      entityId: examId,
      details: `Subject ${dto.subjectId}: ${saved.length} row(s), submitted=${Boolean(dto.submit)}`,
    });
    return { savedCount: saved.length, status: dto.submit ? MarksWorkflowStatus.SUBMITTED : MarksWorkflowStatus.DRAFT, records: saved };
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/marks-workbench')
  async facultyMarksWorkbench(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocations = await this.prisma.facultyAllocation.findMany({
      where: { facultyId: user.facultyId, status: 'Active' },
      include: { subject: true, branch: true, semester: true },
    });
    const subjectIds = Array.from(new Set(allocations.map((a) => a.subjectId)));
    const exams = await this.prisma.examination.findMany({
      where: {
        subjects: { some: { subjectId: { in: subjectIds } } },
      },
      include: {
        subjects: { where: { subjectId: { in: subjectIds } }, include: { subject: true } },
        registrations: {
          where: { status: ExamRegistrationStatus.CONFIRMED },
          include: { student: { select: { id: true, rollNumber: true, name: true } } },
        },
        marksRecords: { where: { subjectId: { in: subjectIds } } },
      },
      orderBy: { examStart: 'desc' },
    });
    const iaResults = await this.prisma.internalAssessmentResult.findMany({
      where: { subjectId: { in: subjectIds } },
    });
    return { allocations, exams, iaResults };
  }

  @Roles(UserRole.EXAMINATION, UserRole.FACULTY)
  @Post('examinations/:id/marks/import')
  async bulkImport(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: BulkImportDto) {
    const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
    const errors: { row: BulkMarkRowDto; reason: string }[] = [];
    let imported = 0;

    for (const row of dto.rows) {
      const st = await this.prisma.student.findUnique({ where: { rollNumber: row.rollNumber } });
      const sub = await this.prisma.subject.findUnique({ where: { code: row.subjectCode } });
      if (!st) {
        errors.push({ row, reason: 'Unknown roll number' });
        continue;
      }
      if (!sub) {
        errors.push({ row, reason: 'Unknown subject code' });
        continue;
      }
      try {
        await this.assertFacultySubjectAccess(user, sub.id, examId);
        await this.upsertComputedMarkRecord({
          user,
          examId,
          studentId: st.id,
          subjectId: sub.id,
          marksObtained: row.marksObtained,
          targetStatus: MarksWorkflowStatus.SUBMITTED,
          importBatchId: batchId,
        });
        imported++;
      } catch (err: any) {
        errors.push({ row, reason: err?.message ?? 'Import error' });
      }
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_IMPORT_MARKS',
      module: 'Results',
      entityId: examId,
      details: `Batch ${batchId}: ${imported} imported, ${errors.length} invalid`,
    });
    return { batchId, imported, errors };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/results/submit')
  async submitBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const updated = await this.prisma.marksRecord.updateMany({
      where: {
        examId,
        status: { in: [MarksWorkflowStatus.DRAFT, MarksWorkflowStatus.SENT_BACK] },
      },
      data: { status: MarksWorkflowStatus.SUBMITTED },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_EXAM_RESULTS_BATCH',
      module: 'Results',
      entityId: examId,
      details: `Submitted ${updated.count} marks record(s) for ${exam.name}`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/results/review')
  async reviewBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const updated = await this.prisma.marksRecord.updateMany({
      where: {
        examId,
        status: {
          in: [
            MarksWorkflowStatus.DRAFT,
            MarksWorkflowStatus.SUBMITTED,
            MarksWorkflowStatus.HOD_VERIFIED,
            MarksWorkflowStatus.SENT_BACK,
          ],
        },
      },
      data: { status: MarksWorkflowStatus.REVIEWED },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVIEW_EXAM_RESULTS_BATCH',
      module: 'Results',
      entityId: examId,
      details: `Marked ${updated.count} marks record(s) as REVIEWED for ${exam.name}`,
    });
    return updated;
  }

  /**
   * Stage 5: Examination Controller verifies completeness & SGPA readiness and submits
   * results for Admin's final approval and publication authority.
   */
  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/results/verify-and-submit')
  async verifyAndSubmitForAdminApproval(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const [exam, regs, marks] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId }, include: { subjects: true } }),
      this.prisma.examRegistration.findMany({
        where: { examId, status: ExamRegistrationStatus.CONFIRMED },
        include: { student: { select: { id: true, rollNumber: true, name: true } } },
      }),
      this.prisma.marksRecord.findMany({ where: { examId }, include: { subject: true } }),
    ]);
    if (!exam) throw new NotFoundException('Examination not found');
    if (marks.length === 0) throw new ConflictException('No marks records entered to verify');

    const missingEntries: Array<{ studentId: string; rollNumber: string; subjectId: string }> = [];
    for (const reg of regs) {
      for (const sid of reg.subjectIds) {
        if (!marks.some((m) => m.studentId === reg.studentId && m.subjectId === sid)) {
          missingEntries.push({ studentId: reg.studentId, rollNumber: reg.student.rollNumber, subjectId: sid });
        }
      }
    }
    if (missingEntries.length > 0) {
      throw new ConflictException(
        `Cannot verify & submit: ${missingEntries.length} expected marks entry/entries still missing (first: ${missingEntries[0].rollNumber})`
      );
    }

    const studentIds = Array.from(new Set(marks.map((m) => m.studentId)));
    await this.prisma.$transaction(async (tx) => {
      for (const m of marks) {
        const gp = m.gradePoints ?? computeGradePoint(m.grade);
        const cr = m.credits ?? m.subject?.credits ?? 3;
        const passed = m.passed ?? (m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH');
        const preservedStatus =
          m.status === MarksWorkflowStatus.APPROVED || m.status === MarksWorkflowStatus.PUBLISHED
            ? m.status
            : MarksWorkflowStatus.REVIEWED;
        await tx.marksRecord.update({
          where: { id: m.id },
          data: {
            gradePoints: gp,
            credits: cr,
            passed,
            verifiedBy: user.name,
            status: preservedStatus,
          },
        });
      }
      await tx.resultApproval.create({
        data: {
          examId,
          submittedById: user.id,
          submittedByName: user.name,
          totalRecords: marks.length,
          totalStudents: studentIds.length,
          status: ApprovalStatus.PENDING,
        },
      });
    }, { maxWait: 10000, timeout: 30000 });

    const notif = await this.prisma.notification.create({
      data: {
        title: `Results Submitted for Final Approval — ${exam.name}`,
        message: `${user.name} verified ${marks.length} mark record(s) across ${studentIds.length} student(s). Admin review and publication required.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.SUPER_ADMIN],
        targetExamId: examId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'VERIFY_AND_SUBMIT_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Verified ${marks.length} records (${studentIds.length} students) and submitted for Admin final approval`,
    });
    return { verified: true, totalRecords: marks.length, totalStudents: studentIds.length };
  }

  /**
   * Stage 6: Admin holds final result approval & publication authority (Controller cannot self-approve/publish).
   */
  @Roles(UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/approve')
  async approveBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto?: ResultDecisionDto) {
    const [marks, approvals] = await Promise.all([
      this.prisma.marksRecord.findMany({ where: { examId } }),
      this.prisma.resultApproval.findMany({ where: { examId } }),
    ]);
    if (marks.length === 0) throw new ConflictException('No marks records found to approve');
    if (marks.some((m) => m.status === MarksWorkflowStatus.DRAFT || m.status === MarksWorkflowStatus.SENT_BACK)) {
      throw new ConflictException('All marks must be verified and submitted before Admin approval');
    }
    const hasPendingOrApproved = approvals.some(
      (a) => a.status === ApprovalStatus.PENDING || a.status === ApprovalStatus.APPROVED
    );
    const allReviewedOrApproved = marks.every(
      (m) =>
        m.status === MarksWorkflowStatus.REVIEWED ||
        m.status === MarksWorkflowStatus.HOD_VERIFIED ||
        m.status === MarksWorkflowStatus.APPROVED ||
        m.status === MarksWorkflowStatus.PUBLISHED
    );
    if (!hasPendingOrApproved && !allReviewedOrApproved) {
      throw new ConflictException('Examination Controller must verify & submit results before Admin approval');
    }

    const res = await this.prisma.$transaction(async (tx) => {
      const updatedMarks = await tx.marksRecord.updateMany({
        where: { examId, status: { not: MarksWorkflowStatus.PUBLISHED } },
        data: { status: MarksWorkflowStatus.APPROVED, approvedBy: user.name },
      });
      if (approvals.some((a) => a.status === ApprovalStatus.PENDING)) {
        await tx.resultApproval.updateMany({
          where: { examId, status: ApprovalStatus.PENDING },
          data: {
            status: ApprovalStatus.APPROVED,
            approverId: user.id,
            approverName: user.name,
            comments: dto?.comments ?? 'Approved by Admin for official publication',
            actionAt: new Date(),
          },
        });
      } else if (!approvals.some((a) => a.status === ApprovalStatus.APPROVED)) {
        await tx.resultApproval.create({
          data: {
            examId,
            submittedById: user.id,
            submittedByName: user.name,
            totalRecords: marks.length,
            totalStudents: new Set(marks.map((m) => m.studentId)).size,
            status: ApprovalStatus.APPROVED,
            approverId: user.id,
            approverName: user.name,
            comments: dto?.comments ?? 'Approved by Admin for official publication',
            actionAt: new Date(),
          },
        });
      }
      return updatedMarks;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Admin approved ${res.count} marks record(s)`,
    });
    return res;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/reject')
  async rejectBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: ResultDecisionDto) {
    const reason = dto?.comments?.trim() || 'Returned by Admin for correction';
    const res = await this.prisma.marksRecord.updateMany({
      where: { examId, status: { not: MarksWorkflowStatus.PUBLISHED } },
      data: { status: MarksWorkflowStatus.SUBMITTED },
    });
    await this.prisma.resultApproval.updateMany({
      where: { examId, status: ApprovalStatus.PENDING },
      data: {
        status: ApprovalStatus.REJECTED,
        approverId: user.id,
        approverName: user.name,
        comments: reason,
        actionAt: new Date(),
      },
    });
    const notif = await this.prisma.notification.create({
      data: {
        title: 'Results Returned for Correction',
        message: `Admin returned examination results for correction: ${reason}`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION],
        targetExamId: examId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REJECT_RESULTS',
      module: 'Results',
      entityId: examId,
      details: reason,
    });
    return res;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/publish')
  async publishResults(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const [marks, approvals] = await Promise.all([
      this.prisma.marksRecord.findMany({ where: { examId }, include: { subject: true } }),
      this.prisma.resultApproval.findMany({ where: { examId } }),
    ]);
    if (marks.length === 0) throw new ConflictException('No marks records found to publish');
    if (
      marks.some(
        (m) => m.status !== MarksWorkflowStatus.APPROVED && m.status !== MarksWorkflowStatus.PUBLISHED
      )
    ) {
      throw new ConflictException('All marks must be verified & approved by Admin before final publication');
    }
    if (approvals.length > 0 && !approvals.some((a) => a.status === ApprovalStatus.APPROVED)) {
      throw new ConflictException('ResultApproval batch must be approved by Admin before final publication');
    }

    // P4-03: an open malpractice/UFM case linked to a malpractice/withheld mark
    // that has not been published yet blocks publication until the authorized
    // decision is recorded and the case is closed. Already-published marks are
    // untouched (protected) and remain governed by the correction workflow.
    const openCases = await this.prisma.malpracticeCase.findMany({
      where: { examId, status: { not: MalpracticeCaseStatus.CLOSED } },
      select: { caseReference: true, studentId: true, subjectId: true },
    });
    if (openCases.length > 0) {
      const blocking = openCases.filter((c) => {
        const m = marks.find((r) => r.studentId === c.studentId && r.subjectId === c.subjectId);
        return Boolean(m && m.status !== MarksWorkflowStatus.PUBLISHED && (m.malpracticeFlag || m.withheldFlag));
      });
      if (blocking.length > 0) {
        throw new ConflictException(
          `Result publication is blocked by ${blocking.length} unresolved malpractice case(s): ${blocking
            .map((c) => c.caseReference)
            .join(', ')}. Record the authorized decision and close the case(s) first.`,
        );
      }
    }

    const subjectIds = Array.from(new Set(marks.map((m) => m.subjectId)));
    const facultyAllocations = await this.prisma.facultyAllocation.findMany({
      where: { subjectId: { in: subjectIds }, branchId: exam.branchId, status: 'Active' },
      select: { facultyId: true },
    });
    const targetFacultyIds = Array.from(new Set(facultyAllocations.map((a) => a.facultyId)));

    const studentIds = Array.from(new Set(marks.map((m) => m.studentId)));
    const memos: { studentId: string; memoNumber: string; documentUri: string }[] = [];
    let studentNotifId: string | null = null;
    let facultyNotifId: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      await tx.marksRecord.updateMany({
        where: { examId },
        data: { status: MarksWorkflowStatus.PUBLISHED, approvedBy: user.name, publishedBy: user.name },
      });
      await tx.resultApproval.updateMany({
        where: { examId, status: ApprovalStatus.PENDING },
        data: { status: ApprovalStatus.APPROVED, approverId: user.id, approverName: user.name, actionAt: new Date() },
      });
      await tx.examination.update({ where: { id: examId }, data: { status: ExamStatus.RESULTS_PUBLISHED } });

      for (const studentId of studentIds) {
        const sMarks = marks.filter((m) => m.studentId === studentId);
        const totalMarks = sMarks.reduce((a, b) => a + b.marksObtained, 0);
        const maxMarks = sMarks.reduce((a, b) => a + b.maxMarks, 0);
        const sgpaSummary = computeWeightedSgpa(
          sMarks.map((m) => ({
            credits: m.credits ?? m.subject?.credits ?? 3,
            grade: m.grade,
            gradePoints: m.gradePoints ?? computeGradePoint(m.grade),
            passed: m.passed ?? (m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH'),
          }))
        );
        const memoNumber = `MEMO-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
        const memo = await tx.marksMemo.upsert({
          where: { examId_studentId: { examId, studentId } },
          update: {
            totalMarks,
            maxMarks,
            sgpa: sgpaSummary.sgpa,
            totalCredits: sgpaSummary.totalCredits,
            earnedCredits: sgpaSummary.earnedCredits,
            backlogCount: sgpaSummary.backlogCount,
            overallPass: sgpaSummary.overallPass,
            approvedBy: user.name,
            approvedAt: new Date(),
            publishedBy: user.name,
          },
          create: {
            examId,
            studentId,
            memoNumber,
            totalMarks,
            maxMarks,
            sgpa: sgpaSummary.sgpa,
            totalCredits: sgpaSummary.totalCredits,
            earnedCredits: sgpaSummary.earnedCredits,
            backlogCount: sgpaSummary.backlogCount,
            overallPass: sgpaSummary.overallPass,
            approvedBy: user.name,
            approvedAt: new Date(),
            publishedBy: user.name,
            documentUri: this.storage.buildPrivateUri('marks-memos', studentId, `${memoNumber}.pdf`),
          },
        });
        if (memo.documentUri) {
          memos.push({ studentId, memoNumber: memo.memoNumber, documentUri: memo.documentUri });
        }
        // Keep StudentArchiveRecord synchronized when a Passed Out student receives supplementary/re-published memos
        const stuMeta = await tx.student.findUnique({ where: { id: studentId }, select: { status: true } });
        if (stuMeta?.status === 'PASSED_OUT' && typeof (tx as { studentArchiveRecord?: { upsert?: unknown } }).studentArchiveRecord?.upsert === 'function') {
          const allMemos = await tx.marksMemo.findMany({ where: { studentId } });
          const passedSubjectIds = new Set(
            (await tx.marksRecord.findMany({ where: { studentId, passed: true, status: MarksWorkflowStatus.PUBLISHED }, select: { subjectId: true } })).map((r) => r.subjectId)
          );
          const totalCreditsEarned = allMemos.reduce((s, m) => s + m.earnedCredits, 0);
          const sgpas = allMemos.map((m) => m.sgpa).filter((x): x is number => typeof x === 'number');
          const finalCgpa = sgpas.length ? Math.round((sgpas.reduce((a, b) => a + b, 0) / sgpas.length) * 100) / 100 : null;
          const unresolvedFailed = await tx.marksRecord.count({
            where: {
              studentId,
              status: MarksWorkflowStatus.PUBLISHED,
              passed: false,
              subjectId: { notIn: Array.from(passedSubjectIds) },
            },
          });
          await tx.studentArchiveRecord.upsert({
            where: { studentId },
            update: { finalCgpa, totalCreditsEarned, backlogsPending: unresolvedFailed, archivedBy: user.name },
            create: {
              studentId,
              graduationAcademicYearId: exam.academicYearId,
              graduatedAt: new Date().toISOString().slice(0, 10),
              finalCgpa,
              totalCreditsEarned,
              backlogsPending: unresolvedFailed,
              archivedBy: user.name,
              readOnlyVerified: true,
            },
          });
        }
      }

      const studentNotif = await tx.notification.create({
        data: {
          title: `Official Results Published — ${exam.name}`,
          message: 'Your semester examination results, SGPA, and official Marks Memo are now available in Results & Memos.',
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          targetExamId: examId,
          targetCourseId: exam.courseId,
          targetBranchId: exam.branchId,
          targetSemesterId: exam.semesterId,
          createdBy: user.name,
        },
      });
      studentNotifId = studentNotif.id;

      const facultyNotif = await tx.notification.create({
        data: {
          title: `Published Results Summary — ${exam.name}`,
          message: `Results for ${exam.name} are published. View subject pass rates and student scores in your Faculty Results summary.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds,
          targetExamId: examId,
          targetBranchId: exam.branchId,
          targetSemesterId: exam.semesterId,
          createdBy: user.name,
        },
      });
      facultyNotifId = facultyNotif.id;
    }, { maxWait: 10000, timeout: 30000 });

    for (const memo of memos) {
      await this.renderMemoArtifact(examId, memo.studentId, memo.memoNumber, memo.documentUri);
    }
    if (studentNotifId) await this.dispatcher.dispatch(studentNotifId);
    if (facultyNotifId) await this.dispatcher.dispatch(facultyNotifId);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Admin published results and generated ${studentIds.length} Marks Memo(s) with SGPA`,
    });
    return { publishedStudents: studentIds.length };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/correct-published')
  async correctPublishedResult(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: CorrectPublishedDto) {
    const existing = await this.prisma.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId, studentId: dto.studentId, subjectId: dto.subjectId } },
    });
    if (!existing) throw new NotFoundException('Marks record not found');
    if (dto.correctedMarks < 0 || dto.correctedMarks > existing.maxMarks) {
      throw new BadRequestException(`Marks must be between 0 and ${existing.maxMarks}`);
    }
    const gradeObj = computeGrade(dto.correctedMarks, existing.maxMarks, await getGradeBands(this.prisma));
    const grade = gradeObj.grade;
    const gradePoints = computeGradePoint(grade);

    let correctionNotifId: string | null = null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const m = await tx.marksRecord.update({
        where: { id: existing.id },
        data: {
          originalMarks: existing.originalMarks ?? existing.marksObtained,
          marksObtained: dto.correctedMarks,
          grade,
          gradePoints,
          passed: gradeObj.passed,
          correctionReason: dto.reason,
        },
      });
      const allStudentMarks = await tx.marksRecord.findMany({
        where: { examId, studentId: dto.studentId },
        include: { subject: true },
      });
      const totalMarks = allStudentMarks.reduce((a, b) => a + b.marksObtained, 0);
      const maxMarks = allStudentMarks.reduce((a, b) => a + b.maxMarks, 0);
      const sgpaSummary = computeWeightedSgpa(
        allStudentMarks.map((x) => ({
          credits: x.credits ?? x.subject?.credits ?? 3,
          grade: x.grade,
          gradePoints: x.gradePoints ?? computeGradePoint(x.grade),
          passed: x.passed ?? (x.grade !== 'F' && x.grade !== 'AB' && x.grade !== 'WH' && x.grade !== 'MP'),
        }))
      );

      await tx.marksMemo.updateMany({
        where: { examId, studentId: dto.studentId },
        data: {
          totalMarks,
          maxMarks,
          sgpa: sgpaSummary.sgpa,
          totalCredits: sgpaSummary.totalCredits,
          earnedCredits: sgpaSummary.earnedCredits,
          backlogCount: sgpaSummary.backlogCount,
          overallPass: sgpaSummary.overallPass,
          version: { increment: 1 },
        },
      });

      const corrNotif = await tx.notification.create({
        data: {
          title: 'Marks Memo Updated (Revised Result)',
          message: `Your result was revised (${dto.reason}). Updated SGPA: ${sgpaSummary.sgpa}.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          targetStudentId: dto.studentId,
          createdBy: user.name,
        },
      });
      correctionNotifId = corrNotif.id;
      return m;
    });
    if (correctionNotifId) {
      await this.dispatcher.dispatch(correctionNotifId);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CORRECT_PUBLISHED_RESULT',
      module: 'Results',
      entityId: existing.id,
      details: `${existing.marksObtained} -> ${dto.correctedMarks} (${dto.reason})`,
    });

    const memo = await this.prisma.marksMemo.findUnique({
      where: { examId_studentId: { examId, studentId: dto.studentId } },
    });
    if (memo?.documentUri) {
      await this.renderMemoArtifact(examId, dto.studentId, memo.memoNumber, memo.documentUri);
    }
    return updated;
  }

  private async getCgpaByStudent(studentId: string): Promise<number | null> {
    try {
      if (typeof this.prisma.marksMemo?.findMany !== 'function') return null;
      const memos = await this.prisma.marksMemo.findMany({
        where: { studentId },
        select: { sgpa: true, totalCredits: true },
      });
      return computeCgpa(memos ?? []);
    } catch {
      return null;
    }
  }

  private buildMemoPdfInput(input: {
    examName: string;
    examType: string;
    memoNumber: string;
    memoVersion?: number | null;
    rollNumber: string;
    studentName: string;
    courseName: string;
    branchName: string;
    memoSgpa?: number | null;
    cgpa?: number | null;
    records: Array<{
      marksObtained: number;
      maxMarks: number;
      internalMarks?: number | null;
      externalMarks?: number | null;
      credits?: number | null;
      grade: string;
      gradePoints?: number | null;
      subject: { code: string; name: string; credits?: number | null };
    }>;
  }): PdfDocumentInput {
    const sgpaSummary = computeWeightedSgpa(
      input.records.map((r) => ({
        credits: r.credits ?? r.subject?.credits ?? 3,
        grade: r.grade,
        gradePoints: r.gradePoints ?? computeGradePoint(r.grade),
        passed: r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH' && r.grade !== 'MP',
      }))
    );
    const sgpa = input.memoSgpa ?? sgpaSummary.sgpa;
    const cgpa = input.cgpa ?? sgpa;
    return {
      title: 'Official Marks Memo',
      subtitle: `${input.examName} (${input.examType})`,
      metaRows: [
        { label: 'Memo Number', value: input.memoNumber },
        ...(input.memoVersion && input.memoVersion > 1
          ? [{ label: 'Memo Version', value: `v${input.memoVersion} (Revised)` }]
          : []),
        { label: 'Roll Number', value: input.rollNumber },
        { label: 'Student Name', value: input.studentName },
        { label: 'Course / Branch', value: `${input.courseName} / ${input.branchName}` },
        { label: 'SGPA / Credits', value: `${sgpa} (${sgpaSummary.earnedCredits}/${sgpaSummary.totalCredits} Credits)` },
        { label: 'CGPA', value: cgpa != null ? String(cgpa) : '-' },
        { label: 'Published On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Subject-wise Result',
          table: {
            headers: ['Code', 'Subject', 'Int', 'Ext', 'Total', 'Max', 'Cr', 'Grade', 'GP', 'Result'],
            rows: input.records.map((r) => [
              r.subject.code,
              r.subject.name,
              r.internalMarks != null ? String(r.internalMarks) : '-',
              r.externalMarks != null ? String(r.externalMarks) : '-',
              String(r.marksObtained),
              String(r.maxMarks),
              String(r.credits ?? r.subject?.credits ?? 3),
              r.grade,
              String(r.gradePoints ?? computeGradePoint(r.grade)),
              r.grade === 'F' || r.grade === 'AB' || r.grade === 'WH' || r.grade === 'MP' ? 'FAIL' : 'PASS',
            ]),
          },
        },
      ],
      footerNote: 'This memo is computer generated by Ashoka CMS and carries the official result of record.',
    };
  }

  private async renderMemoArtifact(examId: string, studentId: string, memoNumber: string, documentUri: string) {
    const [exam, stu, memo, records] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
      this.prisma.student.findUnique({ where: { id: studentId }, include: { course: true, branch: true } }),
      this.prisma.marksMemo.findUnique({ where: { examId_studentId: { examId, studentId } } }),
      this.prisma.marksRecord.findMany({
        where: { examId, studentId, status: MarksWorkflowStatus.PUBLISHED },
        include: { subject: true },
      }),
    ]);
    const cgpa = await this.getCgpaByStudent(studentId);
    const pdf = buildPdfDocument(
      this.buildMemoPdfInput({
        examName: exam?.name ?? 'Examination',
        examType: exam?.type ?? '-',
        memoNumber,
        memoVersion: memo?.version ?? null,
        rollNumber: stu?.rollNumber ?? '-',
        studentName: stu?.name ?? '-',
        courseName: stu?.course?.name ?? '-',
        branchName: stu?.branch?.name ?? '-',
        memoSgpa: memo?.sgpa ?? null,
        cgpa,
        records,
      })
    );
    await this.storage.putObject(documentUri, pdf);
  }

  private async buildConsolidatedResults(examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { branch: true, semester: true, academicYear: true, subjects: { include: { subject: true } } },
    });
    if (!exam) throw new NotFoundException('Examination not found');

    const [registrations, marks, memos, attendanceRows] = await Promise.all([
      this.prisma.examRegistration.findMany({
        where: { examId, status: ExamRegistrationStatus.CONFIRMED },
        include: { student: { select: { id: true, rollNumber: true, name: true } } },
      }),
      this.prisma.marksRecord.findMany({
        where: { examId },
        include: { subject: true, student: { select: { id: true, rollNumber: true, name: true } } },
      }),
      typeof this.prisma.marksMemo?.findMany === 'function'
        ? this.prisma.marksMemo.findMany({ where: { examId } })
        : Promise.resolve([]),
      typeof this.prisma.examCandidateAttendance?.findMany === 'function'
        ? this.prisma.examCandidateAttendance.findMany({
            where: { examId },
            include: { slot: { select: { subjectId: true } } },
          })
        : Promise.resolve([]),
    ]);

    const classified = classifyBulkResults({
      registrations: registrations.map((r) => ({
        studentId: r.studentId,
        subjectIds: r.subjectIds ?? [],
        rollNumber: r.student.rollNumber,
        studentName: r.student.name,
      })),
      marksRecords: marks,
      attendance: (attendanceRows as Array<{ studentId: string; status: unknown; slot?: { subjectId?: string } | null }>).map(
        (a) => ({ studentId: a.studentId, subjectId: a.slot?.subjectId ?? '', status: String(a.status) })
      ),
    });

    const studentIds = Array.from(new Set([...registrations.map((r) => r.studentId), ...marks.map((m) => m.studentId)]));
    const allMemos =
      typeof this.prisma.marksMemo?.findMany === 'function' && studentIds.length > 0
        ? await this.prisma.marksMemo.findMany({
            where: { studentId: { in: studentIds } },
            select: { studentId: true, sgpa: true, totalCredits: true },
          })
        : [];
    const memosByStudent = new Map<string, Array<{ sgpa: number | null; totalCredits: number }>>();
    for (const memo of allMemos) {
      const list = memosByStudent.get(memo.studentId) ?? [];
      list.push({ sgpa: memo.sgpa, totalCredits: memo.totalCredits });
      memosByStudent.set(memo.studentId, list);
    }

    const students = classified.students.map((s) => ({
      ...s,
      cgpa: computeCgpa(memosByStudent.get(s.studentId) ?? []),
    }));

    const subjectById = new Map<string, { id: string; code: string; name: string }>();
    for (const m of marks) {
      if (m.subject) subjectById.set(m.subject.id, { id: m.subject.id, code: m.subject.code, name: m.subject.name });
    }
    for (const examSubject of (exam as { subjects?: Array<{ subject?: { id: string; code: string; name: string } }> }).subjects ?? []) {
      if (examSubject.subject) {
        subjectById.set(examSubject.subject.id, {
          id: examSubject.subject.id,
          code: examSubject.subject.code,
          name: examSubject.subject.name,
        });
      }
    }
    const subjects = Array.from(subjectById.values()).sort((a, b) => a.code.localeCompare(b.code));

    const subjectSummary = subjects.map((subject) => {
      const rows = marks.filter((m) => m.subjectId === subject.id);
      const absent = rows.filter((m) => m.grade === 'AB' || m.resultCase === 'ABSENT').length;
      const withheld = rows.filter((m) => m.withheldFlag || m.grade === 'WH' || m.resultCase === 'WITHHELD').length;
      const passed = rows.filter(
        (m) => m.passed ?? (m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH' && m.grade !== 'MP')
      ).length;
      const top = rows.reduce((max, m) => Math.max(max, m.marksObtained), 0);
      const avg = rows.length > 0 ? Math.round((rows.reduce((sum, m) => sum + m.marksObtained, 0) / rows.length) * 100) / 100 : 0;
      return {
        subjectId: subject.id,
        code: subject.code,
        name: subject.name,
        appeared: rows.length,
        present: rows.length - absent,
        absent,
        withheld,
        passed,
        failed: rows.length - passed,
        passPct: rows.length > 0 ? Math.round((passed / rows.length) * 10000) / 100 : 0,
        top,
        avg,
      };
    });

    const exceptions = [
      ...classified.exceptions.absent,
      ...classified.exceptions.incomplete,
      ...classified.exceptions.malpractice,
      ...classified.exceptions.withheld,
    ].map((e) => ({ ...e, subjectCode: subjectById.get(e.subjectId)?.code ?? e.subjectId }));

    return { exam, students, memos, marks, registrations, subjects, subjectById, subjectSummary, exceptions, classified };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/memos/download')
  async downloadBulkMemos(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Res() res: Response,
    @Body() dto?: DownloadMemosDto,
    @Query('format') queryFormat?: string
  ) {
    const format: 'pdf' | 'zip' = dto?.format ?? (queryFormat === 'pdf' ? 'pdf' : 'zip');
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    const memos = await this.prisma.marksMemo.findMany({
      where: { examId },
      include: {
        student: { select: { id: true, rollNumber: true, name: true, course: { select: { name: true } }, branch: { select: { name: true } } } },
      },
      orderBy: { student: { rollNumber: 'asc' } },
    });
    if (memos.length === 0) throw new NotFoundException('No published marks memos found for this examination');

    const memoStudentIds = memos.map((m) => m.studentId);
    const [records, allMemos] = await Promise.all([
      this.prisma.marksRecord.findMany({
        where: { examId, studentId: { in: memoStudentIds }, status: MarksWorkflowStatus.PUBLISHED },
        include: { subject: true },
      }),
      this.prisma.marksMemo.findMany({
        where: { studentId: { in: memoStudentIds } },
        select: { studentId: true, sgpa: true, totalCredits: true },
      }),
    ]);
    const recordsByStudent = new Map<string, typeof records>();
    for (const record of records) {
      const list = recordsByStudent.get(record.studentId) ?? [];
      list.push(record);
      recordsByStudent.set(record.studentId, list);
    }
    const memosByStudent = new Map<string, Array<{ sgpa: number | null; totalCredits: number }>>();
    for (const memo of allMemos) {
      const list = memosByStudent.get(memo.studentId) ?? [];
      list.push({ sgpa: memo.sgpa, totalCredits: memo.totalCredits });
      memosByStudent.set(memo.studentId, list);
    }

    const rows = memos.map((memo) => {
      const studentRecords = recordsByStudent.get(memo.studentId) ?? [];
      const cgpa = computeCgpa(memosByStudent.get(memo.studentId) ?? []);
      const pdfInput = this.buildMemoPdfInput({
        examName: exam.name,
        examType: exam.type,
        memoNumber: memo.memoNumber,
        memoVersion: memo.version,
        rollNumber: memo.student.rollNumber,
        studentName: memo.student.name,
        courseName: memo.student.course?.name ?? '-',
        branchName: memo.student.branch?.name ?? '-',
        memoSgpa: memo.sgpa ?? null,
        cgpa,
        records: studentRecords,
      });
      return { memo, cgpa, pdfInput };
    });

    const examSlug =
      exam.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || exam.id;

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_DOWNLOAD_MEMOS',
      module: 'Results',
      entityId: examId,
      details: `Bulk downloaded ${memos.length} marks memo(s) as ${format.toUpperCase()}`,
    });

    if (format === 'zip') {
      const seenNames = new Set<string>();
      const zipEntries = rows.map(({ memo, pdfInput }, idx) => {
        const safeRoll = memo.student.rollNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeMemo = memo.memoNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
        let filename = `${safeRoll}_${safeMemo}.pdf`;
        if (seenNames.has(filename)) filename = `${safeRoll}_${safeMemo}_${idx + 1}.pdf`;
        seenNames.add(filename);
        return { name: filename, content: buildPdfDocument(pdfInput) };
      });
      zipEntries.push({
        name: 'manifest.csv',
        content: Buffer.from(
          toCsv(
            ['RollNo', 'Name', 'MemoNumber', 'Version', 'SGPA', 'CGPA'],
            rows.map(({ memo, cgpa }) => [memo.student.rollNumber, memo.student.name, memo.memoNumber, memo.version, memo.sgpa ?? '', cgpa ?? ''])
          ),
          'utf8'
        ),
      });
      const zipBuf = buildZipArchive(zipEntries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="marksheets-${examSlug}.zip"`);
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
      return;
    }

    const pdfBuf = buildMultiDocumentPdf(rows.map((r) => r.pdfInput));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="marksheets-${examSlug}.pdf"`);
    res.setHeader('Content-Length', String(pdfBuf.length));
    res.send(pdfBuf);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/results/consolidated')
  async downloadConsolidatedResults(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Res() res: Response,
    @Query('format') formatQuery?: string
  ) {
    const format: 'pdf' | 'xlsx' = formatQuery === 'xlsx' ? 'xlsx' : 'pdf';
    const data = await this.buildConsolidatedResults(examId);
    const examSlug =
      data.exam.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || data.exam.id;

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_DOWNLOAD_CONSOLIDATED_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Downloaded consolidated result gazette as ${format.toUpperCase()} (${data.students.length} student(s))`,
    });

    const recordByStudentSubject = new Map<string, (typeof data.marks)[number]>();
    for (const record of data.marks) {
      recordByStudentSubject.set(`${record.studentId}:${record.subjectId}`, record);
    }

    if (format === 'xlsx') {
      const gazetteHeaders: Array<string | number> = [
        'Roll No',
        'Name',
        ...data.subjects.flatMap((s) => [`${s.code} (Tot)`, `${s.code} (Gr)`]),
        'Total',
        'Max',
        'SGPA',
        'CGPA',
        'Earned Cr',
        'Total Cr',
        'Backlogs',
        'Outcome',
      ];
      const gazetteRows = data.students.map((student) => [
        student.rollNumber,
        student.studentName,
        ...data.subjects.flatMap((subject) => {
          const record = recordByStudentSubject.get(`${student.studentId}:${subject.id}`);
          return [record ? record.marksObtained : '', record ? record.grade : ''];
        }),
        student.totalMarks,
        student.maxMarks,
        student.sgpa,
        student.cgpa ?? '',
        student.earnedCredits,
        student.totalCredits,
        student.backlogCount,
        student.outcome,
      ]);
      const workbook = buildXlsxWorkbook([
        { name: 'Consolidated Gazette', headers: gazetteHeaders, rows: gazetteRows },
        {
          name: 'Subject-Wise Summary',
          headers: ['Code', 'Subject', 'Appeared', 'Present', 'Absent', 'Withheld', 'Passed', 'Failed', 'Pass %', 'Top Score', 'Avg Score'],
          rows: data.subjectSummary.map((s) => [s.code, s.name, s.appeared, s.present, s.absent, s.withheld, s.passed, s.failed, s.passPct, s.top, s.avg]),
        },
        {
          name: 'Exceptions & Holds',
          headers: ['Roll No', 'Name', 'Subject', 'Type', 'Reason'],
          rows: data.exceptions.map((e) => [e.rollNumber, e.studentName, e.subjectCode, e.type, e.reason]),
        },
      ]);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="consolidated-results-${examSlug}.xlsx"`);
      res.setHeader('Content-Length', String(workbook.length));
      res.send(workbook);
      return;
    }

    const pdf = buildPdfDocument({
      title: 'Consolidated Result Gazette',
      subtitle: `${data.exam.name} (${data.exam.type})`,
      metaRows: [
        { label: 'Branch / Semester', value: `${data.exam.branch?.name ?? '-'} / ${data.exam.semester?.label ?? '-'}` },
        { label: 'Students', value: String(data.students.length) },
        { label: 'Generated On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Tabulation Register',
          table: {
            headers: ['Roll', 'Name', 'Total', 'SGPA', 'CGPA', 'Cr Earned', 'Backlogs', 'Outcome'],
            rows: data.students.map((s) => [
              s.rollNumber,
              s.studentName,
              `${s.totalMarks}/${s.maxMarks}`,
              String(s.sgpa),
              s.cgpa != null ? String(s.cgpa) : '-',
              `${s.earnedCredits}/${s.totalCredits}`,
              String(s.backlogCount),
              s.outcome,
            ]),
          },
        },
        {
          heading: 'Subject-Wise Summary',
          table: {
            headers: ['Code', 'Subject', 'Appeared', 'Absent', 'Passed', 'Failed', 'Pass %', 'Top', 'Avg'],
            rows: data.subjectSummary.map((s) => [
              s.code,
              s.name,
              String(s.appeared),
              String(s.absent),
              String(s.passed),
              String(s.failed),
              `${s.passPct}%`,
              String(s.top),
              String(s.avg),
            ]),
          },
        },
        {
          heading: 'Exceptions & Holds',
          table:
            data.exceptions.length > 0
              ? {
                  headers: ['Roll', 'Name', 'Subject', 'Type', 'Reason'],
                  rows: data.exceptions.map((e) => [e.rollNumber, e.studentName, e.subjectCode, e.type, e.reason]),
                }
              : undefined,
          paragraphs: data.exceptions.length === 0 ? ['No absent, incomplete, malpractice or withheld exceptions recorded.'] : undefined,
        },
      ],
      footerNote: 'Generated by Ashoka CMS — Bulk Results Processing.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="consolidated-results-${examSlug}.pdf"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.send(pdf);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/results')
  async getExamResults(@Param('id') examId: string) {
    const [records, memos] = await Promise.all([
      this.prisma.marksRecord.findMany({
        where: { examId },
        include: { student: { select: { rollNumber: true, name: true } }, subject: true },
      }),
      typeof this.prisma.marksMemo?.findMany === 'function'
        ? this.prisma.marksMemo.findMany({
            where: { examId },
            select: { studentId: true, version: true },
          })
        : Promise.resolve([] as Array<{ studentId: string; version: number }>),
    ]);
    const memoVersionByStudent = new Map(memos.map((m) => [m.studentId, m.version]));
    return records.map((r) => ({
      ...r,
      memoVersion: memoVersionByStudent.get(r.studentId) ?? 1,
    }));
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/result-approval-status')
  async getResultApprovalStatus(@Param('id') examId: string) {
    const [exam, marks, approvals, memos] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
      this.prisma.marksRecord.findMany({
        where: { examId },
        include: { student: { select: { id: true, rollNumber: true, name: true } }, subject: true },
      }),
      this.prisma.resultApproval.findMany({ where: { examId }, orderBy: { submittedAt: 'desc' } }),
      this.prisma.marksMemo.findMany({ where: { examId } }),
    ]);

    const byStudent = new Map<string, typeof marks>();
    for (const m of marks) {
      const list = byStudent.get(m.studentId) ?? [];
      list.push(m);
      byStudent.set(m.studentId, list);
    }
    const studentSummaries = Array.from(byStudent.entries()).map(([studentId, rows]) => {
      const sgpaInfo = computeWeightedSgpa(
        rows.map((r) => ({
          credits: r.credits ?? r.subject?.credits ?? 3,
          grade: r.grade,
          gradePoints: r.gradePoints ?? computeGradePoint(r.grade),
          passed: r.passed ?? (r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH' && r.grade !== 'MP'),
        }))
      );
      return {
        studentId,
        rollNumber: rows[0].student.rollNumber,
        studentName: rows[0].student.name,
        subjectsCount: rows.length,
        totalMarks: rows.reduce((s, r) => s + r.marksObtained, 0),
        maxMarks: rows.reduce((s, r) => s + r.maxMarks, 0),
        ...sgpaInfo,
      };
    });

    return {
      exam,
      totalRecords: marks.length,
      statuses: {
        draft: marks.filter((m) => m.status === MarksWorkflowStatus.DRAFT).length,
        submitted: marks.filter((m) => m.status === MarksWorkflowStatus.SUBMITTED).length,
        reviewed: marks.filter((m) => m.status === MarksWorkflowStatus.REVIEWED).length,
        approved: marks.filter((m) => m.status === MarksWorkflowStatus.APPROVED).length,
        published: marks.filter((m) => m.status === MarksWorkflowStatus.PUBLISHED).length,
      },
      latestApproval: approvals[0] ?? null,
      approvals,
      memosCount: memos.length,
      studentSummaries,
    };
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/results')
  async getFacultyPublishedResults(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocations = await this.prisma.facultyAllocation.findMany({
      where: { facultyId: user.facultyId, status: 'Active' },
      include: { subject: true },
    });
    const subjectIds = Array.from(new Set(allocations.map((a) => a.subjectId)));
    const records = subjectIds.length
      ? await this.prisma.marksRecord.findMany({
          where: { subjectId: { in: subjectIds }, status: MarksWorkflowStatus.PUBLISHED },
          include: {
            student: { select: { id: true, rollNumber: true, name: true } },
            subject: true,
            exam: { select: { id: true, name: true, type: true } },
          },
          orderBy: { examId: 'asc' },
        })
      : [];

    const bySubject = allocations.map((alloc) => {
      const subRows = records.filter((r) => r.subjectId === alloc.subjectId);
      const passedCount = subRows.filter((r) => r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH').length;
      const avgMarks = subRows.length ? Math.round((subRows.reduce((s, r) => s + r.marksObtained, 0) / subRows.length) * 10) / 10 : 0;
      return {
        subjectId: alloc.subjectId,
        subjectCode: alloc.subject.code,
        subjectName: alloc.subject.name,
        className: alloc.className,
        totalPublished: subRows.length,
        passedCount,
        passRatePct: subRows.length ? Math.round((passedCount / subRows.length) * 1000) / 10 : 0,
        avgMarks,
      };
    });

    return { subjectSummaries: bySubject, records };
  }

  @Roles(UserRole.STUDENT)
  @Get('results/me')
  myReleasedResults(@CurrentUser() user: AuthUser, @Query('examId') examId?: string) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.marksRecord.findMany({
      where: {
        studentId: user.studentId,
        status: MarksWorkflowStatus.PUBLISHED,
        ...(examId ? { examId } : {}),
      },
      include: { subject: true, exam: true },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('results/me/history')
  async myMemos(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const memos = await this.prisma.marksMemo.findMany({
      where: { studentId: user.studentId },
      include: { exam: true },
      orderBy: { publishedAt: 'desc' },
    });
    return Promise.all(
      memos.map(async (m) => ({
        ...m,
        signedUrl: m.documentUri ? await this.storage.getSignedUrl(m.documentUri) : null,
      }))
    );
  }

  @Roles(UserRole.STUDENT)
  @Post('results/revaluation/request')
  async requestRevaluation(@CurrentUser() user: AuthUser, @Body() dto: RevaluationRequestDto) {
    const studentId = user.studentId;
    if (!studentId) throw new NotFoundException('Student profile not linked');
    const marks = await this.prisma.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: dto.examId, studentId, subjectId: dto.subjectId } },
    });
    if (!marks) {
      throw new NotFoundException('No marks record found for this exam/subject');
    }
    // Allow revaluation request even if marks are not yet published;
    // the section remains accessible and the request can be created.
    // Use a default revaluation window of 90 days from the request date.
    const windowDays = 90;
    const deadline = new Date(Date.now() + windowDays * 24 * 60 * 60 * 1000);
    if (new Date() > deadline) {
      throw new BadRequestException(`Revaluation window closed (${windowDays} day(s) after request)`);
    }
    const dupe = await this.prisma.revaluationRequest.findUnique({
      where: { studentId_examId_subjectId_type: { studentId, examId: dto.examId, subjectId: dto.subjectId, type: dto.type } },
    });
    if (dupe) {
      throw new ConflictException(`A ${dto.type === 'RECOUNT' ? 'recount' : 'revaluation'} request already exists for this subject`);
    }
    const exam = await this.prisma.examination.findUnique({ where: { id: dto.examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const subject = await this.prisma.subject.findUnique({ where: { id: dto.subjectId } });
    const feePaise = await getRevaluationFeePaise(this.prisma);
    const feeLabel = `${dto.type === 'RECOUNT' ? 'Recount' : 'Revaluation'} Fee — ${subject?.code ?? dto.subjectId}`;

    const created = await this.prisma.$transaction(async (tx) => {
      let fs = await tx.feeStructure.findFirst({
        where: { category: FeeCategory.REVALUATION_FEE, semesterId: exam.semesterId },
      });
      if (!fs) {
        fs = await tx.feeStructure.create({
          data: {
            name: `Revaluation Fee — ${exam.name}`,
            category: FeeCategory.REVALUATION_FEE,
            academicYearId: exam.academicYearId,
            courseId: exam.courseId,
            branchId: exam.branchId,
            semesterId: exam.semesterId,
            amountPaise: feePaise,
            dueDate: exam.examEnd,
            description: 'Revaluation / recount fee',
          },
        });
      }
      const feeRecord = await tx.studentFeeRecord.create({
        data: {
          studentId,
          feeStructureId: fs.id,
          feeName: feeLabel,
          category: FeeCategory.REVALUATION_FEE,
          academicYearId: exam.academicYearId,
          semesterId: exam.semesterId,
          assignedPaise: feePaise,
          outstandingPaise: feePaise,
          dueDate: exam.examEnd,
        },
      });
      return tx.revaluationRequest.create({
        data: {
          studentId,
          examId: dto.examId,
          subjectId: dto.subjectId,
          marksRecordId: marks.id,
          type: dto.type,
          originalMarks: marks.marksObtained,
          feeAmountPaise: feePaise,
          feeRecordId: feeRecord.id,
          reason: dto.reason,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVALUATION_REQUESTED',
      module: 'Results',
      entityId: created.id,
      details: `${dto.type} for exam ${dto.examId}, subject ${dto.subjectId}; original marks ${marks.marksObtained}; fee ${feePaise} paise`,
    });
    return created;
  }

  @Roles(UserRole.STUDENT)
  @Get('results/revaluation/me')
  myRevaluations(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.revaluationRequest.findMany({
      where: { studentId: user.studentId },
      include: { subject: true, examination: true, feeRecord: true },
      orderBy: { requestedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('results/revaluation')
  listRevaluations(@Query('examId') examId?: string, @Query('status') status?: string, @Query('type') type?: string) {
    return this.prisma.revaluationRequest.findMany({
      where: {
        ...(examId ? { examId } : {}),
        ...(status ? { status } : {}),
        ...(type ? { type: type as RevaluationType } : {}),
      },
      include: { student: { select: { rollNumber: true, name: true } }, subject: true, examination: true, feeRecord: true },
      orderBy: { requestedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('results/revaluation/:id/review')
  async reviewRevaluation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: RevaluationReviewDto) {
    const req = await this.prisma.revaluationRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Revaluation request not found');
    if (req.status === 'Completed' || req.status === 'Rejected') {
      throw new ConflictException(`Request already ${req.status.toLowerCase()}`);
    }
    if (dto.decision === 'Approved' && !req.feePaid) {
      throw new ConflictException('Revaluation fee must be paid before approval');
    }
    const updated = await this.prisma.revaluationRequest.update({
      where: { id },
      data: { status: dto.decision, reviewRemarks: dto.remarks, reviewedBy: user.name },
    });
    const reviewNotification = await this.prisma.notification.create({
      data: {
        title: `Revaluation Request ${dto.decision}`,
        message: `Your ${req.type === 'RECOUNT' ? 'recount' : 'revaluation'} request was ${dto.decision.toLowerCase()}${dto.remarks ? `: ${dto.remarks}` : ''}.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: req.studentId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(reviewNotification.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVALUATION_REVIEWED',
      module: 'Results',
      entityId: id,
      details: `${dto.decision}${dto.remarks ? ` — ${dto.remarks}` : ''}`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('results/revaluation/:id/complete')
  async completeRevaluation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: RevaluationCompleteDto) {
    const req = await this.prisma.revaluationRequest.findUnique({ where: { id }, include: { subject: true, examination: true } });
    if (!req) throw new NotFoundException('Revaluation request not found');
    if (req.status !== 'Approved') {
      throw new ConflictException(`Only approved requests can be completed (current status: ${req.status})`);
    }
    const marks = await this.prisma.marksRecord.findUnique({ where: { id: req.marksRecordId! } });
    if (!marks) throw new NotFoundException('Linked marks record not found');
    if (dto.revisedMarks < 0 || dto.revisedMarks > marks.maxMarks) {
      throw new BadRequestException(`Marks must be between 0 and ${marks.maxMarks}`);
    }
    const bands = await getGradeBands(this.prisma);
    const { grade, passed } = computeGrade(dto.revisedMarks, marks.maxMarks, bands);
    const gradePoints = computeGradePoint(grade);
    const typeLabel = req.type === 'RECOUNT' ? 'Recount' : 'Revaluation';
    let completeNotificationId: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      await tx.marksRecord.update({
        where: { id: marks.id },
        data: {
          originalMarks: marks.originalMarks ?? marks.marksObtained,
          marksObtained: dto.revisedMarks,
          grade,
          gradePoints,
          passed,
          correctionReason: `${typeLabel} revised from ${marks.marksObtained} to ${dto.revisedMarks}`,
        },
      });
      const allStudentMarks = await tx.marksRecord.findMany({
        where: { examId: req.examId, studentId: req.studentId },
        include: { subject: true },
      });
      const totalMarks = allStudentMarks.reduce((a, b) => a + b.marksObtained, 0);
      const maxMarks = allStudentMarks.reduce((a, b) => a + b.maxMarks, 0);
      const sgpaSummary = computeWeightedSgpa(
        allStudentMarks.map((x) => ({
          credits: x.credits ?? x.subject?.credits ?? 3,
          grade: x.grade,
          gradePoints: x.gradePoints ?? computeGradePoint(x.grade),
          passed: x.passed ?? (x.grade !== 'F' && x.grade !== 'AB' && x.grade !== 'WH' && x.grade !== 'MP'),
        }))
      );
      await tx.marksMemo.updateMany({
        where: { examId: req.examId, studentId: req.studentId },
        data: {
          totalMarks,
          maxMarks,
          sgpa: sgpaSummary.sgpa,
          totalCredits: sgpaSummary.totalCredits,
          earnedCredits: sgpaSummary.earnedCredits,
          backlogCount: sgpaSummary.backlogCount,
          overallPass: sgpaSummary.overallPass,
          version: { increment: 1 },
        },
      });
      await tx.revaluationRequest.update({
        where: { id },
        data: { revisedMarks: dto.revisedMarks, revisedGrade: grade, status: 'Completed', completedAt: new Date() },
      });
      const completeNotification = await tx.notification.create({
        data: {
          title: `Result Revised After ${typeLabel}`,
          message: `Your ${req.subject.code} marks were revised from ${marks.marksObtained} to ${dto.revisedMarks} (grade ${grade}). An updated Marks Memo is available.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          targetStudentId: req.studentId,
          createdBy: user.name,
        },
      });
      completeNotificationId = completeNotification.id;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVALUATION_COMPLETED',
      module: 'Results',
      entityId: id,
      details: `${typeLabel}: ${marks.marksObtained} -> ${dto.revisedMarks} (grade ${grade})`,
    });

    const memo = await this.prisma.marksMemo.findUnique({
      where: { examId_studentId: { examId: req.examId, studentId: req.studentId } },
    });
    if (memo?.documentUri) {
      await this.renderMemoArtifact(req.examId, req.studentId, memo.memoNumber, memo.documentUri);
    }
    if (completeNotificationId) {
      await this.dispatcher.dispatch(completeNotificationId);
    }
    return this.prisma.revaluationRequest.findUnique({ where: { id }, include: { subject: true, examination: true, feeRecord: true } });
  }

  // Faculty External Exam Marks Authorization & Entry
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/faculty-authorizations')
  listExamAuthorizations(@Param('id') examId: string) {
    return this.prisma.examFacultyAuthorization.findMany({
      where: { examId },
      include: {
        faculty: { select: { id: true, name: true, facultyCode: true } },
        subject: { select: { id: true, code: true, name: true } },
        batch: { select: { id: true, name: true } },
      },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/faculty-authorizations')
  async authorizeFacultyForExam(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: AuthorizeFacultyExamDto,
    @Req() req: Request
  ) {
    const auth = await this.prisma.examFacultyAuthorization.upsert({
      where: { examId_subjectId_facultyId: { examId, subjectId: dto.subjectId, facultyId: dto.facultyId } },
      update: { batchId: dto.batchId || null, authorizedBy: user.name },
      create: { examId, subjectId: dto.subjectId, batchId: dto.batchId || null, facultyId: dto.facultyId, authorizedBy: user.name },
      include: { faculty: true, subject: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'AUTHORIZE_FACULTY_EXAM_MARKS',
      module: 'Results',
      entityId: auth.id,
      details: `Authorized ${auth.faculty.name} for external marks entry on ${auth.subject.code}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    try {
      await this.dispatcher.createAndDispatch({
        title: `External Marks Entry Authorized: ${auth.subject.code}`,
        message: `You are authorized to enter external marks for ${auth.subject.code} — ${auth.subject.name} in this examination.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [dto.facultyId],
        targetExamId: examId,
        createdBy: user.name,
      });
    } catch {
      // Notification delivery never fails the primary operation.
    }
    return auth;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Delete('examinations/:id/faculty-authorizations/:authId')
  async revokeExamAuthorization(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Param('authId') authId: string,
    @Req() req: Request
  ) {
    const existing = await this.prisma.examFacultyAuthorization.findFirst({
      where: { id: authId, examId },
      include: { faculty: true, subject: true },
    });
    if (!existing) throw new NotFoundException('Authorization not found in this examination');
    const deleted = await this.prisma.examFacultyAuthorization.delete({ where: { id: existing.id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVOKE_FACULTY_EXAM_MARKS',
      module: 'Results',
      entityId: existing.id,
      details: `Revoked external marks entry authorization for ${existing.faculty.name} on ${existing.subject.code}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    try {
      await this.dispatcher.createAndDispatch({
        title: `External Marks Entry Revoked: ${existing.subject.code}`,
        message: `Your external marks entry authorization for ${existing.subject.code} — ${existing.subject.name} in this examination has been revoked.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [existing.facultyId],
        targetExamId: examId,
        createdBy: user.name,
      });
    } catch {
      // Notification delivery never fails the primary operation.
    }
    return deleted;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/exam-marks-sheet')
  async getExamMarksSheet(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Query('subjectId') subjectId: string,
    @Query('batchId') batchId?: string
  ) {
    if (!subjectId) throw new BadRequestException('subjectId is required');
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const auth = await this.prisma.examFacultyAuthorization.findUnique({
        where: { examId_subjectId_facultyId: { examId, subjectId, facultyId: user.facultyId } },
      });
      if (!auth) throw new ForbiddenException('You are not authorized by Admin to enter marks for this exam session');
    }

    const [exam, examSub, subject, students, marks, bands] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
      this.prisma.examinationSubject.findUnique({ where: { examId_subjectId: { examId, subjectId } } }),
      this.prisma.subject.findUnique({ where: { id: subjectId } }),
      this.prisma.student.findMany({
        where: {
          status: 'ACTIVE',
          ...(batchId ? { batchId } : {}),
          subjectEnrolments: { some: { subjectId, active: true } },
        },
        select: { id: true, rollNumber: true, name: true, batchId: true },
        orderBy: { rollNumber: 'asc' },
      }),
      this.prisma.marksRecord.findMany({ where: { examId, subjectId } }),
      getGradeBands(this.prisma),
    ]);
    if (!exam || !subject) throw new NotFoundException('Exam or subject not found');

    const effectiveMaxMarks = examSub?.maximumMarks ?? subject.maxMarks ?? exam.defaultMaxMarks ?? 100;
    const effectivePassMarks = examSub?.passingMarks ?? Math.round(effectiveMaxMarks * 0.4);

    const byStu = new Map(marks.map((m) => [m.studentId, m]));
    const rows = students.map((s) => {
      const m = byStu.get(s.id);
      return {
        studentId: s.id,
        rollNumber: s.rollNumber,
        name: s.name,
        marksObtained: m?.marksObtained ?? null,
        isAbsent: m?.resultCase === 'ABSENT',
        isMalpractice: m?.malpracticeFlag ?? false,
        isWithheld: m?.withheldFlag ?? m?.resultCase === 'WITHHELD',
        remarks: m?.remarks ?? '',
        grade: m?.grade ?? '',
        passed: m?.passed ?? false,
        status: m?.status ?? 'DRAFT',
      };
    });

    return { exam, subject, subjectConfig: examSub, effectiveMaxMarks, effectivePassMarks, rows, gradeBands: bands };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION)
  @Put('examinations/:id/faculty-marks')
  async saveFacultyExamMarks(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: SaveFacultyExamMarksDto,
    @Req() req: Request
  ) {
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const auth = await this.prisma.examFacultyAuthorization.findUnique({
        where: { examId_subjectId_facultyId: { examId, subjectId: dto.subjectId, facultyId: user.facultyId } },
      });
      if (!auth) throw new ForbiddenException('Not authorized by Admin for this exam session');
    }
    const [exam, examSub, sub] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
      this.prisma.examinationSubject.findUnique({ where: { examId_subjectId: { examId, subjectId: dto.subjectId } } }),
      this.prisma.subject.findUnique({ where: { id: dto.subjectId } }),
    ]);
    if (!exam || !sub) throw new NotFoundException('Examination or subject not found');
    const maxAllowed = examSub?.maximumMarks ?? sub.maxMarks ?? exam.defaultMaxMarks ?? 100;

    for (const row of dto.rows) {
      const hasFlag = Boolean(row.isAbsent || row.isMalpractice || row.isWithheld);
      const extVal = !hasFlag && typeof row.externalMarks === 'number' ? row.externalMarks : undefined;
      const rawMarks = hasFlag ? 0 : Math.round(row.marksObtained ?? 0);
      if (!hasFlag && extVal === undefined && (rawMarks < 0 || rawMarks > maxAllowed)) {
        throw new BadRequestException(`Marks must be between 0 and ${maxAllowed}`);
      }
      const rCase = row.isAbsent ? 'ABSENT' : row.isWithheld ? 'WITHHELD' : 'PRESENT';

      await this.marksProcessing!.process({
        user,
        examId,
        studentId: row.studentId,
        subjectId: dto.subjectId,
        ...(extVal !== undefined ? { externalMarks: extVal } : { marksObtained: rawMarks, maxMarks: maxAllowed }),
        resultCase: rCase,
        remarks: row.remarks?.trim() || null,
        targetStatus: MarksWorkflowStatus.DRAFT,
        malpracticeFlag: Boolean(row.isMalpractice),
        withheldFlag: Boolean(row.isWithheld),
        batchId: dto.batchId || null,
        enteredByFacultyId: user.facultyId || null,
        requireDraftOrSentBack: true,
      });
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SAVE_EXAM_MARKS_DRAFT',
      module: 'MarksEntry',
      entityId: examId,
      details: `Saved draft exam marks for ${dto.rows.length} students on ${sub.code}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return { ok: true, count: dto.rows.length };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION)
  @Post('examinations/:id/faculty-marks/submit')
  async submitFacultyExamMarks(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: SubmitFacultyMarksDto,
    @Req() req: Request
  ) {
    const subjectId = dto.subjectId;
    if (!subjectId) throw new BadRequestException('subjectId is required');
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const auth = await this.prisma.examFacultyAuthorization.findUnique({
        where: { examId_subjectId_facultyId: { examId, subjectId, facultyId: user.facultyId } },
      });
      if (!auth) throw new ForbiddenException('Not authorized for this exam session');
    }

    const updated = await this.prisma.marksRecord.updateMany({
      where: { examId, subjectId, status: { in: [MarksWorkflowStatus.DRAFT, MarksWorkflowStatus.SENT_BACK] } },
      data: { status: MarksWorkflowStatus.SUBMITTED },
    });

    await this.prisma.notification.create({
      data: {
        title: 'Exam Marks Submitted to Admin Review Queue',
        message: `${user.name} submitted ${updated.count} exam marks record(s) for Admin & Examination verification and approval.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        createdBy: user.name,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_EXAM_MARKS',
      module: 'MarksEntry',
      entityId: examId,
      details: `Submitted ${updated.count} marks records for subject ${subjectId}`,
      oldValue: 'DRAFT',
      newValue: 'SUBMITTED',
      ipAddress: req.ip || '127.0.0.1',
    });

    return { ok: true, count: updated.count };
  }

  // Admin / Examination Review Queue (combines MarksRecord, AssessmentMark submissions, and Verification logs)
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('results/review-queue')
  async reviewQueue() {
    const [examMarks, assessments, verifications, correctionRequests] = await Promise.all([
      this.prisma.marksRecord.findMany({
        include: {
          exam: { select: { id: true, name: true } },
          student: { select: { id: true, rollNumber: true, name: true } },
          subject: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ status: 'asc' }],
      }),
      this.prisma.assessment.findMany({
        where: { status: { in: ['MARKS_ENTERED', 'LOCKED'] } },
        include: {
          faculty: { select: { id: true, name: true, facultyCode: true } },
          subject: { select: { id: true, code: true, name: true } },
          batch: { select: { id: true, name: true } },
          marks: { include: { student: { select: { rollNumber: true, name: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.resultVerificationLog.findMany({
        include: {
          subject: { select: { code: true, name: true } },
          decidedBy: { select: { name: true, facultyCode: true } },
        },
        orderBy: { decidedAt: 'desc' },
        take: 30,
      }),
      this.prisma.marksCorrectionRequest.findMany({
        include: {
          student: { select: { rollNumber: true, name: true } },
          subject: { select: { code: true, name: true } },
          faculty: { select: { name: true } },
          assessment: { select: { title: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { examMarks, assessments, verifications, correctionRequests };
  }

  // Revaluation Assignment (Admin -> Faculty) & Faculty Revaluation Submission
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('results/revaluation/:id/assign')
  async assignRevaluationToFaculty(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AssignRevaluationDto,
    @Req() req: Request
  ) {
    const existing = await this.prisma.revaluationRequest.findUnique({
      where: { id },
      include: { subject: true, examination: true },
    });
    if (!existing) throw new NotFoundException('Revaluation request not found');
    if (!existing.feePaid) {
      throw new ConflictException('Revaluation fee must be paid before assigning to faculty');
    }

    const faculty = await this.prisma.faculty.findUnique({ where: { id: dto.facultyId } });
    if (!faculty) throw new NotFoundException('Faculty not found');

    const updated = await this.prisma.revaluationRequest.update({
      where: { id },
      data: {
        assignedFacultyId: faculty.id,
        assignedAt: new Date(),
        revaluationDeadline: dto.deadline || existing.revaluationDeadline || '2026-12-28',
        status: 'Assigned',
      },
      include: { subject: true, examination: true, assignedFaculty: { select: { id: true, name: true, facultyCode: true } } },
    });

    const assignNotif = await this.prisma.notification.create({
      data: {
        title: `Revaluation Assigned: ${existing.subject.code}`,
        message: `You have been assigned a ${existing.type} request for ${existing.subject.code} (${existing.examination.name}). Deadline: ${updated.revaluationDeadline}.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [faculty.id],
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(assignNotif.id);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ASSIGN_REVALUATION',
      module: 'Results',
      entityId: id,
      details: `Assigned revaluation ${id} (${existing.subject.code}) to ${faculty.name}`,
      oldValue: existing.status,
      newValue: `Assigned:${faculty.facultyCode}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/revaluations')
  async listMyRevaluations(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const [requests, threshold] = await Promise.all([
      this.prisma.revaluationRequest.findMany({
        where: { assignedFacultyId: user.facultyId },
        include: {
          subject: { select: { id: true, code: true, name: true, maxMarks: true } },
          examination: { select: { id: true, name: true, type: true } },
        },
        orderBy: { requestedAt: 'desc' },
      }),
      getRevaluationDiffThreshold(this.prisma),
    ]);

    // Anonymize student identity completely!
    return {
      threshold,
      requests: requests.map((r, idx) => ({
        id: r.id,
        anonymizedRef: `REV-${r.subject.code}-${r.id.slice(0, 6).toUpperCase()}`,
        sequence: idx + 1,
        type: r.type,
        subject: r.subject,
        examination: r.examination,
        originalMarks: r.originalMarks,
        revisedMarks: r.revisedMarks,
        revisedGrade: r.revisedGrade,
        deadline: r.revaluationDeadline,
        status: r.status,
        reason: r.reason,
        reviewRemarks: r.reviewRemarks,
        questionBreakdown: r.questionBreakdown,
        marksDiffAlert: r.marksDiffAlert,
        requestedAt: r.requestedAt,
        completedAt: r.completedAt,
      })),
    };
  }

  @Roles(UserRole.FACULTY)
  @Post('faculty/revaluations/:id/submit')
  async submitFacultyRevaluation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: FacultyRevalSubmitDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const existing = await this.prisma.revaluationRequest.findUnique({
      where: { id },
      include: { subject: true, examination: true },
    });
    if (!existing) throw new NotFoundException('Revaluation request not found');
    if (existing.assignedFacultyId !== user.facultyId) {
      throw new ForbiddenException('Not assigned to this revaluation request');
    }
    if (['Faculty_Submitted', 'Approved', 'Completed', 'Rejected'].includes(existing.status)) {
      throw new BadRequestException(`Revaluation request is already in "${existing.status}" status and cannot be re-submitted.`);
    }
    if (!dto.remarks?.trim()) {
      throw new BadRequestException('Mandatory remarks are required before submitting revaluation');
    }
    const max = existing.subject.maxMarks || 100;
    if (dto.revisedMarks < 0 || dto.revisedMarks > max) {
      throw new BadRequestException(`Revised marks must be between 0 and ${max}`);
    }

    const [bands, threshold] = await Promise.all([
      getGradeBands(this.prisma),
      getRevaluationDiffThreshold(this.prisma),
    ]);
    const diff = Math.abs(dto.revisedMarks - existing.originalMarks);
    const marksDiffAlert = diff >= threshold;
    const { grade } = computeGrade(Math.round(dto.revisedMarks), max, bands);

    // Faculty submits revaluation data; status moves to REVIEW_ADMIN (not Approved yet)
    // Admin will review and decide approval/rejection in a separate workflow
    const updated = await this.prisma.revaluationRequest.update({
      where: { id },
      data: {
        revisedMarks: Math.round(dto.revisedMarks),
        revisedGrade: grade,
        reviewRemarks: dto.remarks.trim(),
        reviewedBy: user.name,
        questionBreakdown: dto.questionBreakdown ? (dto.questionBreakdown as object) : undefined,
        marksDiffAlert,
        status: 'Faculty_Submitted', // Faculty submitted, pending admin review
        completedAt: new Date(),
      },
    });

    await this.prisma.notification.create({
      data: {
        title: `Revaluation Submitted: ${existing.subject.code}${marksDiffAlert ? ' (Threshold Alert)' : ''}`,
        message: `${user.name} submitted revaluation for ${existing.subject.code} (${existing.originalMarks} -> ${Math.round(dto.revisedMarks)}).${marksDiffAlert ? ` Difference >= ${threshold} marks!` : ''}`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        createdBy: user.name,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_REVALUATION',
      module: 'Results',
      entityId: id,
      details: `Faculty revaluation submitted for ${existing.subject.code}: ${existing.originalMarks} -> ${Math.round(dto.revisedMarks)} (alert: ${marksDiffAlert}). Remarks: ${dto.remarks}`,
      oldValue: String(existing.originalMarks),
      newValue: String(Math.round(dto.revisedMarks)),
      ipAddress: req.ip || '127.0.0.1',
    });

    return { ...updated, marksDiffAlert, threshold };
  }

  // Admin & Examination Result Verification & Approval Queue (replaces HOD verification)
  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('results/verifications')
  async listAdminVerifications(@Query('departmentId') departmentId?: string) {
    const [departments, assessments, examMarks, history] = await Promise.all([
      this.prisma.department.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.assessment.findMany({
        where: {
          ...(departmentId && departmentId !== 'ALL' ? { subject: { branch: { departmentId } } } : {}),
          marks: { some: { status: { in: ['SUBMITTED', 'HOD_VERIFIED', 'SENT_BACK', 'APPROVED', 'REJECTED'] } } },
        },
        include: {
          faculty: { select: { id: true, name: true, facultyCode: true } },
          subject: { include: { branch: { select: { departmentId: true } } } },
          batch: { select: { id: true, name: true } },
          marks: { include: { student: { select: { id: true, rollNumber: true, name: true } } } },
        },
        orderBy: { date: 'desc' },
      }),
      this.prisma.marksRecord.findMany({
        where: {
          ...(departmentId && departmentId !== 'ALL' ? { subject: { branch: { departmentId } } } : {}),
          status: {
            in: [
              MarksWorkflowStatus.SUBMITTED,
              MarksWorkflowStatus.HOD_VERIFIED,
              MarksWorkflowStatus.REVIEWED,
              MarksWorkflowStatus.SENT_BACK,
              MarksWorkflowStatus.APPROVED,
            ],
          },
        },
        include: {
          exam: { select: { id: true, name: true } },
          subject: { include: { branch: { select: { departmentId: true } } } },
          batch: { select: { id: true, name: true } },
          student: { select: { id: true, rollNumber: true, name: true } },
        },
      }),
      this.prisma.resultVerificationLog.findMany({
        where: departmentId && departmentId !== 'ALL' ? { departmentId } : {},
        include: {
          subject: { select: { code: true, name: true } },
          department: { select: { code: true, name: true } },
          decidedBy: { select: { name: true, facultyCode: true } },
        },
        orderBy: { decidedAt: 'desc' },
        take: 40,
      }),
    ]);

    const assessmentQueue = assessments.map((a) => {
      const scores = a.marks.filter((m) => m.marksObtained !== null && !m.isAbsent).map((m) => m.marksObtained!);
      const avg = scores.length ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10 : 0;
      const missingCount = a.marks.filter((m) => m.marksObtained === null && !m.isAbsent && !m.isMalpractice && !m.isWithheld).length;
      const absentCount = a.marks.filter((m) => m.isAbsent).length;
      const outlierCount = scores.filter((s) => Math.abs(s - avg) > a.maxMarks * 0.35).length;
      const passCount = a.marks.filter((m) => m.passed).length;
      const pendingCount = a.marks.filter((m) => m.status === 'SUBMITTED').length;
      const status = pendingCount > 0 ? 'PENDING_VERIFICATION' : a.marks[0]?.status ?? 'VERIFIED';

      return {
        targetType: 'ASSESSMENT' as const,
        targetId: a.id,
        departmentId: a.subject.branch.departmentId,
        subjectId: a.subjectId,
        batchId: a.batchId,
        title: a.title,
        subjectCode: a.subject.code,
        subjectName: a.subject.name,
        batchName: a.batch.name,
        facultyName: a.faculty.name,
        totalStudents: a.marks.length,
        averageScore: avg,
        maxMarks: a.maxMarks,
        passRatePct: a.marks.length ? Math.round((passCount / a.marks.length) * 1000) / 10 : 0,
        anomalies: { missingCount, absentCount, outlierCount },
        status,
        rows: a.marks.map((m) => ({
          rollNumber: m.student.rollNumber,
          name: m.student.name,
          marksObtained: m.marksObtained,
          grade: m.grade,
          flag: m.isAbsent ? 'AB' : m.isMalpractice ? 'MP' : m.isWithheld ? 'WH' : null,
          status: m.status,
        })),
      };
    });

    const examGroups = new Map<string, typeof examMarks>();
    for (const m of examMarks) {
      const k = `${m.examId}::${m.subjectId}`;
      const list = examGroups.get(k) ?? [];
      list.push(m);
      examGroups.set(k, list);
    }

    const examQueue = Array.from(examGroups.values()).map((rows) => {
      const first = rows[0];
      const scores = rows.filter((r) => r.resultCase === 'PRESENT').map((r) => r.marksObtained);
      const avg = scores.length ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10 : 0;
      const absentCount = rows.filter((r) => r.resultCase === 'ABSENT').length;
      const outlierCount = scores.filter((s) => Math.abs(s - avg) > first.maxMarks * 0.35).length;
      const passCount = rows.filter((r) => r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH').length;
      const pendingCount = rows.filter((r) => r.status === MarksWorkflowStatus.SUBMITTED).length;

      return {
        targetType: 'EXAM' as const,
        targetId: first.examId,
        departmentId: first.subject.branch.departmentId,
        subjectId: first.subjectId,
        batchId: first.batchId,
        title: first.exam.name,
        subjectCode: first.subject.code,
        subjectName: first.subject.name,
        batchName: first.batch?.name ?? 'All Enrolled',
        facultyName: first.enteredByName ?? 'Examination Cell',
        totalStudents: rows.length,
        averageScore: avg,
        maxMarks: first.maxMarks,
        passRatePct: rows.length ? Math.round((passCount / rows.length) * 1000) / 10 : 0,
        anomalies: { missingCount: 0, absentCount, outlierCount },
        status: pendingCount > 0 ? 'PENDING_VERIFICATION' : first.status,
        rows: rows.map((r) => ({
          rollNumber: r.student.rollNumber,
          name: r.student.name,
          marksObtained: r.marksObtained,
          grade: r.grade,
          flag: r.resultCase !== 'PRESENT' ? r.resultCase : null,
          status: r.status,
        })),
      };
    });

    return {
      departments,
      queue: [...examQueue, ...assessmentQueue],
      history: history.map((h) => ({
        ...h,
        decidedByName: h.decidedByName || h.decidedBy?.name || 'Admin',
      })),
    };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('results/verifications/decide')
  async decideAdminVerification(
    @CurrentUser() user: AuthUser,
    @Body() dto: AdminVerificationDecisionDto,
    @Req() req: Request
  ) {
    if (dto.targetType === 'EXAM' && dto.action === 'APPROVED' && user.role === UserRole.EXAMINATION) {
      throw new ForbiddenException('Only Super Admin can grant final Approved status on examination marks');
    }
    if ((dto.action === 'REJECTED' || dto.action === 'SENT_BACK') && !dto.comment?.trim()) {
      throw new BadRequestException('A comment is required when rejecting or sending marks back');
    }

    const subject = await this.prisma.subject.findUnique({
      where: { id: dto.subjectId },
      include: { branch: true },
    });
    if (!subject) throw new NotFoundException('Subject not found');

    let targetFacultyId: string | null = null;
    let scopeLabel = subject.code;

    if (dto.targetType === 'ASSESSMENT') {
      const asgn = await this.prisma.assessment.findUnique({ where: { id: dto.targetId } });
      if (!asgn) throw new NotFoundException('Assessment not found');
      targetFacultyId = asgn.facultyId;
      scopeLabel = `${subject.code} — ${asgn.title}`;
      const nextStatus =
        dto.action === 'APPROVED' || dto.action === 'VERIFIED'
          ? 'APPROVED'
          : dto.action === 'SENT_BACK'
          ? 'SENT_BACK'
          : 'REJECTED';
      await this.prisma.assessmentMark.updateMany({
        where: { assessmentId: dto.targetId },
        data: { status: nextStatus, verifiedBy: user.name, verifiedAt: new Date() },
      });
      if (dto.action === 'SENT_BACK') {
        await this.prisma.assessment.update({ where: { id: dto.targetId }, data: { status: 'CONDUCTED' } });
      } else if (dto.action === 'APPROVED') {
        await this.prisma.assessment.update({ where: { id: dto.targetId }, data: { status: 'LOCKED' } });
      }
    } else {
      const nextStatus =
        dto.action === 'APPROVED'
          ? MarksWorkflowStatus.APPROVED
          : dto.action === 'VERIFIED'
          ? MarksWorkflowStatus.REVIEWED
          : dto.action === 'SENT_BACK'
          ? MarksWorkflowStatus.SENT_BACK
          : MarksWorkflowStatus.DRAFT;
      const sample = await this.prisma.marksRecord.findFirst({ where: { examId: dto.targetId, subjectId: dto.subjectId } });
      targetFacultyId = sample?.enteredByFacultyId ?? null;
      await this.prisma.marksRecord.updateMany({
        where: { examId: dto.targetId, subjectId: dto.subjectId },
        data: {
          status: nextStatus,
          verifiedBy: user.name,
          approvedBy: dto.action === 'APPROVED' ? user.name : undefined,
          hodVerifiedBy: user.name,
          hodVerifiedAt: new Date(),
          hodRemarks: dto.comment?.trim() || null,
        },
      });
      if (dto.action === 'APPROVED' || dto.action === 'REJECTED' || dto.action === 'SENT_BACK') {
        await this.prisma.resultApproval.updateMany({
          where: { examId: dto.targetId, status: ApprovalStatus.PENDING },
          data: {
            status: dto.action === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
            approverId: user.id,
            approverName: user.name,
            comments: dto.comment?.trim() || `Verification decision: ${dto.action}`,
            actionAt: new Date(),
          },
        });
      }
    }

    const log = await this.prisma.resultVerificationLog.create({
      data: {
        examId: dto.targetType === 'EXAM' ? dto.targetId : null,
        assessmentId: dto.targetType === 'ASSESSMENT' ? dto.targetId : null,
        departmentId: subject.branch.departmentId,
        subjectId: dto.subjectId,
        batchId: dto.batchId || null,
        scopeLabel,
        action: dto.action,
        comment: dto.comment?.trim() || null,
        decidedByFacultyId: user.facultyId || null,
        decidedByName: user.name,
        decidedByRole: user.role,
      },
    });

    if (dto.action === 'SENT_BACK' || dto.action === 'REJECTED') {
      await this.prisma.notification.create({
        data: {
          title: `Marks ${dto.action === 'SENT_BACK' ? 'Sent Back' : 'Rejected'} by Admin (${subject.code})`,
          message: `Admin (${user.name}) ${dto.action === 'SENT_BACK' ? 'sent back' : 'rejected'} marks for ${scopeLabel}. Comment: ${dto.comment}`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: targetFacultyId ? [targetFacultyId] : [],
          createdBy: user.name,
        },
      });
    } else {
      await this.prisma.notification.create({
        data: {
          title: `Results ${dto.action === 'APPROVED' ? 'Approved' : 'Verified'}: ${scopeLabel}`,
          message: `${user.name} (${user.role}) ${dto.action.toLowerCase()} results for ${scopeLabel}.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
          targetFacultyIds: targetFacultyId ? [targetFacultyId] : [],
          createdBy: user.name,
        },
      });
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: `ADMIN_RESULT_${dto.action}`,
      module: 'ResultVerification',
      entityId: log.id,
      details: `Admin ${dto.action} for ${scopeLabel}${dto.comment ? `: ${dto.comment}` : ''}`,
      oldValue: 'SUBMITTED',
      newValue: dto.action,
      ipAddress: req.ip || '127.0.0.1',
    });

    return log;
  }

  @Roles(UserRole.FACULTY)
  @Post('examinations/:id/marks/correction-request')
  async requestMarksCorrection(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Req() req: Request,
    @Body() dto: CreateExamCorrectionRequestDto
  ) {
    if (user.role !== UserRole.FACULTY) {
      throw new ForbiddenException('Only authorized faculty examiners may request marks corrections');
    }
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    await this.assertFacultySubjectAccess(user, dto.subjectId, examId);
    const marks = await this.prisma.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId, studentId: dto.studentId, subjectId: dto.subjectId } },
    });
    if (!marks) throw new NotFoundException('Marks record not found for this examination/subject/student');

    const existingPending = await this.prisma.marksCorrectionRequest.findFirst({
      where: { examId, subjectId: dto.subjectId, studentId: dto.studentId, status: 'PENDING' },
    });
    if (existingPending) {
      throw new ConflictException('A pending marks correction request already exists for this examination/subject/student');
    }

    if (dto.requestedMarks < 0 || dto.requestedMarks > marks.maxMarks) {
      throw new BadRequestException(`Requested marks cannot exceed ${marks.maxMarks}`);
    }

    const created = await this.prisma.marksCorrectionRequest.create({
      data: {
        targetType: 'EXAM',
        examId,
        subjectId: dto.subjectId,
        studentId: dto.studentId,
        facultyId: user.facultyId,
        oldMarks: marks.marksObtained,
        requestedMarks: dto.requestedMarks,
        oldFlag: marks.resultCase,
        requestedFlag: dto.requestedFlag ?? marks.resultCase ?? 'PRESENT',
        reason: dto.reason.trim(),
        status: 'PENDING',
      },
    });

    const notif = await this.prisma.notification.create({
      data: {
        title: 'Marks Correction Request Pending Approval',
        message: `${user.name} requested marks correction on ${exam.name} (${marks.marksObtained}/${marks.maxMarks}): ${dto.reason}`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        targetExamId: examId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REQUEST_MARKS_CORRECTION',
      module: 'MarksEntry',
      entityId: created.id,
      details: `Correction requested for student ${dto.studentId} on ${exam.name} (${marks.marksObtained} -> ${dto.requestedMarks}): ${dto.reason}`,
      oldValue: String(marks.marksObtained ?? 'N/A'),
      newValue: String(dto.requestedMarks),
      ipAddress: req.ip || '127.0.0.1',
    });

    return created;
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [ResultsController],
  providers: [MarksProcessingService],
  exports: [MarksProcessingService],
})
export class ResultsModule {}
