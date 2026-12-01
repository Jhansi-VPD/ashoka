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
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, AttendanceStatus, SessionStatus, UserRole } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeAttendancePct } from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

class RecordItemDto {
  @IsString() studentId!: string;
  @IsEnum(AttendanceStatus) status!: AttendanceStatus;
}

class CreateSessionDto {
  @IsString() subjectId!: string;
  @IsString() batchId!: string;
  @IsString() date!: string;
  @IsString() period!: string;
  @IsOptional() @IsEnum(SessionStatus) status?: SessionStatus;
  @IsArray() @ValidateNested({ each: true }) @Type(() => RecordItemDto) records!: RecordItemDto[];
}

class UpdateSessionRecordsDto {
  @IsEnum(SessionStatus) status!: SessionStatus;
  @IsArray() @ValidateNested({ each: true }) @Type(() => RecordItemDto) records!: RecordItemDto[];
}

class CreateCorrectionDto {
  @IsString() sessionId!: string;
  @IsString() studentId!: string;
  @IsEnum(AttendanceStatus) correctedStatus!: AttendanceStatus;
  @IsString() reason!: string;
}

class ReviewCorrectionDto {
  @IsEnum(ApprovalStatus) decision!: ApprovalStatus;
  @IsOptional() @IsString() remarks?: string;
}

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller()
export class AttendanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  private async getSettings() {
    const rows = await this.prisma.institutionSetting.findMany({
      where: { key: { in: ['minAttendancePct', 'roundingMethod', 'facultyDirectCorrection'] } },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      minAttendancePct: Number(map.minAttendancePct ?? 75),
      roundingMethod: String(map.roundingMethod ?? 'Round Nearest'),
      facultyDirectCorrection: Boolean(map.facultyDirectCorrection ?? false),
    };
  }

  @Roles(UserRole.FACULTY)
  @Post('attendance/sessions')
  async createSession(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocation = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId: dto.subjectId, batchId: dto.batchId, status: 'Active' },
    });
    if (!allocation) throw new ForbiddenException('Not allocated to this subject and batch');

    const duplicate = await this.prisma.attendanceSession.findUnique({
      where: { subjectId_batchId_date_period: { subjectId: dto.subjectId, batchId: dto.batchId, date: dto.date, period: dto.period } },
    });
    if (duplicate && duplicate.status === SessionStatus.SUBMITTED) {
      throw new ConflictException('Attendance already submitted for this session; use correction workflow');
    }

    const mode = dto.status ?? SessionStatus.SUBMITTED;
    if (mode === SessionStatus.SUBMITTED && dto.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('Incomplete register: all students must be marked before submission');
    }

    const session = await this.prisma.$transaction(async (tx) => {
      if (duplicate) {
        await tx.attendanceRecord.deleteMany({ where: { sessionId: duplicate.id } });
        return tx.attendanceSession.update({
          where: { id: duplicate.id },
          data: {
            status: mode,
            submittedAt: mode === SessionStatus.SUBMITTED ? new Date() : null,
            records: { create: dto.records.map((r) => ({ studentId: r.studentId, status: r.status })) },
          },
          include: { records: true },
        });
      }
      return tx.attendanceSession.create({
        data: {
          facultyId: user.facultyId!,
          subjectId: dto.subjectId,
          batchId: dto.batchId,
          date: dto.date,
          period: dto.period,
          status: mode,
          submittedAt: mode === SessionStatus.SUBMITTED ? new Date() : null,
          records: { create: dto.records.map((r) => ({ studentId: r.studentId, status: r.status })) },
        },
        include: { records: true },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: mode === SessionStatus.SUBMITTED ? 'SUBMIT_ATTENDANCE' : 'SAVE_ATTENDANCE_DRAFT',
      module: 'Attendance',
      entityId: session.id,
      details: `${dto.date} ${dto.period} (${dto.records.length} students)`,
    });
    return session;
  }

  @Roles(UserRole.FACULTY)
  @Put('attendance/sessions/:id/records')
  async updateSession(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateSessionRecordsDto) {
    const existing = await this.prisma.attendanceSession.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Session not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your session');
    if (existing.status === SessionStatus.SUBMITTED) {
      throw new ConflictException('Submitted session is locked; submit a correction request');
    }
    if (dto.status === SessionStatus.SUBMITTED && dto.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('All students must be marked before submission');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.attendanceRecord.deleteMany({ where: { sessionId: id } });
      return tx.attendanceSession.update({
        where: { id },
        data: {
          status: dto.status,
          submittedAt: dto.status === SessionStatus.SUBMITTED ? new Date() : null,
          records: { create: dto.records.map((r) => ({ studentId: r.studentId, status: r.status })) },
        },
        include: { records: true },
      });
    });
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('attendance/sessions')
  listSessions(@CurrentUser() user: AuthUser, @Query('subjectId') subjectId?: string) {
    return this.prisma.attendanceSession.findMany({
      where: {
        ...(user.role === UserRole.FACULTY && user.facultyId ? { facultyId: user.facultyId } : {}),
        ...(subjectId ? { subjectId } : {}),
      },
      include: { subject: true, batch: true, records: { include: { student: { select: { id: true, rollNumber: true, name: true } } } } },
      orderBy: { date: 'desc' },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/attendance')
  async myAttendance(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const settings = await this.getSettings();
    const enrolments = await this.prisma.studentSubjectEnrolment.findMany({
      where: { studentId: user.studentId, active: true },
      include: { subject: true },
    });
    const records = await this.prisma.attendanceRecord.findMany({
      where: { studentId: user.studentId, session: { status: SessionStatus.SUBMITTED } },
      include: { session: true },
    });
    const summary = enrolments.map((e) => {
      const subRecs = records.filter((r) => r.session.subjectId === e.subjectId);
      const conducted = subRecs.length;
      const attended = subRecs.filter((r) => r.status === AttendanceStatus.PRESENT).length;
      const pct = computeAttendancePct(attended, conducted, settings.roundingMethod);
      return {
        subject: e.subject,
        conducted,
        attended,
        absent: conducted - attended,
        percentage: pct,
        shortage: pct < settings.minAttendancePct,
      };
    });
    return { thresholdPct: settings.minAttendancePct, summary, sessions: records };
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('attendance/summary')
  async summary() {
    const settings = await this.getSettings();
    const students = await this.prisma.student.findMany({
      where: { status: 'ACTIVE' },
      include: { subjectEnrolments: { where: { active: true }, include: { subject: true } } },
    });
    const records = await this.prisma.attendanceRecord.findMany({
      where: { session: { status: SessionStatus.SUBMITTED } },
      include: { session: true },
    });
    return students.flatMap((stu) =>
      stu.subjectEnrolments.map((e) => {
        const subRecs = records.filter((r) => r.studentId === stu.id && r.session.subjectId === e.subjectId);
        const conducted = subRecs.length;
        const attended = subRecs.filter((r) => r.status === AttendanceStatus.PRESENT).length;
        const percentage = computeAttendancePct(attended, conducted, settings.roundingMethod);
        return {
          studentId: stu.id,
          rollNumber: stu.rollNumber,
          studentName: stu.name,
          subjectCode: e.subject.code,
          subjectName: e.subject.name,
          attended,
          conducted,
          percentage,
          shortage: conducted > 0 && percentage < settings.minAttendancePct,
        };
      })
    );
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('attendance/shortages')
  async shortages() {
    const all = await this.summary();
    return all.filter((r) => r.shortage);
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('attendance/corrections')
  async requestCorrection(@CurrentUser() user: AuthUser, @Body() dto: CreateCorrectionDto) {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_studentId: { sessionId: dto.sessionId, studentId: dto.studentId } },
      include: { session: true },
    });
    if (!record) throw new NotFoundException('Submitted attendance record not found');
    if (record.status === dto.correctedStatus) {
      throw new BadRequestException('Corrected status matches current status');
    }
    const settings = await this.getSettings();
    const direct = user.role !== UserRole.FACULTY || settings.facultyDirectCorrection;

    const correction = await this.prisma.$transaction(async (tx) => {
      if (direct) {
        await tx.attendanceRecord.update({ where: { id: record.id }, data: { status: dto.correctedStatus } });
      }
      return tx.attendanceCorrection.create({
        data: {
          sessionId: dto.sessionId,
          studentId: dto.studentId,
          subjectId: record.session.subjectId,
          originalStatus: record.status,
          correctedStatus: dto.correctedStatus,
          reason: dto.reason,
          requestedBy: user.name,
          status: direct ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING,
          reviewedBy: direct ? user.name : null,
          reviewedAt: direct ? new Date() : null,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: direct ? 'APPLY_ATTENDANCE_CORRECTION' : 'REQUEST_ATTENDANCE_CORRECTION',
      module: 'Attendance',
      entityId: correction.id,
      details: `${record.status} -> ${dto.correctedStatus}: ${dto.reason}`,
    });
    return correction;
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('attendance/corrections')
  listCorrections(@CurrentUser() user: AuthUser) {
    return this.prisma.attendanceCorrection.findMany({
      where: user.role === UserRole.FACULTY ? { requestedBy: user.name } : {},
      include: { student: { select: { rollNumber: true, name: true } }, subject: true, session: true },
      orderBy: { requestedAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('attendance/corrections/:id/review')
  async reviewCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewCorrectionDto) {
    const corr = await this.prisma.attendanceCorrection.findUnique({ where: { id } });
    if (!corr) throw new NotFoundException('Correction request not found');
    if (corr.status !== ApprovalStatus.PENDING) throw new ConflictException('Correction already reviewed');

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.decision === ApprovalStatus.APPROVED) {
        await tx.attendanceRecord.update({
          where: { sessionId_studentId: { sessionId: corr.sessionId, studentId: corr.studentId } },
          data: { status: corr.correctedStatus },
        });
      }
      return tx.attendanceCorrection.update({
        where: { id },
        data: { status: dto.decision, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: `CORRECTION_${dto.decision}`,
      module: 'Attendance',
      entityId: id,
      details: `${corr.originalStatus} -> ${corr.correctedStatus} (${dto.decision})`,
    });
    return updated;
  }
}

@Module({ controllers: [AttendanceController] })
export class AttendanceModule {}
