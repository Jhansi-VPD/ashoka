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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamStatus, FeeCategory, MarksWorkflowStatus, NotificationType, RevaluationType, UserRole } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeGrade } from '../common/domain.util';
import { buildPdfDocument } from '../common/pdf.util';
import { getGradeBands, getRevaluationDiffThreshold, getRevaluationFeePaise, getRevaluationWindowDays } from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

class AuthorizeFacultyExamDto {
  @IsString() subjectId!: string;
  @IsString() facultyId!: string;
  @IsOptional() @IsString() batchId?: string;
}

class FacultyExamMarkRowDto {
  @IsString() studentId!: string;
  @IsNumber() @Min(0) marksObtained!: number;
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
  @IsInt() @Min(0) marksObtained!: number;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxMarks?: number;
  @IsOptional() @IsString() resultCase?: 'PRESENT' | 'ABSENT' | 'WITHHELD' | 'EXEMPTED';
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

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/marks')
  async upsertMark(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: EnterMarkDto) {
    const existing = await this.prisma.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId, studentId: dto.studentId, subjectId: dto.subjectId } },
    });
    if (existing && (existing.status === MarksWorkflowStatus.SUBMITTED || existing.status === MarksWorkflowStatus.PUBLISHED)) {
      throw new ConflictException('Submitted or published marks cannot be directly overwritten; use controlled correction');
    }

    const sub = await this.prisma.subject.findUnique({ where: { id: dto.subjectId } });
    const max = dto.maxMarks ?? sub?.maxMarks ?? 100;
    if (dto.marksObtained < 0 || dto.marksObtained > max) {
      throw new BadRequestException(`Marks must be between 0 and ${max}`);
    }
    const rCase = dto.resultCase ?? 'PRESENT';
    const bands = await getGradeBands(this.prisma);
    const grade = rCase === 'ABSENT' ? 'AB' : rCase === 'WITHHELD' ? 'WH' : computeGrade(dto.marksObtained, max, bands).grade;

    const saved = await this.prisma.marksRecord.upsert({
      where: { examId_studentId_subjectId: { examId, studentId: dto.studentId, subjectId: dto.subjectId } },
      update: { marksObtained: dto.marksObtained, maxMarks: max, grade, resultCase: rCase, status: MarksWorkflowStatus.DRAFT },
      create: { examId, studentId: dto.studentId, subjectId: dto.subjectId, marksObtained: dto.marksObtained, maxMarks: max, grade, resultCase: rCase },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ENTER_MARKS',
      module: 'Results',
      entityId: saved.id,
      details: `Exam ${examId}, Student ${dto.studentId}, Marks ${dto.marksObtained}/${max} (${rCase})`,
    });
    return saved;
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/marks/import')
  async bulkImport(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: BulkImportDto) {
    const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
    const errors: { row: BulkMarkRowDto; reason: string }[] = [];
    let imported = 0;
    const bands = await getGradeBands(this.prisma);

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
      if (row.marksObtained < 0 || row.marksObtained > sub.maxMarks) {
        errors.push({ row, reason: `Marks out of range (0-${sub.maxMarks})` });
        continue;
      }
      const existing = await this.prisma.marksRecord.findUnique({
        where: { examId_studentId_subjectId: { examId, studentId: st.id, subjectId: sub.id } },
      });
      if (existing && (existing.status === MarksWorkflowStatus.SUBMITTED || existing.status === MarksWorkflowStatus.PUBLISHED)) {
        errors.push({ row, reason: 'Locked: already submitted/published' });
        continue;
      }
      const { grade } = computeGrade(row.marksObtained, sub.maxMarks, bands);
      await this.prisma.marksRecord.upsert({
        where: { examId_studentId_subjectId: { examId, studentId: st.id, subjectId: sub.id } },
        update: { marksObtained: row.marksObtained, maxMarks: sub.maxMarks, grade, status: MarksWorkflowStatus.SUBMITTED, importBatchId: batchId },
        create: { examId, studentId: st.id, subjectId: sub.id, marksObtained: row.marksObtained, maxMarks: sub.maxMarks, grade, status: MarksWorkflowStatus.SUBMITTED, importBatchId: batchId },
      });
      imported++;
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/approve')
  async approveBatch(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const res = await this.prisma.marksRecord.updateMany({ where: { examId }, data: { status: MarksWorkflowStatus.APPROVED } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Approved ${res.count} marks record(s)`,
    });
    return res;
  }

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/results/publish')
  async publishResults(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const marks = await this.prisma.marksRecord.findMany({ where: { examId } });
    if (marks.length === 0) throw new ConflictException('No marks records found to publish');

    const studentIds = Array.from(new Set(marks.map((m) => m.studentId)));
    const memos: { studentId: string; memoNumber: string; documentUri: string }[] = [];
    let publishNotificationId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      await tx.marksRecord.updateMany({ where: { examId }, data: { status: MarksWorkflowStatus.PUBLISHED } });
      await tx.examination.update({ where: { id: examId }, data: { status: ExamStatus.RESULTS_PUBLISHED } });

      for (const studentId of studentIds) {
        const sMarks = marks.filter((m) => m.studentId === studentId);
        const totalMarks = sMarks.reduce((a, b) => a + b.marksObtained, 0);
        const maxMarks = sMarks.reduce((a, b) => a + b.maxMarks, 0);
        const overallPass = sMarks.every((m) => m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH');
        const memoNumber = `MEMO-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
        const memo = await tx.marksMemo.upsert({
          where: { examId_studentId: { examId, studentId } },
          update: { totalMarks, maxMarks, overallPass },
          create: {
            examId,
            studentId,
            memoNumber,
            totalMarks,
            maxMarks,
            overallPass,
            documentUri: this.storage.buildPrivateUri('marks-memos', studentId, `${memoNumber}.pdf`),
          },
        });
        if (memo.documentUri) {
          memos.push({ studentId, memoNumber: memo.memoNumber, documentUri: memo.documentUri });
        }
      }

      const publishNotification = await tx.notification.create({
        data: {
          title: 'Official Results & Marks Memos Released',
          message: 'Your semester examination results and official Marks Memo are now available.',
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          createdBy: user.name,
        },
      });
      publishNotificationId = publishNotification.id;
    });

    for (const memo of memos) {
      await this.renderMemoArtifact(examId, memo.studentId, memo.memoNumber, memo.documentUri);
    }
    if (publishNotificationId) {
      await this.dispatcher.dispatch(publishNotificationId);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Published results and generated ${studentIds.length} Marks Memo(s)`,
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
    const { grade } = computeGrade(dto.correctedMarks, existing.maxMarks, await getGradeBands(this.prisma));

    const updated = await this.prisma.$transaction(async (tx) => {
      const m = await tx.marksRecord.update({
        where: { id: existing.id },
        data: {
          originalMarks: existing.originalMarks ?? existing.marksObtained,
          marksObtained: dto.correctedMarks,
          grade,
          correctionReason: dto.reason,
        },
      });
      const allStudentMarks = await tx.marksRecord.findMany({ where: { examId, studentId: dto.studentId } });
      const totalMarks = allStudentMarks.reduce((a, b) => a + b.marksObtained, 0);
      const maxMarks = allStudentMarks.reduce((a, b) => a + b.maxMarks, 0);
      const overallPass = allStudentMarks.every((x) => x.grade !== 'F' && x.grade !== 'AB' && x.grade !== 'WH');

      await tx.marksMemo.updateMany({
        where: { examId, studentId: dto.studentId },
        data: { totalMarks, maxMarks, overallPass, version: { increment: 1 } },
      });

      await tx.notification.create({
        data: {
          title: 'Marks Memo Updated (Revised Result)',
          message: `Your result was revised (${dto.reason}). An updated Marks Memo version is available.`,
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
    const [exam, stu, records] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
      this.prisma.student.findUnique({ where: { id: studentId }, include: { course: true, branch: true } }),
      this.prisma.marksRecord.findMany({
        where: { examId, studentId, status: MarksWorkflowStatus.PUBLISHED },
        include: { subject: true },
      }),
    ]);
    const pdf = buildPdfDocument({
      title: 'Official Marks Memo',
      subtitle: `${exam?.name ?? 'Examination'} (${exam?.type ?? '-'})`,
      metaRows: [
        { label: 'Memo Number', value: memoNumber },
        { label: 'Roll Number', value: stu?.rollNumber ?? '-' },
        { label: 'Student Name', value: stu?.name ?? '-' },
        { label: 'Course / Branch', value: `${stu?.course?.name ?? '-'} / ${stu?.branch?.name ?? '-'}` },
        { label: 'Published On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Subject-wise Result',
          table: {
            headers: ['Code', 'Subject', 'Marks', 'Max', 'Grade', 'Result'],
            rows: records.map((r) => [
              r.subject.code,
              r.subject.name,
              String(r.marksObtained),
              String(r.maxMarks),
              r.grade,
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

  // Faculty External Exam Marks Authorization & Entry
  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
    return auth;
  }

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Delete('examinations/:id/faculty-authorizations/:authId')
  revokeExamAuthorization(@Param('authId') authId: string) {
    return this.prisma.examFacultyAuthorization.delete({ where: { id: authId } });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

    const [exam, subject, students, marks, bands] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId } }),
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

    return { exam, subject, rows, gradeBands: bands };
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
    const sub = await this.prisma.subject.findUnique({ where: { id: dto.subjectId } });
    if (!sub) throw new NotFoundException('Subject not found');
    const bands = await getGradeBands(this.prisma);

    for (const row of dto.rows) {
      const existing = await this.prisma.marksRecord.findUnique({
        where: { examId_studentId_subjectId: { examId, studentId: row.studentId, subjectId: dto.subjectId } },
      });
      if (existing && existing.status !== MarksWorkflowStatus.DRAFT && existing.status !== MarksWorkflowStatus.SENT_BACK) {
        throw new ConflictException('Submitted marks are locked; use correction request workflow');
      }
      const hasFlag = Boolean(row.isAbsent || row.isMalpractice || row.isWithheld);
      if (!hasFlag && (row.marksObtained < 0 || row.marksObtained > sub.maxMarks)) {
        throw new BadRequestException(`Marks must be between 0 and ${sub.maxMarks}`);
      }
      const val = hasFlag ? 0 : Math.round(row.marksObtained);
      const rCase = row.isAbsent ? 'ABSENT' : row.isWithheld ? 'WITHHELD' : 'PRESENT';
      const { grade, passed } = hasFlag
        ? { grade: row.isAbsent ? 'AB' : row.isMalpractice ? 'MP' : 'WH', passed: false }
        : computeGrade(val, sub.maxMarks, bands);

      await this.prisma.marksRecord.upsert({
        where: { examId_studentId_subjectId: { examId, studentId: row.studentId, subjectId: dto.subjectId } },
        update: {
          marksObtained: val,
          maxMarks: sub.maxMarks,
          grade,
          passed,
          resultCase: rCase,
          malpracticeFlag: Boolean(row.isMalpractice),
          withheldFlag: Boolean(row.isWithheld),
          remarks: row.remarks?.trim() || null,
          batchId: dto.batchId || null,
          enteredByFacultyId: user.facultyId || null,
          enteredByName: user.name,
          status: MarksWorkflowStatus.DRAFT,
        },
        create: {
          examId,
          studentId: row.studentId,
          subjectId: dto.subjectId,
          batchId: dto.batchId || null,
          enteredByFacultyId: user.facultyId || null,
          enteredByName: user.name,
          marksObtained: val,
          maxMarks: sub.maxMarks,
          grade,
          passed,
          resultCase: rCase,
          malpracticeFlag: Boolean(row.isMalpractice),
          withheldFlag: Boolean(row.isWithheld),
          remarks: row.remarks?.trim() || null,
          status: MarksWorkflowStatus.DRAFT,
        },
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
    @Body('subjectId') subjectId: string,
    @Req() req: Request
  ) {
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
        targetRoles: [UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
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
  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

    await this.prisma.notification.create({
      data: {
        title: `Revaluation Assigned: ${existing.subject.code}`,
        message: `You have been assigned a ${existing.type} request for ${existing.subject.code} (${existing.examination.name}). Deadline: ${updated.revaluationDeadline}.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [faculty.id],
        createdBy: user.name,
      },
    });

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

    const updated = await this.prisma.revaluationRequest.update({
      where: { id },
      data: {
        revisedMarks: Math.round(dto.revisedMarks),
        revisedGrade: grade,
        reviewRemarks: dto.remarks.trim(),
        reviewedBy: user.name,
        questionBreakdown: dto.questionBreakdown ? (dto.questionBreakdown as object) : undefined,
        marksDiffAlert,
        status: 'Approved', // Moves into Admin final approval/completion ready state
        completedAt: new Date(),
      },
    });

    await this.prisma.notification.create({
      data: {
        title: `Revaluation Submitted: ${existing.subject.code}${marksDiffAlert ? ' (Threshold Alert)' : ''}`,
        message: `${user.name} submitted revaluation for ${existing.subject.code} (${existing.originalMarks} -> ${Math.round(dto.revisedMarks)}).${marksDiffAlert ? ` Difference >= ${threshold} marks!` : ''}`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.COLLEGE_ADMIN],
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
  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('results/verifications/decide')
  async decideAdminVerification(
    @CurrentUser() user: AuthUser,
    @Body() dto: AdminVerificationDecisionDto,
    @Req() req: Request
  ) {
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
}

@Module({ imports: [NotificationsModule], controllers: [ResultsController] })
export class ResultsModule {}
