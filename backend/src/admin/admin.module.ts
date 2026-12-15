import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Module, NotFoundException, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, StudentStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { invalidateJwtUserCache } from '../auth/jwt.strategy';
import { AuditService } from '../common/audit.module';
import { getOrLoadSharedCache } from '../common/ttl-cache';
import { DEFAULT_INITIAL_PASSWORD, toCsv } from '../common/domain.util';
import { syncActiveExamEligibilityForScope } from '../examinations/eligibility-sync.util';
import { provisionFacultyInTx } from '../faculty/faculty.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { registerStudentInTx } from '../students/students.module';

const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  STUDENT: ['student.self.view', 'student.self.edit_contact', 'exam.register', 'fee.pay'],
  FACULTY: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review'],
  EXAMINATION: ['exam.configure', 'exam.eligibility', 'exam.schedule', 'exam.hallticket', 'marks.manage'],
  ACCOUNTS: ['fee.configure', 'fee.assign', 'payment.verify', 'payment.reconcile', 'receipt.generate'],
  SUPER_ADMIN: ['user.manage', 'system.manage', 'results.approve', 'results.publish'],
};

class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(6) password!: string;
  @IsString() name!: string;
  @IsEnum(UserRole) role!: UserRole;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() academicYearId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() rollNumber?: string;
  @IsOptional() @IsString() mobile?: string;
}

class UpdateUserDto {
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
}

class ResetUserPasswordDto {
  @IsString() @MinLength(6) password!: string;
}

const ALLOWED_SETTING_KEYS = new Set<string>([
  'institution.name',
  'institutionName',
  'attendance.minAttendancePct',
  'minAttendancePct',
  'attendance.condonationMinPct',
  'roundingMethod',
  'facultyDirectCorrection',
  'editWindowHours',
  'attendance.overallCalculationMethod',
  'attendance.practicalCountingMode',
  'attendance.autoLockEnabled',
  'attendance.autoLockAfterHours',
  'attendance.statusConfigs',
  'attendance.electiveTransitionPolicy',
  'attendance.zeroSessionPolicy',
  'exams.maxSupplementaryAttempts',
  'fees.examFeePaise',
  'fees.condonationFeePaise',
  'fees.revaluationFeePaise',
  'examinerRemuneration.invigilationPerDutyPaise',
  'examinerRemuneration.evaluationPerScriptPaise',
  'examinerRemuneration.practicalPerSessionPaise',
  'exams.revaluationWindowDays',
  'exams.revaluationDiffThreshold',
  'exams.hallTicketShortagePolicy',
  'exams.seatingAdjacencyMode',
  'exams.resultApprovalRequired',
  'notifications.channels',
  'grading.gradeBands',
]);

@ApiTags('Admin & Governance')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier?: NotificationDispatchService
  ) {}

  private async notifyProvisionedUser(account: { id: string; name: string; role: UserRole }) {
    if (!this.notifier) return;
    try {
      if (account.role === UserRole.STUDENT) {
        const student = await this.prisma.student.findUnique({
          where: { userId: account.id },
          select: { id: true, name: true },
        });
        if (student) {
          await this.notifier.notifyNewUserAboutPublishedCalendar({
            role: UserRole.STUDENT,
            studentId: student.id,
            displayName: student.name,
          });
        }
      } else if (account.role === UserRole.FACULTY) {
        const faculty = await this.prisma.faculty.findUnique({
          where: { userId: account.id },
          select: { id: true, name: true },
        });
        if (faculty) {
          await this.notifier.notifyNewUserAboutPublishedCalendar({
            role: UserRole.FACULTY,
            facultyId: faculty.id,
            displayName: faculty.name,
          });
        }
      }
    } catch {
      // Calendar notification must not block user creation.
    }
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('dashboard')
  async dashboard() {
    const [
      students,
      activeStudents,
      passedOutStudents,
      certificatesTotal,
      faculty,
      departments,
      subjects,
      pendingRequests,
      pendingCorrections,
      feeRows,
    ] = await Promise.all([
      this.prisma.student.count(),
      this.prisma.student.count({ where: { status: StudentStatus.ACTIVE } }),
      this.prisma.student.count({ where: { status: StudentStatus.PASSED_OUT } }),
      this.prisma.certificate.count(),
      this.prisma.faculty.count(),
      this.prisma.department.count(),
      this.prisma.subject.count(),
      this.prisma.studentRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.attendanceCorrection.count({ where: { status: 'PENDING' } }),
      this.prisma.studentFeeRecord.findMany({ select: { assignedPaise: true, paidPaise: true, outstandingPaise: true } }),
    ]);
    return {
      students,
      activeStudents,
      passedOutStudents,
      certificatesTotal,
      faculty,
      departments,
      subjects,
      pendingRequests,
      pendingCorrections,
      feeOversight: {
        assignedPaise: feeRows.reduce((a, b) => a + b.assignedPaise, 0),
        paidPaise: feeRows.reduce((a, b) => a + b.paidPaise, 0),
        outstandingPaise: feeRows.reduce((a, b) => a + b.outstandingPaise, 0),
      },
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('users')
  listUsers() {
    return this.prisma.user.findMany({
      select: { id: true, email: true, name: true, role: true, active: true, permissions: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async ensureRoleProfileInTx(
    tx: Prisma.TransactionClient,
    account: { id: string; email: string; name: string; role: UserRole },
    dto: Partial<CreateUserDto>,
    actorName: string
  ) {
    if (account.role === UserRole.FACULTY) {
      const existingFac = await tx.faculty.findFirst({
        where: { OR: [{ userId: account.id }, { institutionalEmail: account.email }] },
      });
      if (existingFac) {
        if (!existingFac.userId) {
          await tx.faculty.update({ where: { id: existingFac.id }, data: { userId: account.id } });
        } else if (existingFac.userId !== account.id) {
          throw new ConflictException('Faculty profile is already linked to another login account');
        }
        return;
      }
      const dept =
        (dto.departmentId ? await tx.department.findUnique({ where: { id: dto.departmentId } }) : null) ??
        (await tx.department.findFirst({ where: { status: 'Active' } })) ??
        (await tx.department.findFirst());
      if (!dept) {
        throw new BadRequestException('Configure at least one Department before creating a Faculty account');
      }
      await provisionFacultyInTx(tx, {
        name: account.name,
        institutionalEmail: account.email,
        departmentId: dept.id,
        designation: dto.designation?.trim() || 'Assistant Professor',
      });
      return;
    }

    if (account.role === UserRole.STUDENT) {
      const existingStu = await tx.student.findFirst({
        where: { OR: [{ userId: account.id }, { institutionalEmail: account.email }] },
      });
      if (existingStu) {
        if (!existingStu.userId) {
          await tx.student.update({ where: { id: existingStu.id }, data: { userId: account.id } });
        } else if (existingStu.userId !== account.id) {
          throw new ConflictException('Student profile is already linked to another login account');
        }
        return;
      }
      const [ay, branch, semester] = await Promise.all([
        dto.academicYearId
          ? tx.academicYear.findUnique({ where: { id: dto.academicYearId } })
          : tx.academicYear.findFirst({ where: { isCurrent: true } }).then((r) => r ?? tx.academicYear.findFirst()),
        dto.branchId ? tx.branch.findUnique({ where: { id: dto.branchId } }) : tx.branch.findFirst(),
        dto.semesterId
          ? tx.semester.findUnique({ where: { id: dto.semesterId } })
          : tx.semester.findFirst({ orderBy: { number: 'asc' } }),
      ]);
      const courseId = dto.courseId || branch?.courseId || (await tx.course.findFirst())?.id;
      const departmentId = dto.departmentId || branch?.departmentId;
      const batch =
        (dto.batchId ? await tx.batch.findUnique({ where: { id: dto.batchId } }) : null) ??
        (branch && semester && ay
          ? await tx.batch.findFirst({
              where: { branchId: branch.id, semesterId: semester.id, academicYearId: ay.id },
            })
          : null) ??
        (await tx.batch.findFirst());
      if (!ay || !courseId || !branch || !semester || !batch || !departmentId) {
        throw new BadRequestException(
          'Configure Academic Year, Course, Branch, Semester, and Batch before creating a Student account'
        );
      }
      const rollNumber = dto.rollNumber?.trim();
      if (!rollNumber) {
        throw new BadRequestException('Roll number is required when creating a Student account');
      }
      await registerStudentInTx(
        tx,
        {
          rollNumber,
          mobile: dto.mobile?.trim() || undefined,
          name: account.name,
          institutionalEmail: account.email,
          departmentId,
          courseId,
          branchId: branch.id,
          academicYearId: ay.id,
          semesterId: semester.id,
          batchId: batch.id,
        },
        actorName
      );
    }
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('users')
  async createUser(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto) {
    if (dto.role === UserRole.SUPER_ADMIN && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only Super Admin can create Super Admin accounts');
    }
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException(`User with email ${email} already exists`);
    const rawPassword = dto.password.trim();
    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const permissions =
      dto.permissions && dto.permissions.length > 0 ? dto.permissions : DEFAULT_ROLE_PERMISSIONS[dto.role] ?? [];

    const created = await this.prisma.$transaction(async (tx) => {
      const account = await tx.user.create({
        data: {
          email,
          passwordHash,
          mustResetPassword: rawPassword === DEFAULT_INITIAL_PASSWORD,
          active: true,
          name: dto.name.trim(),
          role: dto.role,
          permissions,
        },
        select: { id: true, email: true, name: true, role: true, active: true, permissions: true },
      });
      await this.ensureRoleProfileInTx(tx, account, dto, user.name);
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'CREATE_USER',
        module: 'Admin',
        entityId: account.id,
        details: `Created user ${account.email} (${account.role})`,
      }, tx);
      return account;
    });

    await this.notifyProvisionedUser(created);
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('users/:id')
  async updateUser(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    if ((existing.role === UserRole.SUPER_ADMIN || dto.role === UserRole.SUPER_ADMIN) && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only Super Admin can assign or modify Super Admin accounts');
    }
    if (id === user.id && dto.active === false) {
      throw new ForbiddenException('You cannot deactivate your own active administrator account');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const account = await tx.user.update({
        where: { id },
        data: dto,
        select: { id: true, email: true, name: true, role: true, active: true, permissions: true },
      });
      if (account.role === UserRole.FACULTY || account.role === UserRole.STUDENT) {
        await this.ensureRoleProfileInTx(tx, account, {}, user.name);
      }
      return account;
    });
    invalidateJwtUserCache(id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_USER_ACCESS',
      module: 'Admin',
      entityId: id,
      details: `Updated user ${updated.email} (active=${updated.active}, role=${updated.role})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('users/:id/reset-password')
  async resetUserPassword(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResetUserPasswordDto,
  ) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    const passwordHash = await bcrypt.hash(dto.password.trim(), 10);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id },
        data: { passwordHash, mustResetPassword: true },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    invalidateJwtUserCache(id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADMIN_RESET_USER_PASSWORD',
      module: 'Admin',
      entityId: id,
      details: `Administrator reset password for ${existing.email} (${existing.role})`,
    });
    return { reset: true, email: existing.email };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('users/:id')
  async deleteUser(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (id === user.id) {
      throw new ForbiddenException('You cannot delete your own active administrator account.');
    }
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    const [linkedStu, linkedFac] = await Promise.all([
      this.prisma.student.count({ where: { userId: id } }),
      this.prisma.faculty.count({ where: { userId: id } }),
    ]);
    if (linkedStu > 0 || linkedFac > 0) {
      throw new ConflictException(
        `Cannot delete user "${existing.email}" because a Student or Faculty profile is linked. Deactivate the account instead.`,
      );
    }
    await this.prisma.$transaction([
      this.prisma.refreshToken.deleteMany({ where: { userId: id } }),
      this.prisma.notificationReadState.deleteMany({ where: { userId: id } }),
      this.prisma.user.delete({ where: { id } }),
    ]);
    invalidateJwtUserCache(id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_USER',
      module: 'Admin',
      entityId: id,
      details: `Deleted standalone user account ${existing.email} (${existing.role})`,
    });
    return { deleted: true };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('settings')
  getSettings() {
    return getOrLoadSharedCache('admin:settings', 180_000, () =>
      this.prisma.institutionSetting.findMany({ orderBy: { key: 'asc' } }),
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Put('settings/:key')
  async updateSetting(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body('value') value: unknown) {
    if (!ALLOWED_SETTING_KEYS.has(key)) {
      throw new BadRequestException(`Unsupported institution setting key: ${key}`);
    }
    if (value === undefined) {
      throw new BadRequestException('Setting value is required');
    }
    if (
      key === 'attendance.minAttendancePct' ||
      key === 'minAttendancePct' ||
      key === 'attendance.condonationMinPct'
    ) {
      const pct = Number(value);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        throw new BadRequestException(`${key} must be a percentage between 0 and 100`);
      }
    } else if (
      key === 'fees.examFeePaise' ||
      key === 'fees.condonationFeePaise' ||
      key === 'fees.revaluationFeePaise' ||
      key === 'examinerRemuneration.invigilationPerDutyPaise' ||
      key === 'examinerRemuneration.evaluationPerScriptPaise' ||
      key === 'examinerRemuneration.practicalPerSessionPaise'
    ) {
      const paise = Number(value);
      if (!Number.isFinite(paise) || !Number.isInteger(paise) || paise < 0) {
        throw new BadRequestException(`${key} must be a non-negative integer`);
      }
    } else if (key === 'exams.revaluationWindowDays' || key === 'exams.revaluationDiffThreshold') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) {
        throw new BadRequestException(`${key} must be a non-negative number`);
      }
    } else if (
      key === 'exams.hallTicketShortagePolicy' &&
      value !== 'BLOCK_ALL' &&
      value !== 'PARTIAL_ELIGIBLE_SUBJECTS'
    ) {
      throw new BadRequestException('Invalid hallTicketShortagePolicy value');
    } else if (
      key === 'exams.seatingAdjacencyMode' &&
      value !== 'HORIZONTAL' &&
      value !== 'CHECKERBOARD_2D'
    ) {
      throw new BadRequestException('Invalid seatingAdjacencyMode value');
    } else if (
      key === 'attendance.electiveTransitionPolicy' &&
      value !== 'SEPARATE_HISTORY' &&
      value !== 'CARRY_FORWARD'
    ) {
      throw new BadRequestException('Invalid electiveTransitionPolicy value');
    } else if (
      key === 'attendance.zeroSessionPolicy' &&
      value !== 'REQUIRE_SESSIONS' &&
      value !== 'ELIGIBLE'
    ) {
      throw new BadRequestException('Invalid zeroSessionPolicy value');
    } else if (key === 'exams.maxSupplementaryAttempts' && value !== null) {
      const n = Number(value);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        throw new BadRequestException('exams.maxSupplementaryAttempts must be a non-negative integer or null');
      }
    } else if (key === 'exams.resultApprovalRequired' && typeof value !== 'boolean') {
      throw new BadRequestException('exams.resultApprovalRequired must be a boolean');
    }

    const saved = await this.prisma.institutionSetting.upsert({
      where: { key },
      update: { value: value as never, updatedBy: user.name },
      create: { key, value: value as never, updatedBy: user.name },
    });
    // Keep active AttendanceRule synchronized with InstitutionSetting so policy changes take effect immediately
    const rulePatch: Record<string, unknown> = {};
    if (key === 'attendance.minAttendancePct' || key === 'minAttendancePct') {
      const pct = Number(value);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) rulePatch.minimumAttendancePercentage = pct;
    } else if (key === 'roundingMethod') {
      rulePatch.roundingMethod = String(value);
    } else if (key === 'editWindowHours') {
      const hrs = Number(value);
      if (Number.isFinite(hrs) && hrs > 0) rulePatch.correctionWindowHours = Math.round(hrs);
    } else if (key === 'attendance.overallCalculationMethod') {
      rulePatch.overallCalculationMethod = String(value);
    } else if (key === 'attendance.practicalCountingMode') {
      rulePatch.practicalCountingMode = String(value);
    } else if (key === 'attendance.autoLockEnabled') {
      rulePatch.autoLockEnabled = Boolean(value);
    } else if (key === 'attendance.autoLockAfterHours') {
      const hrs = Number(value);
      if (Number.isFinite(hrs) && hrs > 0) rulePatch.autoLockAfterHours = Math.round(hrs);
    }
    if (Object.keys(rulePatch).length > 0 && this.prisma.attendanceRule?.updateMany) {
      await this.prisma.attendanceRule.updateMany({ where: { isActive: true }, data: rulePatch });
      if (rulePatch.minimumAttendancePercentage !== undefined || rulePatch.roundingMethod !== undefined) {
        await syncActiveExamEligibilityForScope(this.prisma, {});
      }
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_INSTITUTION_SETTING',
      module: 'Admin',
      entityId: key,
      details: `Set ${key} = ${JSON.stringify(value)}`,
    });
    return saved;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ACCOUNTS)
  @Get('audit-logs')
  async auditLogs(
    @CurrentUser() user: AuthUser,
    @Query('module') mod?: string,
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    // Accounts scope is hard-preserved in all branches: ACCOUNTS can never widen
    // beyond module='Accounts', whatever filters are supplied.
    const scopedMod = user.role === UserRole.ACCOUNTS ? 'Accounts' : mod && mod !== 'ALL' ? mod : undefined;
    const effectiveFrom = dateFrom || from;
    const effectiveTo = dateTo || to;
    const q = search?.trim();

    const parseDate = (value: string, label: string, isEnd = false) => {
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
      const d = new Date(isDateOnly ? `${value}T00:00:00.000Z` : value);
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`Invalid ${label} date filter`);
      if (isEnd && isDateOnly) d.setUTCDate(d.getUTCDate() + 1);
      return d;
    };

    const timestampRange: Prisma.DateTimeFilter = {};
    if (effectiveFrom) timestampRange.gte = parseDate(effectiveFrom, 'dateFrom');
    if (effectiveTo) timestampRange.lt = parseDate(effectiveTo, 'dateTo', true);

    const where: Prisma.AuditLogWhereInput = {
      ...(scopedMod ? { module: scopedMod } : {}),
      ...(effectiveFrom || effectiveTo ? { timestamp: timestampRange } : {}),
      ...(q
        ? {
            OR: [
              { actorName: { contains: q, mode: 'insensitive' as const } },
              { action: { contains: q, mode: 'insensitive' as const } },
              { details: { contains: q, mode: 'insensitive' as const } },
              ...(user.role !== UserRole.ACCOUNTS ? [{ module: { contains: q, mode: 'insensitive' as const } }] : []),
            ],
          }
        : {}),
    };

    const requested = page !== undefined || size !== undefined;
    if (!requested) {
      const take = limit ? Math.min(500, Math.max(1, Number(limit) || 100)) : 100;
      const rows = await this.prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        take,
      });
      if (format === 'csv' && res) {
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.csv"');
        return toCsv(
          ['Timestamp', 'Actor', 'Role', 'Module', 'Action', 'EntityId', 'Details'],
          rows.map((l) => [l.timestamp.toISOString(), l.actorName, l.role ?? '', l.module, l.action, l.entityId ?? '', l.details]),
        );
      }
      return rows;
    }

    const parsedPage = Math.floor(Number(page));
    const parsedSize = Math.floor(Number(size));
    const pageNum = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const pageSize = Number.isFinite(parsedSize) && parsedSize >= 1 ? Math.min(100, parsedSize) : 25;
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
        skip: (pageNum - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { data, total, page: pageNum, size: pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('system-health')
  async systemHealth() {
    let db = 'ok';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'error';
    }
    return {
      status: db === 'ok' ? 'healthy' : 'degraded',
      database: db,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    };
  }
}

@Module({ imports: [NotificationsModule], controllers: [AdminController] })
export class AdminModule {}
