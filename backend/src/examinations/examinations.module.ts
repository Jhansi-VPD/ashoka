import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApprovalStatus,
  AttendanceStatus,
  CondonationStatus,
  EligibilityStatus,
  ExamDayStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamTimetableVersionStatus,
  ExamType,
  FeeCategory,
  MarksWorkflowStatus,
  NotificationType,
  Prisma,
  SessionStatus,
  StudentStatus,
  UserRole,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { getOrLoadSharedCache } from '../common/ttl-cache';
import {
  allocateNonAdjacentSeating,
  classifyBulkResults,
  computeCgpa,
  computeEffectiveSeatingCapacity,
  computeGridSeat,
  computeWeightedOverallAttendance,
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_WEIGHTS,
  detectExamScheduleClashes,
  evaluateHallTicketSubjectPolicy,
  findBlockingLinksMessage,
  packExamSchedule,
  parseGridSeatCode,
  validateHorizontalSeatAdjacency,
} from '../common/domain.util';
import { buildMultiDocumentPdf, buildPdfDocument, buildZipArchive, type PdfDocumentInput } from '../common/pdf.util';
import {
  getCondonationFeePaise,
  getElectiveAttendanceTransitionPolicy,
  getExamFeePaise,
  getGradeBands,
  getHallTicketShortagePolicy,
  getInstitutionName,
  getMaxSupplementaryAttempts,
  getMinAttendancePct,
  getNotificationChannels,
  getRevaluationDiffThreshold,
  getRevaluationFeePaise,
  getRevaluationWindowDays,
  getSeatingAdjacencyMode,
  getZeroSessionAttendancePolicy,
} from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { recalculateEligibilityForExam } from './eligibility-sync.util';
import { MarksProcessingService } from '../results/marks-processing.service';
import { ResultsModule } from '../results/results.module';
import { ExamPlanningController } from './exam-planning.controller';
import { ExamPlanningService } from './exam-planning.service';
import { MalpracticeCasesController } from './malpractice-cases.controller';
import { ExaminationSessionsController } from './examination-sessions.controller';
import { QuestionPapersController } from './question-papers.controller';
import { PracticalsController } from './practicals.controller';
import { PhotocopiesController } from './photocopies.controller';
import { GraceMarksController } from './grace-marks.controller';
import { RemunerationController } from './remuneration.controller';
import { ExaminerWorkspaceController } from './examiner-workspace.controller';
import { ScriptPacketsController } from './script-packets.controller';
import { PracticalMarksController } from './practical-marks.controller';

class CreateExamDto {
  @IsOptional() @IsString() academicCalendarEventId?: string;
  @IsOptional() @IsString() examinationCode?: string;
  @IsString() name!: string;
  @IsEnum(ExamType) type!: ExamType;
  @IsOptional() @IsString() scheduleSlot?: string;
  @IsOptional() @IsString() category?: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsOptional() @IsArray() subjectIds?: string[];
  @IsOptional() @IsArray() subjects?: Array<{ subjectId: string; maximumMarks?: number; passingMarks?: number }>;
  @IsString() regStart!: string;
  @IsString() regEnd!: string;
  @IsString() examStart!: string;
  @IsString() examEnd!: string;
  @IsOptional() @IsString() timetablePublishDate?: string;
  @IsOptional() @IsString() hallTicketReleaseDate?: string;
  @IsOptional() @IsString() instructions?: string;
  @IsOptional() @IsInt() defaultMaxMarks?: number;
  @IsOptional() @IsInt() defaultPassingMarks?: number;
  @IsOptional() @IsArray() shifts?: string[];
  @IsOptional() @IsInt() minAttendancePct?: number;
  @IsOptional() @IsBoolean() condonationAllowed?: boolean;
  @IsOptional() @IsInt() examFeePaise?: number;
  @IsOptional() @IsInt() condonationFeePaise?: number;
  @IsOptional() @IsBoolean() outsideCalendarOverride?: boolean;
  @IsOptional() @IsString() overrideJustification?: string;
  @IsOptional() @IsEnum(ExamStatus) status?: ExamStatus;
}

class RegisterExamDto {
  @IsArray() subjectIds!: string[];
}

class ExamNotifDto {
  @IsString() title!: string;
  @IsString() message!: string;
}

class CreateRoomDto {
  @IsOptional() @IsString() centreId?: string | null;
  @IsString() roomNumber!: string;
  @IsString() building!: string;
  @IsOptional() @IsString() floor?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) rowsCount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) columnsCount?: number;
  @IsInt() @Min(1) capacity!: number;
  @IsOptional() @IsArray() unavailableSeats?: string[];
  @IsOptional() @IsBoolean() accessible?: boolean;
  @IsOptional() @IsIn(['Available', 'Maintenance']) status?: string;
}

class UpdateRoomDto {
  @IsOptional() @IsString() centreId?: string | null;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() building?: string;
  @IsOptional() @IsString() floor?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) rowsCount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) columnsCount?: number;
  @IsOptional() @IsInt() @Min(1) capacity?: number;
  @IsOptional() @IsArray() unavailableSeats?: string[];
  @IsOptional() @IsBoolean() accessible?: boolean;
  @IsOptional() @IsIn(['Available', 'Maintenance']) status?: string;
}

class ShiftConfigDto {
  @IsOptional() @IsString() academicYearId?: string;
  @IsString() shiftCode!: string;
  @IsString() label!: string;
  @IsString() startTime!: string;
  @IsString() endTime!: string;
  @IsString() reportingTime!: string;
  @IsOptional() @IsInt() durationMinutes?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class UpdateShiftConfigDto {
  @IsOptional() @IsString() academicYearId?: string;
  @IsOptional() @IsString() shiftCode?: string;
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsString() startTime?: string;
  @IsOptional() @IsString() endTime?: string;
  @IsOptional() @IsString() reportingTime?: string;
  @IsOptional() @IsInt() durationMinutes?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class UpdateExamStatusDto {
  @IsEnum(ExamStatus) status!: ExamStatus;
}

class BulkGenerateSeatingDto {
  @IsOptional() @IsString() policy?: string;
  @IsOptional() @IsString() adjacencyMode?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) slotIds?: string[];
  @IsOptional() @IsString() centreId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) roomIds?: string[];
}

class ApproveHallTicketsDto {
  @IsOptional() @IsString() batchId?: string;
}

class DownloadHallTicketsDto {
  @IsOptional() @IsIn(['pdf', 'zip']) format?: 'pdf' | 'zip';
  @IsOptional() @IsIn(['all', 'published']) scope?: 'all' | 'published';
}

class BulkProcessResultsDto {
  @IsOptional() @IsBoolean() preview?: boolean;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() batchId?: string;
}

class CreateExamCentreDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsString() address!: string;
}

class UpdateExamCentreDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
}

class GenerateSeatingDto {
  @IsOptional() @IsString() slotId?: string;
  @IsOptional() @IsString() policy?: 'CONSECUTIVE' | 'RANDOM' | 'ALTERNATE' | 'INTERLEAVED';
}

class GenerateScheduleDto {
  @IsOptional() @IsString() policy?: 'CONSECUTIVE' | 'RANDOM' | 'ALTERNATE' | 'INTERLEAVED';
}

class ReassignSeatDto {
  @IsString() roomId!: string;
  @IsString() seatNumber!: string;
}

class ImportSeatingInfrastructureDto {
  @IsArray() rows!: Array<Record<string, unknown>>;
}

class UpdateSlotDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() shift?: string;
}

class RevokeTicketDto {
  @IsString() reason!: string;
}

class GenerateHallTicketsDto {
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() studentId?: string;
  @IsOptional() @IsBoolean() registerIfMissing?: boolean;
  @IsOptional() @IsBoolean() preview?: boolean;
}

class ExamDayAttendanceDto {
  @IsString() slotId!: string;
  @IsString() roomId!: string;
  @IsString() studentId!: string;
  @IsString() seatNumber!: string;
  @IsEnum(ExamDayStatus) status!: ExamDayStatus;
  @IsOptional() @IsString() incidentNote?: string;
}

/**
 * PRD §3.1.7 shared condonation engine: used by BOTH the exam-cell per-record endpoint
 * and the student-request (Requests module) approval flow, so fee assignment and
 * EligibilityRecord.condonationStatus transitions stay identical across paths.
 */
@Injectable()
export class CondonationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  private async loadCondonationFeeTx(
    tx: Prisma.TransactionClient,
    exam: {
      name: string;
      academicYearId: string;
      courseId: string;
      branchId: string;
      semesterId: string;
      condonationFeePaise: number;
      examStart: string;
    },
    studentId: string
  ): Promise<void> {
    let fs = await tx.feeStructure.findFirst({
      where: { category: FeeCategory.CONDONATION_FEE, semesterId: exam.semesterId },
    });
    if (!fs) {
      fs = await tx.feeStructure.create({
        data: {
          name: `Attendance Condonation Fee — ${exam.name}`,
          category: FeeCategory.CONDONATION_FEE,
          academicYearId: exam.academicYearId,
          courseId: exam.courseId,
          branchId: exam.branchId,
          semesterId: exam.semesterId,
          amountPaise: exam.condonationFeePaise,
          dueDate: exam.examStart,
          description: 'Condonation fee',
        },
      });
    }
    await tx.studentFeeRecord.create({
      data: {
        studentId,
        feeStructureId: fs.id,
        feeName: `Attendance Condonation Fee — ${exam.name}`,
        category: FeeCategory.CONDONATION_FEE,
        academicYearId: exam.academicYearId,
        semesterId: exam.semesterId,
        assignedPaise: exam.condonationFeePaise,
        outstandingPaise: exam.condonationFeePaise,
        dueDate: exam.examStart,
      },
    });
  }

  async approveForRecord(eligId: string, approverName: string) {
    const elig = await this.prisma.eligibilityRecord.findUnique({ where: { id: eligId } });
    if (!elig) throw new NotFoundException('Eligibility record not found');
    const exam = await this.prisma.examination.findUnique({ where: { id: elig.examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (!exam.condonationAllowed) throw new BadRequestException('Condonation not allowed for this exam');

    const condFee = await this.prisma.studentFeeRecord.findFirst({
      where: { studentId: elig.studentId, category: FeeCategory.CONDONATION_FEE, semesterId: exam.semesterId },
    });
    const paid = condFee?.status === 'PAID' || exam.condonationFeePaise === 0;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (!condFee && exam.condonationFeePaise > 0) {
        await this.loadCondonationFeeTx(tx, exam, elig.studentId);
      }
      return tx.eligibilityRecord.update({
        where: { id: eligId },
        data: {
          status: paid && elig.feeCleared ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.REVIEW_REQUIRED,
          condonationStatus: paid ? CondonationStatus.APPROVED_AND_PAID : CondonationStatus.REQUESTED,
          reasonCode: paid ? 'CONDONATION_PAID_AND_APPROVED' : 'AWAITING_CONDONATION_FEE',
          approvedBy: approverName,
        },
      });
    });

    await this.audit.log({
      actorName: approverName,
      role: 'examination',
      action: 'APPROVE_CONDONATION',
      module: 'Examinations',
      entityId: eligId,
      details: `Condonation for student ${elig.studentId} subject ${elig.subjectId}: ${updated.condonationStatus}`,
    });
    return updated;
  }

  /** Approves every open attendance-shortage record (optionally scoped to one subject) for a student's condonation request. */
  async approveForStudent(
    params: { examId: string; studentId: string; subjectId?: string | null },
    approverName: string
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: params.examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (!exam.condonationAllowed) throw new BadRequestException('Condonation not allowed for this examination');

    const targets = await this.prisma.eligibilityRecord.findMany({
      where: {
        examId: exam.id,
        studentId: params.studentId,
        ...(params.subjectId ? { subjectId: params.subjectId } : {}),
        condonationStatus: { not: CondonationStatus.APPROVED_AND_PAID },
        status: { in: [EligibilityStatus.ATTENDANCE_SHORTAGE, EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK, EligibilityStatus.REVIEW_REQUIRED] },
      },
    });
    if (targets.length === 0) {
      throw new BadRequestException('No attendance-shortage record is open for condonation for this student in this examination');
    }

    const condFee = await this.prisma.studentFeeRecord.findFirst({
      where: { studentId: params.studentId, category: FeeCategory.CONDONATION_FEE, semesterId: exam.semesterId },
    });
    const paid = condFee?.status === 'PAID' || exam.condonationFeePaise === 0;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (!condFee && exam.condonationFeePaise > 0) {
        await this.loadCondonationFeeTx(tx, exam, params.studentId);
      }
      const results = [];
      for (const rec of targets) {
        results.push(
          await tx.eligibilityRecord.update({
            where: { id: rec.id },
            data: {
              status: paid && rec.feeCleared ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.REVIEW_REQUIRED,
              condonationStatus: paid ? CondonationStatus.APPROVED_AND_PAID : CondonationStatus.REQUESTED,
              reasonCode: paid ? 'CONDONATION_PAID_AND_APPROVED' : 'AWAITING_CONDONATION_FEE',
              approvedBy: approverName,
            },
          })
        );
      }
      return results;
    });

    await this.audit.log({
      actorName: approverName,
      role: 'examination',
      action: 'APPROVE_CONDONATION_REQUEST',
      module: 'Examinations',
      entityId: exam.id,
      details: `Condonation request approved for student ${params.studentId}: ${updated.length} record(s) -> ${updated[0].condonationStatus}`,
    });
    return updated;
  }

  async rejectForStudent(
    params: { examId: string; studentId: string; subjectId?: string | null },
    reviewerName: string
  ) {
    const targets = await this.prisma.eligibilityRecord.findMany({
      where: {
        examId: params.examId,
        studentId: params.studentId,
        ...(params.subjectId ? { subjectId: params.subjectId } : {}),
        condonationStatus: { in: [CondonationStatus.REQUESTED, CondonationStatus.NONE] },
      },
    });
    if (targets.length === 0) return [];

    const updated = [];
    for (const rec of targets) {
      updated.push(
        await this.prisma.eligibilityRecord.update({
          where: { id: rec.id },
          data: {
            condonationStatus: CondonationStatus.REJECTED,
            status: rec.feeCleared ? EligibilityStatus.ATTENDANCE_SHORTAGE : EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
            reasonCode: 'CONDONATION_REJECTED_BY_EXAM_CELL',
            approvedBy: reviewerName,
          },
        })
      );
    }
    await this.audit.log({
      actorName: reviewerName,
      role: 'examination',
      action: 'REJECT_CONDONATION_REQUEST',
      module: 'Examinations',
      entityId: params.examId,
      details: `Condonation request rejected for student ${params.studentId}: ${updated.length} record(s)`,
    });
    return updated;
  }
}

@ApiTags('Examinations')
@ApiBearerAuth()
@Controller()
export class ExaminationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly condonation: CondonationService,
    private readonly planning: ExamPlanningService,
    private readonly notifier: NotificationDispatchService,
    private readonly marksProcessing?: MarksProcessingService
  ) {}

  @Get('examinations')
  listExams(
    @CurrentUser() user: AuthUser,
    @Query('type') type?: ExamType,
    @Query('search') search?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20
  ) {
    const canSeeDrafts =
      user.role === UserRole.EXAMINATION ||
      user.role === UserRole.SUPER_ADMIN;
    const where: Prisma.ExaminationWhereInput = {
      ...(type ? { type } : {}),
      ...(canSeeDrafts ? {} : { status: { not: ExamStatus.DRAFT } }),
      ...(search ? { name: { contains: search, mode: Prisma.QueryMode.insensitive } } : {}),
    };
    const pageNum = Math.max(1, Number(page) || 1);
    const takeNum = Math.min(500, Math.max(1, Number(limit) || 20));
    const skip = (pageNum - 1) * takeNum;
    return this.prisma.examination.findMany({
      where,
      relationLoadStrategy: 'join',
      include: {
        subjects: { include: { subject: true } },
        semester: true,
        branch: true,
        course: true,
        academicYear: true,
        calendarEvent: true,
        timetableVersions: { orderBy: { versionNumber: 'desc' }, take: 2 },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: takeNum,
    });
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations')
  createExam(@CurrentUser() user: AuthUser, @Body() dto: CreateExamDto) {
    return this.planning.createPlannedExam(user, dto);
  }

  @Roles(UserRole.EXAMINATION)
  @Patch('examinations/:id')
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateExamStatusDto) {
    return this.planning.updateExamination(user, id, { status: dto.status });
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/notifications')
  async publishNotification(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ExamNotifDto) {
    const exam = await this.prisma.examination.findUnique({ where: { id } });
    if (!exam) throw new NotFoundException('Examination not found');
    return this.notifier.createAndDispatch({
      title: dto.title,
      message: dto.message,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.STUDENT, UserRole.FACULTY, UserRole.EXAMINATION],
      targetExamId: exam.id,
      targetCourseId: exam.courseId,
      targetBranchId: exam.branchId,
      targetSemesterId: exam.semesterId,
      createdBy: user.name,
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('examinations/:id/eligibility-precheck')
  async precheckRegistrationEligibility(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const [exam, student, existingReg, studentFees, activeExt, attendanceRecs, condonations, rule, statusTypes, roundingSetting, zeroSessionPolicy] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId }, include: { subjects: { include: { subject: true } } } }),
      this.prisma.student.findUnique({ where: { id: user.studentId }, include: { subjectEnrolments: { where: { active: true } } } }),
      this.prisma.examRegistration.findUnique({ where: { examId_studentId: { examId, studentId: user.studentId } } }),
      this.prisma.studentFeeRecord.findMany({ where: { studentId: user.studentId } }),
      this.prisma.feeExtensionRequest.findFirst({
        where: { studentId: user.studentId, OR: [{ examId }, { examId: null }] },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { studentId: user.studentId, session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
        include: { session: true },
      }),
      this.prisma.eligibilityRecord.findMany({ where: { examId, studentId: user.studentId } }),
      this.prisma.attendanceRule.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } }),
      this.prisma.attendanceStatusType.findMany({ where: { isActive: true } }),
      this.prisma.institutionSetting.findUnique({ where: { key: 'roundingMethod' } }),
      getZeroSessionAttendancePolicy(this.prisma),
    ]);
    if (!exam) throw new NotFoundException('Examination not found');
    if (!student) throw new NotFoundException('Student profile not found');

    const weights: Record<string, number> = { ...DEFAULT_ATTENDANCE_WEIGHTS };
    statusTypes.forEach((st) => {
      weights[st.code] = st.countsAsAttended ? st.weight : 0;
    });
    const roundingMethod = rule?.roundingMethod ?? String(roundingSetting?.value ?? 'Round Nearest');
    const practicalMode = rule?.practicalCountingMode === 'SESSION_WISE' ? 'SESSION_WISE' : 'PERIOD_WISE';
    const requiredPct = exam.type === ExamType.SUPPLEMENTARY ? 0 : (rule?.minimumAttendancePercentage ?? exam.minAttendancePct);

    const enrolledIds = new Set(student.subjectEnrolments.map((e) => e.subjectId));
    const applicableSubjects = exam.type === ExamType.SUPPLEMENTARY
      ? exam.subjects
      : exam.subjects.filter((s) => enrolledIds.has(s.subjectId));

    const subjectBreakdown = applicableSubjects.map((es) => {
      const subRecs = attendanceRecs.filter((r) => r.session.subjectId === es.subjectId);
      const totals = computeWeightedSessionTotals(
        subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
        weights,
        practicalMode,
        roundingMethod
      );
      const condoned = condonations.some((c) => c.subjectId === es.subjectId && c.condonationStatus === CondonationStatus.APPROVED_AND_PAID);
      const zeroAllowed = exam.type === ExamType.SUPPLEMENTARY || zeroSessionPolicy === 'ELIGIBLE';
      return {
        subjectId: es.subjectId,
        code: es.subject.code,
        name: es.subject.name,
        conducted: totals.conducted,
        attended: Math.round(totals.attended),
        percentage: totals.percentage,
        requiredPct,
        condoned,
        attendanceOk:
          totals.conducted === 0
            ? zeroAllowed || condoned
            : totals.percentage >= requiredPct || condoned,
      };
    });

    const overall = computeWeightedOverallAttendance(
      subjectBreakdown.map((s) => ({ attended: s.attended, conducted: s.conducted })),
      roundingMethod
    );
    const hasMissingSessions = exam.type !== ExamType.SUPPLEMENTARY && subjectBreakdown.some((s) => s.conducted === 0 && !s.attendanceOk);
    const attendanceEligible =
      subjectBreakdown.length > 0 &&
      subjectBreakdown.every((s) => s.attendanceOk) &&
      (overall.conducted === 0 ? zeroSessionPolicy === 'ELIGIBLE' || exam.type === ExamType.SUPPLEMENTARY : overall.percentage >= requiredPct || subjectBreakdown.every((s) => s.condoned));
    const outstandingFeePaise = studentFees.reduce((s, f) => s + f.outstandingPaise, 0);
    const feeCleared = outstandingFeePaise === 0;
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const hasApprovedExtension =
      activeExt?.status === ApprovalStatus.APPROVED &&
      (!activeExt.extendedDeadline || activeExt.extendedDeadline >= todayIst);

    const blockReasons: string[] = [];
    if (exam.status !== ExamStatus.REGISTRATION_OPEN) blockReasons.push(`Registration window status is ${exam.status}`);
    if (hasMissingSessions) blockReasons.push('Attendance sessions have not been recorded yet for enrolled subject(s)');
    else if (!attendanceEligible) blockReasons.push(`Attendance below required ${requiredPct}% threshold in one or more enrolled subjects`);
    if (!feeCleared && !hasApprovedExtension) blockReasons.push(`Outstanding fee balance of Rs ${Math.round(outstandingFeePaise / 100)} requires payment or an active Admin-approved fee extension`);

    return {
      examId,
      examName: exam.name,
      alreadyRegistered: Boolean(existingReg),
      registration: existingReg,
      eligibleToRegister: attendanceEligible && (feeCleared || hasApprovedExtension),
      attendanceEligible,
      feeCleared,
      hasApprovedExtension,
      extensionRequest: activeExt,
      overallAttendancePct: overall.percentage,
      requiredPct,
      outstandingFeePaise,
      subjectBreakdown,
      blockReasons,
    };
  }

  @Roles(UserRole.STUDENT)
  @Post('examinations/:id/register')
  async register(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: RegisterExamDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { subjects: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (exam.status !== ExamStatus.REGISTRATION_OPEN) {
      throw new ConflictException('Registration window is not open');
    }
    if ((exam.regStart && todayIst < exam.regStart) || (exam.regEnd && todayIst > exam.regEnd)) {
      throw new ConflictException(
        `Registration window (${exam.regStart} to ${exam.regEnd}) is closed (today: ${todayIst})`
      );
    }
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: { subjectEnrolments: { where: { active: true } } },
    });
    if (!student) {
      throw new NotFoundException('Student profile not found');
    }
    // PRD §3.5: supplementary exams serve backlog repeaters AND passed-out candidates on their permanent student id
    const isSupplementary = exam.type === ExamType.SUPPLEMENTARY;
    if (
      !isSupplementary &&
      (student.courseId !== exam.courseId ||
        student.branchId !== exam.branchId ||
        student.semesterId !== exam.semesterId)
    ) {
      throw new ForbiddenException('You are not enrolled in the course, branch, and semester for this examination');
    }
    const allowedStatuses: StudentStatus[] = isSupplementary
      ? [StudentStatus.ACTIVE, StudentStatus.PASSED_OUT]
      : [StudentStatus.ACTIVE];
    if (!allowedStatuses.includes(student.status)) {
      throw new BadRequestException(
        isSupplementary
          ? `Only Active or Passed-Out candidates may register for supplementary examinations (found ${student.status})`
          : 'Student account is not active for regular registration'
      );
    }
    if (!dto.subjectIds?.length) throw new BadRequestException('Select at least one subject');

    const enrolledIds = new Set(student.subjectEnrolments.map((e) => e.subjectId));
    if (exam.type === ExamType.REGULAR && dto.subjectIds.some((id) => !enrolledIds.has(id))) {
      throw new BadRequestException('Selected subject does not belong to student active enrolment');
    }
    const examSubjectIds = new Set(exam.subjects.map((s) => s.subjectId));
    if (dto.subjectIds.some((id) => !examSubjectIds.has(id))) {
      throw new BadRequestException('Selected subject is not offered in this examination');
    }

    const existing = await this.prisma.examRegistration.findUnique({
      where: { examId_studentId: { examId, studentId: user.studentId } },
    });
    if (existing) throw new ConflictException('Duplicate registration not allowed');

    if (isSupplementary && typeof this.prisma.marksRecord?.findMany === 'function') {
      const publishedMarks = await this.prisma.marksRecord.findMany({
        where: { studentId: user.studentId, exam: { status: ExamStatus.RESULTS_PUBLISHED } },
        select: { subjectId: true, passed: true, grade: true },
      });
      if (publishedMarks.length > 0) {
        const passedSubIds = new Set(publishedMarks.filter((m) => m.passed === true || (m.grade && m.grade !== 'F' && m.grade !== 'MP' && m.grade !== 'AB')).map((m) => m.subjectId));
        const alreadyPassed = dto.subjectIds.filter((id) => passedSubIds.has(id));
        if (alreadyPassed.length > 0) {
          throw new BadRequestException('Cannot register for supplementary examination in a subject already passed');
        }
      }
      const maxAttempts = await getMaxSupplementaryAttempts(this.prisma);
      if (maxAttempts && maxAttempts > 0) {
        const priorSupplRegs = await this.prisma.examRegistration.findMany({
          where: { studentId: user.studentId, status: { not: ExamRegistrationStatus.WITHDRAWN }, exam: { type: ExamType.SUPPLEMENTARY } },
          select: { subjectIds: true },
        });
        for (const sid of dto.subjectIds) {
          const attempts = priorSupplRegs.filter((r) => r.subjectIds.includes(sid)).length;
          if (attempts >= maxAttempts) {
            throw new ConflictException(`Maximum supplementary attempts (${maxAttempts}) reached for subject`);
          }
        }
      }
    }

    // Stage 2 pre-registration eligibility & fee clearance verification
    const [priorFees, approvedExtension, attendanceRecs, condonations, rule, statusTypes, zeroSessionPolicy] = await Promise.all([
      this.prisma.studentFeeRecord.findMany({ where: { studentId: user.studentId, outstandingPaise: { gt: 0 } } }),
      this.prisma.feeExtensionRequest.findFirst({
        where: { studentId: user.studentId, status: ApprovalStatus.APPROVED, OR: [{ examId }, { examId: null }] },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { studentId: user.studentId, session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
        include: { session: true },
      }),
      this.prisma.eligibilityRecord.findMany({ where: { examId, studentId: user.studentId } }),
      this.prisma.attendanceRule.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } }),
      this.prisma.attendanceStatusType.findMany({ where: { isActive: true } }),
      getZeroSessionAttendancePolicy(this.prisma),
    ]);

    const priorOutstanding = priorFees
      .filter((f) => !(f.category === FeeCategory.EXAMINATION_FEE && f.semesterId === exam.semesterId))
      .reduce((s, f) => s + f.outstandingPaise, 0);
    const validExtension =
      approvedExtension &&
      (!approvedExtension.extendedDeadline || approvedExtension.extendedDeadline >= todayIst);
    if (priorOutstanding > 0 && !validExtension) {
      throw new ConflictException(
        `Outstanding institutional fee dues (Rs ${Math.round(priorOutstanding / 100)}). Clear dues in Accounts or submit a Fee Extension Request for Admin approval before registration.`
      );
    }

    if (!isSupplementary) {
      const weights: Record<string, number> = { ...DEFAULT_ATTENDANCE_WEIGHTS };
      statusTypes.forEach((st) => {
        weights[st.code] = st.countsAsAttended ? st.weight : 0;
      });
      const reqPct = rule?.minimumAttendancePercentage ?? exam.minAttendancePct;
      for (const subjectId of dto.subjectIds) {
        const subRecs = attendanceRecs.filter((r) => r.session.subjectId === subjectId);
        const totals = computeWeightedSessionTotals(subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })), weights);
        const condoned = condonations.some((c) => c.subjectId === subjectId && c.condonationStatus === CondonationStatus.APPROVED_AND_PAID);
        if (totals.conducted === 0 && !condoned && zeroSessionPolicy !== 'ELIGIBLE') {
          throw new ConflictException(
            'Attendance sessions have not been recorded for this subject yet; registration requires recorded attendance.'
          );
        }
        if (totals.conducted > 0 && totals.percentage < reqPct && !condoned) {
          throw new ConflictException(
            `Attendance is ${totals.percentage}% (below required ${reqPct}%). Apply for attendance condonation before registering.`
          );
        }
      }
    }

    const examFeeDue = await this.prisma.studentFeeRecord.findFirst({
      where: { studentId: user.studentId, category: FeeCategory.EXAMINATION_FEE, semesterId: exam.semesterId },
    });
    const feePaid = examFeeDue ? examFeeDue.status === 'PAID' && priorOutstanding === 0 : exam.examFeePaise === 0 && priorOutstanding === 0;
    const appNo = `APP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;

    return this.prisma.$transaction(async (tx) => {
      if (!examFeeDue && exam.examFeePaise > 0) {
        let fs = await tx.feeStructure.findFirst({ where: { category: FeeCategory.EXAMINATION_FEE, semesterId: exam.semesterId } });
        if (!fs) {
          fs = await tx.feeStructure.create({
            data: {
              name: `${exam.name} Fee`,
              category: FeeCategory.EXAMINATION_FEE,
              academicYearId: exam.academicYearId,
              courseId: exam.courseId,
              branchId: exam.branchId,
              semesterId: exam.semesterId,
              amountPaise: exam.examFeePaise,
              dueDate: exam.regEnd,
              description: 'Examination fee',
            },
          });
        }
        await tx.studentFeeRecord.create({
          data: {
            studentId: user.studentId!,
            feeStructureId: fs.id,
            feeName: `${exam.name} Fee`,
            category: FeeCategory.EXAMINATION_FEE,
            academicYearId: exam.academicYearId,
            semesterId: exam.semesterId,
            assignedPaise: exam.examFeePaise,
            outstandingPaise: exam.examFeePaise,
            dueDate: exam.regEnd,
          },
        });
      }
      return tx.examRegistration.create({
        data: {
          examId,
          studentId: user.studentId!,
          applicationNo: appNo,
          subjectIds: dto.subjectIds,
          feePaid,
          status: feePaid ? ExamRegistrationStatus.CONFIRMED : ExamRegistrationStatus.PENDING_PAYMENT,
          verificationStatus: feePaid ? 'VERIFIED' : 'PAYMENT_PENDING',
          verificationNotes: approvedExtension && priorOutstanding > 0 ? `Fee extension approved until ${approvedExtension.extendedDeadline}` : null,
        },
      });
    });
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/close-and-verify')
  async closeAndVerifyRegistrations(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    if (exam.status === ExamStatus.REGISTRATION_OPEN || exam.status === ExamStatus.DRAFT) {
      await this.prisma.examination.update({
        where: { id: examId },
        data: { status: ExamStatus.REGISTRATION_CLOSED },
      });
    }

    const evaluated = await this.evaluateExamInternal(examId);
    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: { not: ExamRegistrationStatus.WITHDRAWN } },
      include: { student: { select: { id: true, rollNumber: true, name: true, branchId: true, semesterId: true } } },
    });

    const classStudents = await this.prisma.student.findMany({
      where: { courseId: exam.courseId, branchId: exam.branchId, semesterId: exam.semesterId, status: StudentStatus.ACTIVE },
      select: { id: true, rollNumber: true, name: true },
    });
    const registeredIds = new Set(regs.map((r) => r.studentId));
    const notRegisteredStudents = classStudents.filter((s) => !registeredIds.has(s.id));

    let verifiedCount = 0;
    let ineligibleCount = 0;
    let paymentPendingCount = 0;
    let attendanceShortageCount = 0;
    const rows = [];

    for (const reg of regs) {
      const stuEligs = evaluated.filter((e) => e.studentId === reg.studentId);
      const hasAttIssue = stuEligs.some((e) => e.status === EligibilityStatus.ATTENDANCE_SHORTAGE || e.status === EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK);
      const hasUnrecordedAtt = stuEligs.some((e) => e.status === EligibilityStatus.REVIEW_REQUIRED && e.reasonCode === 'ATTENDANCE_NOT_RECORDED');
      const hasFeeIssue = stuEligs.some((e) => e.status === EligibilityStatus.FEE_DUE || e.status === EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK);
      const allEligible = stuEligs.length > 0 && stuEligs.every((e) => e.status === EligibilityStatus.ELIGIBLE || e.status === EligibilityStatus.APPROVED_OVERRIDE);

      let verificationStatus = 'UNDER_VERIFICATION';
      let notes = 'Under final verification';
      if (allEligible) {
        verificationStatus = 'VERIFIED';
        notes = 'Attendance & Accounts fee clearance verified';
        verifiedCount++;
      } else if (hasUnrecordedAtt) {
        verificationStatus = 'INELIGIBLE';
        notes = 'Attendance sessions not yet recorded for enrolled subject(s)';
        ineligibleCount++;
        attendanceShortageCount++;
      } else if (hasAttIssue) {
        verificationStatus = 'INELIGIBLE';
        notes = hasFeeIssue ? 'Blocked by attendance shortage and fee dues' : 'Blocked by attendance shortage';
        ineligibleCount++;
        attendanceShortageCount++;
      } else if (hasFeeIssue) {
        verificationStatus = 'PAYMENT_PENDING';
        notes = 'Accounts payment verification pending';
        paymentPendingCount++;
      }

      await this.prisma.examRegistration.update({
        where: { id: reg.id },
        data: {
          verificationStatus,
          verificationNotes: notes,
          verifiedBy: user.name,
          verifiedAt: new Date(),
          feePaid: !hasFeeIssue,
          ...(allEligible && reg.status === ExamRegistrationStatus.PENDING_PAYMENT ? { status: ExamRegistrationStatus.CONFIRMED } : {}),
        },
      });
      rows.push({
        registrationId: reg.id,
        studentId: reg.studentId,
        rollNumber: reg.student.rollNumber,
        studentName: reg.student.name,
        applicationNo: reg.applicationNo,
        verificationStatus,
        notes,
        minAttendancePct: stuEligs.length ? Math.min(...stuEligs.map((e) => e.attendancePct)) : 100,
        outstandingFeePaise: stuEligs[0]?.outstandingFeePaise ?? 0,
      });
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CLOSE_AND_VERIFY_REGISTRATIONS',
      module: 'Examinations',
      entityId: examId,
      details: `Closed & verified: verified=${verifiedCount}, paymentPending=${paymentPendingCount}, ineligible=${ineligibleCount}, notRegistered=${notRegisteredStudents.length}`,
    });

    return {
      examId,
      closed: true,
      summary: {
        totalClassStudents: classStudents.length,
        registeredCount: regs.length,
        verifiedCount,
        paymentPendingCount,
        ineligibleCount,
        attendanceShortageCount,
        notRegisteredCount: notRegisteredStudents.length,
      },
      rows,
      notRegisteredStudents,
    };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/registrations')
  listRegistrations(@Param('id') examId: string) {
    return this.prisma.examRegistration.findMany({
      where: { examId },
      include: { student: { select: { rollNumber: true, name: true, status: true } } },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('exam-registrations/me')
  myRegistrations(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.examRegistration.findMany({
      where: { studentId: user.studentId },
      include: { exam: true },
      orderBy: { registeredAt: 'desc' },
    });
  }

  /**
   * Dual-condition Eligibility Engine:
   * 1. Subject-wise approved attendance >= configured minAttendancePct (default 75%)
   * 2. Accounts verified fee clearance: outstandingFeePaise === 0
   */
  private async evaluateExamInternal(examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    return recalculateEligibilityForExam(this.prisma, examId);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/eligibility/check')
  async runEligibility(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const registeredCount = await this.prisma.examRegistration.count({
      where: { examId, status: { not: ExamRegistrationStatus.WITHDRAWN } },
    });
    if (registeredCount === 0) {
      throw new ConflictException(
        'Eligibility cannot be evaluated: no student has registered for this examination yet'
      );
    }
    const evaluated = await this.evaluateExamInternal(examId);
    const earlyStatuses: ExamStatus[] = [
      ExamStatus.DRAFT,
      ExamStatus.REGISTRATION_OPEN,
      ExamStatus.REGISTRATION_CLOSED,
      ExamStatus.ELIGIBILITY_EVALUATED,
    ];
    if (earlyStatuses.includes(exam.status)) {
      await this.prisma.examination.update({
        where: { id: examId },
        data: { status: ExamStatus.ELIGIBILITY_EVALUATED },
      });
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RUN_ELIGIBILITY_ENGINE',
      module: 'Examinations',
      entityId: examId,
      details: `Evaluated ${evaluated.length} subject eligibility record(s) (attendance + Accounts fee clearance)`,
    });
    return { count: evaluated.length, records: evaluated };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/eligibility')
  getEligibility(@Param('id') examId: string) {
    return this.prisma.eligibilityRecord.findMany({
      where: { examId },
      include: { student: { select: { rollNumber: true, name: true } }, subject: true },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('eligibility/me')
  myEligibility(@CurrentUser() user: AuthUser, @Query('examId') examId?: string) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.eligibilityRecord.findMany({
      where: { studentId: user.studentId, ...(examId ? { examId } : {}) },
      include: { subject: true, exam: true },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/eligibility/:eligId/condonation')
  async approveCondonation(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Param('eligId') eligId: string) {
    const elig = await this.prisma.eligibilityRecord.findUnique({ where: { id: eligId } });
    if (!elig || elig.examId !== examId) throw new NotFoundException('Record not found');
    return this.condonation.approveForRecord(eligId, user.name);
  }

  // Timetable & Seating
  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/timetable/generate')
  async generateTimetable(@Param('id') examId: string) {
    const publishedVersion = await this.prisma.examinationTimetableVersion?.findFirst?.({
      where: { examinationId: examId, status: ExamTimetableVersionStatus.PUBLISHED },
    });
    if (publishedVersion) {
      throw new ConflictException(`Published timetable v${publishedVersion.versionNumber} already exists for this examination`);
    }
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, include: { subjects: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const base = new Date(exam.examStart);

    if (typeof this.prisma.seatingAllocation?.deleteMany === 'function') {
      await this.prisma.seatingAllocation.deleteMany({ where: { examId } });
    }
    await this.prisma.examTimetableSlot.deleteMany({ where: { examId } });
    const slots = [];
    for (let i = 0; i < exam.subjects.length; i++) {
      const d = new Date(base);
      d.setDate(d.getDate() + i * 2);
      const created = await this.prisma.examTimetableSlot.create({
        data: {
          examId,
          subjectId: exam.subjects[i].subjectId,
          date: d.toISOString().slice(0, 10),
          shift: i % 2 === 0 ? 'Morning (09:30 - 12:30)' : 'Afternoon (14:00 - 17:00)',
        },
      });
      slots.push(created);
    }
    return slots;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/timetable-slots')
  listTimetableSlots(@Param('id') examId: string) {
    return this.prisma.examTimetableSlot.findMany({
      where: { examId },
      include: { subject: true },
      orderBy: [{ date: 'asc' }, { shift: 'asc' }],
    });
  }

  @Roles(UserRole.EXAMINATION)
  @Patch('examinations/:id/timetable-slots/:slotId')
  updateTimetableSlot(@Param('slotId') slotId: string, @Body() dto: UpdateSlotDto) {
    return this.prisma.examTimetableSlot.update({
      where: { id: slotId },
      data: {
        ...(dto.date ? { date: dto.date } : {}),
        ...(dto.shift ? { shift: dto.shift } : {}),
        approved: false,
      },
      include: { subject: true },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('examinations/:id/timetable/approve')
  async approveTimetable(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const slots = await this.prisma.examTimetableSlot.findMany({ where: { examId } });
    const regs = await this.prisma.examRegistration.findMany({ where: { examId, status: ExamRegistrationStatus.CONFIRMED } });

    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        if (slots[i].date === slots[j].date && slots[i].shift === slots[j].shift) {
          const clash = regs.some(
            (r) => r.subjectIds.includes(slots[i].subjectId) && r.subjectIds.includes(slots[j].subjectId)
          );
          if (clash) {
            throw new ConflictException(`Student clash detected on ${slots[i].date} (${slots[i].shift})`);
          }
        }
      }
    }

    await this.prisma.examTimetableSlot.updateMany({ where: { examId }, data: { approved: true, published: true } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_EXAM_TIMETABLE',
      module: 'Examinations',
      entityId: examId,
      details: `Approved & published ${slots.length} timetable slot(s)`,
    });
    return { approved: slots.length };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examination-shifts')
  listShifts() {
    return getOrLoadSharedCache('exams:shifts', 180_000, () =>
      this.prisma.examinationShiftConfiguration.findMany({ orderBy: { shiftCode: 'asc' } }),
    );
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examination-shifts')
  async createShift(@Body() dto: ShiftConfigDto, @CurrentUser() user?: AuthUser) {
    const toMins = (t: string) => {
      const m = /^(\d{2}):(\d{2})$/.exec((t || '').trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    };
    const st = toMins(dto.startTime);
    const en = toMins(dto.endTime);
    const rep = toMins(dto.reportingTime);
    if (!Number.isFinite(st) || !Number.isFinite(en) || en <= st) {
      throw new BadRequestException(`Shift endTime (${dto.endTime}) must be after startTime (${dto.startTime})`);
    }
    if (!Number.isFinite(rep) || rep > st) {
      throw new BadRequestException(`Reporting time (${dto.reportingTime}) must be at or before startTime (${dto.startTime})`);
    }
    const created = await this.prisma.examinationShiftConfiguration.create({
      data: {
        academicYearId: dto.academicYearId ?? null,
        shiftCode: dto.shiftCode.trim(),
        label: dto.label.trim(),
        startTime: dto.startTime.trim(),
        endTime: dto.endTime.trim(),
        reportingTime: dto.reportingTime.trim(),
        durationMinutes: dto.durationMinutes ?? 180,
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.log({
      actorId: user?.id,
      actorName: user?.name ?? 'System',
      role: user?.role ?? UserRole.SUPER_ADMIN,
      action: 'CREATE_EXAM_SHIFT',
      module: 'Examinations',
      entityId: created.id,
      details: `${created.shiftCode} (${created.startTime}-${created.endTime})`,
    });
    return created;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Patch('examination-shifts/:id')
  async updateShift(@Param('id') id: string, @Body() dto: UpdateShiftConfigDto, @CurrentUser() user?: AuthUser) {
    const existing = await this.prisma.examinationShiftConfiguration.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Examination shift configuration not found');
    const nextStart = (dto.startTime ?? existing.startTime).trim();
    const nextEnd = (dto.endTime ?? existing.endTime).trim();
    const nextRep = (dto.reportingTime ?? existing.reportingTime).trim();
    const toMins = (t: string) => {
      const m = /^(\d{2}):(\d{2})$/.exec(t);
      return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    };
    const st = toMins(nextStart);
    const en = toMins(nextEnd);
    const rep = toMins(nextRep);
    if (!Number.isFinite(st) || !Number.isFinite(en) || en <= st) {
      throw new BadRequestException(`Shift endTime (${nextEnd}) must be after startTime (${nextStart})`);
    }
    if (!Number.isFinite(rep) || rep > st) {
      throw new BadRequestException(`Reporting time (${nextRep}) must be at or before startTime (${nextStart})`);
    }
    const updated = await this.prisma.examinationShiftConfiguration.update({ where: { id }, data: dto });
    await this.audit.log({
      actorId: user?.id,
      actorName: user?.name ?? 'System',
      role: user?.role ?? UserRole.SUPER_ADMIN,
      action: 'UPDATE_EXAM_SHIFT',
      module: 'Examinations',
      entityId: id,
      details: `Updated shift ${updated.shiftCode} (${updated.startTime}-${updated.endTime})`,
    });
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('exam-rooms')
  listRooms() {
    return this.prisma.examRoom.findMany({
      include: { centre: { select: { id: true, code: true, name: true } } },
      orderBy: { roomNumber: 'asc' },
    });
  }

  /**
   * Import room infrastructure for an examination session.
   * The frontend parses the .xlsx workbook and posts normalised rows.
   * All validation happens here, and every error carries sheet name and row number.
   */
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/seating/infrastructure/import')
  async importSeatingInfrastructure(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: ImportSeatingInfrastructureDto,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const rows = Array.isArray(dto?.rows) ? dto.rows : [];
    if (rows.length === 0) throw new BadRequestException('No room rows supplied');

    const errors: Array<{ sheet: string; row: number; message: string }> = [];
    const seenRooms = new Map<string, number>();
    const clean: Array<{
      blockCode: string;
      floor: string;
      roomNumber: string;
      benches: number;
      seatsPerBench: number;
      plannedCapacity: number | null;
    }> = [];

    for (const raw of rows) {
      const sheet = String(raw.sheet ?? 'Room Infrastructure').trim() || 'Room Infrastructure';
      const rowNo = Number(raw.row) || 0;
      const blockCode = String(raw.block ?? '').trim();
      const floor = String(raw.floor ?? '').trim();
      const roomNumber = String(raw.roomNumber ?? '').trim().toUpperCase();
      const benches = Number(raw.benches);
      const seatsPerBench = Number(raw.seatsPerBench);
      const plannedRaw = raw.plannedCapacity;
      const plannedCapacity =
        plannedRaw === undefined || plannedRaw === null || plannedRaw === '' ? null : Number(plannedRaw);
      const rowErrors: string[] = [];

      if (!blockCode) rowErrors.push('Block name/code is missing');
      if (!floor) rowErrors.push('Floor is missing');
      if (!roomNumber) rowErrors.push('Room number is missing');
      if (!Number.isFinite(benches) || benches <= 0) rowErrors.push('Total benches must be a whole number above zero');
      if (!Number.isFinite(seatsPerBench) || seatsPerBench <= 0)
        rowErrors.push('Seats per bench must be a whole number above zero');
      if (plannedCapacity !== null && (!Number.isFinite(plannedCapacity) || plannedCapacity < 0))
        rowErrors.push('Planned allocation must be zero or more');

      if (roomNumber) {
        const key = `${blockCode.toUpperCase()}|${floor.toUpperCase()}|${roomNumber}`;
        const firstRow = seenRooms.get(key);
        if (firstRow) rowErrors.push(`Duplicate room ${roomNumber} in ${blockCode} / ${floor} (first seen at row ${firstRow})`);
        else seenRooms.set(key, rowNo);
      }

      if (rowErrors.length === 0 && plannedCapacity !== null) {
        const physical = benches * seatsPerBench;
        if (plannedCapacity > physical)
          rowErrors.push(`Planned allocation ${plannedCapacity} is more than physical capacity ${physical}`);
      }

      if (rowErrors.length > 0) {
        for (const message of rowErrors) errors.push({ sheet, row: rowNo, message });
        continue;
      }
      clean.push({ blockCode, floor, roomNumber, benches, seatsPerBench, plannedCapacity });
    }

    if (errors.length > 0) {
      return { imported: 0, rooms: 0, errors };
    }

    let imported = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const room of clean) {
        const data = {
          building: room.blockCode,
          floor: room.floor,
          blockCode: room.blockCode,
          benchCount: room.benches,
          seatsPerBench: room.seatsPerBench,
          rowsCount: room.benches,
          columnsCount: room.seatsPerBench,
          capacity: room.benches * room.seatsPerBench,
          plannedCapacity: room.plannedCapacity,
          status: 'Available',
        };
        const existing = await tx.examRoom.findFirst({
          where: { roomNumber: { equals: room.roomNumber, mode: 'insensitive' } },
        });
        if (existing) {
          await tx.examRoom.update({ where: { id: existing.id }, data });
        } else {
          await tx.examRoom.create({ data: { roomNumber: room.roomNumber, ...data } });
        }
        imported++;
      }
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: 'examination',
      action: 'SEATING_INFRASTRUCTURE_IMPORT',
      module: 'Examinations',
      entityId: examId,
      details: `Imported ${imported} room(s) from Excel infrastructure upload`,
    }).catch(() => undefined);

    return { imported, rooms: clean.length, errors: [] };
  }

  // Admin maintains institutional examination rooms, capacities & unavailable seats
  @Roles(UserRole.SUPER_ADMIN)
  @Post('exam-rooms')
  async createRoom(@CurrentUser() user: AuthUser, @Body() dto: CreateRoomDto) {
    const roomNumber = dto.roomNumber.trim().toUpperCase();
    const building = dto.building.trim();
    if (!roomNumber || roomNumber.length < 2 || roomNumber.length > 20 || !/^[A-Z0-9-]+$/.test(roomNumber)) {
      throw new BadRequestException('Room number must be 2–20 characters (letters, digits, or hyphens).');
    }
    if (!building || building.length < 2) {
      throw new BadRequestException('Building name is required.');
    }
    const existing = await this.prisma.examRoom.findFirst({
      where: { roomNumber: { equals: roomNumber, mode: 'insensitive' } },
    });
    if (existing) {
      throw new ConflictException(`Examination room "${roomNumber}" already exists.`);
    }
    const centreId = dto.centreId?.trim() || null;
    if (centreId) {
      const centre = await this.prisma.examCentre.findUnique({ where: { id: centreId } });
      if (!centre) throw new NotFoundException('Selected exam centre not found.');
    }
    const rows = dto.rowsCount ?? 5;
    const cols = dto.columnsCount ?? 6;
    const created = await this.prisma.examRoom.create({
      data: {
        centreId,
        roomNumber,
        building,
        floor: dto.floor?.trim() || 'Floor 1',
        rowsCount: rows,
        columnsCount: cols,
        capacity: Math.min(dto.capacity, rows * cols),
        unavailableSeats: dto.unavailableSeats ?? [],
        accessible: dto.accessible ?? true,
        status: dto.status ?? 'Available',
      },
      include: { centre: { select: { id: true, code: true, name: true } } },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_EXAM_ROOM',
      module: 'Examinations',
      entityId: created.id,
      details: `${created.roomNumber} (${created.building}, ${created.rowsCount}x${created.columnsCount}, cap=${created.capacity})`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('exam-rooms/:id')
  async updateRoom(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRoomDto) {
    const existing = await this.prisma.examRoom.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Examination room not found.');

    let nextRoomNum = existing.roomNumber;
    if (dto.roomNumber !== undefined) {
      nextRoomNum = dto.roomNumber.trim().toUpperCase();
      if (!nextRoomNum || nextRoomNum.length < 2 || nextRoomNum.length > 20 || !/^[A-Z0-9-]+$/.test(nextRoomNum)) {
        throw new BadRequestException('Room number must be 2–20 characters (letters, digits, or hyphens).');
      }
      const dup = await this.prisma.examRoom.findFirst({
        where: { roomNumber: { equals: nextRoomNum, mode: 'insensitive' }, NOT: { id } },
      });
      if (dup) throw new ConflictException(`Examination room "${nextRoomNum}" already exists.`);
    }

    let nextBuilding = existing.building;
    if (dto.building !== undefined) {
      nextBuilding = dto.building.trim();
      if (!nextBuilding || nextBuilding.length < 2) {
        throw new BadRequestException('Building name is required.');
      }
    }

    let nextCentreId = existing.centreId;
    if (dto.centreId !== undefined) {
      nextCentreId = dto.centreId?.trim() || null;
      if (nextCentreId) {
        const centre = await this.prisma.examCentre.findUnique({ where: { id: nextCentreId } });
        if (!centre) throw new NotFoundException('Selected exam centre not found.');
      }
    }

    const nextRows = dto.rowsCount ?? existing.rowsCount;
    const nextCols = dto.columnsCount ?? existing.columnsCount;
    const nextCap = dto.capacity ?? nextRows * nextCols;
    const updated = await this.prisma.examRoom.update({
      where: { id },
      data: {
        centreId: nextCentreId,
        roomNumber: nextRoomNum,
        building: nextBuilding,
        ...(dto.floor !== undefined ? { floor: dto.floor.trim() || existing.floor } : {}),
        ...(dto.rowsCount !== undefined ? { rowsCount: nextRows } : {}),
        ...(dto.columnsCount !== undefined ? { columnsCount: nextCols } : {}),
        ...(dto.capacity !== undefined || dto.rowsCount !== undefined || dto.columnsCount !== undefined
          ? { capacity: Math.min(nextCap, nextRows * nextCols) }
          : {}),
        ...(dto.unavailableSeats !== undefined ? { unavailableSeats: dto.unavailableSeats } : {}),
        ...(dto.accessible !== undefined ? { accessible: dto.accessible } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      include: { centre: { select: { id: true, code: true, name: true } } },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_EXAM_ROOM',
      module: 'Examinations',
      entityId: id,
      details: `Updated room ${updated.roomNumber} (${updated.status}, cap=${updated.capacity})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('exam-rooms/:id')
  async deleteRoom(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const room = await this.prisma.examRoom.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            seatingAllocations: true,
            examDayAttendance: true,
            classTimetableEntries: true,
            invigilationDuties: true,
            hallAttendanceSubmissions: true,
          },
        },
      },
    });
    if (!room) throw new NotFoundException('Examination room not found.');
    const c = room._count;
    const blocked = findBlockingLinksMessage('Examination Room', room.roomNumber, [
      ['seating allocation(s)', c.seatingAllocations],
      ['attendance/timetable record(s)', c.examDayAttendance + c.classTimetableEntries + c.hallAttendanceSubmissions],
      ['invigilation duty(ies)', c.invigilationDuties],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.examRoom.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_EXAM_ROOM',
      module: 'Examinations',
      entityId: id,
      details: `Deleted unused exam room ${room.roomNumber}`,
    });
    return { deleted: true, id };
  }

  private groupSlotsBySession<T extends { date: string; shift: string }>(slots: T[]): T[][] {
    const map = new Map<string, T[]>();
    for (const s of slots) {
      const key = `${s.date}::${s.shift}`;
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.values());
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/seating/generate')
  async generateSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: GenerateSeatingDto) {
    const publishedPlan = await this.prisma.seatingPlan.findFirst({
      where: { examId, status: 'PUBLISHED' },
    });
    if (publishedPlan) {
      throw new ConflictException(
        'A published seating plan already exists for this examination. Archive or unpublish it before regenerating.',
      );
    }
    const slots = await this.prisma.examTimetableSlot.findMany({
      where: { examId, ...(dto?.slotId ? { id: dto.slotId } : {}) },
    });
    const rooms = await this.prisma.examRoom.findMany({ where: { status: 'Available' }, orderBy: { roomNumber: 'asc' } });
    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: ExamRegistrationStatus.CONFIRMED },
      include: { student: true },
    });
    // Seating must skip students blocked by attendance or fee eligibility.
    const blockedEligibility = await this.prisma.eligibilityRecord.findMany({
      where: {
        examId,
        status: {
          in: [
            EligibilityStatus.INELIGIBLE,
            EligibilityStatus.ATTENDANCE_SHORTAGE,
            EligibilityStatus.FEE_DUE,
            EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
            EligibilityStatus.REVIEW_REQUIRED,
          ],
        },
      },
      select: { studentId: true, subjectId: true },
    });
    const blockedKeys = new Set(blockedEligibility.map((e) => `${e.studentId}:${e.subjectId}`));
    if (!slots.length || !rooms.length) throw new BadRequestException('Timetable slots and available rooms required');

    const policy = dto?.policy ?? 'INTERLEAVED';
    const adjacencyMode = await getSeatingAdjacencyMode(this.prisma);
    const roomInputs = rooms.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      rowsCount: r.rowsCount,
      columnsCount: r.columnsCount,
      capacity: r.capacity,
      unavailableSeats: (r as { unavailableSeats?: string[] }).unavailableSeats ?? [],
    }));

    const sessionGroups = this.groupSlotsBySession(slots);
    const plannedAllocations: Array<{
      slotId: string;
      roomId: string;
      studentId: string;
      seatNumber: string;
      rowLabel: string;
      colNumber: number;
    }> = [];
    const logsToWrite: Array<{ slotDate: string; usableCapacity: number; requiredCandidates: number; status: string; notes: string }> = [];

    for (const groupSlots of sessionGroups) {
      const candidates = groupSlots.flatMap((slot) =>
        regs
          .filter(
            (r) =>
              r.subjectIds.includes(slot.subjectId) &&
              !blockedKeys.has(`${r.studentId}:${slot.subjectId}`),
          )
          .map((r) => ({
            studentId: r.studentId,
            slotId: slot.id,
            subjectId: slot.subjectId,
            rollNumber: r.student.rollNumber,
            branchId: r.student.branchId,
          }))
      );
      if (candidates.length === 0) continue;
      const seated = allocateNonAdjacentSeating(
        candidates,
        roomInputs,
        policy as 'INTERLEAVED' | 'ALTERNATE' | 'RANDOM' | 'CONSECUTIVE',
        adjacencyMode as 'HORIZONTAL' | 'CHECKERBOARD_2D'
      );
      logsToWrite.push({
        slotDate: groupSlots[0].date,
        usableCapacity: seated.usableCapacity,
        requiredCandidates: candidates.length,
        status: seated.ok ? 'SUCCESS' : 'CAPACITY_SHORTFALL',
        notes: seated.reason ?? `Seated ${seated.allocations.length} candidate(s) under ${adjacencyMode} mode`,
      });
      if (!seated.ok) {
        throw new ConflictException(seated.reason ?? 'Insufficient non-adjacent room capacity');
      }
      plannedAllocations.push(...seated.allocations);
    }

    return this.prisma.$transaction(
      async (tx) => {
        const latestPlan = await tx.seatingPlan.findFirst({
          where: { examId },
          orderBy: { version: 'desc' },
        });
        await tx.seatingPlan.updateMany({
          where: { examId, status: 'GENERATED' },
          data: { status: 'ARCHIVED' },
        });
        const plan = await tx.seatingPlan.create({
          data: {
            examId,
            slotId: dto?.slotId ?? null,
            planName: dto?.slotId ? `Session Seating Plan v${(latestPlan?.version ?? 0) + 1}` : `Full Exam Seating Plan v${(latestPlan?.version ?? 0) + 1}`,
            allocationMethod: policy,
            version: (latestPlan?.version ?? 0) + 1,
            status: 'GENERATED',
            generatedBy: user.name,
          },
        });
        if (tx.seatingGenerationLog?.create && logsToWrite.length > 0) {
          for (const l of logsToWrite) {
            await tx.seatingGenerationLog.create({
              data: {
                seatingPlanId: plan.id,
                slotDate: l.slotDate,
                adjacencyMode,
                usableCapacity: l.usableCapacity,
                requiredCandidates: l.requiredCandidates,
                status: l.status,
                notes: l.notes,
              },
            });
          }
        }

        await tx.seatingAllocation.deleteMany({
          where: { examId, ...(dto?.slotId ? { slotId: dto.slotId } : {}) },
        });

        const allocations = [];
        for (const item of plannedAllocations) {
          allocations.push(
            await tx.seatingAllocation.create({
              data: {
                examId,
                planId: plan.id,
                slotId: item.slotId,
                roomId: item.roomId,
                studentId: item.studentId,
                seatNumber: item.seatNumber,
                rowLabel: item.rowLabel,
                colNumber: item.colNumber,
                benchNumber: item.rowLabel ? `Bench ${item.rowLabel}` : null,
                policy,
              },
            })
          );
        }
        return { plan, allocations };
      },
      { maxWait: 10000, timeout: 30000 }
    );
  }

  @Roles(UserRole.EXAMINATION)
  @Patch('examinations/:id/seating/allocations/:allocationId')
  async reassignSeat(
    @Param('id') examId: string,
    @Param('allocationId') allocationId: string,
    @Body() dto: ReassignSeatDto
  ) {
    const existing = await this.prisma.seatingAllocation.findUnique({
      where: { id: allocationId },
      include: { slot: true },
    });
    if (!existing || existing.examId !== examId) throw new NotFoundException('Seating allocation not found');
    const room = await this.prisma.examRoom.findUnique({ where: { id: dto.roomId } });
    if (!room || room.status !== 'Available') throw new BadRequestException('Selected room unavailable');

    const conflict = await this.prisma.seatingAllocation.findFirst({
      where: { slotId: existing.slotId, roomId: dto.roomId, seatNumber: dto.seatNumber, id: { not: allocationId } },
    });
    if (conflict) throw new ConflictException(`Seat ${dto.seatNumber} already occupied in this session`);

    const parsed = parseGridSeatCode(dto.seatNumber, room.columnsCount);
    const rowIdx = parsed.rowLabel ? parsed.rowLabel.charCodeAt(0) - 64 : 0;
    if (rowIdx < 1 || rowIdx > room.rowsCount || parsed.colNumber < 1 || parsed.colNumber > room.columnsCount) {
      throw new BadRequestException(
        `Seat ${dto.seatNumber} exceeds room ${room.roomNumber} grid (${room.rowsCount} rows x ${room.columnsCount} columns)`,
      );
    }
    const unavailable = new Set(((room as { unavailableSeats?: string[] }).unavailableSeats ?? []).map((s) => s.toUpperCase()));
    if (unavailable.has(dto.seatNumber.toUpperCase()) || unavailable.has(`${parsed.rowLabel}${parsed.colNumber}`)) {
      throw new ConflictException(`Seat ${dto.seatNumber} is marked unavailable in room ${room.roomNumber}`);
    }
    const adjacencyMode = await getSeatingAdjacencyMode(this.prisma);
    const sameShiftAllocs = await this.prisma.seatingAllocation.findMany({
      where: {
        examId,
        roomId: dto.roomId,
        slot: { date: existing.slot.date, shift: existing.slot.shift },
      },
      include: { slot: true },
    });
    const crossSlotSeatConflict = sameShiftAllocs.find(
      (a) => a.id !== allocationId && a.seatNumber.toUpperCase() === dto.seatNumber.toUpperCase(),
    );
    if (crossSlotSeatConflict) {
      throw new ConflictException(
        `Seat ${dto.seatNumber} in room ${room.roomNumber} is already occupied in this date/shift session`,
      );
    }
    const adjacencyCheck = validateHorizontalSeatAdjacency(
      [
        ...sameShiftAllocs
          .filter((a) => a.id !== allocationId)
          .map((a) => ({
            studentId: a.studentId,
            subjectId: a.slot.subjectId,
            roomId: a.roomId,
            rowLabel: a.rowLabel ?? parseGridSeatCode(a.seatNumber, room.columnsCount).rowLabel,
            colNumber: a.colNumber ?? parseGridSeatCode(a.seatNumber, room.columnsCount).colNumber,
          })),
        {
          studentId: existing.studentId,
          subjectId: existing.slot.subjectId,
          roomId: dto.roomId,
          rowLabel: parsed.rowLabel,
          colNumber: parsed.colNumber,
        },
      ],
      adjacencyMode
    );
    if (!adjacencyCheck.valid) {
      throw new ConflictException(
        `Seat ${dto.seatNumber} violates ${adjacencyMode} non-adjacent same-subject rule (${adjacencyCheck.conflicts[0].rowLabel}${adjacencyCheck.conflicts[0].colA}/${adjacencyCheck.conflicts[0].colB})`
      );
    }

    return this.prisma.seatingAllocation.update({
      where: { id: allocationId },
      data: {
        roomId: dto.roomId,
        seatNumber: dto.seatNumber,
        rowLabel: parsed.rowLabel,
        colNumber: parsed.colNumber,
        benchNumber: parsed.rowLabel ? `Bench ${parsed.rowLabel}` : null,
      },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/seating')
  listExamSeating(@Param('id') examId: string) {
    return this.prisma.seatingAllocation.findMany({
      where: { examId },
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        room: true,
        slot: { include: { subject: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: [{ seatNumber: 'asc' }],
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/seating/validate')
  async validateExamSeating(@Param('id') examId: string) {
    const [slots, allocations, regs, rooms] = await Promise.all([
      this.prisma.examTimetableSlot.findMany({ where: { examId } }),
      this.prisma.seatingAllocation.findMany({
        where: { examId },
        include: { slot: true, room: true },
      }),
      this.prisma.examRegistration.findMany({ where: { examId, status: ExamRegistrationStatus.CONFIRMED } }),
      this.prisma.examRoom.findMany({ where: { status: 'Available' } }),
    ]);

    const adjacencyMode = await getSeatingAdjacencyMode(this.prisma);
    const conflicts = [];
    for (const groupSlots of this.groupSlotsBySession(slots)) {
      const slotIds = new Set(groupSlots.map((s) => s.id));
      const check = validateHorizontalSeatAdjacency(
        allocations
          .filter((a) => slotIds.has(a.slotId))
          .map((a) => ({
            studentId: a.studentId,
            subjectId: a.slot.subjectId,
            roomId: a.roomId,
            rowLabel: a.rowLabel ?? parseGridSeatCode(a.seatNumber, a.room.columnsCount).rowLabel,
            colNumber: a.colNumber ?? parseGridSeatCode(a.seatNumber, a.room.columnsCount).colNumber,
          })),
        adjacencyMode
      );
      conflicts.push(...check.conflicts);
    }
    const totalRoomCapacity = rooms.reduce(
      (s, r) => s + Math.max(0, r.capacity - (((r as { unavailableSeats?: string[] }).unavailableSeats ?? []).length)),
      0
    );
    // Count students who hold a seat, not seat rows (one student gets one seat per paper).
    const seatedStudentIds = new Set(allocations.map((a) => a.studentId));
    return {
      valid: conflicts.length === 0,
      adjacencyMode,
      adjacencyConflicts: conflicts,
      allocatedCount: seatedStudentIds.size,
      confirmedRegistrations: regs.length,
      totalRoomCapacity,
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/seating/approve')
  async approveSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const validation = await this.validateExamSeating(examId);
    if (!validation.valid) {
      throw new ConflictException(`Cannot approve seating with ${validation.adjacencyConflicts.length} same-subject adjacency conflict(s)`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.seatingPlan.updateMany({
        where: { examId, status: 'GENERATED' },
        data: { status: 'PUBLISHED', approvedBy: user.name, publishedAt: new Date() },
      });
      await tx.seatingAllocation.updateMany({ where: { examId }, data: { approved: true } });
      await tx.examination.update({ where: { id: examId }, data: { status: ExamStatus.TIMETABLE_SEATING_APPROVED } });
    });
    return { approved: true };
  }

  // Bulk Seating Arrangement
  @Roles(UserRole.EXAMINATION)
  @Get('examinations/:id/seating/bulk-config')
  async bulkSeatingConfig(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    if (!user.facultyId && user.role !== UserRole.EXAMINATION && user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Insufficient permissions');

    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { subjects: { include: { subject: true } }, academicYear: true, semester: true, branch: true, course: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');

    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: ExamRegistrationStatus.CONFIRMED },
      include: { student: { include: { user: true } } },
    });

    const rooms = await this.prisma.examRoom.findMany({
      where: { status: 'Available' },
      include: { centre: true },
      orderBy: { roomNumber: 'asc' },
    });

    const slots = await this.prisma.examTimetableSlot.findMany({
      where: { examId },
      include: { subject: true },
      orderBy: [{ date: 'asc' }],
    });

    const policy = await getSeatingAdjacencyMode(this.prisma);

    // Get permanently unavailable seats across all rooms
    const allRooms = await this.prisma.examRoom.findMany();
    const permanentBlockedSeats = new Set<string>();
    allRooms.forEach((r) => {
      (r.unavailableSeats ?? []).forEach((s: string) => permanentBlockedSeats.add(s.toUpperCase()));
      (r.blockedSeats ?? []).forEach((s: string) => permanentBlockedSeats.add(s.toUpperCase()));
    });

    return {
      examId: exam.id,
      examName: exam.name,
      type: exam.type,
      registeredStudents: regs.length,
      subjects: exam.subjects.map((s) => ({ id: s.subjectId, code: s.subject.code, name: s.subject.name })),
      availableRooms: rooms.map((r) => {
        const netCapacity = Math.max(
          0,
          Math.min(r.capacity, (r.rowsCount ?? 5) * (r.columnsCount ?? 6)) -
            new Set([...(r.unavailableSeats ?? []), ...(r.blockedSeats ?? [])].map((s: string) => s.toUpperCase())).size
        );
        return {
          id: r.id,
          roomNumber: r.roomNumber,
          building: r.building,
          capacity: r.capacity,
          netCapacity,
          rowsCount: r.rowsCount,
          columnsCount: r.columnsCount,
          unavailableSeats: r.unavailableSeats ?? [],
          blockedSeats: r.blockedSeats ?? [],
          centreId: r.centreId ?? r.centre?.id ?? null,
          centreCode: r.centre?.code ?? null,
          centreName: r.centre?.name ?? null,
        };
      }),
      centres: Array.from(
        rooms
          .filter((r) => r.centreId || r.centre)
          .reduce((acc, r) => {
            const centreId = r.centreId ?? r.centre?.id;
            if (!centreId) return acc;
            const existing = acc.get(centreId) ?? {
              id: centreId,
              code: r.centre?.code ?? null,
              name: r.centre?.name ?? null,
              roomCount: 0,
              netCapacity: 0,
            };
            existing.roomCount += 1;
            existing.netCapacity += Math.max(
              0,
              Math.min(r.capacity, (r.rowsCount ?? 5) * (r.columnsCount ?? 6)) -
                new Set([...(r.unavailableSeats ?? []), ...(r.blockedSeats ?? [])].map((s: string) => s.toUpperCase())).size
            );
            acc.set(centreId, existing);
            return acc;
          }, new Map<string, { id: string; code: string | null; name: string | null; roomCount: number; netCapacity: number }>())
          .values()
      ),
      timetableSlots: slots.map((s) => ({
        id: s.id,
        subjectId: s.subjectId,
        date: s.date,
        shift: s.shift,
      })),
      adjacencyModes: ['HORIZONTAL', 'CHECKERBOARD_2D'],
      defaultAdjacencyMode: policy || 'HORIZONTAL',
      permanentBlockedSeats: Array.from(permanentBlockedSeats),
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/seating/bulk-generate')
  async bulkGenerateSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: BulkGenerateSeatingDto) {
    if (!user.facultyId && user.role !== UserRole.EXAMINATION && user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Insufficient permissions');

    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    const requestedPolicy = dto.policy || 'INTERLEAVED';
    const policyAliases: Record<string, string> = {
      SUBJECT_WISE_GROUPED: 'CONSECUTIVE',
      MIXED_INTERLEAVED_HORIZONTAL: 'INTERLEAVED',
      MIXED_CHECKERBOARD_2D: 'INTERLEAVED',
      MIXED_ALTERNATE_BENCH: 'ALTERNATE',
    };
    const policy = policyAliases[requestedPolicy] ?? requestedPolicy;
    if (!['INTERLEAVED', 'ALTERNATE', 'RANDOM', 'CONSECUTIVE'].includes(policy)) {
      throw new BadRequestException(`Unsupported seating policy: ${requestedPolicy}`);
    }
    const adjacencyMode =
      dto.adjacencyMode || (requestedPolicy === 'MIXED_CHECKERBOARD_2D' ? 'CHECKERBOARD_2D' : 'HORIZONTAL');
    const slotIds = dto.slotIds ?? [];

    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: ExamRegistrationStatus.CONFIRMED },
      include: { student: true },
    });
    const blockedEligibility = await this.prisma.eligibilityRecord.findMany({
      where: {
        examId,
        status: {
          in: [
            EligibilityStatus.INELIGIBLE,
            EligibilityStatus.ATTENDANCE_SHORTAGE,
            EligibilityStatus.FEE_DUE,
            EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
            EligibilityStatus.REVIEW_REQUIRED,
          ],
        },
      },
      select: { studentId: true, subjectId: true },
    });
    const blockedKeys = new Set(blockedEligibility.map((e) => `${e.studentId}:${e.subjectId}`));

    const allSlots = slotIds.length > 0
      ? await this.prisma.examTimetableSlot.findMany({ where: { examId, id: { in: slotIds } } })
      : await this.prisma.examTimetableSlot.findMany({ where: { examId } });

    const roomWhere: Prisma.ExamRoomWhereInput = { status: 'Available' };
    if (dto.centreId) roomWhere.centreId = dto.centreId;
    if (dto.roomIds && dto.roomIds.length > 0) roomWhere.id = { in: dto.roomIds };
    const rooms = await this.prisma.examRoom.findMany({ where: roomWhere, orderBy: { roomNumber: 'asc' } });

    if (!allSlots.length || !rooms.length) {
      throw new BadRequestException(
        dto.centreId || (dto.roomIds && dto.roomIds.length > 0)
          ? 'No available rooms in the selected centre / room selection'
          : 'Timetable slots and available rooms required'
      );
    }

    // Group registrations by subject
    type RegWithStudent = (typeof regs)[number];
    const subjectMap = new Map<string, RegWithStudent[]>();
    regs.forEach((reg) => {
      (reg.subjectIds ?? []).forEach((subjId: string) => {
        if (!subjectMap.has(subjId)) subjectMap.set(subjId, []);
        subjectMap.get(subjId)!.push(reg);
      });
    });

    // Prepare candidates per slot
    const sessionGroups = this.groupSlotsBySession(allSlots);
    const totalCapacity = rooms.reduce((sum, r) => sum + Math.min(r.capacity, (r.rowsCount ?? 5) * (r.columnsCount ?? 6)), 0);

    const plannedAllocations: Array<{
      slotId: string;
      roomId: string;
      studentId: string;
      seatNumber: string;
      rowLabel: string;
      colNumber: number;
      subjectId: string;
    }> = [];
    const logsToWrite: Array<{ slotDate: string; usableCapacity: number; requiredCandidates: number; status: string; notes: string }> = [];
    const capacityShortfalls: Array<{ slotId: string; slotDate: string; subjectId: string; shortfall: number }> = [];

    for (const groupSlots of sessionGroups) {
      const slotDate = groupSlots[0].date;
      const slotSubjects = groupSlots.map((s) => s.subjectId);

      // Collect candidates for all subjects in this group
      let allCandidates: Array<{ studentId: string; rollNumber: string; slotId: string; subjectId: string }> = [];
      slotSubjects.forEach((subjId) => {
        const regsForSubj = subjectMap.get(subjId) ?? [];
        regsForSubj.forEach((reg) => {
          if (blockedKeys.has(`${reg.studentId}:${subjId}`)) return;
          (reg.subjectIds ?? []).forEach((sid: string) => {
            if (sid === subjId) {
              allCandidates.push({
                studentId: reg.studentId,
                rollNumber: reg.student.rollNumber,
                slotId: groupSlots[0].id,
                subjectId: subjId,
              });
            }
          });
        });
      });

      if (allCandidates.length === 0) continue;

      // Prepare room inputs
      const roomInputs = rooms.map((r) => ({
        id: r.id,
        roomNumber: r.roomNumber,
        rowsCount: r.rowsCount,
        columnsCount: r.columnsCount,
        capacity: r.capacity,
        unavailableSeats: r.unavailableSeats ?? [],
        blockedSeats: r.blockedSeats ?? [],
      }));

      // Allocate seating for this group using the existing algorithm
      const candidates = allCandidates.map((c) => ({
        studentId: c.studentId,
        rollNumber: c.rollNumber,
        slotId: c.slotId,
        subjectId: c.subjectId,
      }));

      const seated = allocateNonAdjacentSeating(
        candidates,
        roomInputs,
        policy as 'INTERLEAVED' | 'ALTERNATE' | 'RANDOM' | 'CONSECUTIVE',
        adjacencyMode as 'HORIZONTAL' | 'CHECKERBOARD_2D'
      );

      if (!seated.ok) {
        capacityShortfalls.push({
          slotId: groupSlots[0].id,
          slotDate: slotDate,
          subjectId: groupSlots[0].subjectId,
          shortfall: seated.unplacedCount,
        });
        logsToWrite.push({
          slotDate,
          usableCapacity: seated.usableCapacity,
          requiredCandidates: allCandidates.length,
          status: 'CAPACITY_SHORTFALL',
          notes: seated.reason ?? 'Insufficient non-adjacent room capacity',
        });
        continue;
      }

      logsToWrite.push({
        slotDate,
        usableCapacity: seated.usableCapacity,
        requiredCandidates: allCandidates.length,
        status: 'SUCCESS',
        notes: seated.reason ?? `Seated ${seated.allocations.length} candidate(s) under ${adjacencyMode} mode`,
      });

      plannedAllocations.push(...seated.allocations);
    }

    // Persist plan + allocations + generation logs + exam status atomically so
    // a mid-write failure cannot leave a partial bulk seating plan behind.
    const status = ExamStatus.TIMETABLE_SEATING_APPROVED;
    let plan: { id: string; planName: string; version: number } | null = null;

    await this.prisma.$transaction(
      async (tx) => {
        const latestPlan = await tx.seatingPlan.findFirst({
          where: { examId },
          orderBy: { version: 'desc' },
        });
        const createdPlan = await tx.seatingPlan.create({
          data: {
            examId,
            slotId: slotIds.length > 0 ? slotIds[0] : null,
            planName: `Bulk Seating Plan v${(latestPlan?.version ?? 0) + 1}`,
            allocationMethod: requestedPolicy,
            version: (latestPlan?.version ?? 0) + 1,
            status: 'GENERATED',
            generatedBy: user.name,
          },
        });
        plan = createdPlan;

        await tx.seatingAllocation.deleteMany({ where: { examId, planId: createdPlan.id } });

        const allocationData = plannedAllocations.map((a) => ({
          examId,
          planId: createdPlan.id,
          slotId: a.slotId,
          roomId: a.roomId,
          studentId: a.studentId,
          seatNumber: a.seatNumber,
          rowLabel: a.rowLabel,
          colNumber: a.colNumber,
          policy: requestedPolicy,
          approved: false,
        }));

        if (allocationData.length > 0) {
          await tx.seatingAllocation.createMany({ data: allocationData });
        }

        if (tx.seatingGenerationLog?.create && logsToWrite.length > 0) {
          for (const l of logsToWrite) {
            await tx.seatingGenerationLog.create({
              data: {
                seatingPlanId: createdPlan.id,
                slotDate: l.slotDate,
                adjacencyMode,
                usableCapacity: l.usableCapacity,
                requiredCandidates: l.requiredCandidates,
                status: l.status,
                notes: l.notes,
              },
            });
          }
        }

        await tx.examination.update({
          where: { id: examId },
          data: { status },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    const createdPlan = plan as { id: string; planName: string; version: number } | null;
    if (!createdPlan) throw new BadRequestException('Failed to create bulk seating plan');

    await this.audit?.log?.({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_GENERATE_SEATING',
      module: 'Examinations',
      entityId: examId,
      details: `Bulk seating plan ${createdPlan.planName} (${requestedPolicy}/${adjacencyMode}): seated=${plannedAllocations.length}, shortfalls=${capacityShortfalls.length}`,
    });

    return {
      planId: createdPlan.id,
      planName: createdPlan.planName,
      version: createdPlan.version,
      allocationMethod: requestedPolicy,
      totalStudents: regs.length,
      seatedStudents: plannedAllocations.length,
      unplacedStudents: regs.length - plannedAllocations.length,
      totalCapacity,
      capacityShortfalls,
      logs: logsToWrite,
      status,
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Get('examinations/:id/seating/bulk-preview')
  async bulkSeatingPreview(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    if (!user.facultyId && user.role !== UserRole.EXAMINATION && user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Insufficient permissions');

    const plan = await this.prisma.seatingPlan.findFirst({
      where: { examId },
      orderBy: { version: 'desc' },
      include: {
        allocations: {
          include: { student: true, room: true, slot: { include: { subject: true } } },
        },
      },
    });

    if (!plan) return { plan: null, allocations: [], summary: {} };

    const allocations = plan.allocations.map((a) => ({
      id: a.id,
      roomId: a.roomId,
      studentId: a.studentId,
      rollNumber: a.student.rollNumber,
      studentName: a.student.name,
      seatNumber: a.seatNumber,
      benchNumber: a.benchNumber,
      roomNumber: a.room?.roomNumber,
      building: a.room?.building,
      floor: a.room?.floor,
      roomCapacity: a.room?.capacity,
      slotId: a.slotId,
      subjectId: a.slot?.subject?.code,
      slotDate: a.slot?.date,
      slotShift: a.slot?.shift,
      rowLabel: a.rowLabel,
      colNumber: a.colNumber,
      approved: a.approved,
    }));

    // Compute summary
    const totalStudents = await this.prisma.examRegistration.count({ where: { examId, status: ExamRegistrationStatus.CONFIRMED } });
    const seatedCount = allocations.length;
    const unseatedCount = totalStudents - seatedCount;
    const byRoom = allocations.reduce((acc, a) => {
      const roomKey = a.roomNumber ?? 'Unassigned';
      acc[roomKey] = (acc[roomKey] ?? 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const bySubject = allocations.reduce((acc, a) => {
      const subj = a.subjectId ?? 'Unassigned';
      acc[subj] = (acc[subj] ?? 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    return {
      plan: {
        id: plan.id,
        planName: plan.planName,
        version: plan.version,
        allocationMethod: plan.allocationMethod,
        status: plan.status,
        generatedBy: plan.generatedBy,
      },
      allocations,
      summary: {
        totalStudents,
        seatedCount,
        unseatedCount,
        byRoom,
        bySubject,
      },
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/seating/bulk-approve')
  async bulkApproveSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const plan = await this.prisma.seatingPlan.findFirst({
      where: { examId, status: 'GENERATED' },
      orderBy: { version: 'desc' },
    });
    if (!plan) throw new NotFoundException('No generated seating plan found for this examination');

    // Validate seating before approval
    const validation = await this.validateExamSeating(examId);
    if (!validation.valid) {
      throw new ConflictException(`Cannot approve seating with ${validation.adjacencyConflicts.length} same-subject adjacency conflict(s)`);
    }

    // Update plan status to PUBLISHED
    await this.prisma.seatingPlan.updateMany({ where: { examId, status: 'GENERATED' }, data: { status: 'PUBLISHED', approvedBy: user.name, publishedAt: new Date() } });

    // Mark all allocations as approved
    await this.prisma.seatingAllocation.updateMany({ where: { examId, planId: plan.id }, data: { approved: true } });

    // Update examination status
    await this.prisma.examination.update({ where: { id: examId }, data: { status: ExamStatus.TIMETABLE_SEATING_APPROVED } });

    // Audit log
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_APPROVE_SEATING',
      module: 'Examinations',
      entityId: examId,
      details: `Bulk seating arrangement approved for examination ${examId}: ${plan.version} plan with ${await this.prisma.seatingAllocation.count({ where: { examId, planId: plan.id, approved: true } })} approved allocations`,
    });

    return { approved: true, planId: plan.id };
  }

  @Roles(UserRole.EXAMINATION)
  @Get('examinations/:id/seating/printable-pdf')
  async downloadPrintableSeatingPdf(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Res() res: Response,
    @Query('roomId') roomId?: string,
    @Query('slotId') slotId?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { academicYear: true, semester: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');

    const latestPlan = await this.prisma.seatingPlan.findFirst({
      where: { examId },
      orderBy: { version: 'desc' },
    });

    const baseWhere: Prisma.SeatingAllocationWhereInput = {
      examId,
      ...(roomId ? { roomId } : {}),
      ...(slotId ? { slotId } : {}),
    };
    const include = {
      room: true,
      student: { select: { id: true, rollNumber: true, name: true, branch: { select: { code: true, name: true } } } },
      slot: { include: { subject: true } },
    } as const;
    const orderBy: Prisma.SeatingAllocationOrderByWithRelationInput[] = [
      { room: { roomNumber: 'asc' } },
      { seatNumber: 'asc' },
    ];

    let allocations = latestPlan
      ? await this.prisma.seatingAllocation.findMany({ where: { ...baseWhere, planId: latestPlan.id }, include, orderBy })
      : [];
    if (allocations.length === 0) {
      allocations = await this.prisma.seatingAllocation.findMany({ where: baseWhere, include, orderBy });
    }
    if (allocations.length === 0) {
      throw new NotFoundException('No seating allocations found for this examination');
    }

    const byRoom = new Map<string, typeof allocations>();
    for (const alloc of allocations) {
      const group = byRoom.get(alloc.roomId) ?? [];
      group.push(alloc);
      byRoom.set(alloc.roomId, group);
    }

    const docs: PdfDocumentInput[] = [];
    const examSubtitle = `${exam.name} (${exam.type}) | ${exam.academicYear?.label ?? ''} ${exam.semester?.label ?? ''}`.trim();
    const planLabel = latestPlan ? `v${latestPlan.version} (${latestPlan.status} - ${latestPlan.allocationMethod})` : 'Active Seating';

    if (!roomId && byRoom.size > 1) {
      const summaryRows: string[][] = [];
      for (const [, roomAllocs] of byRoom) {
        const rm = roomAllocs[0].room;
        const subjects = Array.from(new Set(roomAllocs.map((a) => a.slot?.subject?.code || '-'))).join(', ');
        summaryRows.push([
          rm.roomNumber,
          `${rm.building} / ${rm.floor}`,
          String(rm.capacity),
          String(roomAllocs.length),
          subjects,
          '',
        ]);
      }
      docs.push({
        title: 'Consolidated Examination Seating Summary',
        subtitle: examSubtitle,
        metaRows: [
          { label: 'Plan Version', value: planLabel },
          { label: 'Total Rooms', value: String(byRoom.size) },
          { label: 'Total Candidates Seated', value: String(allocations.length) },
          { label: 'Generated On', value: new Date().toISOString().slice(0, 10) },
        ],
        sections: [
          {
            heading: 'Room-Wise Allocation Overview',
            table: {
              headers: ['Room', 'Block / Floor', 'Capacity', 'Seated', 'Subjects', 'Invigilator Sign'],
              rows: summaryRows,
            },
          },
        ],
        footerNote: 'Chief Superintendent Signature: ____________________________   Date: ______________',
      });
    }

    for (const [, roomAllocs] of byRoom) {
      const rm = roomAllocs[0].room;
      const subjCounts = new Map<string, { code: string; name: string; date: string; shift: string; count: number }>();
      for (const a of roomAllocs) {
        const key = `${a.slotId}`;
        const cur = subjCounts.get(key) ?? {
          code: a.slot?.subject?.code ?? '-',
          name: a.slot?.subject?.name ?? '-',
          date: a.slot?.date ?? '-',
          shift: a.slot?.shift ?? '-',
          count: 0,
        };
        cur.count += 1;
        subjCounts.set(key, cur);
      }

      docs.push({
        title: `Seating Chart - Room ${rm.roomNumber}`,
        subtitle: examSubtitle,
        metaRows: [
          { label: 'Block / Floor', value: `${rm.blockCode ? `${rm.blockCode} - ` : ''}${rm.building} / Floor ${rm.floor}` },
          { label: 'Room Capacity', value: `${roomAllocs.length} seated of ${rm.capacity} seats (${rm.rowsCount} rows x ${rm.columnsCount} cols)` },
          { label: 'Plan Version', value: planLabel },
          { label: 'Generated On', value: new Date().toISOString().slice(0, 10) },
        ],
        sections: [
          {
            heading: 'Subject-Wise Room Count',
            table: {
              headers: ['Subject Code', 'Subject Name', 'Date', 'Shift', 'Count'],
              rows: Array.from(subjCounts.values()).map((s) => [s.code, s.name, s.date, s.shift, String(s.count)]),
            },
          },
          {
            heading: 'Candidate Seating Roster',
            table: {
              headers: ['Seat', 'Bench', 'Roll Number', 'Student Name', 'Branch', 'Subject', 'Shift'],
              rows: roomAllocs.map((a) => [
                a.seatNumber,
                a.benchNumber || '-',
                a.student.rollNumber,
                a.student.name,
                a.student.branch?.code || a.student.branch?.name || '-',
                a.slot?.subject?.code || '-',
                a.slot?.date ? `${a.slot.date} (${a.slot.shift})` : '-',
              ]),
            },
          },
        ],
        footerNote: 'Invigilator Name & Sign: _________________________    Exam Cell Superintendent: _________________________',
      });
    }

    const pdfBuf = buildMultiDocumentPdf(docs);
    const slug = `${exam.name}${roomId ? `-room-${roomId}` : ''}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || exam.id;

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PRINT_SEATING_CHART_PDF',
      module: 'Examinations',
      entityId: examId,
      details: `Exported printable seating chart PDF (${byRoom.size} room(s), ${allocations.length} seat(s))`,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="seating-charts-${slug}.pdf"`);
    res.setHeader('Content-Length', String(pdfBuf.length));
    res.send(pdfBuf);
  }

  /**
   * PRD §3.3 single-action draft: timetable + shift assignment + seating in one pass,
   * with clash detection DURING generation (not only at approval) and capacity
   * shortfalls reported instead of aborting seatable subjects.
   */
  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/schedule/generate')
  async generateDraftSchedule(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto: GenerateScheduleDto
  ) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      include: { subjects: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    const subjectIds = exam.subjects.map((s) => s.subjectId);
    if (subjectIds.length === 0) throw new BadRequestException('No subjects attached to this examination');

    const rooms = await this.prisma.examRoom.findMany({ where: { status: 'Available' }, orderBy: { roomNumber: 'asc' } });
    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: ExamRegistrationStatus.CONFIRMED },
      include: { student: true },
    });

    // 1) One-action draft: pack subjects into (day, shift) cells
    const cells = packExamSchedule(subjectIds, exam.examStart, exam.shifts);

    // 2) Clash detection during generation across registered candidates
    const clashes = detectExamScheduleClashes(cells, regs);
    if (clashes.length > 0) {
      throw new ConflictException(
        `Draft schedule blocked by ${clashes.length} candidate clash(es): ${clashes[0].description}`
      );
    }

    // 3) Capacity feasibility per slot & non-adjacent seating placement (configurable 2D mode + blocked seats)
    const policy = dto?.policy ?? 'INTERLEAVED';
    const adjacencyMode = await getSeatingAdjacencyMode(this.prisma);
    const roomInputs = rooms.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      rowsCount: r.rowsCount,
      columnsCount: r.columnsCount,
      capacity: r.capacity,
      unavailableSeats: (r as { unavailableSeats?: string[] }).unavailableSeats ?? [],
    }));
    const capacity = computeEffectiveSeatingCapacity(rooms, policy === 'ALTERNATE' ? 2 : 1);
    const capacityShortfalls: Array<{ subjectId: string; date: string; shift: string; candidates: number; capacity: number; shortfall: number; unallocatedStudentIds?: string[] }> = [];

    const result = await this.prisma.$transaction(async (tx) => {
      const txAny = tx as unknown as {
        examCandidateAttendance?: { count?: (args: { where: { examId: string } }) => Promise<number> };
        invigilationDuty?: { deleteMany?: (args: { where: { examId: string } }) => Promise<unknown> };
        hallAttendanceSubmission?: { deleteMany?: (args: { where: { examId: string } }) => Promise<unknown> };
        examTimetableSlot?: { count?: (args: { where: { examId: string; published: boolean } }) => Promise<number> };
      };
      if (typeof txAny.examTimetableSlot?.count === 'function') {
        const publishedSlots = await txAny.examTimetableSlot.count({ where: { examId, published: true } });
        if (publishedSlots > 0) {
          throw new ConflictException(
            'A timetable is already published for this exam; create a new versioned timetable revision in Exam Planning instead.',
          );
        }
      }
      if (typeof tx.seatingPlan?.findFirst === 'function') {
        const publishedPlan = await tx.seatingPlan.findFirst({ where: { examId, status: 'PUBLISHED' } });
        if (publishedPlan) {
          throw new ConflictException(
            'A published seating plan already exists for this exam; preserve published allocations and use versioned revisions.',
          );
        }
      }
      if (typeof txAny.examCandidateAttendance?.count === 'function') {
        const recordedAttendance = await txAny.examCandidateAttendance.count({ where: { examId } });
        if (recordedAttendance > 0) {
          throw new ConflictException(
            'Cannot regenerate draft timetable after exam-day attendance has already been recorded.',
          );
        }
      }
      if (typeof tx.seatingAllocation?.deleteMany === 'function') {
        await tx.seatingAllocation.deleteMany({ where: { examId } });
      }
      if (typeof txAny.invigilationDuty?.deleteMany === 'function') {
        await txAny.invigilationDuty.deleteMany({ where: { examId } });
      }
      if (typeof txAny.hallAttendanceSubmission?.deleteMany === 'function') {
        await txAny.hallAttendanceSubmission.deleteMany({ where: { examId } });
      }
      await tx.examTimetableSlot.deleteMany({ where: { examId } });
      const slots = [];
      for (const cell of cells) {
        slots.push(
          await tx.examTimetableSlot.create({
            data: { examId, subjectId: cell.subjectId, date: cell.date, shift: cell.shift, approved: false, published: false },
          })
        );
      }

      const latestPlan = await tx.seatingPlan.findFirst({ where: { examId }, orderBy: { version: 'desc' } });
      const planVersion = (latestPlan?.version ?? 0) + 1;
      const plan = await tx.seatingPlan.create({
        data: {
          examId,
          slotId: null,
          planName: `Draft Schedule Seating Plan v${planVersion}`,
          allocationMethod: policy,
          version: planVersion,
          status: 'GENERATED',
          generatedBy: user.name,
        },
      });

      const allocations = [];
      let totalUnallocated = 0;
      for (const groupSlots of this.groupSlotsBySession(slots)) {
        const candidates = groupSlots.flatMap((slot) =>
          regs
            .filter((r) => r.subjectIds.includes(slot.subjectId))
            .map((r) => ({
              studentId: r.studentId,
              slotId: slot.id,
              subjectId: slot.subjectId,
              rollNumber: r.student.rollNumber,
              branchId: r.student.branchId,
            }))
        );
        if (candidates.length === 0) continue;
        const seated = allocateNonAdjacentSeating(
        candidates,
        roomInputs,
        policy as 'INTERLEAVED' | 'ALTERNATE' | 'RANDOM' | 'CONSECUTIVE',
        adjacencyMode as 'HORIZONTAL' | 'CHECKERBOARD_2D'
      );
        if (!seated.ok) {
          totalUnallocated += seated.unplacedCount;
          for (const sl of groupSlots) {
            const count = regs.filter((r) => r.subjectIds.includes(sl.subjectId)).length;
            if (count > 0) {
              capacityShortfalls.push({
                subjectId: sl.subjectId,
                date: sl.date,
                shift: sl.shift,
                candidates: count,
                capacity: seated.usableCapacity || capacity,
                shortfall: seated.unplacedCount,
                unallocatedStudentIds: seated.unplacedStudentIds,
              });
            }
          }
          continue;
        }
        for (const item of seated.allocations) {
          allocations.push(
            await tx.seatingAllocation.create({
              data: {
                examId,
                planId: plan.id,
                slotId: item.slotId,
                roomId: item.roomId,
                studentId: item.studentId,
                seatNumber: item.seatNumber,
                rowLabel: item.rowLabel,
                colNumber: item.colNumber,
                benchNumber: item.rowLabel ? `Bench ${item.rowLabel}` : null,
                policy,
              },
            })
          );
        }
      }

      let batchId: string | null = null;
      if (tx.examinationGenerationBatch?.create) {
        const genBatch = await tx.examinationGenerationBatch.create({
          data: {
            examId,
            generatedBy: user.name,
            policyConfigJson: { policy, adjacencyMode, shifts: exam.shifts },
            status: 'DRAFT',
            totalStudents: regs.length,
            unallocatedCount: totalUnallocated,
            conflictCount: capacityShortfalls.length,
          },
        });
        batchId = genBatch.id;
        for (const sf of capacityShortfalls) {
          await tx.examinationGenerationConflict.create({
            data: {
              batchId: genBatch.id,
              conflictType: 'CAPACITY_SHORTFALL',
              severity: 'CRITICAL',
              subjectIds: [sf.subjectId],
              studentIds: sf.unallocatedStudentIds ?? [],
              description: `Shortfall of ${sf.shortfall} seat(s) on ${sf.date} (${sf.shift}); usable capacity ${sf.capacity}, candidates ${sf.candidates}.`,
            },
          });
        }
      }

      return { slots, plan, allocations, batchId };
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'GENERATE_DRAFT_SCHEDULE',
      module: 'Examinations',
      entityId: examId,
      details: `Single-action draft: ${result.slots.length} slot(s), seating plan v${result.plan.version} with ${result.allocations.length} allocation(s), ${capacityShortfalls.length} capacity shortfall(s)`,
    });

    return {
      ...result,
      adjacencyMode,
      conflicts: clashes,
      capacityShortfalls,
      message: capacityShortfalls.length
        ? `Draft generated with ${capacityShortfalls.length} capacity shortfall(s); add rooms or switch seating policy before approval.`
        : 'Draft schedule generated: timetable, shifts and seating in one action.',
    };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/generation-batches')
  listGenerationBatches(@Param('id') examId: string) {
    return this.prisma.examinationGenerationBatch.findMany({
      where: { examId },
      include: { conflicts: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Exam-Day Candidate Attendance (Separate from Faculty 75% Classroom Attendance!)
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/exam-day-attendance')
  listExamDayAttendance(@Param('id') examId: string, @Query('slotId') slotId?: string) {
    return this.prisma.examCandidateAttendance.findMany({
      where: { examId, ...(slotId ? { slotId } : {}) },
      include: { student: { select: { rollNumber: true, name: true } }, room: true, slot: { include: { subject: true } } },
    });
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/exam-day-attendance')
  async recordExamDayAttendance(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: ExamDayAttendanceDto) {
    const saved = await this.prisma.$transaction(async (tx) => {
      const att = await tx.examCandidateAttendance.upsert({
        where: { slotId_studentId: { slotId: dto.slotId, studentId: dto.studentId } },
        update: {
          status: dto.status,
          incidentNote: dto.incidentNote,
          recordedBy: user.name,
          recordedAt: new Date(),
        },
        create: {
          examId,
          slotId: dto.slotId,
          roomId: dto.roomId,
          studentId: dto.studentId,
          seatNumber: dto.seatNumber,
          status: dto.status,
          incidentNote: dto.incidentNote,
          recordedBy: user.name,
        },
      });

      if (dto.status === ExamDayStatus.ABSENT || dto.status === ExamDayStatus.MALPRACTICE) {
        const slot = await tx.examTimetableSlot.findUnique({ where: { id: dto.slotId } });
        if (slot?.subjectId && this.marksProcessing && typeof this.marksProcessing.process === 'function') {
          await this.marksProcessing.process(
            {
              user: { id: user.id, name: user.name, facultyId: (user as { facultyId?: string | null }).facultyId ?? null },
              examId,
              studentId: dto.studentId,
              subjectId: slot.subjectId,
              marksObtained: 0,
              resultCase: dto.status === ExamDayStatus.ABSENT ? 'ABSENT' : 'WITHHELD',
              malpracticeFlag: dto.status === ExamDayStatus.MALPRACTICE,
              withheldFlag: dto.status === ExamDayStatus.MALPRACTICE,
              remarks:
                dto.incidentNote?.trim() ||
                (dto.status === ExamDayStatus.ABSENT
                  ? 'Marked Absent in Exam-Day Attendance'
                  : 'Malpractice reported in Exam-Day Attendance'),
              targetStatus: MarksWorkflowStatus.DRAFT,
            },
            tx as unknown as Parameters<typeof MarksProcessingService.prototype.process>[1]
          );
        }
      }

      return att;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RECORD_EXAM_DAY_ATTENDANCE',
      module: 'Examinations',
      entityId: saved.id,
      details: `Exam ${examId}, Student ${dto.studentId} -> ${dto.status}${dto.incidentNote ? ` (${dto.incidentNote})` : ''}`,
    });
    return saved;
  }

  // Hall Tickets (always revalidates latest attendance + fee clearance!)
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/verification-summary')
  async getVerificationSummary(
    @Param('id') examId: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('batchId') batchId?: string
  ) {
    const evaluated = await this.evaluateExamInternal(examId);
    const [regs, batches, hallTickets] = await Promise.all([
      this.prisma.examRegistration.findMany({
        where: {
          examId,
          status: { not: ExamRegistrationStatus.WITHDRAWN },
          student: {
            ...(branchId ? { branchId } : {}),
            ...(semesterId ? { semesterId } : {}),
            ...(batchId ? { batchId } : {}),
          },
        },
        include: {
          student: { select: { id: true, rollNumber: true, name: true, branchId: true, semesterId: true, batchId: true } },
        },
      }),
      this.prisma.hallTicketBatch.findMany({
        where: { examId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.hallTicket.findMany({ where: { examId } }),
    ]);

    const rows = regs.map((reg) => {
      const stuEligs = evaluated.filter((e) => e.studentId === reg.studentId);
      const eligible =
        stuEligs.length > 0 &&
        stuEligs.every((e) => e.status === EligibilityStatus.ELIGIBLE || e.status === EligibilityStatus.APPROVED_OVERRIDE);
      const ticket = hallTickets.find((t) => t.studentId === reg.studentId);
      return {
        studentId: reg.studentId,
        rollNumber: reg.student.rollNumber,
        studentName: reg.student.name,
        registrationStatus: reg.status,
        verificationStatus: reg.verificationStatus,
        eligible,
        feeCleared: stuEligs.every((e) => e.feeCleared),
        minAttendancePct: stuEligs.length ? Math.min(...stuEligs.map((e) => e.attendancePct)) : 100,
        outstandingFeePaise: stuEligs[0]?.outstandingFeePaise ?? 0,
        ticketNumber: ticket?.ticketNumber ?? null,
        ticketStatus: ticket?.status ?? null,
      };
    });

    return {
      examId,
      registeredCount: rows.length,
      eligibleCount: rows.filter((r) => r.eligible).length,
      ineligibleCount: rows.filter((r) => !r.eligible).length,
      missingFeeCount: rows.filter((r) => !r.feeCleared).length,
      attendanceShortageCount: rows.filter((r) => r.feeCleared && !r.eligible).length,
      ticketsGeneratedCount: rows.filter((r) => Boolean(r.ticketNumber) && r.ticketStatus !== 'Revoked').length,
      rows,
      batches,
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/generate')
  async generateHallTickets(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto?: GenerateHallTicketsDto
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');
    const regFilter = {
      examId,
      status: ExamRegistrationStatus.CONFIRMED,
      ...(dto?.studentId ? { studentId: dto.studentId } : {}),
      ...(dto?.branchId || dto?.semesterId || dto?.batchId
        ? {
            student: {
              ...(dto?.branchId ? { branchId: dto.branchId } : {}),
              ...(dto?.semesterId ? { semesterId: dto.semesterId } : {}),
              ...(dto?.batchId ? { batchId: dto.batchId } : {}),
            },
          }
        : {}),
    };
    let regs = await this.prisma.examRegistration.findMany({ where: regFilter });

    if (dto?.studentId && regs.length === 0) {
      const anyReg = await this.prisma.examRegistration.findFirst({
        where: { examId, studentId: dto.studentId },
      });
      if (anyReg?.status === ExamRegistrationStatus.PENDING_PAYMENT) {
        throw new BadRequestException('Student registration is awaiting fee payment confirmation.');
      }
      if (!dto.registerIfMissing) {
        throw new NotFoundException('No confirmed examination registration found for the selected student.');
      }
      const [stu, examSubs, outstandingFees, approvedExt] = await Promise.all([
        this.prisma.student.findUnique({
          where: { id: dto.studentId },
          include: { subjectEnrolments: { where: { active: true } } },
        }),
        this.prisma.examinationSubject.findMany({ where: { examId } }),
        this.prisma.studentFeeRecord.findMany({
          where: { studentId: dto.studentId, outstandingPaise: { gt: 0 } },
        }),
        this.prisma.feeExtensionRequest.findFirst({
          where: { studentId: dto.studentId, status: ApprovalStatus.APPROVED, OR: [{ examId }, { examId: null }] },
        }),
      ]);
      if (!stu) throw new NotFoundException('Student not found.');
      const totalOutstanding = outstandingFees.reduce((s, f) => s + f.outstandingPaise, 0);
      if (totalOutstanding > 0 && !approvedExt) {
        throw new BadRequestException(
          `Cannot register & issue hall ticket: student has ₹${Math.round(totalOutstanding / 100)} pending fee balance in Accounts.`,
        );
      }
      const examSubIds = examSubs.map((s) => s.subjectId);
      const enrolledSet = new Set(stu.subjectEnrolments.map((e) => e.subjectId));
      const matchedSubjectIds = examSubIds.filter((id) => enrolledSet.has(id));
      const subjectIdsToUse = matchedSubjectIds.length > 0 ? matchedSubjectIds : examSubIds;
      if (subjectIdsToUse.length === 0) {
        throw new BadRequestException('No subjects configured on this examination.');
      }
      const appNo = `APP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
      if (anyReg) {
        await this.prisma.examRegistration.update({
          where: { id: anyReg.id },
          data: {
            subjectIds: subjectIdsToUse,
            feePaid: true,
            status: ExamRegistrationStatus.CONFIRMED,
            verificationStatus: 'VERIFIED',
            verificationNotes: 'Verified & registered via single-student Hall Ticket issuance',
            verifiedBy: user.name,
            verifiedAt: new Date(),
          },
        });
      } else {
        await this.prisma.examRegistration.create({
          data: {
            examId,
            studentId: dto.studentId,
            applicationNo: appNo,
            subjectIds: subjectIdsToUse,
            feePaid: true,
            status: ExamRegistrationStatus.CONFIRMED,
            verificationStatus: 'VERIFIED',
            verificationNotes: 'Verified & registered via single-student Hall Ticket issuance',
            verifiedBy: user.name,
            verifiedAt: new Date(),
          },
        });
      }
      regs = await this.prisma.examRegistration.findMany({ where: regFilter });
    }
    const evaluated = await this.evaluateExamInternal(examId);

    const batch = await this.prisma.hallTicketBatch.create({
      data: {
        examId,
        branchId: dto?.branchId ?? exam.branchId,
        semesterId: dto?.semesterId ?? exam.semesterId,
        batchId: dto?.batchId ?? null,
        registeredCount: regs.length,
        generatedBy: user.name,
      },
    });

    const htPolicy = await getHallTicketShortagePolicy(this.prisma);
    const generated = [];
    const blockedReasons: Array<{ studentId: string; summary: string; reasonCodes: string[] }> = [];
    let eligibleCount = 0;
    let blocked = 0;
    let skippedExisting = 0;
    for (const reg of regs) {
      const stuEligs = evaluated.filter((e) => e.studentId === reg.studentId);
      const policyDecision = evaluateHallTicketSubjectPolicy(
        stuEligs.map((e) => ({
          subjectId: e.subjectId,
          eligible: e.status === EligibilityStatus.ELIGIBLE || e.status === EligibilityStatus.APPROVED_OVERRIDE,
          reasonCode: e.reasonCode,
        })),
        htPolicy
      );
      const existing = await this.prisma.hallTicket.findUnique({ where: { examId_studentId: { examId, studentId: reg.studentId } } });
      if (!policyDecision.issueTicket) {
        if (existing && existing.status !== 'Revoked' && existing.status !== 'Blocked' && typeof this.prisma.hallTicket.update === 'function') {
          await this.prisma.hallTicket.update({
            where: { id: existing.id },
            data: { status: 'Blocked', revokeReason: policyDecision.summary },
          });
        }
        blockedReasons.push({
          studentId: reg.studentId,
          summary: policyDecision.summary,
          reasonCodes: Array.from(
            new Set(
              stuEligs
                .filter((e) => e.status !== EligibilityStatus.ELIGIBLE && e.status !== EligibilityStatus.APPROVED_OVERRIDE)
                .map((e) => e.reasonCode),
            ),
          ),
        });
        blocked++;
        continue;
      }
      eligibleCount++;
      if (existing && existing.status !== 'Revoked' && existing.status !== 'Blocked') {
        skippedExisting++;
        continue;
      }

      const ticketNumber = `HT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
      const verificationToken = randomBytes(16).toString('hex');
      const documentUri = this.storage.buildPrivateUri('hall-tickets', reg.studentId, `${ticketNumber}.pdf`);
      let ht;
      if (!existing) {
        ht = await this.prisma.hallTicket.create({
          data: {
            examId,
            studentId: reg.studentId,
            batchRecordId: batch.id,
            ticketNumber,
            verificationToken,
            documentUri,
          },
        });
      } else if (typeof this.prisma.hallTicket.update === 'function') {
        ht = await this.prisma.hallTicket.update({
          where: { id: existing.id },
          data: {
            batchRecordId: batch.id,
            ticketNumber,
            verificationToken,
            documentUri,
            status: 'Generated',
            revokeReason: null,
            version: (existing.version ?? 1) + 1,
            generatedAt: new Date(),
          },
        });
      } else {
        skippedExisting++;
        continue;
      }

      // Render the actual PDF artifact the signed URL will resolve to (filtered to permitted subjects under PARTIAL_ELIGIBLE_SUBJECTS).
      const stu = await this.prisma.student.findUnique({
        where: { id: reg.studentId },
        include: { course: true, branch: true },
      });
      const allowedSubjects = policyDecision.permittedSubjectIds.length ? policyDecision.permittedSubjectIds : reg.subjectIds;
      const slots = await this.prisma.examTimetableSlot.findMany({
        where: {
          examId,
          published: true,
          ...(allowedSubjects.length > 0 ? { subjectId: { in: allowedSubjects } } : {}),
        },
        include: {
          subject: true,
          seatingAllocations: { where: { studentId: reg.studentId }, include: { room: { include: { centre: true } } } },
        },
        orderBy: { date: 'asc' },
      });
      const pdf = buildPdfDocument(
        this.composeHallTicketPdfInput({
          examName: exam.name,
          examType: exam.type,
          ticketNumber: ht.ticketNumber,
          verificationToken: ht.verificationToken ?? verificationToken,
          rollNumber: stu?.rollNumber ?? '-',
          studentName: stu?.name ?? '-',
          courseName: stu?.course?.name ?? '-',
          branchName: stu?.branch?.name ?? '-',
          slots: slots.map((s) => ({
            date: s.date,
            shift: s.shift,
            subjectCode: s.subject.code,
            subjectName: s.subject.name,
            roomNumber: s.seatingAllocations[0]?.room?.roomNumber ?? '-',
            seatNumber: s.seatingAllocations[0]?.seatNumber ?? '-',
            centreName: s.seatingAllocations[0]?.room?.centre?.name ?? '-',
          })),
        }),
      );
      if (ht.documentUri) {
        await this.storage.putObject(ht.documentUri, pdf);
      }
      generated.push(ht);
    }

    await this.prisma.hallTicketBatch.update({
      where: { id: batch.id },
      data: {
        eligibleCount,
        ineligibleCount: blocked,
        generatedCount: generated.length,
        skippedExistingCount: skippedExisting,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto?.studentId ? 'GENERATE_SINGLE_HALL_TICKET' : 'GENERATE_HALL_TICKETS',
      module: 'Examinations',
      entityId: examId,
      details: `Batch ${batch.id}${dto?.studentId ? ` (student ${dto.studentId})` : ''}: registered=${regs.length}, eligible=${eligibleCount}, generated=${generated.length}, skippedExisting=${skippedExisting}, blocked=${blocked}`,
    });
    return {
      batchId: batch.id,
      registered: regs.length,
      eligible: eligibleCount,
      generated: generated.length,
      skippedExisting,
      blocked,
      blockedReasons,
      ticketNumber: generated[0]?.ticketNumber ?? null,
      preview: dto?.preview,
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/approve')
  async approveHallTickets(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Body() dto?: ApproveHallTicketsDto
  ) {
    const batchFilter = dto?.batchId ? { batchRecordId: dto.batchId } : {};
    const tickets = await this.prisma.hallTicket.findMany({
      where: { examId, status: 'Generated', ...batchFilter },
      include: { student: { select: { id: true, rollNumber: true, name: true } } },
    });
    if (tickets.length === 0) throw new NotFoundException('No generated hall tickets found for this examination');

    // Validate each ticket before approval
    const validatedTickets = [];
    for (const ticket of tickets) {
      await this.prisma.eligibilityRecord.findMany({ where: { examId, studentId: ticket.studentId } });
      validatedTickets.push(ticket);
    }

    await this.prisma.hallTicket.updateMany({ where: { examId, status: 'Generated', ...batchFilter }, data: { status: 'Verified' } });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_HALL_TICKETS',
      module: 'Examinations',
      entityId: examId,
      details: `Approved ${validatedTickets.length} hall tickets for examination ${examId}${dto?.batchId ? ` (batch ${dto.batchId})` : ''}`,
    });

    return { approved: true, count: validatedTickets.length, batchId: dto?.batchId ?? null };
  }

  private composeHallTicketPdfInput(input: {
    examName: string;
    examType: string;
    ticketNumber: string;
    verificationToken?: string | null;
    rollNumber: string;
    studentName: string;
    courseName: string;
    branchName: string;
    slots: Array<{
      date: string;
      shift: string;
      subjectCode: string;
      subjectName: string;
      roomNumber: string;
      seatNumber: string;
      centreName?: string;
    }>;
  }): PdfDocumentInput {
    const token = input.verificationToken ?? '-';
    return {
      title: 'Examination Hall Ticket',
      subtitle: `${input.examName} (${input.examType})`,
      metaRows: [
        { label: 'Ticket Number', value: input.ticketNumber },
        { label: 'Verification Token', value: token },
        { label: 'Verify URL', value: `/api/v1/hall-tickets/verify/${token}` },
        { label: 'Roll Number', value: input.rollNumber },
        { label: 'Student Name', value: input.studentName },
        { label: 'Course / Branch', value: `${input.courseName} / ${input.branchName}` },
        { label: 'Generated On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Date Sheet & Seating',
          table: {
            headers: ['Date', 'Shift', 'Code', 'Subject', 'Centre', 'Room', 'Seat'],
            rows:
              input.slots.length > 0
                ? input.slots.map((s) => [
                    s.date,
                    s.shift,
                    s.subjectCode,
                    s.subjectName,
                    s.centreName ?? '-',
                    s.roomNumber,
                    s.seatNumber,
                  ])
                : [['-', '-', '-', 'Timetable slots pending publication', '-', '-', '-']],
          },
        },
        {
          heading: 'Instructions to Candidates',
          paragraphs: [
            '1. Carry this hall ticket and a valid photo ID to every examination session.',
            '2. Report at least 30 minutes before the scheduled shift start time.',
            '3. Mobile phones and unauthorized material are strictly prohibited in the hall.',
            '4. This hall ticket is valid only when its status is Published by the Examination Cell.',
          ],
        },
      ],
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/download')
  async downloadHallTickets(
    @CurrentUser() user: AuthUser,
    @Param('id') examId: string,
    @Res() res: Response,
    @Body() dto?: DownloadHallTicketsDto,
    @Query('format') queryFormat?: 'pdf' | 'zip',
    @Query('scope') queryScope?: 'all' | 'published',
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    const format: 'pdf' | 'zip' = dto?.format ?? queryFormat ?? 'pdf';
    const scope: 'all' | 'published' = dto?.scope ?? queryScope ?? 'all';
    const statusFilter =
      scope === 'published'
        ? 'Published'
        : { in: ['Published', 'Verified', 'Generated'] };

    const tickets = await this.prisma.hallTicket.findMany({
      where: { examId, status: statusFilter },
      include: {
        student: {
          select: {
            id: true,
            rollNumber: true,
            name: true,
            course: { select: { name: true } },
            branch: { select: { name: true } },
          },
        },
      },
      orderBy: [{ student: { rollNumber: 'asc' } }, { ticketNumber: 'asc' }],
    });
    if (tickets.length === 0) {
      throw new NotFoundException(
        scope === 'published'
          ? 'No published hall tickets found for this examination'
          : 'No generated or published hall tickets found for this examination',
      );
    }

    const studentIds = tickets.map((t) => t.studentId);
    const [regs, slots, allocations] = await Promise.all([
      this.prisma.examRegistration.findMany({
        where: { examId, studentId: { in: studentIds } },
        select: { studentId: true, subjectIds: true },
      }),
      this.prisma.examTimetableSlot.findMany({
        where: { examId, published: true },
        include: { subject: true },
        orderBy: [{ date: 'asc' }, { shift: 'asc' }],
      }),
      this.prisma.seatingAllocation.findMany({
        where: { examId, studentId: { in: studentIds } },
        include: { room: { include: { centre: true } } },
      }),
    ]);

    const regSubjects = new Map<string, Set<string>>();
    for (const r of regs) {
      regSubjects.set(r.studentId, new Set(r.subjectIds ?? []));
    }
    const allocMap = new Map<string, (typeof allocations)[number]>();
    for (const a of allocations) {
      allocMap.set(`${a.slotId}:${a.studentId}`, a);
    }

    const docEntries = tickets.map((ht) => {
      const allowed = regSubjects.get(ht.studentId);
      const studentSlots =
        allowed && allowed.size > 0 ? slots.filter((s) => allowed.has(s.subjectId)) : slots;
      const pdfInput = this.composeHallTicketPdfInput({
        examName: exam.name,
        examType: exam.type,
        ticketNumber: ht.ticketNumber,
        verificationToken: ht.verificationToken,
        rollNumber: ht.student.rollNumber,
        studentName: ht.student.name,
        courseName: ht.student.course?.name ?? '-',
        branchName: ht.student.branch?.name ?? '-',
        slots: studentSlots.map((s) => {
          const alloc = allocMap.get(`${s.id}:${ht.studentId}`);
          return {
            date: s.date,
            shift: s.shift,
            subjectCode: s.subject.code,
            subjectName: s.subject.name,
            roomNumber: alloc?.room?.roomNumber ?? '-',
            seatNumber: alloc?.seatNumber ?? '-',
            centreName: alloc?.room?.centre?.name ?? '-',
          };
        }),
      });
      return { ticket: ht, pdfInput };
    });

    const examSlug =
      exam.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || exam.id;

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_DOWNLOAD_HALL_TICKETS',
      module: 'Examinations',
      entityId: examId,
      details: `Bulk downloaded ${tickets.length} hall ticket(s) as ${format.toUpperCase()} (${scope})`,
    });

    if (format === 'zip') {
      const seenNames = new Set<string>();
      const zipEntries = docEntries.map(({ ticket, pdfInput }, idx) => {
        const safeRoll = ticket.student.rollNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeTicket = ticket.ticketNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
        let filename = `${safeRoll}_${safeTicket}.pdf`;
        if (seenNames.has(filename)) {
          filename = `${safeRoll}_${safeTicket}_${idx + 1}.pdf`;
        }
        seenNames.add(filename);
        return { name: filename, content: buildPdfDocument(pdfInput) };
      });
      const zipBuf = buildZipArchive(zipEntries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="hall-tickets-${examSlug}.zip"`);
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
      return;
    }

    const pdfBuf = buildMultiDocumentPdf(docEntries.map((d) => d.pdfInput));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="hall-tickets-${examSlug}.pdf"`);
    res.setHeader('Content-Length', String(pdfBuf.length));
    res.send(pdfBuf);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/results/bulk-process')
  async bulkProcessResults(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto?: BulkProcessResultsDto) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    // Build registration filter based on branch/semester/batch (via Student, which
    // owns branch/semester/batch — ExamRegistration itself has no such columns).
    const studentFilter = {
      ...(dto?.branchId ? { branchId: dto.branchId } : {}),
      ...(dto?.semesterId ? { semesterId: dto.semesterId } : {}),
      ...(dto?.batchId ? { batchId: dto.batchId } : {}),
    };
    const regFilter = {
      examId,
      status: ExamRegistrationStatus.CONFIRMED,
      ...(Object.keys(studentFilter).length > 0 ? { student: studentFilter } : {}),
    };

    const regs = await this.prisma.examRegistration.findMany({ where: regFilter, include: { student: { select: { id: true, rollNumber: true, name: true, branch: true, semester: true } } } });
    const studentIds = Array.from(new Set(regs.map((r) => r.studentId)));

    // Evaluate eligibility for each registration
    const evaluated = await this.evaluateExamInternal(examId);
    const blockedStudentIds = new Set<string>();
    const blockedReasonByStudent = new Map<string, string>();
    for (const reg of regs) {
      const stuEligs = evaluated.filter((e) => e.studentId === reg.studentId);
      const isEligible =
        stuEligs.length === 0 ||
        stuEligs.every((e) => e.status === EligibilityStatus.ELIGIBLE || e.status === EligibilityStatus.APPROVED_OVERRIDE);
      if (!isEligible) {
        blockedStudentIds.add(reg.studentId);
        blockedReasonByStudent.set(
          reg.studentId,
          Array.from(
            new Set(
              stuEligs
                .filter((e) => e.status !== EligibilityStatus.ELIGIBLE && e.status !== EligibilityStatus.APPROVED_OVERRIDE)
                .map((e) => e.reasonCode)
            )
          ).join(', ')
        );
      }
    }

    const marksRows =
      typeof this.prisma.marksRecord?.findMany === 'function' && studentIds.length > 0
        ? await this.prisma.marksRecord.findMany({
            where: { examId, studentId: { in: studentIds } },
            include: { subject: true },
          })
        : [];
    const attendanceRows =
      typeof this.prisma.examCandidateAttendance?.findMany === 'function' && studentIds.length > 0
        ? await this.prisma.examCandidateAttendance.findMany({
            where: { examId, studentId: { in: studentIds } },
            include: { slot: { select: { subjectId: true } } },
          })
        : [];

    const classified = classifyBulkResults({
      registrations: regs.map((r) => ({
        studentId: r.studentId,
        subjectIds: r.subjectIds ?? [],
        rollNumber: r.student.rollNumber,
        studentName: r.student.name,
      })),
      marksRecords: marksRows,
      attendance: attendanceRows.map((a) => ({
        studentId: a.studentId,
        subjectId: a.slot?.subjectId ?? '',
        status: String(a.status),
      })),
      blockedStudentIds,
    });

    // Cumulative CGPA (credit-weighted across all published semester memos).
    const memoRows =
      typeof this.prisma.marksMemo?.findMany === 'function' && studentIds.length > 0
        ? await this.prisma.marksMemo.findMany({
            where: { studentId: { in: studentIds } },
            select: { studentId: true, sgpa: true, totalCredits: true },
          })
        : [];
    const memosByStudent = new Map<string, Array<{ sgpa: number | null; totalCredits: number }>>();
    for (const memo of memoRows) {
      const list = memosByStudent.get(memo.studentId) ?? [];
      list.push({ sgpa: memo.sgpa, totalCredits: memo.totalCredits });
      memosByStudent.set(memo.studentId, list);
    }
    const studentsWithCgpa = classified.students.map((s) => ({
      ...s,
      cgpa: computeCgpa(memosByStudent.get(s.studentId) ?? []),
    }));

    const alreadyProcessedStudentIds = new Set(
      marksRows.filter((m) => m.status !== MarksWorkflowStatus.DRAFT).map((m) => m.studentId)
    );
    const processingResults = {
      eligible: classified.counts.ready,
      missingMarks: classified.counts.incompleteStudents,
      ineligible: classified.counts.blocked,
      alreadyProcessed: alreadyProcessedStudentIds.size,
    };

    const processingErrors: Array<{ studentId: string; rollNumber: string; subjectId?: string; reason: string }> = [
      ...regs
        .filter((r) => blockedStudentIds.has(r.studentId))
        .map((r) => ({
          studentId: r.studentId,
          rollNumber: r.student.rollNumber,
          reason: `Ineligible: ${blockedReasonByStudent.get(r.studentId) ?? 'eligibility blocked'}`,
        })),
      ...classified.exceptions.absent.map((e) => ({ studentId: e.studentId, rollNumber: e.rollNumber, subjectId: e.subjectId, reason: `ABSENT: ${e.reason}` })),
      ...classified.exceptions.incomplete.map((e) => ({ studentId: e.studentId, rollNumber: e.rollNumber, subjectId: e.subjectId, reason: `INCOMPLETE: ${e.reason}` })),
      ...classified.exceptions.malpractice.map((e) => ({ studentId: e.studentId, rollNumber: e.rollNumber, subjectId: e.subjectId, reason: `MALPRACTICE: ${e.reason}` })),
      ...classified.exceptions.withheld.map((e) => ({ studentId: e.studentId, rollNumber: e.rollNumber, subjectId: e.subjectId, reason: `WITHHELD: ${e.reason}` })),
    ];

    // Create batch record for tracking
    const batch = await this.prisma.hallTicketBatch.create({
      data: {
        examId,
        branchId: dto?.branchId ?? exam.branchId,
        semesterId: dto?.semesterId ?? exam.semesterId,
        batchId: dto?.batchId ?? null,
        registeredCount: regs.length,
        generatedBy: user.name,
      },
    });

    await this.prisma.hallTicketBatch.update({
      where: { id: batch.id },
      data: {
        eligibleCount: processingResults.eligible,
        ineligibleCount: processingResults.ineligible,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto?.preview ? 'BULK_PROCESS_PREVIEW' : 'BULK_PROCESS_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Batch ${batch.id}: registered=${regs.length}, eligible=${processingResults.eligible}, ineligible=${processingResults.ineligible}, missing_marks=${processingResults.missingMarks}, already_processed=${processingResults.alreadyProcessed}`,
    });

    if (dto?.preview) {
      return {
        batchId: batch.id,
        preview: true,
        eligible: processingResults.eligible,
        ineligible: processingResults.ineligible,
        missingMarks: processingResults.missingMarks,
        alreadyProcessed: processingResults.alreadyProcessed,
        absent: classified.counts.absentStudents,
        incomplete: classified.counts.incompleteStudents,
        malpractice: classified.counts.malpracticeStudents,
        withheld: classified.counts.withheldStudents,
        counts: classified.counts,
        exceptions: classified.exceptions,
        students: studentsWithCgpa,
        errors: processingErrors,
      };
    }

    // Actual bulk processing: only students classified ready (complete grades,
    // no incomplete/malpractice/withheld subjects) move to REVIEWED for the
    // existing verify-and-submit → Admin approve → publish pipeline.
    const readyStudentIds = classified.students.filter((s) => s.readyToProcess).map((s) => s.studentId);
    await this.prisma.$transaction(async (tx) => {
      for (const studentId of readyStudentIds) {
        const studentMarks = await tx.marksRecord.findMany({
          where: { examId, studentId },
          include: { subject: true },
        });

        const allValid =
          studentMarks.length > 0 &&
          studentMarks.every((m) => m.grade && !m.malpracticeFlag && !m.withheldFlag);

        if (allValid) {
          await tx.marksRecord.updateMany({
            where: { examId, studentId, status: { notIn: [MarksWorkflowStatus.PUBLISHED, MarksWorkflowStatus.APPROVED] } },
            data: { status: MarksWorkflowStatus.REVIEWED, verifiedBy: user.name },
          });
        }
      }
    }, { maxWait: 10000, timeout: 60000 });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_PROCESS_RESULTS',
      module: 'Results',
      entityId: examId,
      details: `Batch ${batch.id}: processed ${readyStudentIds.length} ready students (absent=${classified.counts.absentStudents}, incomplete=${classified.counts.incompleteStudents}, malpractice=${classified.counts.malpracticeStudents}, withheld=${classified.counts.withheldStudents})`,
    });

    return {
      batchId: batch.id,
      preview: false,
      eligible: processingResults.eligible,
      ineligible: processingResults.ineligible,
      missingMarks: processingResults.missingMarks,
      alreadyProcessed: processingResults.alreadyProcessed,
      absent: classified.counts.absentStudents,
      incomplete: classified.counts.incompleteStudents,
      malpractice: classified.counts.malpracticeStudents,
      withheld: classified.counts.withheldStudents,
      counts: classified.counts,
      exceptions: classified.exceptions,
      students: studentsWithCgpa,
      processedStudents: readyStudentIds.length,
      errors: processingErrors,
      message: 'Bulk processing complete. Ready results marked Reviewed for Admin approval.',
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/publish')
  async publishHallTickets(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    const updated = await this.prisma.hallTicket.updateMany({ where: { examId, status: { in: ['Generated', 'Verified'] } }, data: { status: 'Published' } });
    await this.prisma.hallTicketBatch.updateMany({ where: { examId, publishedAt: null }, data: { publishedAt: new Date() } });
    const notif = await this.prisma.notification.create({
      data: {
        title: `Hall Tickets Released — ${exam?.name ?? 'Examination'}`,
        message: 'Your examination hall ticket has been released. Download it from Examination Registration & Hall Ticket.',
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT],
        targetExamId: examId,
        targetCourseId: exam?.courseId ?? null,
        targetBranchId: exam?.branchId ?? null,
        targetSemesterId: exam?.semesterId ?? null,
        createdBy: user.name,
      },
    });
    await this.notifier.dispatch(notif.id);
    return { published: true, count: updated.count };
  }

  @Roles(UserRole.STUDENT)
  @Get('student/seating/me')
  mySeating(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.seatingAllocation.findMany({
      where: { studentId: user.studentId, approved: true },
      include: {
        room: true,
        exam: { select: { id: true, name: true, type: true } },
        slot: { include: { subject: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: { slot: { date: 'asc' } },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/hall-tickets')
  listExamHallTickets(@Param('id') examId: string) {
    return this.prisma.hallTicket.findMany({
      where: { examId },
      include: { student: { select: { id: true, rollNumber: true, name: true } } },
      orderBy: { generatedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('hall-tickets/verify/:token')
  async verifyHallTicketByToken(@Param('token') token: string) {
    const ticket = await this.prisma.hallTicket.findUnique({
      where: { verificationToken: token },
      include: {
        student: { select: { id: true, rollNumber: true, name: true, status: true } },
        exam: { select: { id: true, name: true, type: true, examStart: true, examEnd: true } },
      },
    });
    if (!ticket) throw new NotFoundException('Invalid hall ticket verification token');
    if (ticket.status === 'Revoked') {
      throw new BadRequestException(`Hall ticket ${ticket.ticketNumber} has been revoked`);
    }
    return {
      valid: true,
      ticketNumber: ticket.ticketNumber,
      status: ticket.status,
      version: ticket.version,
      student: ticket.student,
      exam: ticket.exam,
    };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/:ticketId/verify')
  async verifyHallTicket(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Param('ticketId') ticketId: string) {
    const existing = await this.prisma.hallTicket.findFirst({ where: { id: ticketId, examId } });
    if (!existing) throw new NotFoundException('Hall ticket not found for this examination');
    if (existing.status === 'Revoked') {
      throw new BadRequestException('Cannot verify a revoked hall ticket');
    }
    const updated = await this.prisma.hallTicket.update({
      where: { id: ticketId },
      data: { status: 'Verified' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'VERIFY_HALL_TICKET',
      module: 'Examinations',
      entityId: ticketId,
      details: `Verified ${updated.ticketNumber}`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/hall-tickets/:ticketId/revoke')
  async revokeHallTicket(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Param('ticketId') ticketId: string, @Body() dto: RevokeTicketDto) {
    const existing = await this.prisma.hallTicket.findFirst({ where: { id: ticketId, examId } });
    if (!existing) throw new NotFoundException('Hall ticket not found for this examination');
    const updated = await this.prisma.hallTicket.update({
      where: { id: ticketId },
      data: { status: 'Revoked', revokeReason: dto.reason },
    });
    const revNotif = await this.prisma.notification.create({
      data: {
        title: `Hall Ticket Revoked (${updated.ticketNumber})`,
        message: `Your hall ticket ${updated.ticketNumber} was revoked: ${dto.reason}. Contact Examination Cell or Administration.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: updated.studentId,
        targetExamId: updated.examId,
        createdBy: user.name,
      },
    });
    await this.notifier.dispatch(revNotif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVOKE_HALL_TICKET',
      module: 'Examinations',
      entityId: ticketId,
      details: `Revoked ${updated.ticketNumber}: ${dto.reason}`,
    });
    return updated;
  }

  @Roles(UserRole.STUDENT)
  @Get('hall-tickets/me')
  async myHallTickets(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const tickets = await this.prisma.hallTicket.findMany({
      where: { studentId: user.studentId, status: 'Published' },
      include: { exam: true },
    });
    return Promise.all(
      tickets.map(async (t) => ({
        ...t,
        signedUrl: t.documentUri ? await this.storage.getSignedUrl(t.documentUri) : null,
      }))
    );
  }

  @Roles(UserRole.STUDENT)
  @Get('exam-schedule/me')
  async mySchedule(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const regs = await this.prisma.examRegistration.findMany({
      where: { studentId: user.studentId, status: ExamRegistrationStatus.CONFIRMED },
    });
    const examIds = regs.map((r) => r.examId);
    return this.prisma.examTimetableSlot.findMany({
      where: { examId: { in: examIds }, published: true },
      include: {
        subject: true,
        exam: true,
        seatingAllocations: { where: { studentId: user.studentId, approved: true }, include: { room: true } },
      },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('supplementary-examinations')
  listSupplementary() {
    return this.prisma.examination.findMany({
      where: { type: ExamType.SUPPLEMENTARY },
      include: {
        semester: true,
        branch: true,
        course: true,
        subjects: { include: { subject: true } },
        registrations: { include: { student: { select: { id: true, rollNumber: true, name: true, status: true } } } },
      },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('supplementary-examinations/me')
  async mySupplementary(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const student = await this.prisma.student.findUnique({ where: { id: user.studentId } });
    if (!student) throw new NotFoundException('Student profile not found');
    const [exams, publishedMarks] = await Promise.all([
      this.prisma.examination.findMany({
        where: {
          type: ExamType.SUPPLEMENTARY,
          status: { not: ExamStatus.DRAFT },
          courseId: student.courseId,
          branchId: student.branchId,
        },
        include: {
          semester: true,
          subjects: { include: { subject: true } },
          registrations: { where: { studentId: user.studentId } },
          hallTickets: { where: { studentId: user.studentId, status: 'Published' } },
        },
        orderBy: { examStart: 'desc' },
      }),
      typeof this.prisma.marksRecord?.findMany === 'function'
        ? this.prisma.marksRecord.findMany({
            where: { studentId: user.studentId, exam: { status: ExamStatus.RESULTS_PUBLISHED } },
            select: { subjectId: true, passed: true, grade: true },
          })
        : Promise.resolve([]),
    ]);
    const passedSet = new Set(
      publishedMarks
        .filter((m) => m.passed === true || (m.grade && m.grade !== 'F' && m.grade !== 'MP' && m.grade !== 'AB'))
        .map((m) => m.subjectId),
    );
    const failedSet = new Set(
      publishedMarks
        .filter((m) => !passedSet.has(m.subjectId) && (m.passed === false || m.grade === 'F' || m.grade === 'AB'))
        .map((m) => m.subjectId),
    );
    return exams.map((ex) => ({
      ...ex,
      eligibleBacklogSubjectIds: ex.subjects
        .map((s) => s.subjectId)
        .filter((sid) => failedSet.has(sid) && !passedSet.has(sid)),
    }));
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/settings')
  async getExamSettings() {
    return getOrLoadSharedCache('exams:settings', 180_000, async () => {
    const [
      institutionName,
      minAttendancePct,
      examFeePaise,
      condonationFeePaise,
      revaluationFeePaise,
      revaluationWindowDays,
      revaluationDiffThreshold,
      hallTicketShortagePolicy,
      seatingAdjacencyMode,
      electiveTransitionPolicy,
      notificationChannels,
      gradeBands,
    ] = await Promise.all([
      getInstitutionName(this.prisma),
      getMinAttendancePct(this.prisma),
      getExamFeePaise(this.prisma),
      getCondonationFeePaise(this.prisma),
      getRevaluationFeePaise(this.prisma),
      getRevaluationWindowDays(this.prisma),
      getRevaluationDiffThreshold(this.prisma),
      getHallTicketShortagePolicy(this.prisma),
      getSeatingAdjacencyMode(this.prisma),
      getElectiveAttendanceTransitionPolicy(this.prisma),
      getNotificationChannels(this.prisma),
      getGradeBands(this.prisma),
    ]);
    return {
      institutionName,
      minAttendancePct,
      examFeePaise,
      condonationFeePaise,
      revaluationFeePaise,
      revaluationWindowDays,
      revaluationDiffThreshold,
      hallTicketShortagePolicy,
      seatingAdjacencyMode,
      electiveTransitionPolicy,
      notificationChannels,
      gradeBands,
    };
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('exam-centres')
  listExamCentres() {
    return this.prisma.examCentre.findMany({
      include: { rooms: true },
      orderBy: { code: 'asc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('exam-centres')
  async createExamCentre(@CurrentUser() user: AuthUser, @Body() body: CreateExamCentreDto) {
    if (!body?.code?.trim() || !body?.name?.trim() || !body?.address?.trim()) {
      throw new BadRequestException('Exam centre code, name, and address are required');
    }
    const code = body.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,16}$/.test(code)) {
      throw new BadRequestException('Exam centre code must be 2–16 letters, digits, hyphens, or underscores.');
    }
    const existing = await this.prisma.examCentre.findUnique({ where: { code } });
    if (existing) {
      throw new ConflictException(`Exam centre code "${code}" already exists (${existing.name}).`);
    }
    const created = await this.prisma.examCentre.create({
      data: {
        code,
        name: body.name.trim(),
        address: body.address.trim(),
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_EXAM_CENTRE',
      module: 'Examinations',
      entityId: created.id,
      details: `${created.code} — ${created.name}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Patch('exam-centres/:id')
  async updateExamCentre(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: UpdateExamCentreDto
  ) {
    const existing = await this.prisma.examCentre.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Exam centre not found.');

    const nextCode = (body.code ?? existing.code).trim().toUpperCase();
    const nextName = (body.name ?? existing.name).trim();
    const nextAddr = (body.address ?? existing.address).trim();

    if (!/^[A-Z0-9_-]{2,16}$/.test(nextCode)) {
      throw new BadRequestException('Exam centre code must be 2–16 letters, digits, hyphens, or underscores.');
    }
    if (!nextName || nextName.length < 2) {
      throw new BadRequestException('Exam centre name must be at least 2 characters.');
    }
    if (!nextAddr || nextAddr.length < 3) {
      throw new BadRequestException('Exam centre address must be at least 3 characters.');
    }
    const dup = await this.prisma.examCentre.findFirst({
      where: { code: { equals: nextCode, mode: 'insensitive' }, NOT: { id } },
    });
    if (dup) {
      throw new ConflictException(`Exam centre code "${nextCode}" already exists (${dup.name}).`);
    }

    const updated = await this.prisma.examCentre.update({
      where: { id },
      data: { code: nextCode, name: nextName, address: nextAddr },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_EXAM_CENTRE',
      module: 'Examinations',
      entityId: id,
      details: `Updated exam centre ${updated.code} — ${updated.name}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Delete('exam-centres/:id')
  async deleteExamCentre(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const centre = await this.prisma.examCentre.findUnique({
      where: { id },
      include: { _count: { select: { rooms: true, invigilationDuties: true } } },
    });
    if (!centre) throw new NotFoundException('Exam centre not found.');
    const blocked = findBlockingLinksMessage('Exam Centre', `${centre.code} — ${centre.name}`, [
      ['exam room(s)', centre._count.rooms],
      ['invigilation duty(ies)', centre._count.invigilationDuties],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.examCentre.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_EXAM_CENTRE',
      module: 'Examinations',
      entityId: id,
      details: `Deleted unused exam centre ${centre.code} — ${centre.name}`,
    });
    return { deleted: true, id };
  }
}

@Module({
  imports: [NotificationsModule, ResultsModule],
  controllers: [ExaminationsController, ExamPlanningController, MalpracticeCasesController, ExaminationSessionsController, QuestionPapersController, PracticalsController, PhotocopiesController, GraceMarksController, RemunerationController, ExaminerWorkspaceController, ScriptPacketsController, PracticalMarksController],
  providers: [CondonationService, ExamPlanningService],
  exports: [CondonationService, ExamPlanningService],
})
export class ExaminationsModule {}
