import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StudentStatus, UserRole } from '@prisma/client';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { invalidateJwtUserCache } from '../auth/jwt.strategy';
import { AuditService } from '../common/audit.module';
import { getOrLoadSharedCache, invalidateSharedCache } from '../common/ttl-cache';
import {
  findBlockingLinksMessage,
  validateAcademicCodeAndName,
  validateAcademicYearLabel,
  validateDepartmentFields,
  validateSectionNamesInput,
} from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

class CreateDepartmentDto {
  @IsString() code!: string;
  @IsString() name!: string;
}

class UpdateDepartmentDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsIn(['Active', 'Inactive']) status?: 'Active' | 'Inactive';
  @IsOptional() @IsString() hodFacultyId?: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class CreateAcademicYearDto {
  @IsString() label!: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
  @IsOptional() @Matches(ISO_DATE_RE) startDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) endDate?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) applicableDepartmentIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableCourseIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableRegulations?: string[];
  @IsOptional() @IsObject() semesterMapping?: Record<string, unknown>;
  @IsOptional() @IsObject() calendarTemplate?: Record<string, unknown>;
}

class UpdateAcademicYearDto {
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
  @IsOptional() @Matches(ISO_DATE_RE) startDate?: string;
  @IsOptional() @Matches(ISO_DATE_RE) endDate?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) applicableDepartmentIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableCourseIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) applicableRegulations?: string[];
  @IsOptional() @IsObject() semesterMapping?: Record<string, unknown>;
  @IsOptional() @IsObject() calendarTemplate?: Record<string, unknown>;
}

class CreateCourseDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsString() departmentId!: string;
}

class UpdateCourseDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() departmentId?: string;
}

class CreateBranchDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsString() courseId!: string;
  @IsString() departmentId!: string;
}

class UpdateBranchDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() departmentId?: string;
}

class CreateSemesterDto {
  @IsInt() @Min(1) @Max(12) number!: number;
  @IsString() label!: string;
}

class UpdateSemesterDto {
  @IsOptional() @IsString() label?: string;
}

class CreateBatchDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) names?: string[];
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsString() academicYearId!: string;
}

class AddRegulationDto {
  @IsString() code!: string;
}

class UpdateBatchDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() academicYearId?: string;
}

class SetClassInChargeDto {
  @IsOptional() @IsString() facultyId?: string | null;
}

class CreateSubjectDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsOptional() @IsInt() @Min(1) @Max(10) credits?: number;
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsBoolean() isElective?: boolean;
  @IsOptional() @IsInt() @Min(10) @Max(500) maxMarks?: number;
}

class UpdateSubjectDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(10) credits?: number;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsBoolean() isElective?: boolean;
  @IsOptional() @IsInt() @Min(10) @Max(500) maxMarks?: number;
}

@ApiTags('Academics')
@ApiBearerAuth()
@Controller()
export class AcademicsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  /** Ensures department code and name remain unique (case-insensitive). */
  private async ensureUniqueDepartment(code: string, name: string, excludeId?: string) {
    const dupCode = await this.prisma.department.findFirst({
      where: {
        code: { equals: code, mode: 'insensitive' },
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
    if (dupCode) {
      throw new ConflictException(`Department code "${code}" is already in use (${dupCode.name}).`);
    }
    const dupName = await this.prisma.department.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
    if (dupName) {
      throw new ConflictException(`Department name "${dupName.name}" already exists (Code: ${dupName.code}).`);
    }
  }

  @Get('departments')
  listDepartments() {
    return getOrLoadSharedCache('academics:departments', 180_000, () =>
      this.prisma.department.findMany({ orderBy: { code: 'asc' } }),
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('departments')
  async createDepartment(@CurrentUser() user: AuthUser, @Body() dto: CreateDepartmentDto) {
    const check = validateDepartmentFields({ code: dto.code, name: dto.name });
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message ?? 'Invalid department code or name.');
    }
    await this.ensureUniqueDepartment(check.normalizedCode, check.normalizedName);
    const res = await this.prisma.department.create({
      data: { code: check.normalizedCode, name: check.normalizedName, status: 'Active' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_DEPARTMENT',
      module: 'Academics',
      entityId: res.id,
      details: `${res.code} — ${res.name}`,
    });
    return res;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('departments/:id')
  async updateDepartment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto
  ) {
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Department not found.');

    const nextCode = dto.code !== undefined ? dto.code : existing.code;
    const nextName = dto.name !== undefined ? dto.name : existing.name;
    const check = validateDepartmentFields({ code: nextCode, name: nextName });
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message ?? 'Invalid department code or name.');
    }
    await this.ensureUniqueDepartment(check.normalizedCode, check.normalizedName, id);

    const nextStatus = dto.status ?? (existing.status as 'Active' | 'Inactive');
    if (nextStatus === 'Inactive' && existing.status !== 'Inactive') {
      const [activeFaculty, activeStudents] = await Promise.all([
        this.prisma.faculty.count({ where: { departmentId: id, status: 'Active' } }),
        this.prisma.student.count({ where: { departmentId: id, status: StudentStatus.ACTIVE } }),
      ]);
      if (activeFaculty > 0 || activeStudents > 0) {
        throw new ConflictException(
          `Cannot deactivate department while ${activeStudents} active student(s) and ${activeFaculty} active faculty member(s) are assigned.`
        );
      }
    }

    let hodDetail = '';
    let newHodUserId: string | null = null;
    if (dto.hodFacultyId !== undefined) {
      const targetHodId = dto.hodFacultyId?.trim() || null;
      if (targetHodId) {
        const fac = await this.prisma.faculty.findUnique({ where: { id: targetHodId } });
        if (!fac) throw new NotFoundException('Selected HOD faculty member not found.');
        if (fac.departmentId !== id) {
          throw new BadRequestException(`${fac.name} does not belong to department ${check.normalizedCode}.`);
        }
        if (fac.status !== 'Active') {
          throw new ConflictException(`Cannot assign inactive faculty member ${fac.name} as HOD.`);
        }
        newHodUserId = fac.userId;
        hodDetail = ` · HOD: ${fac.name}`;
      } else {
        hodDetail = ' · HOD unassigned';
      }
    }

    const prevHodUsers =
      dto.hodFacultyId !== undefined
        ? await this.prisma.faculty.findMany({
            where: { departmentId: id, isDepartmentHead: true },
            select: { userId: true },
          })
        : [];

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.hodFacultyId !== undefined) {
        const targetHodId = dto.hodFacultyId?.trim() || null;
        await tx.faculty.updateMany({
          where: { departmentId: id, isDepartmentHead: true },
          data: { isDepartmentHead: false },
        });
        if (targetHodId) {
          await tx.faculty.update({
            where: { id: targetHodId },
            data: { isDepartmentHead: true },
          });
        }
      }
      return tx.department.update({
        where: { id },
        data: {
          code: check.normalizedCode,
          name: check.normalizedName,
          status: nextStatus,
        },
      });
    });

    for (const h of prevHodUsers) {
      if (h.userId) invalidateJwtUserCache(h.userId);
    }
    if (newHodUserId) {
      invalidateJwtUserCache(newHodUserId);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_DEPARTMENT',
      module: 'Academics',
      entityId: id,
      oldValue: `${existing.code} (${existing.status})`,
      newValue: `${updated.code} (${updated.status})`,
      details: `Updated department ${updated.code} — ${updated.name}${hodDetail}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('departments/:id')
  async deleteDepartment(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Department not found.');
    const [courses, branches, subjects, faculty, students] = await Promise.all([
      this.prisma.course.count({ where: { departmentId: id } }),
      this.prisma.branch.count({ where: { departmentId: id } }),
      this.prisma.subject.count({ where: { branch: { departmentId: id } } }),
      this.prisma.faculty.count({ where: { departmentId: id } }),
      this.prisma.student.count({ where: { departmentId: id } }),
    ]);
    const blocked = findBlockingLinksMessage('Department', `${existing.code} — ${existing.name}`, [
      ['course(s)', courses],
      ['branch(es)', branches],
      ['subject(s)', subjects],
      ['faculty member(s)', faculty],
      ['student(s)', students],
    ]);
    if (blocked) throw new ConflictException(blocked);
    await this.prisma.department.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_DEPARTMENT',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused department ${existing.code} — ${existing.name}`,
    });
    return { deleted: true, id };
  }

  private async validateAcademicYearConfig(dto: {
    startDate?: string | null;
    endDate?: string | null;
    applicableDepartmentIds?: string[];
    applicableCourseIds?: string[];
    calendarTemplate?: Record<string, unknown> | null;
  }) {
    if ((dto.startDate && !dto.endDate) || (!dto.startDate && dto.endDate)) {
      throw new BadRequestException('Both Academic Year startDate and endDate must be provided together.');
    }
    if (dto.startDate && dto.endDate) {
      if (!ISO_DATE_RE.test(dto.startDate) || Number.isNaN(Date.parse(`${dto.startDate}T00:00:00Z`))) {
        throw new BadRequestException(`startDate ("${dto.startDate}") must be a valid YYYY-MM-DD date.`);
      }
      if (!ISO_DATE_RE.test(dto.endDate) || Number.isNaN(Date.parse(`${dto.endDate}T00:00:00Z`))) {
        throw new BadRequestException(`endDate ("${dto.endDate}") must be a valid YYYY-MM-DD date.`);
      }
      if (dto.endDate <= dto.startDate) {
        throw new BadRequestException(`Academic Year endDate (${dto.endDate}) must be later than startDate (${dto.startDate}).`);
      }
    }
    if (dto.applicableDepartmentIds?.length && (this.prisma as unknown as { department?: { findMany?: Function } }).department?.findMany) {
      const foundDepts = await this.prisma.department.findMany({
        where: { id: { in: dto.applicableDepartmentIds } },
        select: { id: true },
      });
      if (foundDepts.length !== new Set(dto.applicableDepartmentIds).size) {
        throw new BadRequestException('One or more selected departments do not exist.');
      }
    }
    if (dto.applicableCourseIds?.length && (this.prisma as unknown as { course?: { findMany?: Function } }).course?.findMany) {
      const foundCourses = await this.prisma.course.findMany({
        where: { id: { in: dto.applicableCourseIds } },
        select: { id: true },
      });
      if (foundCourses.length !== new Set(dto.applicableCourseIds).size) {
        throw new BadRequestException('One or more selected courses do not exist.');
      }
    }
    if (dto.calendarTemplate) {
      const tpl = dto.calendarTemplate;
      for (const durKey of ['mid1DurationDays', 'mid2DurationDays', 'practicalDurationDays', 'semExamDurationDays', 'breakDurationDays', 'vacationDurationDays']) {
        if (tpl[durKey] !== undefined && tpl[durKey] !== null && tpl[durKey] !== '') {
          const n = Number(tpl[durKey]);
          if (!Number.isInteger(n) || n < 1 || n > 120) {
            throw new BadRequestException(`${durKey} must be a positive integer between 1 and 120.`);
          }
        }
      }
    }
  }

  @Get('academic-years')
  listYears() {
    return this.prisma.academicYear.findMany({ orderBy: { label: 'desc' } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('academic-years')
  async createYear(@CurrentUser() user: AuthUser, @Body() dto: CreateAcademicYearDto) {
    const check = validateAcademicYearLabel(dto.label);
    if (!check.valid || !check.normalizedLabel) {
      throw new BadRequestException(check.message);
    }
    await this.validateAcademicYearConfig(dto);
    const existing = await this.prisma.academicYear.findUnique({ where: { label: check.normalizedLabel } });
    if (existing) {
      throw new ConflictException(`Academic year "${check.normalizedLabel}" already exists.`);
    }
    const cleanRegs = (dto.applicableRegulations ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean);
    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent) {
        await tx.academicYear.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
      }
      return tx.academicYear.create({
        data: {
          label: check.normalizedLabel!,
          isCurrent: Boolean(dto.isCurrent),
          ...(dto.startDate !== undefined ? { startDate: dto.startDate } : {}),
          ...(dto.endDate !== undefined ? { endDate: dto.endDate } : {}),
          ...(dto.applicableDepartmentIds ? { applicableDepartmentIds: Array.from(new Set(dto.applicableDepartmentIds)) } : {}),
          ...(dto.applicableCourseIds ? { applicableCourseIds: Array.from(new Set(dto.applicableCourseIds)) } : {}),
          ...(dto.applicableRegulations ? { applicableRegulations: Array.from(new Set(cleanRegs)) } : {}),
          ...(dto.semesterMapping !== undefined ? { semesterMapping: dto.semesterMapping as never } : {}),
          ...(dto.calendarTemplate !== undefined ? { calendarTemplate: dto.calendarTemplate as never } : {}),
        },
      });
    });
    invalidateSharedCache('academics:master-refs');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_ACADEMIC_YEAR',
      module: 'Academics',
      entityId: created.id,
      details: `${created.label}${created.isCurrent ? ' (Current)' : ''}${created.startDate && created.endDate ? ` · ${created.startDate} to ${created.endDate}` : ''}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('academic-years/:id')
  async updateYear(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAcademicYearDto
  ) {
    const existing = await this.prisma.academicYear.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Academic year not found.');

    let nextLabel = existing.label;
    if (dto.label !== undefined) {
      const check = validateAcademicYearLabel(dto.label);
      if (!check.valid || !check.normalizedLabel) {
        throw new BadRequestException(check.message);
      }
      nextLabel = check.normalizedLabel;
      const dup = await this.prisma.academicYear.findFirst({
        where: { label: nextLabel, NOT: { id } },
      });
      if (dup) throw new ConflictException(`Academic year "${nextLabel}" already exists.`);
    }
    await this.validateAcademicYearConfig({
      startDate: dto.startDate !== undefined ? dto.startDate : existing.startDate,
      endDate: dto.endDate !== undefined ? dto.endDate : existing.endDate,
      applicableDepartmentIds: dto.applicableDepartmentIds,
      applicableCourseIds: dto.applicableCourseIds,
      calendarTemplate: dto.calendarTemplate,
    });
    const cleanRegs = dto.applicableRegulations
      ? Array.from(new Set(dto.applicableRegulations.map((r) => r.trim().toUpperCase()).filter(Boolean)))
      : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent === true) {
        await tx.academicYear.updateMany({ where: { isCurrent: true, NOT: { id } }, data: { isCurrent: false } });
      }
      return tx.academicYear.update({
        where: { id },
        data: {
          label: nextLabel,
          ...(dto.isCurrent !== undefined ? { isCurrent: dto.isCurrent } : {}),
          ...(dto.startDate !== undefined ? { startDate: dto.startDate } : {}),
          ...(dto.endDate !== undefined ? { endDate: dto.endDate } : {}),
          ...(dto.applicableDepartmentIds !== undefined ? { applicableDepartmentIds: Array.from(new Set(dto.applicableDepartmentIds)) } : {}),
          ...(dto.applicableCourseIds !== undefined ? { applicableCourseIds: Array.from(new Set(dto.applicableCourseIds)) } : {}),
          ...(cleanRegs !== undefined ? { applicableRegulations: cleanRegs } : {}),
          ...(dto.semesterMapping !== undefined ? { semesterMapping: dto.semesterMapping as never } : {}),
          ...(dto.calendarTemplate !== undefined ? { calendarTemplate: dto.calendarTemplate as never } : {}),
        },
      });
    });
    invalidateSharedCache('academics:master-refs');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ACADEMIC_YEAR',
      module: 'Academics',
      entityId: id,
      details: `${updated.label}${updated.isCurrent ? ' (Set Current)' : ''}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('academic-years/:id')
  async deleteYear(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.academicYear.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Academic year not found.');
    const [batches, students, rollConfigs, structures, calendars, exams] = await Promise.all([
      this.prisma.batch.count({ where: { academicYearId: id } }),
      this.prisma.student.count({ where: { academicYearId: id } }),
      this.prisma.rollNumberConfig.count({ where: { academicYearId: id } }),
      this.prisma.curriculumStructure.count({ where: { academicYearId: id } }),
      this.prisma.academicCalendar.count({ where: { academicYearId: id } }),
      this.prisma.examination.count({ where: { academicYearId: id } }),
    ]);
    const blocked = findBlockingLinksMessage('Academic Year', existing.label, [
      ['batch(es)', batches],
      ['student(s)', students],
      ['roll config(s)', rollConfigs],
      ['curriculum structure(s)', structures],
      ['academic calendar(s)', calendars],
      ['examination(s)', exams],
    ]);
    if (blocked) throw new ConflictException(blocked);
    await this.prisma.academicYear.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_ACADEMIC_YEAR',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused academic year ${existing.label}`,
    });
    return { deleted: true, id };
  }

  /** Verifies department exists and is Active before linking Courses or Branches. */
  private async requireActiveDepartment(departmentId: string) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId } });
    if (!dept) throw new NotFoundException('Selected department not found.');
    if (dept.status === 'Inactive') {
      throw new ConflictException(`Department "${dept.code}" is Inactive and cannot receive new courses or branches.`);
    }
    return dept;
  }

  @Get('courses')
  listCourses() {
    return this.prisma.course.findMany({
      relationLoadStrategy: 'join',
      include: { department: true },
      orderBy: { code: 'asc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('courses')
  async createCourse(@CurrentUser() user: AuthUser, @Body() dto: CreateCourseDto) {
    const check = validateAcademicCodeAndName({ code: dto.code, name: dto.name }, 'Course');
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    await this.requireActiveDepartment(dto.departmentId);
    const dupCode = await this.prisma.course.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' } },
    });
    if (dupCode) throw new ConflictException(`Course code "${check.normalizedCode}" already exists.`);

    const created = await this.prisma.course.create({
      data: { code: check.normalizedCode, name: check.normalizedName, departmentId: dto.departmentId },
      include: { department: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_COURSE',
      module: 'Academics',
      entityId: created.id,
      details: `${created.code} — ${created.name}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('courses/:id')
  async updateCourse(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateCourseDto
  ) {
    const existing = await this.prisma.course.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Course not found.');
    const check = validateAcademicCodeAndName(
      { code: dto.code ?? existing.code, name: dto.name ?? existing.name },
      'Course'
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    const nextDeptId = dto.departmentId ?? existing.departmentId;
    await this.requireActiveDepartment(nextDeptId);

    const dupCode = await this.prisma.course.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' }, NOT: { id } },
    });
    if (dupCode) throw new ConflictException(`Course code "${check.normalizedCode}" already exists.`);

    const updated = await this.prisma.course.update({
      where: { id },
      data: { code: check.normalizedCode, name: check.normalizedName, departmentId: nextDeptId },
      include: { department: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_COURSE',
      module: 'Academics',
      entityId: id,
      details: `Updated course ${updated.code} — ${updated.name}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('courses/:id')
  async deleteCourse(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            branches: true,
            students: true,
            enrolments: true,
            rollNumberConfigs: true,
            facultyAllocations: true,
            feeStructures: true,
            examinations: true,
            classTimetables: true,
            curriculumStructures: true,
            electiveGroups: true,
            academicCalendars: true,
            academicCalendarEvents: true,
            calendarApplicabilities: true,
          },
        },
      },
    });
    if (!course) throw new NotFoundException('Course not found.');
    const c = course._count;
    const blocked = findBlockingLinksMessage('Course', `${course.code} — ${course.name}`, [
      ['branch(es)', c.branches],
      ['student(s)', c.students + c.enrolments],
      ['roll config(s)', c.rollNumberConfigs],
      ['faculty allocation(s)', c.facultyAllocations],
      ['fee structure(s)', c.feeStructures],
      ['examination(s)', c.examinations],
      ['timetable(s)', c.classTimetables],
      ['curriculum structure(s)', c.curriculumStructures],
      ['elective group(s)', c.electiveGroups],
      ['calendar item(s)', c.academicCalendars + c.academicCalendarEvents + c.calendarApplicabilities],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.course.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_COURSE',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused course ${course.code} — ${course.name}`,
    });
    return { deleted: true, id };
  }

  @Get('branches')
  listBranches() {
    return this.prisma.branch.findMany({
      relationLoadStrategy: 'join',
      include: { course: true, department: true },
      orderBy: { code: 'asc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('branches')
  async createBranch(@CurrentUser() user: AuthUser, @Body() dto: CreateBranchDto) {
    const check = validateAcademicCodeAndName({ code: dto.code, name: dto.name }, 'Branch');
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    const [course] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: dto.courseId } }),
      this.requireActiveDepartment(dto.departmentId),
    ]);
    if (!course) throw new NotFoundException('Selected course not found.');
    const dupCode = await this.prisma.branch.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' } },
    });
    if (dupCode) throw new ConflictException(`Branch code "${check.normalizedCode}" already exists.`);

    const created = await this.prisma.branch.create({
      data: {
        code: check.normalizedCode,
        name: check.normalizedName,
        courseId: dto.courseId,
        departmentId: dto.departmentId,
      },
      include: { course: true, department: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_BRANCH',
      module: 'Academics',
      entityId: created.id,
      details: `${created.code} — ${created.name}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('branches/:id')
  async updateBranch(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchDto
  ) {
    const existing = await this.prisma.branch.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Branch not found.');
    const check = validateAcademicCodeAndName(
      { code: dto.code ?? existing.code, name: dto.name ?? existing.name },
      'Branch'
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    const nextCourseId = dto.courseId ?? existing.courseId;
    const nextDeptId = dto.departmentId ?? existing.departmentId;
    const [course] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: nextCourseId } }),
      this.requireActiveDepartment(nextDeptId),
    ]);
    if (!course) throw new NotFoundException('Selected course not found.');

    const dupCode = await this.prisma.branch.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' }, NOT: { id } },
    });
    if (dupCode) throw new ConflictException(`Branch code "${check.normalizedCode}" already exists.`);

    const updated = await this.prisma.branch.update({
      where: { id },
      data: {
        code: check.normalizedCode,
        name: check.normalizedName,
        courseId: nextCourseId,
        departmentId: nextDeptId,
      },
      include: { course: true, department: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_BRANCH',
      module: 'Academics',
      entityId: id,
      details: `Updated branch ${updated.code} — ${updated.name}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('branches/:id')
  async deleteBranch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            batches: true,
            subjects: true,
            students: true,
            enrolments: true,
            rollNumberConfigs: true,
            facultyAllocations: true,
            feeStructures: true,
            examinations: true,
            classTimetables: true,
            curriculumStructures: true,
            electiveGroups: true,
            academicCalendars: true,
            academicCalendarEvents: true,
          },
        },
      },
    });
    if (!branch) throw new NotFoundException('Branch not found.');
    const c = branch._count;
    const blocked = findBlockingLinksMessage('Branch', `${branch.code} — ${branch.name}`, [
      ['section/batch(es)', c.batches],
      ['subject(s)', c.subjects],
      ['student(s)', c.students + c.enrolments],
      ['roll config(s)', c.rollNumberConfigs],
      ['faculty allocation(s)', c.facultyAllocations],
      ['fee structure(s)', c.feeStructures],
      ['examination(s)', c.examinations],
      ['timetable(s)', c.classTimetables],
      ['curriculum structure(s)', c.curriculumStructures],
      ['elective group(s)', c.electiveGroups],
      ['calendar item(s)', c.academicCalendars + c.academicCalendarEvents],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.branch.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_BRANCH',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused branch ${branch.code} — ${branch.name}`,
    });
    return { deleted: true, id };
  }

  @Get('semesters')
  listSemesters() {
    return this.prisma.semester.findMany({ orderBy: { number: 'asc' } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('semesters')
  async createSemester(@CurrentUser() user: AuthUser, @Body() dto: CreateSemesterDto) {
    const label = dto.label.trim();
    if (!label || label.length < 2 || label.length > 40) {
      throw new BadRequestException('Semester label must be 2–40 characters.');
    }
    const dupNum = await this.prisma.semester.findUnique({ where: { number: dto.number } });
    if (dupNum) {
      throw new ConflictException(`Semester number ${dto.number} already exists (${dupNum.label}).`);
    }
    const created = await this.prisma.semester.create({ data: { number: dto.number, label } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_SEMESTER',
      module: 'Academics',
      entityId: created.id,
      details: `${created.number} — ${created.label}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('semesters/:id')
  async updateSemester(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSemesterDto
  ) {
    const existing = await this.prisma.semester.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Semester not found.');
    const label = (dto.label ?? existing.label).trim();
    if (!label || label.length < 2 || label.length > 40) {
      throw new BadRequestException('Semester label must be 2–40 characters.');
    }
    const updated = await this.prisma.semester.update({
      where: { id },
      data: { label },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_SEMESTER',
      module: 'Academics',
      entityId: id,
      oldValue: existing.label,
      newValue: updated.label,
      details: `Updated semester S${updated.number} label to "${updated.label}"`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('semesters/:id')
  async deleteSemester(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const semester = await this.prisma.semester.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            batches: true,
            subjects: true,
            students: true,
            enrolments: true,
            semesterEnrolments: true,
            facultyAllocations: true,
            feeStructures: true,
            studentFeeRecords: true,
            examinations: true,
            classTimetables: true,
            attendanceSessions: true,
            assignments: true,
            iaComponents: true,
            curriculumSemesters: true,
            electiveGroups: true,
            majorProjects: true,
            internshipRecords: true,
            academicCalendars: true,
            academicCalendarEvents: true,
          },
        },
      },
    });
    if (!semester) throw new NotFoundException('Semester not found.');
    const c = semester._count;
    const blocked = findBlockingLinksMessage('Semester', `S${semester.number} — ${semester.label}`, [
      ['section/batch(es)', c.batches],
      ['subject(s)', c.subjects],
      ['student(s)', c.students + c.enrolments + c.semesterEnrolments],
      ['faculty allocation(s)', c.facultyAllocations],
      ['fee record(s)', c.feeStructures + c.studentFeeRecords],
      ['examination/attendance/IA record(s)', c.examinations + c.classTimetables + c.attendanceSessions + c.assignments + c.iaComponents],
      ['curriculum/elective/capstone record(s)', c.curriculumSemesters + c.electiveGroups + c.majorProjects + c.internshipRecords],
      ['calendar item(s)', c.academicCalendars + c.academicCalendarEvents],
    ]);
    if (blocked) throw new ConflictException(blocked);

    try {
      await this.prisma.semester.delete({ where: { id } });
    } catch {
      throw new ConflictException(`Cannot delete semester S${semester.number} because related records still reference it.`);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_SEMESTER',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused semester S${semester.number} — ${semester.label}`,
    });
    return { deleted: true, id };
  }

  @Get('batches')
  listBatches() {
    return getOrLoadSharedCache('academics:batches', 180_000, () =>
      this.prisma.batch.findMany({
        relationLoadStrategy: 'join',
        include: {
          branch: true,
          semester: true,
          academicYear: true,
          classInCharge: { select: { id: true, name: true, facultyCode: true } },
        },
        orderBy: { name: 'asc' },
      }),
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('batches')
  async createBatch(@CurrentUser() user: AuthUser, @Body() dto: CreateBatchDto) {
    const rawNames = dto.names && dto.names.length > 0 ? dto.names : dto.name ? [dto.name] : [];
    const check = validateSectionNamesInput(rawNames);
    if (!check.valid || !check.normalizedNames) {
      throw new BadRequestException(check.message ?? 'Section / batch name is required.');
    }

    const [ay, branch, semester] = await Promise.all([
      this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId } }),
      this.prisma.branch.findUnique({ where: { id: dto.branchId } }),
      this.prisma.semester.findUnique({ where: { id: dto.semesterId } }),
    ]);
    if (!ay || !branch || !semester) {
      throw new NotFoundException('Academic year, branch, or semester not found.');
    }

    const existingInScope = await this.prisma.batch.findMany({
      where: { academicYearId: ay.id, branchId: branch.id, semesterId: semester.id },
      select: { name: true },
    });
    const existingSet = new Set(existingInScope.map((b) => b.name.trim().toUpperCase()));
    for (const nm of check.normalizedNames) {
      if (existingSet.has(nm.toUpperCase())) {
        throw new ConflictException(
          `Section / Batch "${nm}" already exists for ${branch.code} (${semester.label}, ${ay.label}).`
        );
      }
    }

    const created = await this.prisma.$transaction((tx) =>
      Promise.all(
        check.normalizedNames!.map((nm) =>
          tx.batch.create({
            data: {
              name: nm,
              branchId: branch.id,
              semesterId: semester.id,
              academicYearId: ay.id,
            },
            include: { branch: true, semester: true, academicYear: true },
          })
        )
      )
    );

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_BATCH',
      module: 'Academics',
      entityId: created[0]?.id ?? branch.id,
      details: `Created ${created.length} section(s) [${created.map((b) => b.name).join(', ')}] for ${branch.code} ${semester.label}`,
    });
    return created.length === 1 ? created[0] : { createdCount: created.length, batches: created };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('batches/:id')
  async updateBatch(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateBatchDto
  ) {
    const existing = await this.prisma.batch.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Section / batch not found.');

    const nextName = dto.name !== undefined ? dto.name : existing.name;
    const check = validateSectionNamesInput([nextName]);
    if (!check.valid || !check.normalizedNames?.[0]) {
      throw new BadRequestException(check.message ?? 'Invalid section / batch name.');
    }
    const cleanName = check.normalizedNames[0];
    const nextBranchId = dto.branchId ?? existing.branchId;
    const nextSemId = dto.semesterId ?? existing.semesterId;
    const nextAyId = dto.academicYearId ?? existing.academicYearId;

    const [ay, branch, semester] = await Promise.all([
      this.prisma.academicYear.findUnique({ where: { id: nextAyId } }),
      this.prisma.branch.findUnique({ where: { id: nextBranchId } }),
      this.prisma.semester.findUnique({ where: { id: nextSemId } }),
    ]);
    if (!ay || !branch || !semester) {
      throw new NotFoundException('Academic year, branch, or semester not found.');
    }

    const dup = await this.prisma.batch.findFirst({
      where: {
        academicYearId: nextAyId,
        branchId: nextBranchId,
        semesterId: nextSemId,
        name: { equals: cleanName, mode: 'insensitive' },
        NOT: { id },
      },
    });
    if (dup) {
      throw new ConflictException(
        `Section / Batch "${cleanName}" already exists for ${branch.code} (${semester.label}, ${ay.label}).`
      );
    }

    const updated = await this.prisma.batch.update({
      where: { id },
      data: {
        name: cleanName,
        branchId: nextBranchId,
        semesterId: nextSemId,
        academicYearId: nextAyId,
      },
      include: { branch: true, semester: true, academicYear: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_BATCH',
      module: 'Academics',
      entityId: id,
      oldValue: existing.name,
      newValue: updated.name,
      details: `Updated section / batch ${updated.name}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('batches/:id/class-in-charge')
  async setBatchClassInCharge(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetClassInChargeDto,
  ) {
    const batch = await this.prisma.batch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Section / batch not found.');

    const facultyId = dto.facultyId ? dto.facultyId : null;
    if (facultyId) {
      const faculty = await this.prisma.faculty.findUnique({ where: { id: facultyId } });
      if (!faculty) throw new NotFoundException('Faculty not found.');
      if (faculty.status !== 'Active') throw new BadRequestException('Selected faculty is not active.');
    }

    const updated = await this.prisma.batch.update({
      where: { id },
      data: { classInChargeFacultyId: facultyId },
      include: {
        branch: true,
        semester: true,
        academicYear: true,
        classInCharge: { select: { id: true, name: true, facultyCode: true } },
      },
    });
    invalidateSharedCache('academics:');
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SET_CLASS_IN_CHARGE',
      module: 'Academics',
      entityId: id,
      newValue: updated.classInCharge?.name ?? 'none',
      details: `Class in-charge for ${updated.name}: ${updated.classInCharge?.name ?? 'cleared'}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('batches/:id')
  async deleteBatch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const batch = await this.prisma.batch.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            students: true,
            enrolments: true,
            semesterEnrolments: true,
            facultyAllocations: true,
            attendanceSessions: true,
            documentRequests: true,
            classTimetables: true,
            timetableEntries: true,
            assignments: true,
            assessments: true,
            examFacultyAuthorizations: true,
            resultVerificationLogs: true,
            marksRecords: true,
          },
        },
      },
    });
    if (!batch) throw new NotFoundException('Section / batch not found.');
    const c = batch._count;
    const blocked = findBlockingLinksMessage('Section / Batch', batch.name, [
      ['student(s)', c.students + c.enrolments + c.semesterEnrolments],
      ['faculty allocation(s)', c.facultyAllocations],
      ['attendance session(s)', c.attendanceSessions],
      ['timetable(s)', c.classTimetables + c.timetableEntries],
      ['assignment/assessment(s)', c.assignments + c.assessments + c.documentRequests],
      ['exam/marks record(s)', c.marksRecords + c.examFacultyAuthorizations + c.resultVerificationLogs],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.batch.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_BATCH',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused section / batch ${batch.name}`,
    });
    return { deleted: true, id };
  }

  /** Ensures subject elective flags respect configured curriculum semester structure. */
  private async validateSubjectPlacement(branchId: string, semesterId: string, isElective: boolean) {
    const [branch, semester] = await Promise.all([
      this.prisma.branch.findUnique({ where: { id: branchId } }),
      this.prisma.semester.findUnique({ where: { id: semesterId } }),
    ]);
    if (!branch || !semester) {
      throw new NotFoundException('Selected branch or semester not found.');
    }
    if (isElective) {
      const curSem = await this.prisma.curriculumSemester.findFirst({
        where: { semesterId: semester.id },
      });
      const allowed = curSem ? curSem.hasElectives : semester.number >= 5 && semester.number <= 7;
      if (!allowed) {
        throw new BadRequestException(
          `Elective subjects are not enabled for ${semester.label}. Use an Elective semester (5–7).`
        );
      }
    }
    return { branch, semester };
  }

  @Get('subjects')
  listSubjects(@Query('branchId') branchId?: string, @Query('semesterId') semesterId?: string) {
    return this.prisma.subject.findMany({
      where: { ...(branchId ? { branchId } : {}), ...(semesterId ? { semesterId } : {}) },
      orderBy: { code: 'asc' },
    });
  }

  @Get('subjects/:id')
  getSubject(@Param('id') id: string) {
    return this.prisma.subject.findUnique({ where: { id }, include: { branch: true, semester: true } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('subjects')
  async createSubject(@CurrentUser() user: AuthUser, @Body() dto: CreateSubjectDto) {
    const check = validateAcademicCodeAndName(
      { code: dto.code, name: dto.name },
      'Subject',
      { allowNumericStartName: true }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    const isElective = Boolean(dto.isElective);
    await this.validateSubjectPlacement(dto.branchId, dto.semesterId, isElective);
    const dup = await this.prisma.subject.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' } },
    });
    if (dup) throw new ConflictException(`Subject code "${check.normalizedCode}" already exists (${dup.name}).`);

    const sub = await this.prisma.subject.create({
      data: {
        code: check.normalizedCode,
        name: check.normalizedName,
        credits: dto.credits ?? 3,
        branchId: dto.branchId,
        semesterId: dto.semesterId,
        isElective,
        maxMarks: dto.maxMarks ?? 100,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_SUBJECT',
      module: 'Academics',
      entityId: sub.id,
      details: `${sub.code} - ${sub.name}`,
    });
    return sub;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('subjects/:id')
  async updateSubject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSubjectDto
  ) {
    const existing = await this.prisma.subject.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Subject not found.');
    const check = validateAcademicCodeAndName(
      { code: dto.code ?? existing.code, name: dto.name ?? existing.name },
      'Subject',
      { allowNumericStartName: true }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      throw new BadRequestException(check.message);
    }
    const nextBranchId = dto.branchId ?? existing.branchId;
    const nextSemId = dto.semesterId ?? existing.semesterId;
    const nextElective = dto.isElective !== undefined ? dto.isElective : existing.isElective;
    await this.validateSubjectPlacement(nextBranchId, nextSemId, nextElective);

    const dup = await this.prisma.subject.findFirst({
      where: { code: { equals: check.normalizedCode, mode: 'insensitive' }, NOT: { id } },
    });
    if (dup) throw new ConflictException(`Subject code "${check.normalizedCode}" already exists (${dup.name}).`);

    const updated = await this.prisma.subject.update({
      where: { id },
      data: {
        code: check.normalizedCode,
        name: check.normalizedName,
        credits: dto.credits ?? existing.credits,
        branchId: nextBranchId,
        semesterId: nextSemId,
        isElective: nextElective,
        maxMarks: dto.maxMarks ?? existing.maxMarks,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_SUBJECT',
      module: 'Academics',
      entityId: id,
      details: `Updated subject ${updated.code} - ${updated.name}`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('subjects/:id')
  async deleteSubject(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const subject = await this.prisma.subject.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            subjectEnrolments: true,
            facultyAllocations: true,
            attendanceSessions: true,
            examSubjects: true,
            eligibilityRecords: true,
            timetableSlots: true,
            marksRecords: true,
            classTimetableEntries: true,
            assignments: true,
            iaComponents: true,
            curriculumSubjects: true,
            electiveOptions: true,
            studentElectiveSelections: true,
          },
        },
      },
    });
    if (!subject) throw new NotFoundException('Subject not found.');
    const c = subject._count;
    const blocked = findBlockingLinksMessage('Subject', `${subject.code} — ${subject.name}`, [
      ['student enrolment(s)', c.subjectEnrolments],
      ['faculty allocation(s)', c.facultyAllocations],
      ['attendance session(s)', c.attendanceSessions],
      ['timetable slot(s)', c.classTimetableEntries + c.timetableSlots],
      ['exam/marks record(s)', c.examSubjects + c.eligibilityRecords + c.marksRecords],
      ['assignment/IA record(s)', c.assignments + c.iaComponents],
      ['curriculum/elective link(s)', c.curriculumSubjects + c.electiveOptions + c.studentElectiveSelections],
    ]);
    if (blocked) throw new ConflictException(blocked);

    try {
      await this.prisma.subject.delete({ where: { id } });
    } catch {
      throw new ConflictException(`Cannot delete subject "${subject.code}" because related records still reference it.`);
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_SUBJECT',
      module: 'Academics',
      entityId: id,
      details: `Deleted unused subject ${subject.code} — ${subject.name}`,
    });
    return { deleted: true, id };
  }

  @Get('electives')
  listElectives(@Query('branchId') branchId?: string, @Query('semesterId') semesterId?: string) {
    return this.prisma.subject.findMany({
      where: { isElective: true, ...(branchId ? { branchId } : {}), ...(semesterId ? { semesterId } : {}) },
      orderBy: { code: 'asc' },
    });
  }

  @Get('regulations')
  async listRegulations() {
    const [curricula, setting, calendarRegs] = await Promise.all([
      this.prisma.curriculumStructure.findMany({
        select: { regulationName: true, courseId: true },
        distinct: ['regulationName'],
      }),
      this.prisma.institutionSetting.findUnique({ where: { key: 'academics.regulations' } }),
      this.prisma.academicCalendarApplicability.findMany({
        where: { regulationName: { not: null } },
        select: { regulationName: true },
        distinct: ['regulationName'],
      }),
    ]);

    const configured = Array.isArray(setting?.value)
      ? (setting.value as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    const seen = new Set<string>();
    const results: Array<{ code: string; label: string; source: string }> = [];

    for (const c of curricula) {
      const code = c.regulationName?.trim();
      if (code && !seen.has(code)) {
        seen.add(code);
        results.push({ code, label: code, source: 'curriculum' });
      }
    }
    for (const a of calendarRegs) {
      const code = a.regulationName?.trim();
      if (code && !seen.has(code)) {
        seen.add(code);
        results.push({ code, label: code, source: 'calendar' });
      }
    }
    for (const code of configured) {
      if (!seen.has(code)) {
        seen.add(code);
        results.push({ code, label: code, source: 'settings' });
      }
    }
    return results.sort((a, b) => a.code.localeCompare(b.code));
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('regulations')
  async addRegulation(@CurrentUser() user: AuthUser, @Body() dto: AddRegulationDto) {
    const code = String(dto.code || '').trim().toUpperCase();
    if (!code) {
      throw new BadRequestException('Regulation code is required');
    }
    const existing = await this.prisma.institutionSetting.findUnique({ where: { key: 'academics.regulations' } });
    const prevList = Array.isArray(existing?.value)
      ? (existing.value as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    const nextList = Array.from(new Set([...prevList, code])).sort();
    await this.prisma.institutionSetting.upsert({
      where: { key: 'academics.regulations' },
      update: { value: nextList as never, updatedBy: user.name },
      create: { key: 'academics.regulations', value: nextList as never, updatedBy: user.name },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADD_REGULATION',
      module: 'Academics',
      details: `Configured regulation ${code}`,
    });
    return { code, regulations: nextList };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('regulations/:code')
  async deleteRegulation(@CurrentUser() user: AuthUser, @Param('code') rawCode: string) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) throw new BadRequestException('Regulation code is required.');

    const [usedInCurriculum, usedInCalendar] = await Promise.all([
      this.prisma.curriculumStructure.count({
        where: { regulationName: { equals: code, mode: 'insensitive' } },
      }),
      this.prisma.academicCalendarApplicability.count({
        where: { regulationName: { equals: code, mode: 'insensitive' } },
      }),
    ]);
    const blocked = findBlockingLinksMessage('Regulation', code, [
      ['curriculum structure(s)', usedInCurriculum],
      ['academic calendar(s)', usedInCalendar],
    ]);
    if (blocked) throw new ConflictException(blocked);

    const existing = await this.prisma.institutionSetting.findUnique({ where: { key: 'academics.regulations' } });
    const prevList = Array.isArray(existing?.value)
      ? (existing.value as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    if (!prevList.some((v) => v.toUpperCase() === code)) {
      throw new NotFoundException(`Regulation "${code}" was not found in configurable settings.`);
    }
    const nextList = prevList.filter((v) => v.toUpperCase() !== code);
    await this.prisma.institutionSetting.update({
      where: { key: 'academics.regulations' },
      data: { value: nextList as never, updatedBy: user.name },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_REGULATION',
      module: 'Academics',
      details: `Deleted unused regulation ${code}`,
    });
    return { deleted: true, code, regulations: nextList };
  }

  @Get('holiday-types')
  async listHolidayTypes() {
    const setting = await this.prisma.institutionSetting.findUnique({ where: { key: 'academics.holidayTypes' } });
    const defaults = ['National', 'State', 'Festival', 'Institutional'];
    const configured = Array.isArray(setting?.value)
      ? (setting.value as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    return Array.from(new Set([...defaults, ...configured]));
  }

  @Get('master-refs')
  async getMasterRefs() {
    return getOrLoadSharedCache('academics:master-refs', 180_000, async () => {
      const [departments, academicYears, courses, branches, semesters, batches, subjects, regulations, holidayTypes] = await Promise.all([
        this.listDepartments(),
        this.listYears(),
        this.listCourses(),
        this.listBranches(),
        this.listSemesters(),
        this.listBatches(),
        this.listSubjects(),
        this.listRegulations(),
        this.listHolidayTypes(),
      ]);
      return { departments, academicYears, courses, branches, semesters, batches, subjects, regulations, holidayTypes };
    });
  }
}

@Module({ controllers: [AcademicsController] })
export class AcademicsModule {}
