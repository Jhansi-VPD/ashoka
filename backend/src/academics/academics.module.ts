import { Body, Controller, Get, Module, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateDepartmentDto {
  @IsString() code!: string;
  @IsString() name!: string;
}

class CreateAcademicYearDto {
  @IsString() label!: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
}

class CreateCourseDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsString() departmentId!: string;
}

class CreateBranchDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsString() courseId!: string;
  @IsString() departmentId!: string;
}

class CreateSemesterDto {
  @IsInt() @Min(1) number!: number;
  @IsString() label!: string;
}

class CreateBatchDto {
  @IsString() name!: string;
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsString() academicYearId!: string;
}

class CreateSubjectDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsOptional() @IsInt() credits?: number;
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsBoolean() isElective?: boolean;
  @IsOptional() @IsInt() maxMarks?: number;
}

@ApiTags('Academics')
@ApiBearerAuth()
@Controller()
export class AcademicsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Get('departments')
  listDepartments() {
    return this.prisma.department.findMany({ orderBy: { code: 'asc' } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('departments')
  async createDepartment(@CurrentUser() user: AuthUser, @Body() dto: CreateDepartmentDto) {
    const res = await this.prisma.department.create({ data: { code: dto.code.toUpperCase(), name: dto.name } });
    await this.audit.log({ actorId: user.id, actorName: user.name, role: user.role, action: 'CREATE_DEPARTMENT', module: 'Academics', entityId: res.id, details: res.name });
    return res;
  }

  @Get('academic-years')
  listYears() {
    return this.prisma.academicYear.findMany({ orderBy: { label: 'desc' } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('academic-years')
  createYear(@Body() dto: CreateAcademicYearDto) {
    return this.prisma.academicYear.create({ data: dto });
  }

  @Get('courses')
  listCourses() {
    return this.prisma.course.findMany({ include: { department: true } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('courses')
  createCourse(@Body() dto: CreateCourseDto) {
    return this.prisma.course.create({ data: { ...dto, code: dto.code.toUpperCase() } });
  }

  @Get('branches')
  listBranches() {
    return this.prisma.branch.findMany({ include: { course: true, department: true } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('branches')
  createBranch(@Body() dto: CreateBranchDto) {
    return this.prisma.branch.create({ data: { ...dto, code: dto.code.toUpperCase() } });
  }

  @Get('semesters')
  listSemesters() {
    return this.prisma.semester.findMany({ orderBy: { number: 'asc' } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('semesters')
  createSemester(@Body() dto: CreateSemesterDto) {
    return this.prisma.semester.create({ data: dto });
  }

  @Get('batches')
  listBatches() {
    return this.prisma.batch.findMany({ include: { branch: true, semester: true, academicYear: true } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('batches')
  createBatch(@Body() dto: CreateBatchDto) {
    return this.prisma.batch.create({ data: dto });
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('subjects')
  async createSubject(@CurrentUser() user: AuthUser, @Body() dto: CreateSubjectDto) {
    const sub = await this.prisma.subject.create({ data: { ...dto, code: dto.code.toUpperCase() } });
    await this.audit.log({ actorId: user.id, actorName: user.name, role: user.role, action: 'CREATE_SUBJECT', module: 'Academics', entityId: sub.id, details: `${sub.code} - ${sub.name}` });
    return sub;
  }

  @Get('electives')
  listElectives(@Query('branchId') branchId?: string, @Query('semesterId') semesterId?: string) {
    return this.prisma.subject.findMany({
      where: { isElective: true, ...(branchId ? { branchId } : {}), ...(semesterId ? { semesterId } : {}) },
      orderBy: { code: 'asc' },
    });
  }
}

@Module({ controllers: [AcademicsController] })
export class AcademicsModule {}
