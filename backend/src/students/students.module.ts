import {
  BadRequestException,
  Body,
  Controller,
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
import { StudentStatus, UserRole } from '@prisma/client';
import { IsEmail, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Permissions, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { decryptSensitive, encryptSensitive, maskAadhaar } from '../common/crypto.util';
import { PrismaService } from '../prisma/prisma.service';

class UpdateSelfProfileDto {
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsEmail() personalEmail?: string;
  @IsOptional() @IsString() emergencyContact?: string;
  @IsOptional() @IsString() address?: string;
}

class CreateStudentDto {
  @IsOptional() @IsString() rollNumber?: string;
  @IsOptional() @IsString() registrationNumber?: string;
  @IsString() name!: string;
  @IsEmail() institutionalEmail!: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsString() emergencyContact?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() aadhaar?: string;
  @IsString() departmentId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() batchId!: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsOptional() subjectIds?: string[];
}

class UpdateStudentAdminDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsString() status?: StudentStatus;
}

@ApiTags('Students')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Roles(UserRole.STUDENT)
  @Get('me')
  async getMe(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: {
        course: true,
        branch: true,
        batch: true,
        semester: true,
        academicYear: true,
        subjectEnrolments: { where: { active: true }, include: { subject: true } },
        profileHistory: { orderBy: { modifiedAt: 'desc' }, take: 20 },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    const { aadhaarEncrypted: _, ...safe } = student;
    void _;
    return safe;
  }

  @Roles(UserRole.STUDENT)
  @Patch('me/profile')
  async updateMyProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateSelfProfileDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const existing = await this.prisma.student.findUnique({ where: { id: user.studentId } });
    if (!existing) throw new NotFoundException('Student not found');

    const fields: (keyof UpdateSelfProfileDto)[] = ['mobile', 'personalEmail', 'emergencyContact', 'address'];
    const changes: { field: string; previousValue: string; newValue: string }[] = [];
    for (const f of fields) {
      const next = dto[f];
      if (next !== undefined && next !== (existing[f] ?? '')) {
        changes.push({ field: f, previousValue: existing[f] ?? '', newValue: next });
      }
    }
    if (changes.length === 0) return { updated: false, message: 'No changes detected' };

    const updated = await this.prisma.$transaction(async (tx) => {
      const stu = await tx.student.update({
        where: { id: existing.id },
        data: {
          ...(dto.mobile !== undefined ? { mobile: dto.mobile } : {}),
          ...(dto.personalEmail !== undefined ? { personalEmail: dto.personalEmail } : {}),
          ...(dto.emergencyContact !== undefined ? { emergencyContact: dto.emergencyContact } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
        },
      });
      await tx.studentProfileHistory.createMany({
        data: changes.map((c) => ({
          studentId: existing.id,
          field: c.field,
          previousValue: c.previousValue,
          newValue: c.newValue,
          modifiedBy: user.name,
        })),
      });
      return stu;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_SELF_PROFILE',
      module: 'Students',
      entityId: existing.id,
      details: `Updated fields: ${changes.map((c) => c.field).join(', ')}`,
    });

    const { aadhaarEncrypted: _, ...safe } = updated;
    void _;
    return safe;
  }

  @Roles(UserRole.STUDENT)
  @Get('me/timetable')
  async getMyTimetable(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const enrolments = await this.prisma.studentSubjectEnrolment.findMany({
      where: { studentId: user.studentId, active: true },
      include: { subject: true },
    });
    const subjectIds = enrolments.map((e) => e.subjectId);
    const examSlots = await this.prisma.examTimetableSlot.findMany({
      where: { published: true, subjectId: { in: subjectIds } },
      include: {
        subject: true,
        exam: true,
        seatingAllocations: {
          where: { studentId: user.studentId, approved: true },
          include: { room: true },
        },
      },
    });
    return { enrolledSubjects: enrolments.map((e) => e.subject), examSlots };
  }

  @Roles(UserRole.STUDENT)
  @Get('me/electives')
  async getMyElectives(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.studentSubjectEnrolment.findMany({
      where: { studentId: user.studentId },
      include: { subject: true },
      orderBy: { effectiveFrom: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get()
  async list(
    @Query('search') search?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('status') status?: StudentStatus,
    @Query('page') page = '1',
    @Query('size') size = '25'
  ) {
    const take = Math.min(100, Math.max(1, Number(size) || 25));
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const where = {
      ...(branchId ? { branchId } : {}),
      ...(semesterId ? { semesterId } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { rollNumber: { contains: search, mode: 'insensitive' as const } },
              { registrationNumber: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.student.findMany({
        where,
        skip,
        take,
        include: { course: true, branch: true, semester: true, batch: true },
        orderBy: { rollNumber: 'asc' },
      }),
      this.prisma.student.count({ where }),
    ]);
    return {
      data: rows.map(({ aadhaarEncrypted: _, ...safe }) => {
        void _;
        return safe;
      }),
      page: Number(page) || 1,
      size: take,
      total,
    };
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateStudentDto) {
    const count = await this.prisma.student.count();
    const roll = dto.rollNumber?.trim() || `26CSE${String(count + 1).padStart(3, '0')}`;
    const reg = dto.registrationNumber?.trim() || `REG2026${String(1001 + count)}`;
    const aadhaarEnc = dto.aadhaar ? encryptSensitive(dto.aadhaar) : null;
    const aadhaarMasked = dto.aadhaar ? maskAadhaar(dto.aadhaar) : 'XXXX-XXXX-0000';

    const created = await this.prisma.$transaction(async (tx) => {
      const stu = await tx.student.create({
        data: {
          rollNumber: roll,
          registrationNumber: reg,
          name: dto.name.trim(),
          institutionalEmail: dto.institutionalEmail.trim().toLowerCase(),
          mobile: dto.mobile || '+91 98000 00000',
          emergencyContact: dto.emergencyContact || 'Pending Update',
          address: dto.address || 'Campus',
          aadhaarEncrypted: aadhaarEnc,
          aadhaarMasked,
          departmentId: dto.departmentId,
          courseId: dto.courseId,
          branchId: dto.branchId,
          batchId: dto.batchId,
          academicYearId: dto.academicYearId,
          semesterId: dto.semesterId,
        },
      });
      const enrolment = await tx.academicEnrolment.create({
        data: {
          studentId: stu.id,
          academicYearId: dto.academicYearId,
          courseId: dto.courseId,
          branchId: dto.branchId,
          batchId: dto.batchId,
          semesterId: dto.semesterId,
        },
      });
      const subjectIds =
        dto.subjectIds && dto.subjectIds.length > 0
          ? dto.subjectIds
          : (
              await tx.subject.findMany({
                where: { branchId: dto.branchId, semesterId: dto.semesterId, isElective: false },
                select: { id: true },
              })
            ).map((s) => s.id);
      if (subjectIds.length > 0) {
        await tx.studentSubjectEnrolment.createMany({
          data: subjectIds.map((subjectId) => ({
            academicEnrolmentId: enrolment.id,
            studentId: stu.id,
            subjectId,
          })),
        });
      }
      return stu;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_STUDENT',
      module: 'Students',
      entityId: created.id,
      details: `Registered ${created.name} (${created.rollNumber})`,
    });

    const { aadhaarEncrypted: _, ...safe } = created;
    void _;
    return safe;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get(':id')
  async getById(@Param('id') id: string) {
    const stu = await this.prisma.student.findUnique({
      where: { id },
      include: { course: true, branch: true, batch: true, semester: true, enrolments: true },
    });
    if (!stu) throw new NotFoundException('Student not found');
    const { aadhaarEncrypted: _, ...safe } = stu;
    void _;
    return safe;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch(':id')
  async updateByAdmin(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateStudentAdminDto) {
    const existing = await this.prisma.student.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Student not found');
    const updated = await this.prisma.student.update({ where: { id }, data: dto });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_STUDENT',
      module: 'Students',
      entityId: id,
      details: `Updated student ${existing.rollNumber}`,
    });
    const { aadhaarEncrypted: _, ...safe } = updated;
    void _;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.COLLEGE_ADMIN)
  @Permissions('student.sensitive.read')
  @Get(':id/emergency-contacts')
  async getSensitiveContacts(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const stu = await this.prisma.student.findUnique({ where: { id } });
    if (!stu) throw new NotFoundException('Student not found');
    if (user.role !== UserRole.SUPER_ADMIN && !user.permissions.includes('student.sensitive.read')) {
      throw new ForbiddenException('Restricted sensitive field access');
    }
    let aadhaarPlain: string | null = null;
    if (stu.aadhaarEncrypted) {
      try {
        aadhaarPlain = decryptSensitive(stu.aadhaarEncrypted);
      } catch {
        throw new BadRequestException('Failed to decrypt Aadhaar field');
      }
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UNMASK_SENSITIVE_STUDENT_DATA',
      module: 'Students',
      entityId: id,
      details: `Accessed emergency contact / Aadhaar for ${stu.rollNumber}`,
    });
    return {
      studentId: stu.id,
      rollNumber: stu.rollNumber,
      emergencyContact: stu.emergencyContact,
      aadhaarMasked: stu.aadhaarMasked,
      ...(aadhaarPlain ? { aadhaar: aadhaarPlain } : {}),
    };
  }
}

@Module({ controllers: [StudentsController] })
export class StudentsModule {}
