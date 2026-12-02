import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamStatus, FeeCategory, MarksWorkflowStatus, NotificationType, RevaluationType, UserRole } from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeGrade } from '../common/domain.util';
import { buildPdfDocument } from '../common/pdf.util';
import { getGradeBands, getRevaluationFeePaise, getRevaluationWindowDays } from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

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
}

@Module({ imports: [NotificationsModule], controllers: [ResultsController] })
export class ResultsModule {}
