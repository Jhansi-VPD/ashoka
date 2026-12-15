import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { invalidateJwtUserCache } from '../auth/jwt.strategy';
import { AuditService } from '../common/audit.module';
import { DEFAULT_INITIAL_PASSWORD } from '../common/domain.util';
import { getGradeBands, getMinAttendancePct } from '../common/settings.util';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { invalidateSharedCache } from '../common/ttl-cache';
import { PrismaService } from '../prisma/prisma.service';

class CreateSyllabusUnitDto {
  @IsInt() @Min(1) unitNumber!: number;
  @IsString() title!: string;
  @IsOptional() @IsString() plannedDate?: string;
  @IsOptional() topics?: Array<{ title: string; plannedDate?: string }>;
}

class UpdateSyllabusTopicDto {
  @IsOptional() @IsBoolean() completed?: boolean;
  @IsOptional() @IsString() plannedDate?: string;
  @IsOptional() @IsString() actualDate?: string;
}

class UpdateUserPreferenceDto {
  @IsOptional() @IsBoolean() inAppNotifications?: boolean;
  @IsOptional() @IsBoolean() emailNotifications?: boolean;
  @IsOptional() @IsString() defaultLandingView?: string;
  @IsOptional() @IsIn(['light', 'dark']) theme?: 'light' | 'dark';
}

const ALLOWED_FACULTY_DESIGNATIONS = [
  'Assistant Professor',
  'Associate Professor',
  'Professor',
  'Lecturer',
  'Visiting Faculty',
] as const;

const FACULTY_NAME_REGEX = /^[\p{L}][\p{L}\s.'-]{1,119}$/u;
const FACULTY_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,22}[A-Za-z0-9]$/;
const FACULTY_EMAIL_REGEX = /^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

function normalizeAndValidateFacultyInput(input: {
  name?: string;
  institutionalEmail?: string;
  mobile?: string;
  facultyCode?: string;
  designation?: string;
  requireAll?: boolean;
}) {
  const errors: string[] = [];

  if (input.requireAll || input.name !== undefined) {
    const name = (input.name ?? '').trim();
    if (!name) {
      errors.push('Faculty name is required.');
    } else if (name.length < 2 || name.length > 120 || !FACULTY_NAME_REGEX.test(name)) {
      errors.push("Faculty name must be 2–120 characters and contain only letters, spaces, periods (.), hyphens (-), or apostrophes (').");
    }
  }

  if (input.requireAll || input.institutionalEmail !== undefined) {
    const email = (input.institutionalEmail ?? '').trim().toLowerCase();
    if (!email) {
      errors.push('Institutional email is required.');
    } else if (email.length > 160 || email.includes('..') || !FACULTY_EMAIL_REGEX.test(email)) {
      errors.push('Enter a valid institutional email address (e.g., meera.k@ashoka.edu).');
    }
  }

  if (input.requireAll || input.mobile !== undefined) {
    const mobile = (input.mobile ?? '').trim();
    const digits = mobile.replace(/\D/g, '');
    if (!mobile) {
      errors.push('Mobile number is required.');
    } else if (!/^[+\d\s()-]+$/.test(mobile) || digits.length < 10 || digits.length > 15) {
      errors.push('Mobile number must contain 10 to 15 digits (e.g., +91 98201 44510).');
    } else if (/^(\d)\1+$/.test(digits) || /^(\d)\1+$/.test(digits.slice(-10))) {
      errors.push('Enter a valid mobile number; repeated identical digits are not allowed.');
    }
  }

  if (input.facultyCode !== undefined && input.facultyCode.trim() !== '') {
    const code = input.facultyCode.trim().toUpperCase();
    if (!FACULTY_CODE_REGEX.test(code)) {
      errors.push('Faculty code must be 3–24 characters using only letters, numbers, hyphens (-), or underscores (_) without spaces.');
    }
  }

  let canonicalDesignation: string | undefined;
  if (input.requireAll || input.designation !== undefined) {
    const rawDesig = (input.designation ?? '').trim();
    if (!rawDesig) {
      errors.push('Designation is required.');
    } else {
      const matched = ALLOWED_FACULTY_DESIGNATIONS.find((d) => d.toLowerCase() === rawDesig.toLowerCase());
      if (!matched) {
        errors.push(`Designation must be one of: ${ALLOWED_FACULTY_DESIGNATIONS.join(', ')}.`);
      } else {
        canonicalDesignation = matched;
      }
    }
  }

  if (errors.length > 0) {
    throw new BadRequestException(errors.join(' '));
  }

  return { canonicalDesignation };
}

class CreateFacultyDto {
  @IsOptional()
  @IsString()
  @MaxLength(24, { message: 'Faculty code must be at most 24 characters.' })
  facultyCode?: string;

  @IsString({ message: 'Faculty name must be text.' })
  @IsNotEmpty({ message: 'Faculty name is required.' })
  name!: string;

  @IsEmail({}, { message: 'Enter a valid institutional email address.' })
  institutionalEmail!: string;

  @IsOptional()
  @IsString({ message: 'Mobile number must be text.' })
  mobile?: string;

  @IsString({ message: 'Department is required.' })
  @IsNotEmpty({ message: 'Please select a department.' })
  departmentId!: string;

  @IsString({ message: 'Designation is required.' })
  @IsNotEmpty({ message: 'Designation is required.' })
  designation!: string;

  @IsOptional()
  @IsBoolean({ message: 'Department Head flag must be true or false.' })
  isDepartmentHead?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;
}

class UpdateFacultyDto {
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Faculty code cannot be blank.' }) facultyCode?: string;
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Faculty name cannot be blank.' }) name?: string;
  @IsOptional() @IsEmail({}, { message: 'Enter a valid institutional email address.' }) institutionalEmail?: string;
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Mobile number cannot be blank.' }) mobile?: string;
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Department cannot be blank.' }) departmentId?: string;
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Designation cannot be blank.' }) designation?: string;
  @IsOptional() @IsBoolean() isDepartmentHead?: boolean;
  @IsOptional() @IsIn(['Active', 'Inactive'], { message: 'Status must be Active or Inactive.' }) status?: 'Active' | 'Inactive';
}

class BulkFacultyRowDto {
  @IsOptional() @IsString() facultyCode?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() institutionalEmail?: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsBoolean() isDepartmentHead?: boolean;
}

class BulkCreateFacultyDto {
  @IsArray({ message: 'rows must be an array of faculty entries.' })
  @ValidateNested({ each: true })
  @Type(() => BulkFacultyRowDto)
  rows!: BulkFacultyRowDto[];
}

class CreateAllocationDto {
  @IsString() @IsNotEmpty() facultyId!: string;
  @IsString() @IsNotEmpty() subjectId!: string;
  @IsString() @IsNotEmpty() courseId!: string;
  @IsString() @IsNotEmpty() branchId!: string;
  @IsString() @IsNotEmpty() academicYearId!: string;
  @IsString() @IsNotEmpty() semesterId!: string;
  @IsString() @IsNotEmpty() batchId!: string;
  @IsString() @IsNotEmpty() className!: string;
  @IsOptional() @IsString() effectiveFrom?: string;
  @IsOptional() @IsBoolean() allowCoTeaching?: boolean;
}

class UpdateAllocationDto {
  @IsOptional() @IsString() @IsNotEmpty() facultyId?: string;
  @IsOptional() @IsString() @IsNotEmpty() effectiveFrom?: string;
  @IsOptional() @IsIn(['Active', 'Inactive']) status?: 'Active' | 'Inactive';
  @IsOptional() @IsBoolean() allowCoTeaching?: boolean;
}

function parseAllocationEffectiveDate(raw?: string): Date | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException('effectiveFrom must be a valid YYYY-MM-DD date.');
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new BadRequestException('effectiveFrom is not a valid calendar date.');
  }
  return parsed;
}

export async function provisionFacultyInTx(
  tx: Prisma.TransactionClient,
  dto: CreateFacultyDto
) {
  const email = dto.institutionalEmail.trim().toLowerCase();
  const [existingFacByEmail, existingUser] = await Promise.all([
    tx.faculty.findUnique({ where: { institutionalEmail: email } }),
    tx.user.findUnique({ where: { email } }),
  ]);
  if (existingFacByEmail) {
    throw new ConflictException(`Faculty account with email ${email} already exists`);
  }

  const customPassword = dto.password?.trim();
  const rawPassword = customPassword || DEFAULT_INITIAL_PASSWORD;
  let accountId: string;

  if (!existingUser) {
    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const createdAccount = await tx.user.create({
      data: {
        email,
        passwordHash,
        mustResetPassword: !customPassword,
        active: true,
        name: dto.name.trim(),
        role: UserRole.FACULTY,
        permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review'],
      },
    });
    accountId = createdAccount.id;
  } else if (existingUser.role !== UserRole.FACULTY) {
    throw new ConflictException(`Account with email ${email} already exists with role ${existingUser.role}`);
  } else {
    const existingFacByUser = await tx.faculty.findUnique({ where: { userId: existingUser.id } });
    if (existingFacByUser) {
      throw new ConflictException(`Account with email ${email} already exists`);
    }
    accountId = existingUser.id;
    if (!existingUser.active || customPassword) {
      const passwordHash = customPassword ? await bcrypt.hash(customPassword, 10) : undefined;
      await tx.user.update({
        where: { id: existingUser.id },
        data: {
          active: true,
          name: dto.name.trim(),
          ...(passwordHash ? { passwordHash, mustResetPassword: false } : {}),
        },
      });
    }
  }

  let code = dto.facultyCode?.trim();
  if (code) {
    const dupCode = await tx.faculty.findUnique({ where: { facultyCode: code } });
    if (dupCode) throw new ConflictException(`Faculty code ${code} is already assigned`);
  } else {
    let seq = (await tx.faculty.count()) + 1;
    code = `FAC-${String(seq).padStart(3, '0')}`;
    while (await tx.faculty.findUnique({ where: { facultyCode: code } })) {
      seq += 1;
      code = `FAC-${String(seq).padStart(3, '0')}`;
    }
  }

  return tx.faculty.create({
    data: {
      userId: accountId,
      facultyCode: code,
      name: dto.name.trim(),
      institutionalEmail: email,
      mobile: dto.mobile || '+91 99100 00000',
      departmentId: dto.departmentId,
      designation: dto.designation,
      isDepartmentHead: Boolean(dto.isDepartmentHead),
    },
  });
}

@ApiTags('Faculty')
@ApiBearerAuth()
@Controller()
export class FacultyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier?: NotificationDispatchService
  ) {}

  private async notifyNewFaculty(faculty: { id: string; name: string }) {
    if (!this.notifier) return;
    try {
      await this.notifier.notifyNewUserAboutPublishedCalendar({
        role: UserRole.FACULTY,
        facultyId: faculty.id,
        displayName: faculty.name,
      });
    } catch {
      // Calendar notification must not block faculty creation.
    }
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/me')
  async getMe(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.faculty.findUnique({
      where: { id: user.facultyId },
      relationLoadStrategy: 'join',
      include: { department: true },
    });
  }

  @Roles(UserRole.FACULTY)
  @Patch('faculty/me')
  async updateMyMobile(@CurrentUser() user: AuthUser, @Body('mobile') mobile: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.faculty.update({ where: { id: user.facultyId }, data: { mobile } });
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/me/allocations')
  async myAllocations(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.facultyAllocation.findMany({
      where: { facultyId: user.facultyId, status: 'Active' },
      relationLoadStrategy: 'join',
      include: {
        subject: true,
        batch: { include: { semester: true, branch: true } },
        branch: true,
        semester: true,
        academicYear: true,
      },
    });
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/subjects/:subjectId/students')
  async scopedStudents(@CurrentUser() user: AuthUser, @Param('subjectId') subjectId: string, @Query('batchId') batchId?: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocations = await this.prisma.facultyAllocation.findMany({
      where: { facultyId: user.facultyId, subjectId, status: 'Active', ...(batchId ? { batchId } : {}) },
    });
    if (allocations.length === 0) {
      throw new ForbiddenException('You are not allocated to this subject/batch');
    }
    const batchIds = allocations.map((a) => a.batchId);
    return this.prisma.student.findMany({
      where: {
        batchId: { in: batchIds },
        status: 'ACTIVE',
        subjectEnrolments: { some: { subjectId, active: true } },
      },
      select: { id: true, rollNumber: true, name: true, batchId: true },
      orderBy: { rollNumber: 'asc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('faculty')
  listFaculty() {
    return this.prisma.faculty.findMany({
      include: { department: true, allocations: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async provisionFacultyRecord(dto: BulkFacultyRowDto) {
    const email = (dto.institutionalEmail ?? '').trim().toLowerCase();
    const departmentId = (dto.departmentId ?? '').trim();
    const name = (dto.name ?? '').trim();
    const mobile = (dto.mobile ?? '').trim();
    const designation = (dto.designation ?? '').trim();
    if (!email || !departmentId || !name || !mobile || !designation) {
      throw new BadRequestException('Name, email, mobile, department, and designation are required.');
    }

    const department = await this.prisma.department.findUnique({ where: { id: departmentId } });
    if (!department) throw new NotFoundException('Selected department does not exist.');
    if (department.status && department.status.toLowerCase() !== 'active') {
      throw new BadRequestException(`Department "${department.name}" is inactive.`);
    }

    return this.prisma.$transaction(async (tx) => {
      return provisionFacultyInTx(tx, {
        facultyCode: dto.facultyCode,
        name,
        institutionalEmail: email,
        mobile,
        departmentId,
        designation,
        isDepartmentHead: dto.isDepartmentHead,
        password: undefined,
      });
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('faculty')
  async createFaculty(@CurrentUser() user: AuthUser, @Body() dto: CreateFacultyDto) {
    const created = await this.prisma.$transaction(async (tx) => {
      const record = await provisionFacultyInTx(tx, dto);
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'CREATE_FACULTY',
        module: 'Faculty',
        entityId: record.id,
        details: `${record.facultyCode} (${record.name}) with provisioned faculty credentials`,
      }, tx);
      return record;
    });
    await this.notifyNewFaculty({ id: created.id, name: created.name });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('faculty/bulk')
  async bulkCreateFaculty(@CurrentUser() user: AuthUser, @Body() dto: BulkCreateFacultyDto) {
    if (!dto.rows || dto.rows.length === 0) {
      throw new BadRequestException('At least one faculty row is required for bulk import.');
    }
    if (dto.rows.length > 500) {
      throw new BadRequestException('Bulk import is limited to 500 faculty rows per batch.');
    }
    const created: Array<Awaited<ReturnType<FacultyController['provisionFacultyRecord']>>> = [];
    const errors: Array<{ rowNumber: number; email: string; message: string }> = [];

    for (let i = 0; i < dto.rows.length; i++) {
      const row = dto.rows[i];
      try {
        const record = await this.provisionFacultyRecord(row);
        created.push(record);
      } catch (err) {
        errors.push({
          rowNumber: i + 1,
          email: row.institutionalEmail?.trim().toLowerCase() ?? '',
          message: err instanceof Error ? err.message : 'Failed to create faculty row',
        });
      }
    }

    if (created.length > 0) {
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'BULK_CREATE_FACULTY',
        module: 'Faculty',
        entityId: created[0].id,
        details: `Bulk created ${created.length} faculty member(s) (${errors.length} failed)`,
      });
      for (const record of created) {
        await this.notifyNewFaculty({ id: record.id, name: record.name });
      }
    }

    return {
      importedCount: created.length,
      failedCount: errors.length,
      created,
      errors,
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('faculty/:id')
  async updateFaculty(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFacultyDto) {
    const existing = await this.prisma.faculty.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Faculty member not found.');
    }

    const { canonicalDesignation } = normalizeAndValidateFacultyInput({
      name: dto.name,
      institutionalEmail: dto.institutionalEmail,
      mobile: dto.mobile,
      facultyCode: dto.facultyCode,
      designation: dto.designation,
      requireAll: false,
    });

    const nextEmail = dto.institutionalEmail?.trim().toLowerCase();
    if (nextEmail && nextEmail !== existing.institutionalEmail.toLowerCase()) {
      const [dupUser, dupFac] = await Promise.all([
        this.prisma.user.findUnique({ where: { email: nextEmail } }),
        this.prisma.faculty.findUnique({ where: { institutionalEmail: nextEmail } }),
      ]);
      if ((dupUser && dupUser.id !== existing.userId) || (dupFac && dupFac.id !== existing.id)) {
        throw new ConflictException(`An account with institutional email "${nextEmail}" already exists.`);
      }
    }

    const nextCode = dto.facultyCode?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.facultyCode) {
      const dupCode = await this.prisma.faculty.findUnique({ where: { facultyCode: nextCode } });
      if (dupCode && dupCode.id !== existing.id) {
        throw new ConflictException(`Faculty code "${nextCode}" is already assigned to another faculty member.`);
      }
    }

    if (dto.departmentId) {
      const dept = await this.prisma.department.findUnique({ where: { id: dto.departmentId } });
      if (!dept) {
        throw new NotFoundException('Selected department does not exist.');
      }
      if (dept.status && dept.status.toLowerCase() !== 'active') {
        throw new BadRequestException(`Department "${dept.name}" is inactive.`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(dto.name ? { name: dto.name.trim() } : {}),
            ...(nextEmail ? { email: nextEmail } : {}),
            ...(dto.status ? { active: dto.status === 'Active' } : {}),
          },
        });
        if (dto.status === 'Inactive') {
          await tx.refreshToken.updateMany({
            where: { userId: existing.userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      }
      if (dto.status === 'Inactive') {
        await tx.facultyAllocation.updateMany({
          where: { facultyId: id, status: 'Active' },
          data: { status: 'Inactive' },
        });
        await tx.batch.updateMany({
          where: { classInChargeFacultyId: id },
          data: { classInChargeFacultyId: null },
        });
      }
      return tx.faculty.update({
        where: { id },
        data: {
          ...(nextCode ? { facultyCode: nextCode } : {}),
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(nextEmail ? { institutionalEmail: nextEmail } : {}),
          ...(dto.mobile ? { mobile: dto.mobile.trim() } : {}),
          ...(dto.departmentId ? { departmentId: dto.departmentId } : {}),
          ...(canonicalDesignation ? { designation: canonicalDesignation } : {}),
          ...(typeof dto.isDepartmentHead === 'boolean' ? { isDepartmentHead: dto.isDepartmentHead } : {}),
          ...(dto.status ? { status: dto.status } : {}),
        },
        include: { department: true },
      });
    });

    if (existing.userId) {
      invalidateJwtUserCache(existing.userId);
    }
    invalidateSharedCache('academics:');
    invalidateSharedCache('admin:');

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_FACULTY',
      module: 'Faculty',
      entityId: updated.id,
      details: `Updated ${updated.facultyCode} (${updated.name}, status=${updated.status}, hod=${updated.isDepartmentHead})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('faculty/:id/reset-password')
  async resetFacultyPassword(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.faculty.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Faculty member not found.');
    }
    if (!existing.userId) {
      throw new NotFoundException('No login account is linked to this faculty profile.');
    }

    const passwordHash = await bcrypt.hash(DEFAULT_INITIAL_PASSWORD, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId! },
        data: {
          passwordHash,
          mustResetPassword: true,
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: existing.userId!, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    if (existing.userId) invalidateJwtUserCache(existing.userId);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RESET_FACULTY_PASSWORD',
      module: 'Faculty',
      entityId: existing.id,
      details: `Reset password to default initial credentials for ${existing.facultyCode} (${existing.institutionalEmail})`,
    });

    return {
      id: existing.id,
      facultyCode: existing.facultyCode,
      email: existing.institutionalEmail,
      mustResetPassword: true,
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('faculty-allocations')
  listAllocations(
    @Query('facultyId') facultyId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('batchId') batchId?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('status') status?: string,
  ) {
    return this.prisma.facultyAllocation.findMany({
      relationLoadStrategy: 'join',
      where: {
        ...(facultyId ? { facultyId } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(batchId ? { batchId } : {}),
        ...(branchId ? { branchId } : {}),
        ...(semesterId ? { semesterId } : {}),
        ...(status === 'Active' || status === 'Inactive' ? { status } : {}),
      },
      include: {
        faculty: { include: { department: true } },
        subject: true,
        batch: true,
        semester: true,
        branch: true,
        course: true,
        academicYear: true,
      },
      orderBy: [{ status: 'asc' }, { effectiveFrom: 'desc' }, { className: 'asc' }],
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('faculty-allocations')
  async createAllocation(@CurrentUser() user: AuthUser, @Body() dto: CreateAllocationDto) {
    const [faculty, subject, course, branch, academicYear, semester, batch] = await Promise.all([
      this.prisma.faculty.findUnique({ where: { id: dto.facultyId } }),
      this.prisma.subject.findUnique({ where: { id: dto.subjectId } }),
      this.prisma.course.findUnique({ where: { id: dto.courseId } }),
      this.prisma.branch.findUnique({ where: { id: dto.branchId } }),
      this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId } }),
      this.prisma.semester.findUnique({ where: { id: dto.semesterId } }),
      this.prisma.batch.findUnique({ where: { id: dto.batchId } }),
    ]);

    if (!faculty) throw new NotFoundException('Faculty member not found.');
    if (faculty.status !== 'Active') {
      throw new BadRequestException(`Faculty "${faculty.name}" is inactive and cannot be allocated.`);
    }
    if (!subject) throw new NotFoundException('Subject not found.');
    if (!course || !branch || !academicYear || !semester || !batch) {
      throw new NotFoundException('Course, branch, academic year, semester, or batch not found.');
    }
    if (batch.branchId !== branch.id || batch.semesterId !== semester.id) {
      throw new BadRequestException(`Batch "${batch.name}" does not belong to the selected branch and semester.`);
    }

    const effectiveDate = parseAllocationEffectiveDate(dto.effectiveFrom);
    const existingSameTuple = await this.prisma.facultyAllocation.findFirst({
      where: {
        facultyId: dto.facultyId,
        subjectId: dto.subjectId,
        batchId: dto.batchId,
        academicYearId: dto.academicYearId,
        semesterId: dto.semesterId,
      },
    });
    if (existingSameTuple?.status === 'Active') {
      throw new ConflictException('Faculty is already allocated to this subject and batch.');
    }

    if (!dto.allowCoTeaching) {
      const otherActive = await this.prisma.facultyAllocation.findFirst({
        where: {
          subjectId: dto.subjectId,
          batchId: dto.batchId,
          academicYearId: dto.academicYearId,
          semesterId: dto.semesterId,
          status: 'Active',
          NOT: { facultyId: dto.facultyId },
        },
        include: { faculty: true },
      });
      if (otherActive) {
        throw new ConflictException(
          `${subject.code} for ${batch.name} is already assigned to ${otherActive.faculty?.name ?? 'another faculty member'}. Use Reassign on that row or allow co-teaching.`,
        );
      }
    }

    const saved = existingSameTuple
      ? await this.prisma.facultyAllocation.update({
          where: { id: existingSameTuple.id },
          data: {
            courseId: dto.courseId,
            branchId: dto.branchId,
            className: batch.name,
            status: 'Active',
            ...(effectiveDate ? { effectiveFrom: effectiveDate } : {}),
          },
          include: {
            faculty: { include: { department: true } },
            subject: true,
            batch: true,
            semester: true,
            branch: true,
          },
        })
      : await this.prisma.facultyAllocation.create({
          data: {
            facultyId: dto.facultyId,
            subjectId: dto.subjectId,
            courseId: dto.courseId,
            branchId: dto.branchId,
            academicYearId: dto.academicYearId,
            semesterId: dto.semesterId,
            batchId: dto.batchId,
            className: batch.name,
            ...(effectiveDate ? { effectiveFrom: effectiveDate } : {}),
          },
          include: {
            faculty: { include: { department: true } },
            subject: true,
            batch: true,
            semester: true,
            branch: true,
          },
        });

    invalidateSharedCache('academics:');
    invalidateSharedCache('admin:');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: existingSameTuple ? 'REACTIVATE_FACULTY_ALLOCATION' : 'ALLOCATE_FACULTY',
      module: 'Faculty',
      entityId: saved.id,
      details: `${existingSameTuple ? 'Reactivated' : 'Allocated'} ${faculty.name} (${faculty.facultyCode}) to ${subject.code} (${batch.name})`,
    });
    return saved;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('faculty-allocations/:id')
  async updateAllocation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAllocationDto,
  ) {
    const existing = await this.prisma.facultyAllocation.findUnique({
      where: { id },
      include: { subject: true, batch: true },
    });
    if (!existing) throw new NotFoundException('Faculty allocation not found.');

    const targetFacultyId = dto.facultyId ?? existing.facultyId;
    const targetStatus = dto.status ?? existing.status;
    const effectiveDate = parseAllocationEffectiveDate(dto.effectiveFrom);

    if (dto.facultyId || targetStatus === 'Active') {
      const targetFaculty = await this.prisma.faculty.findUnique({ where: { id: targetFacultyId } });
      if (!targetFaculty) throw new NotFoundException('Target faculty member not found.');
      if (targetStatus === 'Active' && targetFaculty.status !== 'Active') {
        throw new BadRequestException(`Faculty "${targetFaculty.name}" is inactive and cannot hold an active allocation.`);
      }
    }

    if (dto.facultyId && dto.facultyId !== existing.facultyId) {
      const duplicateTarget = await this.prisma.facultyAllocation.findFirst({
        where: {
          facultyId: targetFacultyId,
          subjectId: existing.subjectId,
          batchId: existing.batchId,
          academicYearId: existing.academicYearId,
          semesterId: existing.semesterId,
          NOT: { id },
        },
      });
      if (duplicateTarget) {
        throw new ConflictException(
          'Target faculty already has an allocation record for this subject, batch, and semester. Reactivate or manage that record instead.',
        );
      }
    }

    if (targetStatus === 'Active' && !dto.allowCoTeaching) {
      const otherActive = await this.prisma.facultyAllocation.findFirst({
        where: {
          subjectId: existing.subjectId,
          batchId: existing.batchId,
          academicYearId: existing.academicYearId,
          semesterId: existing.semesterId,
          status: 'Active',
          NOT: { id },
        },
        include: { faculty: true },
      });
      if (otherActive && otherActive.facultyId !== targetFacultyId) {
        throw new ConflictException(
          `${existing.subject?.code ?? 'Subject'} for ${existing.batch?.name ?? existing.className} is already assigned to ${otherActive.faculty?.name ?? 'another faculty member'}.`,
        );
      }
    }

    const updated = await this.prisma.facultyAllocation.update({
      where: { id },
      data: {
        ...(dto.facultyId ? { facultyId: dto.facultyId } : {}),
        ...(dto.status ? { status: dto.status } : {}),
        ...(effectiveDate ? { effectiveFrom: effectiveDate } : {}),
      },
      include: {
        faculty: { include: { department: true } },
        subject: true,
        batch: true,
        semester: true,
        branch: true,
      },
    });

    invalidateSharedCache('academics:');
    invalidateSharedCache('admin:');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_FACULTY_ALLOCATION',
      module: 'Faculty',
      entityId: updated.id,
      details: `Updated allocation ${updated.id} (faculty=${updated.faculty?.name ?? updated.facultyId}, status=${updated.status})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('faculty-allocations/:id')
  async deactivateAllocation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.facultyAllocation.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Faculty allocation not found');
    const [updated, activeTimetableEntries] = await Promise.all([
      this.prisma.facultyAllocation.update({ where: { id }, data: { status: 'Inactive' } }),
      this.prisma.classTimetableEntry.count({
        where: {
          facultyId: existing.facultyId,
          subjectId: existing.subjectId,
          batchId: existing.batchId,
          version: { status: 'PUBLISHED' },
        },
      }),
    ]);
    invalidateSharedCache('academics:');
    invalidateSharedCache('admin:');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DEACTIVATE_FACULTY_ALLOCATION',
      module: 'Faculty',
      entityId: id,
      details: `Deactivated allocation ${id} for faculty ${existing.facultyId} (publishedTimetableSlots=${activeTimetableEntries})`,
    });
    return { ...updated, activeTimetableEntries };
  }

  // Overview Summary & Live Badges
  @Roles(UserRole.FACULTY)
  @Get('faculty/overview-summary')
  async overviewSummary(@CurrentUser() user: AuthUser, @Query('examId') examId?: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const fid = user.facultyId;
    const today = new Date().toISOString().slice(0, 10);

    const whereExam = examId ? { id: examId } : {};

    const [
      evalBatches,
      duties,
      assessments,
      revals,
      queries,
      notifications,
    ] = await Promise.all([
      this.prisma.evaluationBatch.findMany({
        where: examId ? { facultyId: fid, examId } : { facultyId: fid, status: { not: 'COMPLETED' } },
        relationLoadStrategy: 'join',
        include: { scripts: { select: { status: true, totalMarks: true } } },
      }),
      this.prisma.invigilationDuty.findMany({
        where: { facultyId: fid },
        relationLoadStrategy: 'join',
        include: { exam: { select: { name: true, type: true, status: true } }, room: { select: { roomNumber: true, building: true } }, subject: { select: { code: true, name: true } } },
        orderBy: { date: 'asc' },
      }),
      this.prisma.assessment.findMany({
        where: { facultyId: fid, status: { in: ['CONDUCTED', 'DRAFT', 'SCHEDULED'] } },
      }),
      this.prisma.revaluationRequest.count({
        where: { assignedFacultyId: fid, status: { in: ['Assigned', 'Approved', 'Paid'] } },
      }),
      this.prisma.studentQuery.count({
        where: { facultyId: fid, status: 'OPEN' },
      }),
      this.prisma.notification.findMany({
        where: {
          targetRoles: { has: UserRole.FACULTY },
        },
        relationLoadStrategy: 'join',
        include: { readStates: { where: { userId: user.id } } },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const pendingScripts = evalBatches.reduce(
      (sum, b) => sum + b.scripts.filter((s) => s.status === 'PENDING' || s.totalMarks === null).length,
      0
    );
    const upcomingDuties = duties.filter((d) => d.date >= today && d.status !== 'DECLINED');
    const dutiesAwaitingResponse = upcomingDuties.filter((d) => d.status === 'ASSIGNED').length;
    const pendingMarksEntry = assessments.filter((a) => a.status === 'CONDUCTED').length;

    return {
      isDepartmentHead: false,
      badges: {
        pendingMarksEntry,
        pendingScripts,
        dutiesAwaitingResponse,
        pendingRevaluations: revals,
        pendingHodVerifications: 0,
        openQueries: queries,
      },
      kpis: {
        pendingEvaluations: evalBatches.length,
        pendingScripts,
        upcomingInvigilation: upcomingDuties.length,
      },
      upcomingDuties: upcomingDuties.slice(0, 3),
      notifications: notifications.filter(
        (n) => !n.targetFacultyIds?.length || n.targetFacultyIds.includes(fid)
      ),
    };
  }

  // Reports
  @Roles(UserRole.FACULTY)
  @Get('reports/faculty/history')
  async reportHistory(@CurrentUser() user: AuthUser, @Query('reportType') reportType?: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const fid = user.facultyId;
    return this.prisma.reportHistory.findMany({
      where: {
        facultyId: fid,
        ...(reportType ? { reportType } : {}),
      },
      include: { faculty: { select: { id: true, name: true, facultyCode: true } } },
      orderBy: { generatedAt: 'desc' },
      take: 50,
    });
  }

  @Roles(UserRole.FACULTY)
  @Post('reports/faculty/generate')
  async reportGenerate(
    @CurrentUser() user: AuthUser,
    @Body() dto: { reportType: string; format: string; title?: string; subjectId?: string; batchId?: string }
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const fid = user.facultyId;
    const { reportType, format, title, subjectId, batchId } = dto;

    const report = await this.prisma.reportHistory.create({
      data: {
        userId: user.id,
        facultyId: fid,
        reportType,
        title: title?.trim() || `${reportType} (${format})`,
        format,
        parameters: {
          ...(subjectId ? { subjectId } : {}),
          ...(batchId ? { batchId } : {}),
        },
      },
    });

    return { id: report.id, title: report.title, format: report.format };
  }

  // Syllabus Management (My Subjects -> Syllabus tab)
  @Roles(UserRole.FACULTY)
  @Get('faculty/subjects/:subjectId/syllabus')
  async getSyllabus(@CurrentUser() user: AuthUser, @Param('subjectId') subjectId: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId, status: 'Active' },
    });
    if (!alloc) throw new ForbiddenException('You are not allocated to this subject');

    const units = await this.prisma.syllabusUnit.findMany({
      where: { subjectId },
      include: { topics: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { unitNumber: 'asc' },
    });
    const totalTopics = units.reduce((s, u) => s + u.topics.length, 0);
    const completedTopics = units.reduce((s, u) => s + u.topics.filter((t) => t.completed).length, 0);
    const progressPct = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
    return { units, totalTopics, completedTopics, progressPct };
  }

  @Roles(UserRole.FACULTY)
  @Post('faculty/subjects/:subjectId/syllabus/units')
  async addSyllabusUnit(
    @CurrentUser() user: AuthUser,
    @Param('subjectId') subjectId: string,
    @Body() dto: CreateSyllabusUnitDto
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId, status: 'Active' },
    });
    if (!alloc) throw new ForbiddenException('You are not allocated to this subject');

    return this.prisma.syllabusUnit.create({
      data: {
        subjectId,
        facultyId: user.facultyId,
        unitNumber: dto.unitNumber,
        title: dto.title.trim(),
        plannedDate: dto.plannedDate || null,
        topics: dto.topics?.length
          ? {
              create: dto.topics.map((t, idx) => ({
                title: t.title.trim(),
                plannedDate: t.plannedDate || dto.plannedDate || null,
                sortOrder: idx + 1,
              })),
            }
          : undefined,
      },
      include: { topics: true },
    });
  }

  @Roles(UserRole.FACULTY)
  @Patch('faculty/syllabus/topics/:topicId')
  async updateSyllabusTopic(
    @CurrentUser() user: AuthUser,
    @Param('topicId') topicId: string,
    @Body() dto: UpdateSyllabusTopicDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const topic = await this.prisma.syllabusTopic.findUnique({
      where: { id: topicId },
      include: { unit: true },
    });
    if (!topic) throw new NotFoundException('Syllabus topic not found');
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId: topic.unit.subjectId, status: 'Active' },
    });
    if (!alloc) throw new ForbiddenException('You are not allocated to this subject');

    const today = new Date().toISOString().slice(0, 10);
    const nextCompleted = dto.completed ?? topic.completed;
    const nextActual =
      dto.actualDate !== undefined
        ? dto.actualDate
        : dto.completed === true
        ? today
        : dto.completed === false
        ? null
        : topic.actualDate;

    const updated = await this.prisma.syllabusTopic.update({
      where: { id: topicId },
      data: {
        completed: nextCompleted,
        ...(dto.plannedDate !== undefined ? { plannedDate: dto.plannedDate } : {}),
        actualDate: nextActual,
      },
    });

    // Auto-update unit actualDate if all topics are completed
    const allTopics = await this.prisma.syllabusTopic.findMany({ where: { unitId: topic.unitId } });
    if (allTopics.length > 0 && allTopics.every((t) => t.completed)) {
      await this.prisma.syllabusUnit.update({ where: { id: topic.unitId }, data: { actualDate: today } });
    } else if (!nextCompleted) {
      await this.prisma.syllabusUnit.update({ where: { id: topic.unitId }, data: { actualDate: null } });
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_SYLLABUS_TOPIC',
      module: 'Syllabus',
      entityId: topicId,
      details: `Topic "${topic.title}" marked ${nextCompleted ? 'Completed' : 'Pending'}`,
      oldValue: String(topic.completed),
      newValue: String(nextCompleted),
      ipAddress: req.ip || '127.0.0.1',
    });

    return updated;
  }

  // Academic Analytics (Filters, Charts, At-Risk, Toppers, Attendance Eligibility)
  @Roles(UserRole.FACULTY)
  @Get('faculty/analytics')
  async facultyAnalytics(
    @CurrentUser() user: AuthUser,
    @Query('semesterId') semesterId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('batchId') batchId?: string,
    @Query('assessmentId') assessmentId?: string
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const allocations = await this.prisma.facultyAllocation.findMany({
      where: {
        facultyId: user.facultyId,
        status: 'Active',
        ...(semesterId && semesterId !== 'ALL' ? { semesterId } : {}),
        ...(subjectId && subjectId !== 'ALL' ? { subjectId } : {}),
        ...(batchId && batchId !== 'ALL' ? { batchId } : {}),
      },
      include: { subject: true, batch: true, semester: true },
    });

    const subIds = Array.from(new Set(allocations.map((a) => a.subjectId)));
    const batchIds = Array.from(new Set(allocations.map((a) => a.batchId)));
    const minAttPct = await getMinAttendancePct(this.prisma);
    const gradeBands = await getGradeBands(this.prisma);

    const [assessments, sessions, students, examMarks] = await Promise.all([
      this.prisma.assessment.findMany({
        where: {
          facultyId: user.facultyId,
          ...(subIds.length ? { subjectId: { in: subIds } } : { subjectId: '__none__' }),
          ...(assessmentId && assessmentId !== 'ALL' ? { id: assessmentId } : {}),
        },
        include: { marks: true, subject: { select: { code: true, name: true } } },
        orderBy: { date: 'asc' },
      }),
      this.prisma.attendanceSession.findMany({
        where: {
          facultyId: user.facultyId,
          ...(subIds.length ? { subjectId: { in: subIds } } : { subjectId: '__none__' }),
        },
        include: { records: true, subject: { select: { code: true, name: true } } },
        orderBy: { date: 'asc' },
      }),
      this.prisma.student.findMany({
        where: {
          status: 'ACTIVE',
          ...(batchIds.length ? { batchId: { in: batchIds } } : { batchId: '__none__' }),
        },
        select: { id: true, rollNumber: true, name: true, batchId: true },
        orderBy: { rollNumber: 'asc' },
      }),
      this.prisma.marksRecord.findMany({
        where: { ...(subIds.length ? { subjectId: { in: subIds } } : { subjectId: '__none__' }) },
        include: { subject: { select: { code: true, name: true } } },
      }),
    ]);

    // Student-level aggregated metrics
    const studentStats = students.map((stu) => {
      let attended = 0;
      let conducted = 0;
      for (const s of sessions) {
        const rec = s.records.find((r) => r.studentId === stu.id);
        if (rec) {
          conducted += s.periodCount || 1;
          if (rec.status === 'PRESENT' || rec.status === 'LATE' || rec.status === 'ON_DUTY') {
            attended += s.periodCount || 1;
          }
        }
      }
      const attendancePct = conducted > 0 ? Math.round((attended / conducted) * 1000) / 10 : 100;

      const stuMarksPcts: number[] = [];
      for (const a of assessments) {
        const m = a.marks.find((x) => x.studentId === stu.id);
        if (m && m.marksObtained !== null && !m.isAbsent) {
          stuMarksPcts.push((m.marksObtained / a.maxMarks) * 100);
        }
      }
      for (const em of examMarks) {
        if (em.studentId === stu.id) {
          stuMarksPcts.push((em.marksObtained / em.maxMarks) * 100);
        }
      }
      const avgMarksPct = stuMarksPcts.length
        ? Math.round((stuMarksPcts.reduce((a, b) => a + b, 0) / stuMarksPcts.length) * 10) / 10
        : 0;

      const sorted = [...gradeBands].sort((a, b) => b.minPct - a.minPct);
      const band = sorted.find((b) => avgMarksPct >= b.minPct);
      return {
        studentId: stu.id,
        rollNumber: stu.rollNumber,
        name: stu.name,
        attendancePct,
        attended,
        conducted,
        avgMarksPct,
        passed: stuMarksPcts.length === 0 ? true : (band?.passed ?? false),
        eligible: attendancePct >= minAttPct,
      };
    });

    // Charts
    const distribution = [
      { label: '90-100%', count: studentStats.filter((s) => s.avgMarksPct >= 90).length },
      { label: '75-89%', count: studentStats.filter((s) => s.avgMarksPct >= 75 && s.avgMarksPct < 90).length },
      { label: '60-74%', count: studentStats.filter((s) => s.avgMarksPct >= 60 && s.avgMarksPct < 75).length },
      { label: '40-59%', count: studentStats.filter((s) => s.avgMarksPct >= 40 && s.avgMarksPct < 60).length },
      { label: '<40%', count: studentStats.filter((s) => s.avgMarksPct < 40).length },
    ];

    const passCount = studentStats.filter((s) => s.passed).length;
    const failCount = studentStats.length - passCount;

    const subjectComparison = allocations.map((al) => {
      const subAssessments = assessments.filter((a) => a.subjectId === al.subjectId);
      const pcts = subAssessments.flatMap((a) =>
        a.marks.filter((m) => m.marksObtained !== null && !m.isAbsent).map((m) => (m.marksObtained! / a.maxMarks) * 100)
      );
      const subSessions = sessions.filter((s) => s.subjectId === al.subjectId);
      const totalRecs = subSessions.flatMap((s) => s.records);
      const presRecs = totalRecs.filter((r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY');
      return {
        subjectCode: al.subject.code,
        subjectName: al.subject.name,
        avgMarksPct: pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : 0,
        avgAttendancePct: totalRecs.length ? Math.round((presRecs.length / totalRecs.length) * 1000) / 10 : 100,
      };
    });

    const attendanceTrend = sessions.map((s) => {
      const pres = s.records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY').length;
      return {
        date: s.date,
        subjectCode: s.subject.code,
        presentPct: s.records.length ? Math.round((pres / s.records.length) * 1000) / 10 : 0,
      };
    });

    const assessmentTrend = assessments.map((a) => {
      const vals = a.marks.filter((m) => m.marksObtained !== null && !m.isAbsent).map((m) => (m.marksObtained! / a.maxMarks) * 100);
      return {
        title: a.title,
        date: a.date,
        subjectCode: a.subject.code,
        averagePct: vals.length ? Math.round((vals.reduce((x, y) => x + y, 0) / vals.length) * 10) / 10 : 0,
      };
    });

    const correlation = studentStats.map((s) => ({
      rollNumber: s.rollNumber,
      name: s.name,
      attendancePct: s.attendancePct,
      marksPct: s.avgMarksPct,
    }));

    const atRiskStudents = studentStats.filter((s) => s.attendancePct < minAttPct || (s.avgMarksPct > 0 && s.avgMarksPct < 45));
    const toppers = [...studentStats].sort((a, b) => b.avgMarksPct - a.avgMarksPct).slice(0, 5);
    const ineligibleStudents = studentStats
      .filter((s) => s.attendancePct < minAttPct)
      .map((s) => ({
        ...s,
        reason: `Attendance ${s.attendancePct}% is below required ${minAttPct}% (${s.attended}/${s.conducted} sessions)`,
      }));

    return {
      filters: { minAttendancePct: minAttPct },
      distribution,
      passFail: { passCount, failCount, passRatePct: studentStats.length ? Math.round((passCount / studentStats.length) * 1000) / 10 : 0 },
      subjectComparison,
      attendanceTrend,
      assessmentTrend,
      correlation,
      atRiskStudents,
      toppers,
      ineligibleStudents,
    };
  }

  // User Preferences (Settings)
  @Roles(UserRole.FACULTY, UserRole.STUDENT, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('faculty/preferences')
  async getPreferences(@CurrentUser() user: AuthUser) {
    const pref = await this.prisma.userPreference.findUnique({ where: { userId: user.id } });
    return (
      pref ?? {
        userId: user.id,
        inAppNotifications: true,
        emailNotifications: false,
        defaultLandingView: 'overview',
        theme: 'light',
      }
    );
  }

  @Roles(UserRole.FACULTY, UserRole.STUDENT, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Put('faculty/preferences')
  async savePreferences(@CurrentUser() user: AuthUser, @Body() dto: UpdateUserPreferenceDto) {
    return this.prisma.userPreference.upsert({
      where: { userId: user.id },
      update: {
        ...(dto.inAppNotifications !== undefined ? { inAppNotifications: dto.inAppNotifications } : {}),
        ...(dto.emailNotifications !== undefined ? { emailNotifications: dto.emailNotifications } : {}),
        ...(dto.defaultLandingView !== undefined ? { defaultLandingView: dto.defaultLandingView } : {}),
        ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
      },
      create: {
        userId: user.id,
        inAppNotifications: dto.inAppNotifications ?? true,
        emailNotifications: dto.emailNotifications ?? false,
        defaultLandingView: dto.defaultLandingView ?? 'overview',
        theme: dto.theme ?? 'light',
      },
    });
  }
}

@Module({ imports: [NotificationsModule], controllers: [FacultyController] })
export class FacultyModule {}
