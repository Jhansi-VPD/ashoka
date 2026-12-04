import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AttendanceStatus,
  CondonationStatus,
  EligibilityStatus,
  ExamDayStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  FeeCategory,
  NotificationType,
  Prisma,
  SessionStatus,
  StudentStatus,
  UserRole,
} from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeEffectiveSeatingCapacity, computeGridSeat, computeWeightedSessionTotals, DEFAULT_ATTENDANCE_WEIGHTS, detectExamScheduleClashes, packExamSchedule } from '../common/domain.util';
import { buildPdfDocument } from '../common/pdf.util';
import { getCondonationFeePaise, getExamFeePaise, getMinAttendancePct } from '../common/settings.util';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateExamDto {
  @IsString() name!: string;
  @IsEnum(ExamType) type!: ExamType;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsArray() subjectIds!: string[];
  @IsString() regStart!: string;
  @IsString() regEnd!: string;
  @IsString() examStart!: string;
  @IsString() examEnd!: string;
  @IsOptional() @IsArray() shifts?: string[];
  @IsOptional() @IsInt() minAttendancePct?: number;
  @IsOptional() @IsBoolean() condonationAllowed?: boolean;
  @IsOptional() @IsInt() examFeePaise?: number;
  @IsOptional() @IsInt() condonationFeePaise?: number;
}

class RegisterExamDto {
  @IsArray() subjectIds!: string[];
}

class ExamNotifDto {
  @IsString() title!: string;
  @IsString() message!: string;
}

class CreateRoomDto {
  @IsString() roomNumber!: string;
  @IsString() building!: string;
  @IsOptional() @IsString() floor?: string;
  @IsOptional() @IsInt() rowsCount?: number;
  @IsOptional() @IsInt() columnsCount?: number;
  @IsInt() capacity!: number;
  @IsOptional() @IsBoolean() accessible?: boolean;
  @IsOptional() @IsString() status?: string;
}

class UpdateRoomDto {
  @IsOptional() @IsString() floor?: string;
  @IsOptional() @IsInt() rowsCount?: number;
  @IsOptional() @IsInt() columnsCount?: number;
  @IsOptional() @IsInt() capacity?: number;
  @IsOptional() @IsString() status?: string;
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

class RevokeTicketDto {
  @IsString() reason!: string;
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
    private readonly condonation: CondonationService
  ) {}

  @Get('examinations')
  listExams(@Query('type') type?: ExamType) {
    return this.prisma.examination.findMany({
      where: { ...(type ? { type } : {}) },
      include: { subjects: { include: { subject: true } }, semester: true, branch: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations')
  async createExam(@CurrentUser() user: AuthUser, @Body() dto: CreateExamDto) {
    const [defaultMinPct, defaultExamFeePaise, defaultCondonationFeePaise] = await Promise.all([
      getMinAttendancePct(this.prisma),
      getExamFeePaise(this.prisma),
      getCondonationFeePaise(this.prisma),
    ]);
    const exam = await this.prisma.examination.create({
      data: {
        name: dto.name,
        type: dto.type,
        academicYearId: dto.academicYearId,
        semesterId: dto.semesterId,
        courseId: dto.courseId,
        branchId: dto.branchId,
        regStart: dto.regStart,
        regEnd: dto.regEnd,
        examStart: dto.examStart,
        examEnd: dto.examEnd,
        shifts: dto.shifts ?? ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'],
        minAttendancePct: dto.type === ExamType.SUPPLEMENTARY ? 0 : dto.minAttendancePct ?? defaultMinPct,
        condonationAllowed: dto.condonationAllowed ?? dto.type === ExamType.REGULAR,
        examFeePaise: dto.examFeePaise ?? defaultExamFeePaise,
        condonationFeePaise: dto.condonationFeePaise ?? defaultCondonationFeePaise,
        status: ExamStatus.REGISTRATION_OPEN,
        subjects: { create: dto.subjectIds.map((subjectId) => ({ subjectId })) },
      },
      include: { subjects: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_EXAMINATION',
      module: 'Examinations',
      entityId: exam.id,
      details: `${exam.type}: ${exam.name}`,
    });
    return exam;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Patch('examinations/:id')
  updateStatus(@Param('id') id: string, @Body('status') status: ExamStatus) {
    return this.prisma.examination.update({ where: { id }, data: { status } });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/notifications')
  async publishNotification(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ExamNotifDto) {
    const exam = await this.prisma.examination.findUnique({ where: { id } });
    if (!exam) throw new NotFoundException('Examination not found');
    return this.prisma.notification.create({
      data: {
        title: dto.title,
        message: dto.message,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT, UserRole.EXAMINATION],
        createdBy: user.name,
      },
    });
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
    if (exam.status !== ExamStatus.REGISTRATION_OPEN) {
      throw new ConflictException('Registration window is not open');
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

    const examFeeDue = await this.prisma.studentFeeRecord.findFirst({
      where: { studentId: user.studentId, category: FeeCategory.EXAMINATION_FEE, semesterId: exam.semesterId },
    });
    const feePaid = examFeeDue ? examFeeDue.status === 'PAID' : exam.examFeePaise === 0;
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
        },
      });
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/registrations')
  listRegistrations(@Param('id') examId: string) {
    return this.prisma.examRegistration.findMany({
      where: { examId },
      include: { student: { select: { rollNumber: true, name: true, status: true } } },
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
    const roundingSetting = await this.prisma.institutionSetting.findUnique({ where: { key: 'roundingMethod' } });
    const rule = await this.prisma.attendanceRule.findFirst({ where: { isActive: true } });
    const statusTypes = await this.prisma.attendanceStatusType.findMany({ where: { isActive: true } });
    const weights: Record<string, number> = { ...DEFAULT_ATTENDANCE_WEIGHTS };
    statusTypes.forEach((st) => {
      weights[st.code] = st.countsAsAttended ? st.weight : 0;
    });
    const roundingMethod = rule?.roundingMethod ?? String(roundingSetting?.value ?? 'Round Nearest');
    const practicalMode = rule?.practicalCountingMode === 'SESSION_WISE' ? 'SESSION_WISE' : 'PERIOD_WISE';

    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: { not: ExamRegistrationStatus.WITHDRAWN } },
    });
    const allRecords = await this.prisma.attendanceRecord.findMany({
      where: { session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
      include: { session: true },
    });
    const allFees = await this.prisma.studentFeeRecord.findMany();

    const results = [];
    for (const reg of regs) {
      const studentFees = allFees.filter((f) => f.studentId === reg.studentId);
      const outstandingFeePaise = studentFees.reduce((acc, f) => acc + f.outstandingPaise, 0);
      const feeCleared = outstandingFeePaise === 0;

      for (const subjectId of reg.subjectIds) {
        const subRecs = allRecords.filter((r) => r.studentId === reg.studentId && r.session.subjectId === subjectId);
        const totals = computeWeightedSessionTotals(
          subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
          weights,
          practicalMode,
          roundingMethod
        );
        const conducted = totals.conducted;
        const attended = Math.round(totals.attended);
        const pct = totals.percentage;
        const reqPct = exam.type === ExamType.SUPPLEMENTARY ? 0 : (rule?.minimumAttendancePercentage ?? exam.minAttendancePct);

        const prev = await this.prisma.eligibilityRecord.findUnique({
          where: { examId_studentId_subjectId: { examId, studentId: reg.studentId, subjectId } },
        });
        const overridePaid = prev?.condonationStatus === CondonationStatus.APPROVED_AND_PAID;
        const attendanceOk = pct >= reqPct || overridePaid;

        let status: EligibilityStatus;
        let reasonCode: string;
        if (attendanceOk && feeCleared) {
          status = overridePaid ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.ELIGIBLE;
          reasonCode = overridePaid ? 'CONDONATION_AND_FEE_CLEARED' : 'ALL_CONDITIONS_PASSED';
        } else if (!attendanceOk && !feeCleared) {
          status = EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK;
          reasonCode = 'ATTENDANCE_SHORTAGE_AND_FEE_DUE';
        } else if (!attendanceOk) {
          status = prev?.condonationStatus === CondonationStatus.REQUESTED ? EligibilityStatus.REVIEW_REQUIRED : EligibilityStatus.ATTENDANCE_SHORTAGE;
          reasonCode = prev?.condonationStatus === CondonationStatus.REQUESTED ? 'AWAITING_CONDONATION_PAYMENT' : 'ATTENDANCE_BELOW_THRESHOLD';
        } else {
          status = EligibilityStatus.FEE_DUE;
          reasonCode = 'ACCOUNTS_OUTSTANDING_BALANCE';
        }

        const saved = await this.prisma.eligibilityRecord.upsert({
          where: { examId_studentId_subjectId: { examId, studentId: reg.studentId, subjectId } },
          update: {
            attendedClasses: attended,
            conductedClasses: conducted,
            attendancePct: pct,
            requiredPct: reqPct,
            outstandingFeePaise,
            feeCleared,
            status,
            reasonCode,
            evaluatedAt: new Date(),
          },
          create: {
            examId,
            studentId: reg.studentId,
            subjectId,
            attendedClasses: attended,
            conductedClasses: conducted,
            attendancePct: pct,
            requiredPct: reqPct,
            outstandingFeePaise,
            feeCleared,
            status,
            reasonCode,
          },
        });
        results.push(saved);
      }
    }
    return results;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/eligibility/check')
  async runEligibility(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const evaluated = await this.evaluateExamInternal(examId);
    await this.prisma.examination.update({
      where: { id: examId },
      data: { status: ExamStatus.ELIGIBILITY_EVALUATED },
    });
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

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/eligibility/:eligId/condonation')
  async approveCondonation(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Param('eligId') eligId: string) {
    const elig = await this.prisma.eligibilityRecord.findUnique({ where: { id: eligId } });
    if (!elig || elig.examId !== examId) throw new NotFoundException('Record not found');
    return this.condonation.approveForRecord(eligId, user.name);
  }

  // Timetable & Seating
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/timetable/generate')
  async generateTimetable(@Param('id') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, include: { subjects: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const base = new Date(exam.examStart);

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

  @Get('exam-rooms')
  listRooms() {
    return this.prisma.examRoom.findMany({ orderBy: { roomNumber: 'asc' } });
  }

  // Strictly 5 roles: Admin manages institutional examination rooms & capacities
  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('exam-rooms')
  createRoom(@Body() dto: CreateRoomDto) {
    return this.prisma.examRoom.create({
      data: {
        roomNumber: dto.roomNumber.trim(),
        building: dto.building.trim(),
        floor: dto.floor?.trim() || 'Floor 1',
        rowsCount: dto.rowsCount ?? 5,
        columnsCount: dto.columnsCount ?? 6,
        capacity: dto.capacity,
        accessible: dto.accessible ?? true,
        status: dto.status ?? 'Available',
      },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('exam-rooms/:id')
  updateRoom(@Param('id') id: string, @Body() dto: UpdateRoomDto) {
    return this.prisma.examRoom.update({ where: { id }, data: dto });
  }

  private orderSeatingCandidates<T extends { student: { rollNumber: string; branchId: string } }>(
    candidates: T[],
    policy: string
  ): T[] {
    if (policy === 'RANDOM') return [...candidates].sort(() => Math.random() - 0.5);
    if (policy === 'INTERLEAVED') {
      return [...candidates].sort(
        (a, b) => a.student.branchId.localeCompare(b.student.branchId) || b.student.rollNumber.localeCompare(a.student.rollNumber)
      );
    }
    return [...candidates].sort((a, b) => a.student.rollNumber.localeCompare(b.student.rollNumber));
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/seating/generate')
  async generateSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: GenerateSeatingDto) {
    const slots = await this.prisma.examTimetableSlot.findMany({
      where: { examId, ...(dto?.slotId ? { id: dto.slotId } : {}) },
    });
    const rooms = await this.prisma.examRoom.findMany({ where: { status: 'Available' }, orderBy: { roomNumber: 'asc' } });
    const regs = await this.prisma.examRegistration.findMany({
      where: { examId, status: ExamRegistrationStatus.CONFIRMED },
      include: { student: true },
    });
    if (!slots.length || !rooms.length) throw new BadRequestException('Timetable slots and available rooms required');

    const policy = dto?.policy ?? 'CONSECUTIVE';
    const step = policy === 'ALTERNATE' ? 2 : 1;
    const totalCapacity = rooms.reduce((acc, r) => acc + Math.floor((r.capacity + step - 1) / step), 0);

    for (const slot of slots) {
      const count = regs.filter((r) => r.subjectIds.includes(slot.subjectId)).length;
      if (count > totalCapacity) {
        throw new ConflictException(`Insufficient room capacity (${totalCapacity}) under ${policy} for ${count} candidate(s)`);
      }
    }

    const latestPlan = await this.prisma.seatingPlan.findFirst({
      where: { examId },
      orderBy: { version: 'desc' },
    });
    const plan = await this.prisma.seatingPlan.create({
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

    await this.prisma.seatingAllocation.deleteMany({
      where: { examId, ...(dto?.slotId ? { slotId: dto.slotId } : {}) },
    });

    const allocations = [];
    for (const slot of slots) {
      let candidates = this.orderSeatingCandidates(
        regs.filter((r) => r.subjectIds.includes(slot.subjectId)),
        policy
      );

      let roomIdx = 0;
      let seatNo = 1;
      for (const reg of candidates) {
        while (roomIdx < rooms.length && seatNo > rooms[roomIdx].capacity) {
          roomIdx++;
          seatNo = 1;
        }
        const room = rooms[roomIdx];
        const grid = computeGridSeat(seatNo, room.columnsCount);
        const created = await this.prisma.seatingAllocation.create({
          data: {
            examId,
            planId: plan.id,
            slotId: slot.id,
            roomId: room.id,
            studentId: reg.studentId,
            seatNumber: `${room.roomNumber}-${grid.seatCode}`,
            rowLabel: grid.rowLabel,
            colNumber: grid.colNumber,
            policy,
          },
        });
        allocations.push(created);
        seatNo += step;
      }
    }
    return { plan, allocations };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Patch('examinations/:id/seating/allocations/:allocationId')
  async reassignSeat(
    @Param('id') examId: string,
    @Param('allocationId') allocationId: string,
    @Body() dto: ReassignSeatDto
  ) {
    const existing = await this.prisma.seatingAllocation.findUnique({ where: { id: allocationId } });
    if (!existing || existing.examId !== examId) throw new NotFoundException('Seating allocation not found');
    const room = await this.prisma.examRoom.findUnique({ where: { id: dto.roomId } });
    if (!room || room.status !== 'Available') throw new BadRequestException('Selected room unavailable');
    const conflict = await this.prisma.seatingAllocation.findFirst({
      where: { slotId: existing.slotId, seatNumber: dto.seatNumber, id: { not: allocationId } },
    });
    if (conflict) throw new ConflictException(`Seat ${dto.seatNumber} already occupied in this session`);
    return this.prisma.seatingAllocation.update({
      where: { id: allocationId },
      data: { roomId: dto.roomId, seatNumber: dto.seatNumber },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/seating/approve')
  async approveSeating(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    await this.prisma.seatingPlan.updateMany({ where: { examId, status: 'GENERATED' }, data: { status: 'PUBLISHED', approvedBy: user.name, publishedAt: new Date() } });
    await this.prisma.seatingAllocation.updateMany({ where: { examId }, data: { approved: true } });
    await this.prisma.examination.update({ where: { id: examId }, data: { status: ExamStatus.TIMETABLE_SEATING_APPROVED } });
    return { approved: true };
  }

  /**
   * PRD §3.3 single-action draft: timetable + shift assignment + seating in one pass,
   * with clash detection DURING generation (not only at approval) and capacity
   * shortfalls reported instead of aborting seatable subjects.
   */
  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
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

    // 3) Capacity feasibility per slot: shortfalls are reported, not fatal
    const policy = dto?.policy ?? 'CONSECUTIVE';
    const step = policy === 'ALTERNATE' ? 2 : 1;
    const capacity = computeEffectiveSeatingCapacity(rooms, step);
    const capacityShortfalls = cells
      .map((cell) => {
        const candidates = regs.filter((r) => r.subjectIds.includes(cell.subjectId)).length;
        return {
          subjectId: cell.subjectId,
          date: cell.date,
          shift: cell.shift,
          candidates,
          capacity,
          shortfall: Math.max(0, candidates - capacity),
        };
      })
      .filter((x) => x.shortfall > 0);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.examTimetableSlot.deleteMany({ where: { examId } });
      const slots = [];
      for (const cell of cells) {
        slots.push(
          await tx.examTimetableSlot.create({
            data: { examId, subjectId: cell.subjectId, date: cell.date, shift: cell.shift },
          })
        );
      }

      const seatableSlots = slots.filter((s) => !capacityShortfalls.some((f) => f.subjectId === s.subjectId));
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
      await tx.seatingAllocation.deleteMany({ where: { examId } });

      const allocations = [];
      for (const slot of seatableSlots) {
        let roomIdx = 0;
        let seatNo = 1;
        for (const reg of this.orderSeatingCandidates(
          regs.filter((r) => r.subjectIds.includes(slot.subjectId)),
          policy
        )) {
          while (roomIdx < rooms.length && seatNo > rooms[roomIdx].capacity) {
            roomIdx++;
            seatNo = 1;
          }
          const room = rooms[roomIdx];
          if (!room) break;
          const grid = computeGridSeat(seatNo, room.columnsCount);
          allocations.push(
            await tx.seatingAllocation.create({
              data: {
                examId,
                planId: plan.id,
                slotId: slot.id,
                roomId: room.id,
                studentId: reg.studentId,
                seatNumber: `${room.roomNumber}-${grid.seatCode}`,
                rowLabel: grid.rowLabel,
                colNumber: grid.colNumber,
                policy,
              },
            })
          );
          seatNo += step;
        }
      }
      return { slots, plan, allocations };
    });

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
      conflicts: clashes,
      capacityShortfalls,
      message: capacityShortfalls.length
        ? `Draft generated with ${capacityShortfalls.length} capacity shortfall(s); add rooms or switch seating policy before approval.`
        : 'Draft schedule generated: timetable, shifts and seating in one action.',
    };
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

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/exam-day-attendance')
  async recordExamDayAttendance(@CurrentUser() user: AuthUser, @Param('id') examId: string, @Body() dto: ExamDayAttendanceDto) {
    const saved = await this.prisma.examCandidateAttendance.upsert({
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
  @Post('examinations/:id/hall-tickets/generate')
  async generateHallTickets(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    const evaluated = await this.evaluateExamInternal(examId);
    const regs = await this.prisma.examRegistration.findMany({ where: { examId, status: ExamRegistrationStatus.CONFIRMED } });
    const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Examination not found');

    const generated = [];
    let blocked = 0;
    for (const reg of regs) {
      const stuEligs = evaluated.filter((e) => e.studentId === reg.studentId);
      const ok =
        stuEligs.length > 0 &&
        stuEligs.every((e) => e.status === EligibilityStatus.ELIGIBLE || e.status === EligibilityStatus.APPROVED_OVERRIDE);
      if (!ok) {
        blocked++;
        continue;
      }
      const existing = await this.prisma.hallTicket.findUnique({ where: { examId_studentId: { examId, studentId: reg.studentId } } });
      if (!existing) {
        const ticketNumber = `HT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
        const ht = await this.prisma.hallTicket.create({
          data: {
            examId,
            studentId: reg.studentId,
            ticketNumber,
            documentUri: this.storage.buildPrivateUri('hall-tickets', reg.studentId, `${ticketNumber}.pdf`),
          },
        });
        // Render the actual PDF artifact the signed URL will resolve to.
        const stu = await this.prisma.student.findUnique({
          where: { id: reg.studentId },
          include: { course: true, branch: true },
        });
        const slots = await this.prisma.examTimetableSlot.findMany({
          where: {
            examId,
            published: true,
            ...(reg.subjectIds.length > 0 ? { subjectId: { in: reg.subjectIds } } : {}),
          },
          include: {
            subject: true,
            seatingAllocations: { where: { studentId: reg.studentId }, include: { room: true } },
          },
          orderBy: { date: 'asc' },
        });
        const pdf = buildPdfDocument({
          title: 'Examination Hall Ticket',
          subtitle: `${exam.name} (${exam.type})`,
          metaRows: [
            { label: 'Ticket Number', value: ticketNumber },
            { label: 'Roll Number', value: stu?.rollNumber ?? '-' },
            { label: 'Student Name', value: stu?.name ?? '-' },
            { label: 'Course / Branch', value: `${stu?.course?.name ?? '-'} / ${stu?.branch?.name ?? '-'}` },
            { label: 'Generated On', value: new Date().toISOString().slice(0, 10) },
          ],
          sections: [
            {
              heading: 'Date Sheet & Seating',
              table: {
                headers: ['Date', 'Shift', 'Code', 'Subject', 'Room', 'Seat'],
                rows: slots.map((s) => [
                  s.date,
                  s.shift,
                  s.subject.code,
                  s.subject.name,
                  s.seatingAllocations[0]?.room?.roomNumber ?? '-',
                  s.seatingAllocations[0]?.seatNumber ?? '-',
                ]),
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
        });
        if (ht.documentUri) {
          await this.storage.putObject(ht.documentUri, pdf);
        }
        generated.push(ht);
      }
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'GENERATE_HALL_TICKETS',
      module: 'Examinations',
      entityId: examId,
      details: `Revalidated attendance + fee clearance: generated ${generated.length}, blocked ${blocked}`,
    });
    return { generated: generated.length, blocked };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/hall-tickets/publish')
  async publishHallTickets(@CurrentUser() user: AuthUser, @Param('id') examId: string) {
    await this.prisma.hallTicket.updateMany({ where: { examId, status: { in: ['Generated', 'Verified'] } }, data: { status: 'Published' } });
    await this.prisma.notification.create({
      data: {
        title: 'Examination Hall Tickets Released',
        message: 'Eligible students may now view and download their hall tickets.',
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT],
        createdBy: user.name,
      },
    });
    return { published: true };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:id/hall-tickets/:ticketId/revoke')
  async revokeHallTicket(@CurrentUser() user: AuthUser, @Param('ticketId') ticketId: string, @Body() dto: RevokeTicketDto) {
    const updated = await this.prisma.hallTicket.update({
      where: { id: ticketId },
      data: { status: 'Revoked', revokeReason: dto.reason },
    });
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

  @Get('supplementary-examinations')
  listSupplementary() {
    return this.prisma.examination.findMany({
      where: { type: ExamType.SUPPLEMENTARY },
      include: { registrations: { include: { student: { select: { id: true, rollNumber: true, name: true, status: true } } } } },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('exam-centres')
  listExamCentres() {
    return this.prisma.examCentre.findMany({
      include: { rooms: true },
      orderBy: { code: 'asc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('exam-centres')
  createExamCentre(@Body() body: { code: string; name: string; address: string; city?: string }) {
    return this.prisma.examCentre.create({
      data: {
        code: body.code.trim().toUpperCase(),
        name: body.name.trim(),
        address: body.address.trim(),
        city: body.city?.trim() || 'Gurugram',
      },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/seating')
  getExamSeating(@Param('id') examId: string) {
    return this.prisma.seatingAllocation.findMany({
      where: { examId },
      include: {
        room: true,
        slot: { include: { subject: true } },
        student: { select: { id: true, rollNumber: true, name: true } },
      },
      orderBy: [{ roomId: 'asc' }, { seatNumber: 'asc' }],
    });
  }
}

@Module({
  controllers: [ExaminationsController],
  providers: [CondonationService],
  exports: [CondonationService],
})
export class ExaminationsModule {}
