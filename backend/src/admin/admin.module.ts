import { Body, ConflictException, Controller, ForbiddenException, Get, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
  @IsString() name!: string;
  @IsEnum(UserRole) role!: UserRole;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
}

class UpdateUserDto {
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
}

@ApiTags('Admin & Governance')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('dashboard')
  async dashboard() {
    const [students, faculty, departments, subjects, pendingRequests, pendingCorrections, feeRows] = await Promise.all([
      this.prisma.student.count(),
      this.prisma.faculty.count(),
      this.prisma.department.count(),
      this.prisma.subject.count(),
      this.prisma.studentRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.attendanceCorrection.count({ where: { status: 'PENDING' } }),
      this.prisma.studentFeeRecord.findMany({ select: { assignedPaise: true, paidPaise: true, outstandingPaise: true } }),
    ]);
    return {
      students,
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('users')
  listUsers() {
    return this.prisma.user.findMany({
      select: { id: true, email: true, name: true, role: true, active: true, permissions: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('users')
  async createUser(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto) {
    if (dto.role === UserRole.SUPER_ADMIN && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only Super Admin can create Super Admin accounts');
    }
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException(`User with email ${email} already exists`);
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const created = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: dto.name.trim(),
        role: dto.role,
        permissions: dto.permissions ?? [],
      },
      select: { id: true, email: true, name: true, role: true, active: true, permissions: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_USER',
      module: 'Admin',
      entityId: created.id,
      details: `Created user ${created.email} (${created.role})`,
    });
    return created;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
    const updated = await this.prisma.user.update({
      where: { id },
      data: dto,
      select: { id: true, email: true, name: true, role: true, active: true, permissions: true },
    });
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('settings')
  getSettings() {
    return this.prisma.institutionSetting.findMany({ orderBy: { key: 'asc' } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Put('settings/:key')
  async updateSetting(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body('value') value: unknown) {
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

  @Roles(UserRole.SUPER_ADMIN, UserRole.COLLEGE_ADMIN, UserRole.ACCOUNTS)
  @Get('audit-logs')
  auditLogs(@CurrentUser() user: AuthUser, @Query('module') mod?: string) {
    const scopedMod = user.role === UserRole.ACCOUNTS ? 'Accounts' : mod;
    return this.prisma.auditLog.findMany({
      where: { ...(scopedMod ? { module: scopedMod } : {}) },
      orderBy: { timestamp: 'desc' },
      take: 100,
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

@Module({ controllers: [AdminController] })
export class AdminModule {}
