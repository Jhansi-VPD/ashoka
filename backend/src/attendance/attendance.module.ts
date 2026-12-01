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
import { ApprovalStatus, AttendanceStatus, Prisma, SessionStatus, UserRole } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeAttendancePct, computeWeightedOverallAttendance } from '../common/domain.util';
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

class EditSingleRecordDto {
  @IsEnum(AttendanceStatus) status!: AttendanceStatus;
  @IsOptional() @IsString() reason?: string;
}

class LockSessionDto {
  @IsOptional() @IsString() lockReason?: string;
}

class BulkAttendanceImportRowDto {
  @IsOptional() @IsString() rollNumber?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() remarks?: string;
}

class BulkAttendanceValidateDto {
  @IsString() fileName!: string;
  @IsOptional() @IsString() fileFormat?: string;
  @IsString() subjectId!: string;
  @IsString() batchId!: string;
  @IsString() date!: string;
  @IsString() period!: string;
  @IsArray() rows!: BulkAttendanceImportRowDto[];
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
      where: { key: { in: ['minAttendancePct', 'roundingMethod', 'facultyDirectCorrection', 'editWindowHours'] } },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      minAttendancePct: Number(map.minAttendancePct ?? 75),
      roundingMethod: String(map.roundingMethod ?? 'Round Nearest'),
      facultyDirectCorrection: Boolean(map.facultyDirectCorrection ?? false),
      editWindowHours: Number(map.editWindowHours ?? 24),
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
      include: { records: true },
    });
    if (duplicate && duplicate.status === SessionStatus.LOCKED) {
      throw new ConflictException('Attendance session is locked by Admin; submit a formal correction request');
    }

    const mode = dto.status ?? SessionStatus.SUBMITTED;
    if (mode === SessionStatus.SUBMITTED && dto.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('Incomplete register: all students must be marked before submission');
    }

    const session = await this.prisma.$transaction(async (tx) => {
      if (duplicate) {
        const oldByStu = new Map(duplicate.records.map((r) => [r.studentId, r]));
        const saved = await tx.attendanceSession.update({
          where: { id: duplicate.id },
          data: {
            status: mode,
            submittedAt: mode === SessionStatus.SUBMITTED ? duplicate.submittedAt ?? new Date() : null,
          },
        });
        for (const item of dto.records) {
          const prev = oldByStu.get(item.studentId);
          if (prev) {
            if (prev.status !== item.status) {
              await tx.attendanceRecord.update({
                where: { id: prev.id },
                data: { status: item.status, updatedBy: user.name },
              });
              if (duplicate.status === SessionStatus.SUBMITTED) {
                await tx.attendanceRecordHistory.create({
                  data: {
                    recordId: prev.id,
                    sessionId: saved.id,
                    studentId: item.studentId,
                    oldStatus: prev.status,
                    newStatus: item.status,
                    reason: 'Faculty direct edit prior to Admin lock',
                    changedBy: user.name,
                  },
                });
              }
            }
          } else {
            await tx.attendanceRecord.create({
              data: { sessionId: saved.id, studentId: item.studentId, status: item.status, updatedBy: user.name },
            });
          }
        }
        return tx.attendanceSession.findUnique({ where: { id: saved.id }, include: { records: true } });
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
          records: { create: dto.records.map((r) => ({ studentId: r.studentId, status: r.status, updatedBy: user.name })) },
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
      entityId: session?.id,
      details: `${dto.date} ${dto.period} (${dto.records.length} students)`,
    });
    return session;
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Put('attendance/sessions/:id/records')
  async updateSession(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateSessionRecordsDto) {
    const existing = await this.prisma.attendanceSession.findUnique({ where: { id }, include: { records: true } });
    if (!existing) throw new NotFoundException('Session not found');
    if (user.role === UserRole.FACULTY && existing.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your session');
    }
    if (existing.status === SessionStatus.LOCKED) {
      throw new ConflictException('Session is locked by Admin; direct editing is disabled');
    }
    if (dto.status === SessionStatus.SUBMITTED && dto.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('All students must be marked before submission');
    }
    return this.prisma.$transaction(async (tx) => {
      const prevMap = new Map(existing.records.map((r) => [r.studentId, r]));
      for (const item of dto.records) {
        const prev = prevMap.get(item.studentId);
        if (prev) {
          if (prev.status !== item.status) {
            await tx.attendanceRecord.update({
              where: { id: prev.id },
              data: { status: item.status, updatedBy: user.name },
            });
            if (existing.status === SessionStatus.SUBMITTED) {
              await tx.attendanceRecordHistory.create({
                data: {
                  recordId: prev.id,
                  sessionId: id,
                  studentId: item.studentId,
                  oldStatus: prev.status,
                  newStatus: item.status,
                  reason: 'Direct edit prior to Admin lock',
                  changedBy: user.name,
                },
              });
            }
          }
        } else {
          await tx.attendanceRecord.create({
            data: { sessionId: id, studentId: item.studentId, status: item.status, updatedBy: user.name },
          });
        }
      }
      return tx.attendanceSession.update({
        where: { id },
        data: {
          status: dto.status,
          submittedAt: dto.status === SessionStatus.SUBMITTED ? existing.submittedAt ?? new Date() : null,
        },
        include: { records: true },
      });
    });
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('attendance/sessions/:id/records/:recordId')
  async editRecordBeforeLock(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
    @Param('recordId') recordId: string,
    @Body() dto: EditSingleRecordDto
  ) {
    const session = await this.prisma.attendanceSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');
    if (user.role === UserRole.FACULTY && session.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not assigned to this session');
    }
    if (session.status === SessionStatus.LOCKED) {
      throw new ConflictException('Session locked by Admin; use formal correction request');
    }
    const rec = await this.prisma.attendanceRecord.findUnique({ where: { id: recordId } });
    if (!rec || rec.sessionId !== sessionId) throw new NotFoundException('Attendance record not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      if (rec.status !== dto.status) {
        await tx.attendanceRecordHistory.create({
          data: {
            recordId: rec.id,
            sessionId,
            studentId: rec.studentId,
            oldStatus: rec.status,
            newStatus: dto.status,
            reason: dto.reason?.trim() || 'Direct edit before Admin lock',
            changedBy: user.name,
          },
        });
      }
      return tx.attendanceRecord.update({
        where: { id: recordId },
        data: { status: dto.status, updatedBy: user.name },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'EDIT_ATTENDANCE_BEFORE_LOCK',
      module: 'Attendance',
      entityId: recordId,
      details: `${rec.status} -> ${dto.status} (${dto.reason ?? 'pre-lock edit'})`,
    });
    return updated;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('attendance/sessions/:id/lock')
  async lockSession(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LockSessionDto) {
    const session = await this.prisma.attendanceSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('Session not found');
    if (session.status === SessionStatus.DRAFT) {
      throw new BadRequestException('Draft session must be submitted before locking');
    }
    const locked = await this.prisma.attendanceSession.update({
      where: { id },
      data: {
        status: SessionStatus.LOCKED,
        lockedAt: new Date(),
        lockedBy: user.name,
        lockReason: dto.lockReason?.trim() || 'Locked by Admin',
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'LOCK_ATTENDANCE_SESSION',
      module: 'Attendance',
      entityId: id,
      details: locked.lockReason ?? 'Locked',
    });
    return locked;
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
      where: { studentId: user.studentId, session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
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
        shortage: conducted > 0 && pct < settings.minAttendancePct,
      };
    });
    const overall = computeWeightedOverallAttendance(summary, settings.roundingMethod);
    return { thresholdPct: settings.minAttendancePct, overall, summary, sessions: records };
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('attendance/students/:id/summary')
  async studentSummary(@Param('id') studentId: string) {
    const settings = await this.getSettings();
    const enrolments = await this.prisma.studentSubjectEnrolment.findMany({
      where: { studentId, active: true },
      include: { subject: true },
    });
    const records = await this.prisma.attendanceRecord.findMany({
      where: { studentId, session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
      include: { session: true },
    });
    const subjectSummary = enrolments.map((e) => {
      const subRecs = records.filter((r) => r.session.subjectId === e.subjectId);
      const conducted = subRecs.length;
      const attended = subRecs.filter((r) => r.status === AttendanceStatus.PRESENT).length;
      const percentage = computeAttendancePct(attended, conducted, settings.roundingMethod);
      return {
        subject: e.subject,
        attended,
        conducted,
        percentage,
        shortage: conducted > 0 && percentage < settings.minAttendancePct,
      };
    });
    return {
      studentId,
      thresholdPct: settings.minAttendancePct,
      overall: computeWeightedOverallAttendance(subjectSummary, settings.roundingMethod),
      subjects: subjectSummary,
    };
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
      where: { session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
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
    const deadlineMs = settings.editWindowHours * 3600 * 1000;
    const submittedMs = record.session.submittedAt ? record.session.submittedAt.getTime() : Date.now();
    const withinFacultyWindow =
      record.session.status !== SessionStatus.LOCKED && Date.now() - submittedMs <= deadlineMs;
    const facultyReviewDeadline = new Date(submittedMs + deadlineMs);
    const direct = user.role !== UserRole.FACULTY || (settings.facultyDirectCorrection && record.session.status !== SessionStatus.LOCKED);

    const correction = await this.prisma.$transaction(async (tx) => {
      if (direct) {
        await tx.attendanceRecord.update({
          where: { id: record.id },
          data: { status: dto.correctedStatus, updatedBy: user.name },
        });
        await tx.attendanceRecordHistory.create({
          data: {
            recordId: record.id,
            sessionId: dto.sessionId,
            studentId: dto.studentId,
            oldStatus: record.status,
            newStatus: dto.correctedStatus,
            reason: dto.reason,
            changedBy: user.name,
          },
        });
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
          reviewLevel: withinFacultyWindow ? 'FACULTY' : 'ADMIN',
          facultyReviewDeadline,
          status: direct
            ? ApprovalStatus.APPROVED
            : withinFacultyWindow
            ? ApprovalStatus.PENDING_FACULTY_REVIEW
            : ApprovalStatus.PENDING_ADMIN_REVIEW,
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
      details: `${record.status} -> ${dto.correctedStatus} (${withinFacultyWindow ? 'FACULTY window' : 'ADMIN review'}): ${dto.reason}`,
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

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('attendance/corrections/:id/review')
  async reviewCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewCorrectionDto) {
    const corr = await this.prisma.attendanceCorrection.findUnique({ where: { id }, include: { session: true } });
    if (!corr) throw new NotFoundException('Correction request not found');
    if (corr.status === ApprovalStatus.APPROVED || corr.status === ApprovalStatus.REJECTED) {
      throw new ConflictException('Correction already reviewed');
    }
    const windowExpired = corr.facultyReviewDeadline ? Date.now() > corr.facultyReviewDeadline.getTime() : true;
    if (user.role === UserRole.FACULTY) {
      if (corr.session.facultyId !== user.facultyId) {
        throw new ForbiddenException('Only assigned faculty can review within correction window');
      }
      if (windowExpired || corr.session.status === SessionStatus.LOCKED || corr.reviewLevel === 'ADMIN') {
        throw new ForbiddenException('Faculty correction window expired or session locked; routed to Admin');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.decision === ApprovalStatus.APPROVED) {
        const rec = await tx.attendanceRecord.update({
          where: { sessionId_studentId: { sessionId: corr.sessionId, studentId: corr.studentId } },
          data: { status: corr.correctedStatus, updatedBy: user.name },
        });
        await tx.attendanceRecordHistory.create({
          data: {
            recordId: rec.id,
            sessionId: corr.sessionId,
            studentId: corr.studentId,
            oldStatus: corr.originalStatus,
            newStatus: corr.correctedStatus,
            reason: corr.reason,
            changedBy: user.name,
          },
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

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('attendance/import/validate')
  async validateBulkAttendance(@CurrentUser() user: AuthUser, @Body() dto: BulkAttendanceValidateDto) {
    if (user.role === UserRole.FACULTY) {
      const alloc = await this.prisma.facultyAllocation.findFirst({
        where: { facultyId: user.facultyId!, subjectId: dto.subjectId, batchId: dto.batchId, status: 'Active' },
      });
      if (!alloc) throw new ForbiddenException('Not allocated to this subject and batch');
    }
    const existingSession = await this.prisma.attendanceSession.findUnique({
      where: { subjectId_batchId_date_period: { subjectId: dto.subjectId, batchId: dto.batchId, date: dto.date, period: dto.period } },
    });
    if (existingSession?.status === SessionStatus.LOCKED) {
      throw new ConflictException('Cannot import into an Admin-locked attendance session');
    }

    const batchStudents = await this.prisma.student.findMany({
      where: { batchId: dto.batchId, status: 'ACTIVE', subjectEnrolments: { some: { subjectId: dto.subjectId, active: true } } },
    });
    const byRoll = new Map(batchStudents.map((s) => [s.rollNumber.toUpperCase(), s]));
    const seenRolls = new Set<string>();
    const validRows: Array<{ studentId: string; rollNumber: string; status: AttendanceStatus; remarks?: string }> = [];
    const errors: Array<{ rowNumber: number; rollNumber?: string; errorCode: string; errorMessage: string; rowData: Prisma.InputJsonValue }> = [];

    dto.rows.forEach((row, idx) => {
      const roll = (row.rollNumber ?? '').trim().toUpperCase();
      const rawStatus = (row.status ?? '').trim().toUpperCase();
      const status = rawStatus === 'PRESENT' || rawStatus === 'P'
        ? AttendanceStatus.PRESENT
        : rawStatus === 'ABSENT' || rawStatus === 'A'
        ? AttendanceStatus.ABSENT
        : null;
      if (!roll || !byRoll.has(roll)) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'STUDENT_NOT_IN_CLASS', errorMessage: `Roll ${roll || '(blank)'} not enrolled in this subject/batch`, rowData: row as unknown as Prisma.InputJsonValue });
        return;
      }
      if (seenRolls.has(roll)) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'DUPLICATE_IN_FILE', errorMessage: `Duplicate roll ${roll} in file`, rowData: row as unknown as Prisma.InputJsonValue });
        return;
      }
      if (!status) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'INVALID_STATUS', errorMessage: `Invalid status "${row.status}" (use Present/Absent)`, rowData: row as unknown as Prisma.InputJsonValue });
        return;
      }
      seenRolls.add(roll);
      validRows.push({ studentId: byRoll.get(roll)!.id, rollNumber: roll, status, remarks: row.remarks });
    });

    const batch = await this.prisma.attendanceImportBatch.create({
      data: {
        sessionId: existingSession?.id,
        facultyId: user.facultyId,
        fileName: dto.fileName,
        fileFormat: dto.fileFormat ?? 'CSV',
        totalRows: dto.rows.length,
        validRows: validRows.length,
        invalidRows: errors.length,
        status: 'VALIDATED',
        errors: { create: errors },
      },
      include: { errors: true },
    });

    return { batch, validRows };
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('attendance/import/:batchId/confirm')
  async confirmBulkAttendance(
    @CurrentUser() user: AuthUser,
    @Param('batchId') batchId: string,
    @Body() dto: CreateSessionDto
  ) {
    const batch = await this.prisma.attendanceImportBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException('Attendance import batch not found');
    if (batch.status === 'CONFIRMED') throw new ConflictException('Import batch already confirmed');

    const session = await this.createSession(user, { ...dto, status: SessionStatus.SUBMITTED });
    const updatedBatch = await this.prisma.attendanceImportBatch.update({
      where: { id: batchId },
      data: { sessionId: session?.id, status: 'CONFIRMED' },
      include: { errors: true },
    });
    return { batch: updatedBatch, session };
  }
}

@Module({ controllers: [AttendanceController] })
export class AttendanceModule {}
