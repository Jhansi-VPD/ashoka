import {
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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsEmail, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { DEFAULT_INITIAL_PASSWORD } from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

class CreateFacultyDto {
  @IsOptional() @IsString() facultyCode?: string;
  @IsString() name!: string;
  @IsEmail() institutionalEmail!: string;
  @IsOptional() @IsString() mobile?: string;
  @IsString() departmentId!: string;
  @IsString() designation!: string;
}

class CreateAllocationDto {
  @IsString() facultyId!: string;
  @IsString() subjectId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsString() batchId!: string;
  @IsString() className!: string;
}

@ApiTags('Faculty')
@ApiBearerAuth()
@Controller()
export class FacultyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Roles(UserRole.FACULTY)
  @Get('faculty/me')
  async getMe(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.faculty.findUnique({ where: { id: user.facultyId }, include: { department: true } });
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
      include: { subject: true, batch: true, branch: true, semester: true, academicYear: true },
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('faculty')
  listFaculty() {
    return this.prisma.faculty.findMany({ include: { department: true, allocations: true } });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('faculty')
  async createFaculty(@CurrentUser() user: AuthUser, @Body() dto: CreateFacultyDto) {
    const email = dto.institutionalEmail.trim().toLowerCase();
    const dupUser = await this.prisma.user.findUnique({ where: { email } });
    if (dupUser) {
      throw new ConflictException(`Account with email ${email} already exists`);
    }
    const passwordHash = await bcrypt.hash(DEFAULT_INITIAL_PASSWORD, 10);
    const created = await this.prisma.$transaction(async (tx) => {
      const count = await tx.faculty.count();
      const code = dto.facultyCode?.trim() || `FAC-${String(count + 1).padStart(3, '0')}`;
      const account = await tx.user.create({
        data: {
          email,
          passwordHash,
          mustResetPassword: true,
          name: dto.name.trim(),
          role: UserRole.FACULTY,
          permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review'],
        },
      });
      return tx.faculty.create({
        data: {
          userId: account.id,
          facultyCode: code,
          name: dto.name.trim(),
          institutionalEmail: email,
          mobile: dto.mobile || '+91 99100 00000',
          departmentId: dto.departmentId,
          designation: dto.designation,
        },
      });
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_FACULTY',
      module: 'Faculty',
      entityId: created.id,
      details: `${created.facultyCode} (${created.name}) with default faculty credentials`,
    });
    return created;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('faculty-allocations')
  listAllocations() {
    return this.prisma.facultyAllocation.findMany({
      include: { faculty: true, subject: true, batch: true, semester: true },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('faculty-allocations')
  async createAllocation(@CurrentUser() user: AuthUser, @Body() dto: CreateAllocationDto) {
    const conflict = await this.prisma.facultyAllocation.findFirst({
      where: {
        facultyId: dto.facultyId,
        subjectId: dto.subjectId,
        batchId: dto.batchId,
        academicYearId: dto.academicYearId,
        semesterId: dto.semesterId,
        status: 'Active',
      },
    });
    if (conflict) throw new ConflictException('Faculty is already allocated to this subject and batch');
    const created = await this.prisma.facultyAllocation.create({ data: dto });
    await this.audit.log({ actorId: user.id, actorName: user.name, role: user.role, action: 'ALLOCATE_FACULTY', module: 'Faculty', entityId: created.id, details: `Allocated faculty ${dto.facultyId} to subject ${dto.subjectId}` });
    return created;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Delete('faculty-allocations/:id')
  deactivateAllocation(@Param('id') id: string) {
    return this.prisma.facultyAllocation.update({ where: { id }, data: { status: 'Inactive' } });
  }
}

@Module({ controllers: [FacultyController] })
export class FacultyModule {}
