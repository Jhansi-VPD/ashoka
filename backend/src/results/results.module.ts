import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApprovalStatus,
  ExamRegistrationStatus,
  ExamStatus,
  FeeCategory,
  MarksWorkflowStatus,
  NotificationType,
  RevaluationType,
  UserRole,
} from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeCombinedSubjectMarks, computeGrade, computeGradePoint, computeWeightedSgpa } from '../common/domain.util';
import { buildPdfDocument } from '../common/pdf.util';
import { getGradeBands, getRevaluationFeePaise, getRevaluationWindowDays } from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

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
    private readonly dispatcher: NotificationDispatchService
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
  }) {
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
  submitBatch(@Param('id') examId: string) {
    return this.prisma.marksRecord.updateMany({ where: { examId }, data: { status: MarksWorkflowStatus.SUBMITTED } });
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/results/review')
  reviewBatch(@Param('id') examId: string) {
    return this.prisma.marksRecord.updateMany({ where: { examId, status: MarksWorkflowStatus.SUBMITTED }, data: { status: MarksWorkflowStatus.REVIEWED } });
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
        await tx.marksRecord.update({
          where: { id: m.id },
          data: {
            gradePoints: gp,
            credits: cr,
            passed,
            verifiedBy: user.name,
            status: MarksWorkflowStatus.REVIEWED,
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
    });

    const notif = await this.prisma.notification.create({
      data: {
        title: `Results Submitted for Final Approval — ${exam.name}`,
        message: `${user.name} verified ${marks.length} mark record(s) across ${studentIds.length} student(s). Admin review and publication required.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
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
  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/approve')
  async approveBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto?: ResultDecisionDto) {
    const marks = await this.prisma.marksRecord.findMany({ where: { examId } });
    if (marks.length === 0) throw new ConflictException('No marks records found to approve');

    const res = await this.prisma.marksRecord.updateMany({
      where: { examId },
      data: { status: MarksWorkflowStatus.APPROVED, approvedBy: user.name },
    });
    await this.prisma.resultApproval.updateMany({
      where: { examId, status: ApprovalStatus.PENDING },
      data: {
        status: ApprovalStatus.APPROVED,
        approverId: user.id,
        approverName: user.name,
        comments: dto?.comments ?? 'Approved by Admin for official publication',
        actionAt: new Date(),
      },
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/publish')
  async publishResults(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const marks = await this.prisma.marksRecord.findMany({ where: { examId }, include: { subject: true } });
    if (marks.length === 0) throw new ConflictException('No marks records found to publish');
    if (marks.some((m) => m.status === MarksWorkflowStatus.DRAFT)) {
      throw new ConflictException('All marks must be verified & approved before final publication');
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
    });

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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
          passed: x.passed ?? (x.grade !== 'F' && x.grade !== 'AB' && x.grade !== 'WH'),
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

      await tx.notification.create({
        data: {
          title: 'Marks Memo Updated (Revised Result)',
          message: `Your result was revised (${dto.reason}). Updated SGPA: ${sgpaSummary.sgpa}.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          targetStudentId: dto.studentId,
          createdBy: user.name,
        },
      });
      return m;
    });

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
    const sgpaSummary = computeWeightedSgpa(
      records.map((r) => ({
        credits: r.credits ?? r.subject?.credits ?? 3,
        grade: r.grade,
        gradePoints: r.gradePoints ?? computeGradePoint(r.grade),
        passed: r.passed ?? (r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH'),
      }))
    );
    const pdf = buildPdfDocument({
      title: 'Official Marks Memo',
      subtitle: `${exam?.name ?? 'Examination'} (${exam?.type ?? '-'})`,
      metaRows: [
        { label: 'Memo Number', value: memoNumber },
        { label: 'Roll Number', value: stu?.rollNumber ?? '-' },
        { label: 'Student Name', value: stu?.name ?? '-' },
        { label: 'Course / Branch', value: `${stu?.course?.name ?? '-'} / ${stu?.branch?.name ?? '-'}` },
        { label: 'SGPA / Credits', value: `${memo?.sgpa ?? sgpaSummary.sgpa} (${sgpaSummary.earnedCredits}/${sgpaSummary.totalCredits} Credits)` },
        { label: 'Published On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Subject-wise Result',
          table: {
            headers: ['Code', 'Subject', 'Int', 'Ext', 'Total', 'Max', 'Cr', 'Grade', 'GP', 'Result'],
            rows: records.map((r) => [
              r.subject.code,
              r.subject.name,
              r.internalMarks != null ? String(r.internalMarks) : '-',
              r.externalMarks != null ? String(r.externalMarks) : '-',
              String(r.marksObtained),
              String(r.maxMarks),
              String(r.credits ?? r.subject?.credits ?? 3),
              r.grade,
              String(r.gradePoints ?? computeGradePoint(r.grade)),
              r.grade === 'F' || r.grade === 'AB' || r.grade === 'WH' ? 'FAIL' : 'PASS',
            ]),
          },
        },
      ],
      footerNote: 'This memo is computer generated by Ashoka CMS and carries the official result of record.',
    });
    await this.storage.putObject(documentUri, pdf);
  }

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/results')
  getExamResults(@Param('id') examId: string) {
    return this.prisma.marksRecord.findMany({
      where: { examId },
      include: { student: { select: { rollNumber: true, name: true } }, subject: true },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
          passed: r.passed ?? (r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH'),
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
    if (!marks || marks.status !== MarksWorkflowStatus.PUBLISHED) {
      throw new NotFoundException('No published marks record found for this exam/subject');
    }
    const firstMemo = await this.prisma.marksMemo.findFirst({
      where: { examId: dto.examId },
      orderBy: { publishedAt: 'asc' },
    });
    if (!firstMemo) throw new ConflictException('Results for this examination have not been published yet');
    const windowDays = await getRevaluationWindowDays(this.prisma);
    const deadline = new Date(firstMemo.publishedAt.getTime() + windowDays * 24 * 60 * 60 * 1000);
    if (new Date() > deadline) {
      throw new BadRequestException(`Revaluation window closed (${windowDays} day(s) after publication)`);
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
    const { grade } = computeGrade(dto.revisedMarks, marks.maxMarks, bands);
    const typeLabel = req.type === 'RECOUNT' ? 'Recount' : 'Revaluation';
    let completeNotificationId: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      await tx.marksRecord.update({
        where: { id: marks.id },
        data: {
          originalMarks: marks.originalMarks ?? marks.marksObtained,
          marksObtained: dto.revisedMarks,
          grade,
          correctionReason: `${typeLabel} revised from ${marks.marksObtained} to ${dto.revisedMarks}`,
        },
      });
      const allStudentMarks = await tx.marksRecord.findMany({ where: { examId: req.examId, studentId: req.studentId } });
      const totalMarks = allStudentMarks.reduce((a, b) => a + b.marksObtained, 0);
      const maxMarks = allStudentMarks.reduce((a, b) => a + b.maxMarks, 0);
      const overallPass = allStudentMarks.every((x) => x.grade !== 'F' && x.grade !== 'AB' && x.grade !== 'WH');
      await tx.marksMemo.updateMany({
        where: { examId: req.examId, studentId: req.studentId },
        data: { totalMarks, maxMarks, overallPass, version: { increment: 1 } },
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
}

@Module({ imports: [NotificationsModule], controllers: [ResultsController] })
export class ResultsModule {}
