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
import { IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { getOrLoadSharedCache } from '../common/ttl-cache';
import { AuditService } from '../common/audit.module';
import {
  computeWeightedOverallAttendance,
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_WEIGHTS,
  extractXlsxSheetRows,
  normalizeAttendanceStatusCode,
} from '../common/domain.util';
import { getMinAttendancePct } from '../common/settings.util';
import { syncActiveExamEligibilityForScope } from '../examinations/eligibility-sync.util';
import { PrismaService } from '../prisma/prisma.service';

class RecordItemDto {
  @IsString() studentId!: string;
  @IsEnum(AttendanceStatus) status!: AttendanceStatus;
  @IsOptional() @IsString() remarks?: string;
}

class CreateSessionDto {
  @IsString() subjectId!: string;
  @IsString() batchId!: string;
  @IsOptional() @IsString() timetableEntryId?: string;
  @IsString() date!: string;
  @IsString() period!: string;
  @IsOptional() @IsInt() @Min(1) @Max(6) periodCount?: number;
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
  @IsOptional() @IsEnum(ApprovalStatus) decision?: ApprovalStatus;
  @IsOptional() @IsString() remarks?: string;
}

class EditSingleRecordDto {
  @IsEnum(AttendanceStatus) status!: AttendanceStatus;
  @IsOptional() @IsString() reason?: string;
}

class LockSessionDto {
  @IsOptional() @IsString() lockReason?: string;
}

class UpdateRuleDto {
  @IsOptional() @IsNumber() @Min(0) @Max(100) minimumAttendancePercentage?: number;
  @IsOptional() @IsString() overallCalculationMethod?: string;
  @IsOptional() @IsString() practicalCountingMode?: string;
  @IsOptional() @IsInt() @Min(1) @Max(720) correctionWindowHours?: number;
  @IsOptional() @IsBoolean() autoLockEnabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(720) autoLockAfterHours?: number;
  @IsOptional() @IsString() roundingMethod?: string;
}

class UpdateStatusTypeDto {
  @IsBoolean() countsAsAttended!: boolean;
  @IsNumber() @Min(0) @Max(1) weight!: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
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
  @IsOptional() @IsArray() rows?: BulkAttendanceImportRowDto[];
  @IsOptional() @IsString() csvText?: string;
  @IsOptional() @IsString() fileBase64?: string;
}

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller()
export class AttendanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  private async getAttendanceConfig() {
    return getOrLoadSharedCache('attendance:config', 180_000, async () => {
    const [rule, statusTypes, legacyRows] = await Promise.all([
      this.prisma.attendanceRule.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } }),
      this.prisma.attendanceStatusType.findMany({ where: { isActive: true } }),
      this.prisma.institutionSetting.findMany({
        where: { key: { in: ['minAttendancePct', 'roundingMethod', 'facultyDirectCorrection', 'editWindowHours'] } },
      }),
    ]);
    const legacy = Object.fromEntries(legacyRows.map((r) => [r.key, r.value]));
    const weights: Record<string, number> = { ...DEFAULT_ATTENDANCE_WEIGHTS };
    statusTypes.forEach((st) => {
      weights[st.code] = st.countsAsAttended ? st.weight : 0;
    });
    return {
      ruleId: rule?.id,
      minAttendancePct:
        rule?.minimumAttendancePercentage ?? Number(legacy.minAttendancePct ?? (await getMinAttendancePct(this.prisma))),
      overallCalculationMethod: rule?.overallCalculationMethod ?? 'WEIGHTED',
      practicalCountingMode: (rule?.practicalCountingMode === 'SESSION_WISE' ? 'SESSION_WISE' : 'PERIOD_WISE') as
        | 'PERIOD_WISE'
        | 'SESSION_WISE',
      editWindowHours: rule?.correctionWindowHours ?? Number(legacy.editWindowHours ?? 48),
      autoLockEnabled: rule?.autoLockEnabled ?? false,
      autoLockAfterHours: rule?.autoLockAfterHours ?? 72,
      roundingMethod: rule?.roundingMethod ?? String(legacy.roundingMethod ?? 'Round Nearest'),
      facultyDirectCorrection: Boolean(legacy.facultyDirectCorrection ?? false),
      weights,
    };
    });
  }

  private async logAttendanceAudit(user: AuthUser, action: string, details: string, sessionId?: string) {
    await this.prisma.attendanceAuditLog.create({
      data: { sessionId, actorId: user.id, actorName: user.name, role: user.role, action, details },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action,
      module: 'Attendance',
      entityId: sessionId,
      details,
    });
  }

  private async buildStudentSummary(studentId: string) {
    const [cfg, enrolments, records] = await Promise.all([
      this.getAttendanceConfig(),
      this.prisma.studentSubjectEnrolment.findMany({
        where: { studentId, active: true },
        relationLoadStrategy: 'join',
        include: { subject: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { studentId, session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } } },
        relationLoadStrategy: 'join',
        include: { session: { include: { subject: true } } },
        orderBy: { session: { date: 'desc' } },
      }),
    ]);
    const subjects = enrolments.map((e) => {
      const subRecs = records.filter((r) => r.session.subjectId === e.subjectId);
      const totals = computeWeightedSessionTotals(
        subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
        cfg.weights,
        cfg.practicalCountingMode,
        cfg.roundingMethod
      );
      return {
        subject: e.subject,
        conducted: totals.conducted,
        attended: totals.attended,
        absent: Math.max(0, Math.round((totals.conducted - totals.attended) * 100) / 100),
        percentage: totals.percentage,
        shortage: totals.conducted > 0 && totals.percentage < cfg.minAttendancePct,
      };
    });
    const overall =
      cfg.overallCalculationMethod === 'SIMPLE_AVERAGE' && subjects.length > 0
        ? {
            attended: subjects.reduce((a, b) => a + b.attended, 0),
            conducted: subjects.reduce((a, b) => a + b.conducted, 0),
            percentage:
              Math.round((subjects.reduce((a, b) => a + b.percentage, 0) / subjects.length) * 10) / 10,
          }
        : computeWeightedOverallAttendance(subjects, cfg.roundingMethod);
    return {
      studentId,
      thresholdPct: cfg.minAttendancePct,
      overallCalculationMethod: cfg.overallCalculationMethod,
      practicalCountingMode: cfg.practicalCountingMode,
      overall,
      overallShortage: overall.conducted > 0 && overall.percentage < cfg.minAttendancePct,
      subjects,
      summary: subjects,
      sessions: records,
    };
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.STUDENT, UserRole.EXAMINATION)
  @Get('attendance/rules')
  async getRules() {
    const existing = await this.prisma.attendanceRule.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } });
    if (existing) return existing;
    return this.prisma.attendanceRule.create({
      data: {
        minimumAttendancePercentage: await getMinAttendancePct(this.prisma),
        overallCalculationMethod: 'WEIGHTED',
        practicalCountingMode: 'PERIOD_WISE',
        correctionWindowHours: 48,
        autoLockEnabled: false,
        autoLockAfterHours: 72,
        roundingMethod: 'Round Nearest',
        createdBy: 'System',
      },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('attendance/rules/:id')
  async updateRule(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRuleDto) {
    const updated = await this.prisma.attendanceRule.update({ where: { id }, data: dto });
    const settingSyncs: Array<{ key: string; value: Prisma.InputJsonValue }> = [];
    if (dto.minimumAttendancePercentage !== undefined) {
      settingSyncs.push(
        { key: 'attendance.minAttendancePct', value: dto.minimumAttendancePercentage },
        { key: 'minAttendancePct', value: dto.minimumAttendancePercentage },
      );
    }
    if (dto.roundingMethod !== undefined) {
      settingSyncs.push({ key: 'roundingMethod', value: dto.roundingMethod });
    }
    if (dto.correctionWindowHours !== undefined) {
      settingSyncs.push({ key: 'editWindowHours', value: dto.correctionWindowHours });
    }
    if (dto.overallCalculationMethod !== undefined) {
      settingSyncs.push({ key: 'attendance.overallCalculationMethod', value: dto.overallCalculationMethod });
    }
    if (dto.practicalCountingMode !== undefined) {
      settingSyncs.push({ key: 'attendance.practicalCountingMode', value: dto.practicalCountingMode });
    }
    if (dto.autoLockEnabled !== undefined) {
      settingSyncs.push({ key: 'attendance.autoLockEnabled', value: dto.autoLockEnabled });
    }
    if (dto.autoLockAfterHours !== undefined) {
      settingSyncs.push({ key: 'attendance.autoLockAfterHours', value: dto.autoLockAfterHours });
    }
    for (const s of settingSyncs) {
      await this.prisma.institutionSetting.upsert({
        where: { key: s.key },
        update: { value: s.value, updatedBy: user.name },
        create: { key: s.key, value: s.value, updatedBy: user.name },
      });
    }
    await this.logAttendanceAudit(user, 'UPDATE_ATTENDANCE_RULE', JSON.stringify(dto));
    if (dto.minimumAttendancePercentage !== undefined || dto.roundingMethod !== undefined) {
      await syncActiveExamEligibilityForScope(this.prisma, {});
    }
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.STUDENT, UserRole.EXAMINATION)
  @Get('attendance/status-types')
  async getStatusTypes() {
    const existing = await this.prisma.attendanceStatusType.findMany({ orderBy: { code: 'asc' } });
    if (existing.length > 0) return existing;
    const defaults: Array<{ code: AttendanceStatus; name: string; countsAsAttended: boolean; weight: number; isDefault: boolean }> = [
      { code: AttendanceStatus.PRESENT, name: 'Present', countsAsAttended: true, weight: 1.0, isDefault: true },
      { code: AttendanceStatus.ABSENT, name: 'Absent', countsAsAttended: false, weight: 0.0, isDefault: false },
      { code: AttendanceStatus.LATE, name: 'Late', countsAsAttended: true, weight: 1.0, isDefault: false },
      { code: AttendanceStatus.ON_DUTY, name: 'On Duty', countsAsAttended: true, weight: 1.0, isDefault: false },
      { code: AttendanceStatus.MEDICAL_LEAVE, name: 'Medical Leave', countsAsAttended: false, weight: 0.0, isDefault: false },
    ];
    await this.prisma.attendanceStatusType.createMany({ data: defaults, skipDuplicates: true });
    return this.prisma.attendanceStatusType.findMany({ orderBy: { code: 'asc' } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('attendance/status-types/:code')
  async updateStatusType(
    @CurrentUser() user: AuthUser,
    @Param('code') code: AttendanceStatus,
    @Body() dto: UpdateStatusTypeDto
  ) {
    const updated = await this.prisma.attendanceStatusType.update({ where: { code }, data: dto });
    await this.logAttendanceAudit(user, 'UPDATE_STATUS_TYPE', `${code}: counts=${dto.countsAsAttended}, weight=${dto.weight}`);
    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Post('attendance/sessions')
  async createSession(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocation = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId: dto.subjectId, batchId: dto.batchId, status: 'Active' },
    });
    if (!allocation) throw new ForbiddenException('Not allocated to this subject and batch');

    const ttEntry = dto.timetableEntryId
      ? await this.prisma.classTimetableEntry.findUnique({ where: { id: dto.timetableEntryId } })
      : null;

    const duplicate = await this.prisma.attendanceSession.findUnique({
      where: { subjectId_batchId_date_period: { subjectId: dto.subjectId, batchId: dto.batchId, date: dto.date, period: dto.period } },
      include: { records: true },
    });
    if (duplicate && duplicate.status === SessionStatus.LOCKED) {
      throw new ConflictException('Attendance session is locked by Admin; submit a formal correction request');
    }
    if (duplicate && duplicate.status === SessionStatus.SUBMITTED) {
      throw new ConflictException(
        'Submitted attendance session already exists for this date and period; edit individual records before lock or submit a formal correction request',
      );
    }

    if (typeof (this.prisma as unknown as { student?: { findMany?: unknown } }).student?.findMany === 'function' && dto.records.length > 0) {
      const enrolledStudents = await this.prisma.student.findMany({
        where: {
          batchId: dto.batchId,
          status: 'ACTIVE',
          subjectEnrolments: { some: { subjectId: dto.subjectId, active: true } },
        },
        select: { id: true },
      });
      if (enrolledStudents.length > 0) {
        const enrolledSet = new Set(enrolledStudents.map((s) => s.id));
        const unauthorized = dto.records.filter((r) => !enrolledSet.has(r.studentId));
        if (unauthorized.length > 0) {
          throw new BadRequestException(
            `${unauthorized.length} student(s) are not actively enrolled in this subject and batch`,
          );
        }
      }
    }

    const mode = dto.status ?? SessionStatus.SUBMITTED;
    if (mode === SessionStatus.SUBMITTED && dto.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('Incomplete register: all students must be marked before submission');
    }
    const periodCount = dto.periodCount ?? (ttEntry?.periodNumbers.length || 1);

    const session = await this.prisma.$transaction(async (tx) => {
      if (duplicate) {
        const oldByStu = new Map(duplicate.records.map((r) => [r.studentId, r]));
        const saved = await tx.attendanceSession.update({
          where: { id: duplicate.id },
          data: {
            timetableEntryId: dto.timetableEntryId ?? duplicate.timetableEntryId,
            periodCount,
            status: mode,
            submittedAt: mode === SessionStatus.SUBMITTED ? duplicate.submittedAt ?? new Date() : duplicate.submittedAt,
          },
        });
        await tx.attendanceSessionHistory.create({
          data: {
            sessionId: saved.id,
            oldStatus: duplicate.status,
            newStatus: mode,
            action: duplicate.status === SessionStatus.SUBMITTED ? 'EDIT_SUBMITTED' : mode,
            changedBy: user.name,
          },
        });
        for (const item of dto.records) {
          const prev = oldByStu.get(item.studentId);
          if (prev) {
            if (prev.status !== item.status) {
              await tx.attendanceRecord.update({
                where: { id: prev.id },
                data: { status: item.status, remarks: item.remarks, updatedBy: user.name },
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
              data: { sessionId: saved.id, studentId: item.studentId, status: item.status, remarks: item.remarks, markedBy: user.name, updatedBy: user.name },
            });
          }
        }
        return tx.attendanceSession.findUnique({ where: { id: saved.id }, include: { records: true } });
      }
      const created = await tx.attendanceSession.create({
        data: {
          facultyId: user.facultyId!,
          subjectId: dto.subjectId,
          batchId: dto.batchId,
          academicYearId: allocation.academicYearId,
          semesterId: allocation.semesterId,
          timetableEntryId: dto.timetableEntryId,
          date: dto.date,
          period: dto.period,
          startTime: ttEntry?.startTime,
          endTime: ttEntry?.endTime,
          periodCount,
          status: mode,
          submittedAt: mode === SessionStatus.SUBMITTED ? new Date() : null,
          records: {
            create: dto.records.map((r) => ({
              studentId: r.studentId,
              status: r.status,
              remarks: r.remarks,
              markedBy: user.name,
              updatedBy: user.name,
            })),
          },
        },
        include: { records: true },
      });
      await tx.attendanceSessionHistory.create({
        data: { sessionId: created.id, newStatus: mode, action: `CREATE_${mode}`, changedBy: user.name },
      });
      return created;
    });

    await this.logAttendanceAudit(
      user,
      mode === SessionStatus.SUBMITTED ? 'SUBMIT_ATTENDANCE' : 'SAVE_ATTENDANCE_DRAFT',
      `${dto.date} ${dto.period} (${dto.records.length} students, ${periodCount} period(s))`,
      session?.id
    );
    if (mode === SessionStatus.SUBMITTED) {
      await syncActiveExamEligibilityForScope(this.prisma, {
        subjectId: dto.subjectId,
        studentIds: dto.records.map((r) => r.studentId),
      });
    }
    return session;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('attendance/sessions/:id')
  async getSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id },
      include: {
        subject: true,
        batch: true,
        records: { include: { student: { select: { id: true, rollNumber: true, name: true } } } },
        recordHistory: { orderBy: { changedAt: 'desc' } },
        sessionHistory: { orderBy: { changedAt: 'desc' } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (user.role === UserRole.FACULTY && session.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your session');
    }
    return session;
  }

  @Roles(UserRole.FACULTY)
  @Post('attendance/sessions/:id/submit')
  async submitDraftSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.attendanceSession.findUnique({ where: { id }, include: { records: true } });
    if (!existing) throw new NotFoundException('Session not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your session');
    if (existing.status === SessionStatus.LOCKED) throw new ConflictException('Session is locked by Admin');
    if (existing.records.some((r) => r.status === AttendanceStatus.UNMARKED)) {
      throw new BadRequestException('All students must be marked before submission');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.attendanceSessionHistory.create({
        data: { sessionId: id, oldStatus: existing.status, newStatus: SessionStatus.SUBMITTED, action: 'SUBMIT', changedBy: user.name },
      });
      return tx.attendanceSession.update({
        where: { id },
        data: { status: SessionStatus.SUBMITTED, submittedAt: existing.submittedAt ?? new Date() },
        include: { records: true },
      });
    });
    await this.logAttendanceAudit(user, 'SUBMIT_ATTENDANCE', `Submitted session ${existing.date} ${existing.period}`, id);
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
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
    const updated = await this.prisma.$transaction(async (tx) => {
      const prevMap = new Map(existing.records.map((r) => [r.studentId, r]));
      for (const item of dto.records) {
        const prev = prevMap.get(item.studentId);
        if (prev) {
          if (prev.status !== item.status) {
            await tx.attendanceRecord.update({
              where: { id: prev.id },
              data: { status: item.status, remarks: item.remarks, updatedBy: user.name },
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
            data: { sessionId: id, studentId: item.studentId, status: item.status, remarks: item.remarks, markedBy: user.name, updatedBy: user.name },
          });
        }
      }
      return tx.attendanceSession.update({
        where: { id },
        data: {
          status: dto.status,
          submittedAt: dto.status === SessionStatus.SUBMITTED ? existing.submittedAt ?? new Date() : existing.submittedAt,
        },
        include: { records: true },
      });
    });
    if (dto.status === SessionStatus.SUBMITTED) {
      await syncActiveExamEligibilityForScope(this.prisma, {
        subjectId: existing.subjectId,
        studentIds: dto.records.map((r) => r.studentId),
      });
    }
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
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

    await this.logAttendanceAudit(user, 'EDIT_ATTENDANCE_BEFORE_LOCK', `${rec.status} -> ${dto.status} (${dto.reason ?? 'pre-lock edit'})`, sessionId);
    await syncActiveExamEligibilityForScope(this.prisma, {
      subjectId: session.subjectId,
      studentId: rec.studentId,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('attendance/sessions/:id/lock')
  async lockSession(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LockSessionDto) {
    const session = await this.prisma.attendanceSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('Session not found');
    if (session.status === SessionStatus.DRAFT) {
      throw new BadRequestException('Draft session must be submitted before locking');
    }
    const lockReason = dto.lockReason?.trim() || 'Locked by Admin';
    const locked = await this.prisma.$transaction(async (tx) => {
      await tx.attendanceSessionHistory.create({
        data: { sessionId: id, oldStatus: session.status, newStatus: SessionStatus.LOCKED, action: 'MANUAL_LOCK', reason: lockReason, changedBy: user.name },
      });
      return tx.attendanceSession.update({
        where: { id },
        data: { status: SessionStatus.LOCKED, lockedAt: new Date(), lockedBy: user.name, lockReason },
      });
    });
    await this.logAttendanceAudit(user, 'LOCK_ATTENDANCE_SESSION', lockReason, id);
    return locked;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('attendance/sessions/auto-lock')
  async autoLockExpiredSessions(@CurrentUser() user: AuthUser) {
    const cfg = await this.getAttendanceConfig();
    if (!cfg.autoLockEnabled) {
      return { lockedCount: 0, message: 'Auto-lock deadline policy is disabled; enable it in Attendance Rules first.' };
    }
    const cutoff = new Date(Date.now() - cfg.autoLockAfterHours * 3600 * 1000);
    const eligible = await this.prisma.attendanceSession.findMany({
      where: { status: SessionStatus.SUBMITTED, submittedAt: { lte: cutoff } },
      select: { id: true, status: true },
    });
    if (eligible.length > 0) {
      const now = new Date();
      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceSessionHistory.createMany({
          data: eligible.map((s) => ({
            sessionId: s.id,
            oldStatus: s.status,
            newStatus: SessionStatus.LOCKED,
            action: 'AUTO_LOCK',
            reason: `Auto-locked after ${cfg.autoLockAfterHours}h deadline`,
            changedBy: user.name,
          })),
        });
        await tx.attendanceSession.updateMany({
          where: { id: { in: eligible.map((s) => s.id) } },
          data: {
            status: SessionStatus.LOCKED,
            lockedAt: now,
            lockedBy: user.name,
            lockReason: `Auto-locked after ${cfg.autoLockAfterHours}h deadline`,
          },
        });
      });
    }
    await this.logAttendanceAudit(user, 'AUTO_LOCK_ATTENDANCE_SESSIONS', `Locked ${eligible.length} expired submitted session(s)`);
    return { lockedCount: eligible.length, autoLockAfterHours: cfg.autoLockAfterHours };
  }

  private async assertFacultyStudentAccess(user: AuthUser, studentId: string): Promise<void> {
    if (user.role !== UserRole.FACULTY) return;
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const stu = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { subjectEnrolments: { where: { active: true }, select: { subjectId: true } } },
    });
    if (!stu) throw new NotFoundException('Student not found');
    const subjectIds = stu.subjectEnrolments.map((e) => e.subjectId);
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: {
        facultyId: user.facultyId,
        status: 'Active',
        batchId: stu.batchId,
        ...(subjectIds.length > 0 ? { subjectId: { in: subjectIds } } : {}),
      },
      select: { id: true },
    });
    if (!alloc) {
      throw new ForbiddenException('Student is not assigned to your active subject/batch allocations');
    }
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('attendance/sessions')
  listSessions(
    @CurrentUser() user: AuthUser,
    @Query('subjectId') subjectId?: string,
    @Query('batchId') batchId?: string,
    @Query('status') status?: SessionStatus
  ) {
    if (user.role === UserRole.FACULTY && !user.facultyId) {
      throw new NotFoundException('Faculty profile not linked');
    }
    return this.prisma.attendanceSession.findMany({
      where: {
        ...(user.role === UserRole.FACULTY ? { facultyId: user.facultyId! } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(batchId ? { batchId } : {}),
        ...(status ? { status } : {}),
      },
      relationLoadStrategy: 'join',
      include: {
        subject: true,
        batch: true,
        recordHistory: { select: { id: true } },
        records: { include: { student: { select: { id: true, rollNumber: true, name: true } } } },
      },
      orderBy: { date: 'desc' },
      take: 200,
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/attendance')
  async myAttendance(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.buildStudentSummary(user.studentId);
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('attendance/students/:id/summary')
  async studentSummary(@CurrentUser() user: AuthUser, @Param('id') studentId: string) {
    await this.assertFacultyStudentAccess(user, studentId);
    return this.buildStudentSummary(studentId);
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('attendance/students/:id/subjects')
  async studentSubjects(@CurrentUser() user: AuthUser, @Param('id') studentId: string) {
    await this.assertFacultyStudentAccess(user, studentId);
    const res = await this.buildStudentSummary(studentId);
    return res.subjects;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('attendance/students/:id/history')
  async studentHistory(@CurrentUser() user: AuthUser, @Param('id') studentId: string) {
    await this.assertFacultyStudentAccess(user, studentId);
    const res = await this.buildStudentSummary(studentId);
    return res.sessions;
  }

  private async computeAttendanceSummaryRows(batchId?: string, subjectId?: string, facultyId?: string) {
    const [cfg, allocs] = await Promise.all([
      this.getAttendanceConfig(),
      facultyId
        ? this.prisma.facultyAllocation.findMany({
            where: { facultyId, status: 'Active' },
            select: { batchId: true, subjectId: true },
          })
        : Promise.resolve(null),
    ]);
    let allowedPairs: Set<string> | null = null;
    let allowedBatchIds: string[] | null = null;
    if (allocs) {
      allowedPairs = new Set(allocs.map((a) => `${a.batchId}:${a.subjectId}`));
      allowedBatchIds = [...new Set(allocs.map((a) => a.batchId))];
      if (allowedBatchIds.length === 0) return [];
    }
    const [students, records] = await Promise.all([
      this.prisma.student.findMany({
        where: {
          status: 'ACTIVE',
          ...(batchId ? { batchId } : allowedBatchIds ? { batchId: { in: allowedBatchIds } } : {}),
        },
        relationLoadStrategy: 'join',
        include: { batch: true, subjectEnrolments: { where: { active: true, ...(subjectId ? { subjectId } : {}) }, include: { subject: true } } },
        orderBy: { rollNumber: 'asc' },
        take: 2000,
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          session: {
            status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] },
            ...(subjectId ? { subjectId } : {}),
            ...(batchId ? { batchId } : allowedBatchIds ? { batchId: { in: allowedBatchIds } } : {}),
          },
        },
        relationLoadStrategy: 'join',
        include: { session: { select: { subjectId: true, periodCount: true } } },
      }),
    ]);
    const recordsByKey = new Map<string, typeof records>();
    for (const r of records) {
      const key = `${r.studentId}:${r.session.subjectId}`;
      const bucket = recordsByKey.get(key);
      if (bucket) bucket.push(r);
      else recordsByKey.set(key, [r]);
    }
    return students.flatMap((stu) =>
      stu.subjectEnrolments
        .filter((e) => !allowedPairs || allowedPairs.has(`${stu.batchId}:${e.subjectId}`))
        .map((e) => {
          const subRecs = recordsByKey.get(`${stu.id}:${e.subjectId}`) ?? [];
          const totals = computeWeightedSessionTotals(
            subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
            cfg.weights,
            cfg.practicalCountingMode,
            cfg.roundingMethod
          );
          return {
            studentId: stu.id,
            rollNumber: stu.rollNumber,
            studentName: stu.name,
            batchId: stu.batchId,
            batchName: stu.batch.name,
            subjectId: e.subjectId,
            subjectCode: e.subject.code,
            subjectName: e.subject.name,
            attended: totals.attended,
            conducted: totals.conducted,
            percentage: totals.percentage,
            shortage: totals.conducted > 0 && totals.percentage < cfg.minAttendancePct,
          };
        })
    );
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('attendance/summary')
  async summary(
    @CurrentUser() user: AuthUser,
    @Query('batchId') batchId?: string,
    @Query('subjectId') subjectId?: string
  ) {
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      return this.computeAttendanceSummaryRows(batchId, subjectId, user.facultyId);
    }
    return this.computeAttendanceSummaryRows(batchId, subjectId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('attendance/shortages')
  async shortages(
    @Query('batchId') batchId?: string,
    @Query('subjectId') subjectId?: string
  ) {
    const all = await this.computeAttendanceSummaryRows(batchId, subjectId);
    return all.filter((r) => r.shortage);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('attendance/reports/shortages')
  async reportShortages(
    @Query('batchId') batchId?: string,
    @Query('subjectId') subjectId?: string
  ) {
    return this.shortages(batchId, subjectId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('attendance/reports/subject-wise')
  async reportSubjectWise(@Query('subjectId') subjectId?: string) {
    return this.computeAttendanceSummaryRows(undefined, subjectId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('attendance/reports/batch-wise')
  async reportBatchWise(@Query('batchId') batchId?: string) {
    return this.computeAttendanceSummaryRows(batchId);
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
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
    const cfg = await this.getAttendanceConfig();
    const deadlineMs = cfg.editWindowHours * 3600 * 1000;
    const submittedMs = record.session.submittedAt ? record.session.submittedAt.getTime() : Date.now();
    const withinFacultyWindow = record.session.status !== SessionStatus.LOCKED && Date.now() - submittedMs <= deadlineMs;
    const facultyReviewDeadline = new Date(submittedMs + deadlineMs);
    const direct = user.role !== UserRole.FACULTY || (cfg.facultyDirectCorrection && record.session.status !== SessionStatus.LOCKED);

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
      const created = await tx.attendanceCorrection.create({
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
      if (direct) {
        await tx.attendanceApprovalHistory.create({
          data: {
            correctionId: created.id,
            reviewLevel: user.role === UserRole.FACULTY ? 'FACULTY' : 'ADMIN',
            decision: ApprovalStatus.APPROVED,
            remarks: 'Auto-approved by policy',
            reviewedBy: user.name,
          },
        });
      }
      return created;
    });

    await this.logAttendanceAudit(
      user,
      direct ? 'APPLY_ATTENDANCE_CORRECTION' : 'REQUEST_ATTENDANCE_CORRECTION',
      `${record.status} -> ${dto.correctedStatus} (${withinFacultyWindow ? 'FACULTY window' : 'ADMIN review'}): ${dto.reason}`,
      dto.sessionId
    );
    if (direct) {
      await syncActiveExamEligibilityForScope(this.prisma, {
        subjectId: record.session.subjectId,
        studentId: dto.studentId,
      });
    }
    return correction;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('attendance/corrections')
  listCorrections(@CurrentUser() user: AuthUser) {
    return this.prisma.attendanceCorrection.findMany({
      where: user.role === UserRole.FACULTY && user.facultyId ? { session: { facultyId: user.facultyId } } : {},
      include: {
        student: { select: { rollNumber: true, name: true } },
        subject: true,
        session: true,
        approvalHistory: { orderBy: { reviewedAt: 'desc' } },
      },
      orderBy: { requestedAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('attendance/corrections/:id/approve')
  approveCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewCorrectionDto) {
    return this.reviewCorrection(user, id, { decision: ApprovalStatus.APPROVED, remarks: dto.remarks });
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('attendance/corrections/:id/reject')
  rejectCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewCorrectionDto) {
    return this.reviewCorrection(user, id, { decision: ApprovalStatus.REJECTED, remarks: dto.remarks });
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Patch('attendance/corrections/:id/review')
  async reviewCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewCorrectionDto) {
    const decision = dto.decision ?? ApprovalStatus.APPROVED;
    const corr = await this.prisma.attendanceCorrection.findUnique({ where: { id }, include: { session: true } });
    if (!corr) throw new NotFoundException('Correction request not found');
    if (corr.status === ApprovalStatus.APPROVED || corr.status === ApprovalStatus.REJECTED) {
      throw new ConflictException('Correction already reviewed');
    }
    const windowExpired = corr.facultyReviewDeadline ? Date.now() > corr.facultyReviewDeadline.getTime() : true;
    const isAdmin = user.role === UserRole.SUPER_ADMIN;
    if (!isAdmin) {
      if (corr.session.facultyId !== user.facultyId) {
        throw new ForbiddenException('Only assigned faculty can review within correction window');
      }
      if (windowExpired || corr.session.status === SessionStatus.LOCKED || corr.reviewLevel === 'ADMIN') {
        throw new ForbiddenException('Faculty correction window expired or session locked; escalated to Admin');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (decision === ApprovalStatus.APPROVED) {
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
      await tx.attendanceApprovalHistory.create({
        data: {
          correctionId: id,
          reviewLevel: isAdmin ? 'ADMIN' : 'FACULTY',
          decision,
          remarks: dto.remarks,
          reviewedBy: user.name,
        },
      });
      // Preserve existing LOCKED status if session was locked; never silently reopen locked sessions
      return tx.attendanceCorrection.update({
        where: { id },
        data: { status: decision, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks },
      });
    });

    await this.logAttendanceAudit(user, `CORRECTION_${decision}`, `${corr.originalStatus} -> ${corr.correctedStatus} (${decision})`, corr.sessionId);
    if (decision === ApprovalStatus.APPROVED) {
      await syncActiveExamEligibilityForScope(this.prisma, {
        subjectId: corr.subjectId,
        studentId: corr.studentId,
      });
    }
    return updated;
  }

  private parseRowsFromUpload(dto: BulkAttendanceValidateDto): BulkAttendanceImportRowDto[] {
    if (dto.rows && dto.rows.length > 0) return dto.rows;
    if (dto.fileBase64 && dto.fileName.toLowerCase().endsWith('.xlsx')) {
      const sheetRows = extractXlsxSheetRows(Buffer.from(dto.fileBase64, 'base64'));
      const dataRows = sheetRows[0]?.some((c) => c.toLowerCase().includes('roll')) ? sheetRows.slice(1) : sheetRows;
      return dataRows.map((cols) => ({ rollNumber: cols[0], status: cols[1], remarks: cols[2] }));
    }
    if (dto.csvText) {
      const lines = dto.csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const dataLines = lines[0]?.toLowerCase().includes('roll') ? lines.slice(1) : lines;
      return dataLines.map((line) => {
        const [rollNumber = '', status = '', remarks = ''] = line.split(',').map((s) => s.trim());
        return { rollNumber, status, remarks };
      });
    }
    return [];
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('attendance/imports/upload')
  uploadAndValidateBulkAttendance(@CurrentUser() user: AuthUser, @Body() dto: BulkAttendanceValidateDto) {
    return this.validateBulkAttendance(user, dto);
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('attendance/import/validate')
  async validateBulkAttendance(@CurrentUser() user: AuthUser, @Body() dto: BulkAttendanceValidateDto) {
    const ext = dto.fileName.toLowerCase();
    if (!ext.endsWith('.csv') && !ext.endsWith('.xlsx')) {
      throw new BadRequestException('Only .xlsx and .csv attendance files are supported');
    }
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
    const parsedRows = this.parseRowsFromUpload(dto);
    const validRows: Array<{ studentId: string; rollNumber: string; status: AttendanceStatus; remarks?: string }> = [];
    const errors: Array<{ rowNumber: number; rollNumber?: string; errorCode: string; errorMessage: string; rowData: Prisma.InputJsonValue }> = [];

    parsedRows.forEach((row, idx) => {
      const roll = (row.rollNumber ?? '').trim().toUpperCase();
      const normalized = normalizeAttendanceStatusCode(row.status);
      const status = normalized ? AttendanceStatus[normalized] : null;
      if (!roll || !byRoll.has(roll)) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'STUDENT_NOT_IN_CLASS', errorMessage: `Roll ${roll || '(blank)'} not enrolled in this subject/batch`, rowData: row as unknown as Prisma.InputJsonValue });
        return;
      }
      if (seenRolls.has(roll)) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'DUPLICATE_IN_FILE', errorMessage: `Duplicate roll ${roll} in file`, rowData: row as unknown as Prisma.InputJsonValue });
        return;
      }
      if (!status) {
        errors.push({ rowNumber: idx + 1, rollNumber: roll, errorCode: 'INVALID_STATUS', errorMessage: `Invalid status "${row.status}" (use Present/Absent/Late/On Duty/Medical Leave)`, rowData: row as unknown as Prisma.InputJsonValue });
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
        fileFormat: dto.fileFormat ?? (ext.endsWith('.xlsx') ? 'XLSX' : 'CSV'),
        totalRows: parsedRows.length,
        validRows: validRows.length,
        invalidRows: errors.length,
        status: 'VALIDATED',
        errors: { create: errors },
      },
      include: { errors: true },
    });

    return { batch, validRows };
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('attendance/imports/:batchId/confirm')
  confirmBulkAlias(@CurrentUser() user: AuthUser, @Param('batchId') batchId: string, @Body() dto: CreateSessionDto) {
    return this.confirmBulkAttendance(user, batchId, dto);
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('attendance/imports/:batchId/errors')
  getImportErrors(@Param('batchId') batchId: string) {
    return this.prisma.attendanceImportError.findMany({ where: { batchId }, orderBy: { rowNumber: 'asc' } });
  }
}

@Module({ controllers: [AttendanceController] })
export class AttendanceModule {}
