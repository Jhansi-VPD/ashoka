import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Optional,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MarksWorkflowStatus, NotificationType, Prisma, UserRole, ExamDayStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { MarksProcessingService } from '../results/marks-processing.service';
import { ResultsModule } from '../results/results.module';

function getClientIp(req: Request): string {
  return req.ip || req.headers['x-forwarded-for']?.toString() || '127.0.0.1';
}

class CreateEvaluationBatchDto {
  @IsString() examId!: string;
  @IsString() subjectId!: string;
  @IsString() facultyId!: string;
  @IsIn(['EVALUATOR', 'MODERATOR', 'CHIEF_EXAMINER']) role!: string;
  @IsInt() @Min(1) @Max(200) scriptCount!: number;
  @IsString() deadline!: string;
  @IsOptional() @IsBoolean() conflictFlagged?: boolean;
  @IsOptional() @IsString() conflictReason?: string;
}

class QuestionMarkDto {
  @IsString() qNo!: string;
  @IsNumber() @Min(1) max!: number;
  @IsNumber() @Min(0) marks!: number;
}

class ReassignEvaluationBatchDto {
  @IsString() facultyId!: string;
  @IsOptional() @IsString() reason?: string;
}

class SaveScriptMarksDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuestionMarkDto)
  questionMarks!: QuestionMarkDto[];

  @IsOptional() @IsString() remarks?: string;
}

@ApiTags('Examination Evaluation')
@ApiBearerAuth()
@Controller('evaluation')
export class EvaluationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly marksProcessing: MarksProcessingService,
    @Optional() private readonly dispatcher?: NotificationDispatchService
  ) {}

  private async dispatchQuietly(notificationId: string | undefined | null): Promise<void> {
    if (!notificationId || !this.dispatcher) return;
    try {
      await this.dispatcher.dispatch(notificationId);
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('batches')
  async listBatches(@CurrentUser() user: AuthUser) {
    const where = user.role === UserRole.FACULTY ? { facultyId: user.facultyId ?? '__none__' } : {};
    const batches = await this.prisma.evaluationBatch.findMany({
      where,
      include: {
        exam: { select: { id: true, name: true, status: true } },
        subject: { select: { id: true, code: true, name: true, maxMarks: true, branchId: true } },
        faculty: { select: { id: true, name: true, facultyCode: true, departmentId: true } },
        scripts: { select: { id: true, status: true, totalMarks: true } },
      },
      orderBy: { deadline: 'asc' },
    });

    const today = new Date().toISOString().slice(0, 10);
    return batches.map((b) => {
      const evaluatedCount = b.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
      const isOverdue = b.status !== 'COMPLETED' && b.deadline < today;
      return {
        ...b,
        status: isOverdue ? 'OVERDUE' : b.status,
        evaluatedCount,
        totalScripts: b.scripts.length || b.scriptCount,
      };
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('batches')
  async assignBatch(@CurrentUser() user: AuthUser, @Body() dto: CreateEvaluationBatchDto, @Req() req: Request) {
    const [exam, subject, faculty] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: dto.examId } }),
      this.prisma.subject.findUnique({ where: { id: dto.subjectId }, include: { branch: true } }),
      this.prisma.faculty.findUnique({ where: { id: dto.facultyId } }),
    ]);
    if (!exam || !subject || !faculty) throw new NotFoundException('Exam, subject, or faculty not found');

    const conflictByDept = dto.conflictFlagged ?? false;
    const [absentAtt, absentMarks] = await Promise.all([
      this.prisma.examCandidateAttendance.findMany({
        where: {
          examId: dto.examId,
          status: ExamDayStatus.ABSENT,
          slot: { subjectId: dto.subjectId },
        },
        select: { studentId: true },
      }),
      this.prisma.marksRecord.findMany({
        where: { examId: dto.examId, subjectId: dto.subjectId, resultCase: 'ABSENT' },
        select: { studentId: true },
      }),
    ]);
    const excludedAbsentIds = Array.from(
      new Set([...absentAtt.map((a) => a.studentId), ...absentMarks.map((m) => m.studentId)])
    );

    const students = await this.prisma.student.findMany({
      where: {
        status: 'ACTIVE',
        ...(excludedAbsentIds.length > 0 ? { id: { notIn: excludedAbsentIds } } : {}),
        subjectEnrolments: { some: { subjectId: dto.subjectId, active: true } },
      },
      take: dto.scriptCount,
      orderBy: { rollNumber: 'asc' },
    });

    const stamp = Date.now().toString().slice(-4);
    let assignNotificationId: string | null = null;
    const batch = await this.prisma.$transaction(async (tx) => {
      const createdBatch = await tx.evaluationBatch.create({
        data: {
          examId: dto.examId,
          subjectId: dto.subjectId,
          facultyId: dto.facultyId,
          role: dto.role,
          scriptCount: dto.scriptCount,
          deadline: dto.deadline,
          status: 'ASSIGNED',
          conflictFlagged: conflictByDept,
          conflictReason: dto.conflictReason ?? (conflictByDept ? 'Same-department or instructor conflict flagged by Examination Cell' : null),
          assignedBy: user.name,
        },
      });

      for (let i = 0; i < dto.scriptCount; i++) {
        await tx.scriptEvaluation.create({
          data: {
            batchId: createdBatch.id,
            barcode: `BAR-${subject.code}-${stamp}-${String(i + 1).padStart(3, '0')}`,
            studentId: students[i]?.id ?? null,
            maxMarks: subject.maxMarks,
            questionMarks: [
              { qNo: 'Q1', max: Math.round(subject.maxMarks * 0.2), marks: 0 },
              { qNo: 'Q2', max: Math.round(subject.maxMarks * 0.3), marks: 0 },
              { qNo: 'Q3', max: subject.maxMarks - Math.round(subject.maxMarks * 0.2) - Math.round(subject.maxMarks * 0.3), marks: 0 },
            ],
            status: 'PENDING',
          },
        });
      }

      const notif = await tx.notification.create({
        data: {
          title: `Evaluation Batch Assigned: ${subject.code} (${dto.scriptCount} Scripts)`,
          message: `You are assigned as ${dto.role} for ${subject.code} — ${subject.name} (${exam.name}). Deadline: ${dto.deadline}.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [faculty.id],
          createdBy: user.name,
        },
      });
      assignNotificationId = notif.id;

      return createdBatch;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ASSIGN_EVALUATION_BATCH',
      module: 'Evaluation',
      entityId: batch.id,
      details: `Assigned ${dto.scriptCount} scripts of ${subject.code} to ${faculty.name} (${dto.role})`,
      newValue: JSON.stringify({ facultyId: faculty.id, scriptCount: dto.scriptCount, deadline: dto.deadline }),
      ipAddress: getClientIp(req),
    });

    await this.dispatchQuietly(assignNotificationId);
    return batch;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('batches/:id')
  async getBatchDetail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (user.role === UserRole.FACULTY && !user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const batch = await this.prisma.evaluationBatch.findUnique({
      where: { id },
      include: {
        exam: { select: { id: true, name: true } },
        subject: { select: { id: true, code: true, name: true, maxMarks: true } },
        scripts: { orderBy: { barcode: 'asc' } },
      },
    });
    if (!batch) throw new NotFoundException('Evaluation batch not found');
    if (user.role === UserRole.FACULTY && batch.facultyId !== user.facultyId) throw new ForbiddenException('Not assigned to this evaluation batch');

    // Blinded: strip studentId completely before returning to faculty evaluator
    return {
      ...batch,
      scripts: batch.scripts.map(({ studentId: _hidden, ...rest }) => rest),
    };
  }

  @Roles(UserRole.FACULTY)
  @Put('batches/:id/scripts/:scriptId')
  async saveScriptEvaluation(
    @CurrentUser() user: AuthUser,
    @Param('id') batchId: string,
    @Param('scriptId') scriptId: string,
    @Body() dto: SaveScriptMarksDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const batch = await this.prisma.evaluationBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException('Evaluation batch not found');
    if (batch.facultyId !== user.facultyId) throw new ForbiddenException('Not your evaluation batch');
    if (batch.conflictFlagged) {
      throw new ForbiddenException(batch.conflictReason || 'Blocked: conflict-flagged or own-department script batch');
    }
    if (batch.status === 'COMPLETED') {
      throw new BadRequestException('Batch already submitted and locked');
    }

    const script = await this.prisma.scriptEvaluation.findUnique({ where: { id: scriptId } });
    if (!script || script.batchId !== batchId) throw new NotFoundException('Script not found in batch');

    let total = 0;
    for (const q of dto.questionMarks) {
      if (q.marks < 0 || q.marks > q.max) {
        throw new BadRequestException(`Question ${q.qNo} marks (${q.marks}) must be between 0 and ${q.max}`);
      }
      total += q.marks;
    }
    if (total > script.maxMarks) {
      throw new BadRequestException(`Total marks (${total}) exceed max marks (${script.maxMarks})`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.scriptEvaluation.update({
        where: { id: scriptId },
        data: {
          questionMarks: dto.questionMarks as unknown as object,
          totalMarks: Math.round(total * 10) / 10,
          status: 'SAVED',
          remarks: dto.remarks?.trim() || null,
          evaluatedAt: new Date(),
        },
      });
      if (batch.status === 'ASSIGNED') {
        await tx.evaluationBatch.update({ where: { id: batchId }, data: { status: 'IN_PROGRESS' } });
      }
      return row;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SAVE_SCRIPT_EVALUATION',
      module: 'Evaluation',
      entityId: scriptId,
      details: `Evaluated blinded script ${script.barcode}: ${total}/${script.maxMarks}`,
      oldValue: String(script.totalMarks ?? 'PENDING'),
      newValue: String(total),
      ipAddress: getClientIp(req),
    });

    const { studentId: _hidden, ...blinded } = updated;
    return blinded;
  }

  @Roles(UserRole.FACULTY)
  @Post('batches/:id/submit')
  async submitEvaluationBatch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const batch = await this.prisma.evaluationBatch.findUnique({
      where: { id },
      include: { subject: true, exam: true, scripts: true },
    });
    if (!batch) throw new NotFoundException('Evaluation batch not found');
    if (batch.facultyId !== user.facultyId) throw new ForbiddenException('Not your evaluation batch');
    if (batch.conflictFlagged) {
      throw new ForbiddenException(batch.conflictReason || 'Conflict-flagged batch cannot be submitted');
    }
    if (batch.status === 'COMPLETED') {
      throw new BadRequestException('Batch already submitted');
    }

    const unevaluated = batch.scripts.filter((s) => s.totalMarks === null || s.status === 'PENDING');
    if (unevaluated.length > 0) {
      throw new BadRequestException(`Complete all scripts before submitting (${unevaluated.length} pending)`);
    }

    const examSub = await this.prisma.examinationSubject.findUnique({
      where: { examId_subjectId: { examId: batch.examId, subjectId: batch.subjectId } },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.scriptEvaluation.updateMany({
        where: { batchId: id },
        data: { status: 'SUBMITTED' },
      });
      await tx.evaluationBatch.update({
        where: { id },
        data: { status: 'COMPLETED', submittedAt: new Date() },
      });

      // Feed Marks & Results queue for linked student scripts (shared IA-blended pipeline)
      for (const sc of batch.scripts) {
        if (!sc.studentId || sc.totalMarks === null) continue;
        const targetExtMax = examSub?.externalMaxMarks ?? sc.maxMarks;
        const scaledExternal =
          sc.maxMarks > 0 && targetExtMax !== sc.maxMarks
            ? Math.round((sc.totalMarks / sc.maxMarks) * targetExtMax * 100) / 100
            : sc.totalMarks;
        await this.marksProcessing.process(
          {
            user,
            examId: batch.examId,
            studentId: sc.studentId,
            subjectId: batch.subjectId,
            externalMarks: scaledExternal,
            targetStatus: MarksWorkflowStatus.SUBMITTED,
            remarks: `Evaluated via script ${sc.barcode}`,
          },
          tx as unknown as Parameters<typeof MarksProcessingService.prototype.process>[1],
        );
      }
    });

    const submittedNotif = await this.prisma.notification.create({
      data: {
        title: `Evaluation Batch Submitted: ${batch.subject.code}`,
        message: `${user.name} submitted ${batch.scripts.length} evaluated scripts for ${batch.exam.name}. Marks fed to Marks & Results queue.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        createdBy: user.name,
      },
    });
    await this.dispatchQuietly(submittedNotif.id);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_EVALUATION_BATCH',
      module: 'Evaluation',
      entityId: id,
      details: `Submitted evaluation batch (${batch.scripts.length} scripts) for ${batch.subject.code}`,
      oldValue: batch.status,
      newValue: 'COMPLETED',
      ipAddress: getClientIp(req),
    });

    return { ok: true, submittedCount: batch.scripts.length };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('batches/:id/reassign')
  async reassignBatch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReassignEvaluationBatchDto, @Req() req: Request) {
    const batch = await this.prisma.evaluationBatch.findUnique({
      where: { id },
      include: {
        subject: { select: { code: true, name: true } },
        exam: { select: { name: true } },
        scripts: { select: { status: true, totalMarks: true } },
      },
    });
    if (!batch) throw new NotFoundException('Evaluation batch not found');
    if (batch.status === 'COMPLETED') {
      throw new ConflictException('A submitted (COMPLETED) evaluation batch cannot be reassigned');
    }
    const evaluatedCount = batch.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
    if (evaluatedCount > 0) {
      throw new ConflictException(
        `Batch cannot be reassigned after ${evaluatedCount} script(s) have been evaluated; evaluated work belongs to the current examiner`,
      );
    }
    const faculty = await this.prisma.faculty.findUnique({ where: { id: dto.facultyId }, select: { id: true, name: true } });
    if (!faculty) throw new NotFoundException('Faculty not found');
    if (faculty.id === batch.facultyId) {
      throw new ConflictException('Faculty is already assigned to this evaluation batch');
    }

    const updated = await this.prisma.evaluationBatch.update({
      where: { id },
      data: { facultyId: dto.facultyId },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REASSIGN_EVALUATION_BATCH',
      module: 'Evaluation',
      entityId: id,
      details: `Evaluation batch for ${batch.subject.code} reassigned to ${faculty.name}${dto.reason ? `: ${dto.reason}` : ''}`,
      oldValue: batch.facultyId,
      newValue: dto.facultyId,
      ipAddress: getClientIp(req),
    });

    if (this.dispatcher) {
      try {
        await this.dispatcher.createAndDispatch({
          title: `Evaluation Batch Assigned: ${batch.subject.code} (${batch.scriptCount} Scripts)`,
          message: `You are assigned as ${batch.role} for ${batch.subject.code} — ${batch.subject.name} (${batch.exam.name}). Deadline: ${batch.deadline}.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [dto.facultyId],
          targetExamId: batch.examId,
          createdBy: user.name,
        });
      } catch {
        // Notification delivery never fails the primary operation.
      }
    }
    return updated;
  }
}

@Module({
  imports: [ResultsModule, NotificationsModule],
  controllers: [EvaluationController],
})
export class EvaluationModule {}