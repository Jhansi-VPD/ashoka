import { Body, Controller, Get, Module, Param, Patch, Post, Put, Query } from '@nestjs/common';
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
  @IsOptional() @IsArray() permissions?: string[];
}

class UpdateUserDto {
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() permissions?: string[];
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
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const created = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        passwordHash,
        name: dto.name,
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
