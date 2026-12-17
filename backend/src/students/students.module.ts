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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, StudentStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsInt, IsOptional, IsString, Max, Min, MinLength, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, Permissions, Roles } from '../auth/decorators';
import { invalidateJwtUserCache } from '../auth/jwt.strategy';
import { AuditService } from '../common/audit.module';
import { decryptSensitive, encryptSensitive, maskAadhaar } from '../common/crypto.util';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import {
  DEFAULT_INITIAL_PASSWORD,
  formatRollNumber,
  validateStrictEmail,
  validateStrictMobile,
  validateStrictPersonName,
  validateStudentRowInput,
} from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

class UpdateSelfProfileDto {
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsEmail() personalEmail?: string;
  @IsOptional() @IsString() emergencyContactName?: string;
  @IsOptional() @IsString() emergencyContactRelation?: string;
  @IsOptional() @IsString() emergencyContactNumber?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() aadhaar?: string;
}

class CreateStudentDto {
  @IsString() rollNumber!: string;
  @IsOptional() @IsString() registrationNumber?: string;
  @IsOptional() @IsString() admissionNumber?: string;
  @IsOptional() @IsString() admissionDate?: string;
  @IsOptional() @IsString() admissionCategory?: string;
  @IsString() name!: string;
  @IsOptional() @IsString() dateOfBirth?: string;
  @IsOptional() @IsString() gender?: string;
  @IsOptional() @IsString() nationality?: string;
  @IsEmail() institutionalEmail!: string;
  @IsOptional() @IsString() personalEmail?: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsString() emergencyContactName?: string;
  @IsOptional() @IsString() emergencyContactRelation?: string;
  @IsOptional() @IsString() emergencyContactNumber?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() guardianName?: string;
  @IsOptional() @IsString() guardianRelation?: string;
  @IsOptional() @IsString() guardianMobile?: string;
  @IsOptional() @IsString() guardianEmail?: string;
  @IsOptional() @IsString() previousQualification?: string;
  @IsOptional() @IsString() previousInstitution?: string;
  @IsOptional() @IsString() passingYear?: string;
  @IsOptional() @IsString() aadhaar?: string;
  @IsString() departmentId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() batchId!: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsArray() subjectIds?: string[];
  @IsOptional() @IsBoolean() provisionAccount?: boolean;
  @IsOptional() @IsString() @MinLength(6) password?: string;
}

class RollConfigDto {
  @IsString() academicYearId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() prefix!: string;
  @IsString() yearCode!: string;
  @IsString() branchCode!: string;
  @IsInt() @Min(1) @Max(6) sequenceLength!: number;
  @IsInt() @Min(1) nextSequence!: number;
  @IsOptional() @IsString() suffix?: string;
}

class BulkImportRowDto {
  @IsOptional() @IsString() rollNumber?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() institutionalEmail?: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsString() gender?: string;
  @IsOptional() @IsString() admissionNumber?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() academicYearId?: string;
  @IsOptional() @IsString() semesterId?: string;
}

class BulkValidateDto {
  @IsString() fileName!: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BulkImportRowDto)
  rows!: BulkImportRowDto[];
}

class BulkConfirmDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateStudentDto)
  rows!: CreateStudentDto[];
}

class BulkEnrolDto {
  @IsArray() @IsString({ each: true }) studentIds!: string[];
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsString() batchId!: string;
}

class EnrolAcademicDto {
  @IsString() academicYearId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() batchId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsArray() subjectIds?: string[];
}

class UpdateLifecycleStatusDto {
  @IsEnum(StudentStatus) status!: StudentStatus;
  @IsString() reason!: string;
  @IsOptional() @IsString() effectiveDate?: string;
}

class UpdateStudentAdminDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() mobile?: string;
  @IsOptional() @IsEmail() institutionalEmail?: string;
  @IsOptional() @IsEmail() personalEmail?: string;
  @IsOptional() @IsString() emergencyContactName?: string;
  @IsOptional() @IsString() guardianName?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsEnum(StudentStatus) status?: StudentStatus;
}

export async function registerStudentInTx(
  tx: Prisma.TransactionClient,
  dto: CreateStudentDto,
  actorName: string
) {
  const email = dto.institutionalEmail.trim().toLowerCase();
  const fieldCheck = validateStudentRowInput({
    name: dto.name,
    email,
    mobile: dto.mobile ?? '',
  });
  if (!fieldCheck.valid) {
    throw new BadRequestException(`${fieldCheck.field}: ${fieldCheck.message}`);
  }

  const roll = (dto.rollNumber ?? '').trim().toUpperCase();
  if (!roll) {
    throw new BadRequestException('Roll number is required.');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,28}[A-Za-z0-9]$/.test(roll)) {
    throw new BadRequestException(
      'Roll number must be 3–30 characters using only letters, numbers, hyphens (-), or underscores (_), with no spaces.'
    );
  }

  const adm = dto.admissionNumber?.trim();
  if (adm && !/^[A-Za-z0-9][A-Za-z0-9_/-]{1,30}[A-Za-z0-9]$/.test(adm)) {
    throw new BadRequestException(
      'Admission number must be 3–32 characters using only letters, numbers, "/", "-", or "_".'
    );
  }

  if (dto.guardianName?.trim()) {
    const gNameErr = validateStrictPersonName(dto.guardianName, 'Guardian name');
    if (gNameErr) throw new BadRequestException(gNameErr);
  }

  if (dto.guardianMobile?.trim()) {
    const gMobileErr = validateStrictMobile(dto.guardianMobile, 'Guardian mobile');
    if (gMobileErr) throw new BadRequestException(gMobileErr);
  }

  if (dto.dateOfBirth?.trim()) {
    const dobStr = dto.dateOfBirth.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) {
      throw new BadRequestException('Date of birth must be in YYYY-MM-DD format.');
    }
    const dob = new Date(`${dobStr}T00:00:00Z`);
    const now = new Date();
    const minAgeCutoff = new Date(Date.UTC(now.getUTCFullYear() - 14, now.getUTCMonth(), now.getUTCDate()));
    if (Number.isNaN(dob.getTime()) || dob.getUTCFullYear() < 1950 || dob >= now) {
      throw new BadRequestException('Date of birth must be a valid date in the past (1950 or later).');
    }
    if (dob > minAgeCutoff) {
      throw new BadRequestException('Student must be at least 14 years old.');
    }
  }

  let normalizedGender = dto.gender?.trim();
  if (normalizedGender) {
    const gMap: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other' };
    const mapped = gMap[normalizedGender.toLowerCase()];
    if (!mapped) {
      throw new BadRequestException('Gender must be Male, Female, or Other.');
    }
    normalizedGender = mapped;
  }

  const customPassword = dto.password?.trim();
  if (customPassword && (customPassword.length < 6 || customPassword.length > 72)) {
    throw new BadRequestException('Initial password must be between 6 and 72 characters.');
  }

  const [ay, course, branch, semester, batch, existingEmail, existingAdm] = await Promise.all([
    tx.academicYear.findUnique({ where: { id: dto.academicYearId } }),
    tx.course.findUnique({ where: { id: dto.courseId } }),
    tx.branch.findUnique({ where: { id: dto.branchId } }),
    tx.semester.findUnique({ where: { id: dto.semesterId } }),
    tx.batch.findUnique({ where: { id: dto.batchId } }),
    tx.student.findUnique({ where: { institutionalEmail: email } }),
    adm ? tx.student.findUnique({ where: { admissionNumber: adm } }) : Promise.resolve(null),
  ]);
  if (!ay || !course || !branch || !semester || !batch) {
    throw new BadRequestException('Invalid or missing Academic Year, Course, Branch, Semester, or Batch');
  }
  if (branch.courseId !== course.id) {
    throw new BadRequestException(`Branch "${branch.code}" does not belong to course "${course.name}".`);
  }
  if (branch.departmentId !== dto.departmentId) {
    throw new BadRequestException(`Branch "${branch.code}" does not belong to the selected department.`);
  }
  if (batch.branchId !== branch.id || batch.semesterId !== semester.id) {
    throw new BadRequestException(
      `Batch "${batch.name}" does not belong to branch "${branch.code}" and semester "${semester.label}".`
    );
  }
  if (existingEmail) {
    throw new ConflictException(`An account with institutional email "${email}" already exists.`);
  }
  if (existingAdm) {
    throw new ConflictException(`Admission number "${adm}" is already assigned to another student.`);
  }

  const dupRoll = await tx.student.findUnique({ where: { rollNumber: roll } });
  if (dupRoll) throw new ConflictException(`Roll number "${roll}" is already assigned.`);

  const reg =
    dto.registrationNumber?.trim() ||
    `REG2026${String(Math.floor(1000 + Math.random() * 8999))}${Date.now().toString().slice(-3)}`;

  const rawPassword = customPassword || DEFAULT_INITIAL_PASSWORD;
  let userId: string | undefined;
  if (dto.provisionAccount !== false) {
    const existingUser = await tx.user.findUnique({ where: { email } });
    if (!existingUser) {
      const passwordHash = await bcrypt.hash(rawPassword, 10);
      const createdUser = await tx.user.create({
        data: {
          email,
          passwordHash,
          mustResetPassword: !customPassword,
          active: true,
          name: dto.name.trim(),
          role: UserRole.STUDENT,
          permissions: ['student.self.view', 'student.self.edit_contact', 'exam.register', 'fee.pay'],
        },
      });
      userId = createdUser.id;
    } else if (existingUser.role !== UserRole.STUDENT) {
      throw new ConflictException(`Account with email ${email} already exists with role ${existingUser.role}`);
    } else {
      const linkedStu = await tx.student.findUnique({ where: { userId: existingUser.id } });
      if (linkedStu) {
        throw new ConflictException(`Student account already exists for ${email}`);
      }
      userId = existingUser.id;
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
  }

  const stu = await tx.student.create({
    data: {
      userId,
      rollNumber: roll,
      registrationNumber: reg,
      admissionNumber: dto.admissionNumber?.trim() || undefined,
      admissionDate: dto.admissionDate,
      admissionCategory: dto.admissionCategory,
      name: dto.name.trim(),
      dateOfBirth: dto.dateOfBirth?.trim() || undefined,
      gender: normalizedGender || undefined,
      nationality: dto.nationality ?? 'Indian',
      institutionalEmail: email,
      personalEmail: dto.personalEmail,
      mobile: dto.mobile || '+91 98000 00000',
      emergencyContactName: dto.emergencyContactName || 'Pending Update',
      emergencyContactRelation: dto.emergencyContactRelation || 'Guardian',
      emergencyContactNumber: dto.emergencyContactNumber || '+91 98000 00001',
      address: dto.address || 'Campus',
      guardianName: dto.guardianName?.trim() || undefined,
      guardianRelation: dto.guardianRelation,
      guardianMobile: dto.guardianMobile?.trim() || undefined,
      guardianEmail: dto.guardianEmail,
      previousQualification: dto.previousQualification,
      previousInstitution: dto.previousInstitution,
      passingYear: dto.passingYear,
      aadhaarEncrypted: dto.aadhaar ? encryptSensitive(dto.aadhaar) : null,
      aadhaarMasked: dto.aadhaar ? maskAadhaar(dto.aadhaar) : 'XXXX-XXXX-0000',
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

  await tx.studentSemesterEnrolment.create({
    data: {
      academicEnrolmentId: enrolment.id,
      studentId: stu.id,
      semesterId: dto.semesterId,
      batchId: dto.batchId,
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

  await tx.studentProfileHistory.create({
    data: {
      studentId: stu.id,
      field: 'REGISTRATION',
      previousValue: 'NONE',
      newValue: `${roll} (${ay.label} / ${branch.code})`,
      modifiedBy: actorName,
    },
  });

  const rollCfg = await tx.rollNumberConfig.findUnique({
    where: {
      academicYearId_courseId_branchId: {
        academicYearId: dto.academicYearId,
        courseId: dto.courseId,
        branchId: dto.branchId,
      },
    },
  });
  if (rollCfg) {
    try {
      const expectedNextRoll = formatRollNumber(rollCfg, rollCfg.nextSequence).toUpperCase();
      if (roll === expectedNextRoll) {
        const maxSeq = Math.pow(10, rollCfg.sequenceLength) - 1;
        if (rollCfg.nextSequence < maxSeq) {
          await tx.rollNumberConfig.update({
            where: { id: rollCfg.id },
            data: { nextSequence: { increment: 1 } },
          });
        }
      }
    } catch {
      // Do not block registration if config sequence is already exhausted
    }
  }

  return stu;
}

@ApiTags('Students')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier?: NotificationDispatchService
  ) {}

  private async notifyNewStudent(student: { id: string; name: string }) {
    if (!this.notifier) return;
    try {
      await this.notifier.notifyNewUserAboutPublishedCalendar({
        role: UserRole.STUDENT,
        studentId: student.id,
        displayName: student.name,
      });
    } catch {
      // Calendar notification must not block student registration.
    }
  }

  @Roles(UserRole.STUDENT)
  @Get('me')
  async getMe(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      relationLoadStrategy: 'join',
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

    const fields: Array<Exclude<keyof UpdateSelfProfileDto, 'aadhaar'>> = [
      'mobile',
      'personalEmail',
      'emergencyContactName',
      'emergencyContactRelation',
      'emergencyContactNumber',
      'address',
    ];
    const changes: { field: string; previousValue: string; newValue: string }[] = [];
    for (const f of fields) {
      const next = dto[f];
      if (next !== undefined && next !== (existing[f] ?? '')) {
        changes.push({ field: f, previousValue: existing[f] ?? '', newValue: next });
      }
    }
    const aadhaarDigits = dto.aadhaar !== undefined && dto.aadhaar.trim() ? dto.aadhaar.replace(/\D/g, '') : '';
    if (dto.aadhaar !== undefined && dto.aadhaar.trim() && aadhaarDigits.length !== 12) {
      throw new BadRequestException('Aadhaar number must contain exactly 12 digits');
    }
    const nextAadhaarMasked = aadhaarDigits ? maskAadhaar(aadhaarDigits) : null;
    if (nextAadhaarMasked && nextAadhaarMasked !== existing.aadhaarMasked) {
      changes.push({ field: 'aadhaarMasked', previousValue: existing.aadhaarMasked ?? '', newValue: nextAadhaarMasked });
    } else if (aadhaarDigits) {
      changes.push({ field: 'aadhaarMasked', previousValue: existing.aadhaarMasked ?? '', newValue: nextAadhaarMasked! });
    }
    if (changes.length === 0) return { updated: false, message: 'No changes detected' };

    const updated = await this.prisma.$transaction(async (tx) => {
      const stu = await tx.student.update({
        where: { id: existing.id },
        data: {
          ...(dto.mobile !== undefined ? { mobile: dto.mobile } : {}),
          ...(dto.personalEmail !== undefined ? { personalEmail: dto.personalEmail } : {}),
          ...(dto.emergencyContactName !== undefined ? { emergencyContactName: dto.emergencyContactName } : {}),
          ...(dto.emergencyContactRelation !== undefined ? { emergencyContactRelation: dto.emergencyContactRelation } : {}),
          ...(dto.emergencyContactNumber !== undefined ? { emergencyContactNumber: dto.emergencyContactNumber } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(aadhaarDigits
            ? {
                aadhaarEncrypted: encryptSensitive(aadhaarDigits),
                aadhaarMasked: nextAadhaarMasked!,
              }
            : {}),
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

  @Roles(UserRole.STUDENT)
  @Get('me/syllabus')
  async getMySyllabus(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      select: { batchId: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    const enrolments = await this.prisma.studentSubjectEnrolment.findMany({
      where: { studentId: user.studentId, active: true },
      include: { subject: true },
    });
    const subjectIds = enrolments.map((e) => e.subjectId);
    const [units, allocations] = await Promise.all([
      this.prisma.syllabusUnit.findMany({
        where: { subjectId: { in: subjectIds } },
        include: { topics: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { unitNumber: 'asc' },
      }),
      this.prisma.facultyAllocation.findMany({
        where: { subjectId: { in: subjectIds }, batchId: student.batchId, status: 'Active' },
        include: { faculty: { select: { id: true, name: true, facultyCode: true } } },
      }),
    ]);
    return enrolments.map((e) => {
      const subjectUnits = units.filter((u) => u.subjectId === e.subjectId);
      const allocation = allocations.find((a) => a.subjectId === e.subjectId);
      const totalTopics = subjectUnits.reduce((n, u) => n + u.topics.length, 0);
      const completedTopics = subjectUnits.reduce((n, u) => n + u.topics.filter((t) => t.completed).length, 0);
      return {
        subjectId: e.subjectId,
        code: e.subject.code,
        name: e.subject.name,
        faculty: allocation?.faculty ?? null,
        units: subjectUnits,
        totalTopics,
        completedTopics,
        progressPct: totalTopics ? Math.round((completedTopics / totalTopics) * 100) : 0,
      };
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
  @Get()
  async list(
    @Query('search') search?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('status') status?: StudentStatus,
    @Query('page') page = '1',
    @Query('size') size = '25'
  ) {
    if (status !== undefined && !Object.values(StudentStatus).includes(status)) {
      throw new BadRequestException(`Invalid student status filter: ${status}`);
    }
    const take = Math.min(500, Math.max(1, Number(size) || 25));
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
        relationLoadStrategy: 'join',
        include: {
          course: true,
          branch: true,
          semester: true,
          batch: true,
          subjectEnrolments: { where: { active: true }, select: { subjectId: true, active: true } },
          profileHistory: { orderBy: { modifiedAt: 'desc' }, take: 20 },
        },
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

  private registerStudentTx(
    tx: Prisma.TransactionClient,
    dto: CreateStudentDto,
    actorName: string
  ) {
    return registerStudentInTx(tx, dto, actorName);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('roll-config')
  listRollConfigs() {
    return this.prisma.rollNumberConfig.findMany({
      include: { academicYear: true, course: true, branch: true },
      orderBy: { updatedAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('roll-config')
  async upsertRollConfig(@CurrentUser() user: AuthUser, @Body() dto: RollConfigDto) {
    const prefix = dto.prefix.trim().toUpperCase();
    const yearCode = dto.yearCode.trim().toUpperCase();
    const branchCode = dto.branchCode.trim().toUpperCase();
    const suffix = dto.suffix?.trim().toUpperCase() || undefined;
    if (!prefix || !yearCode || !branchCode) {
      throw new BadRequestException('Prefix, year code, and branch code are required.');
    }
    if (!/^[A-Z0-9-]+$/.test(prefix) || !/^[A-Z0-9-]+$/.test(yearCode) || !/^[A-Z0-9-]+$/.test(branchCode)) {
      throw new BadRequestException('Prefix, year code, and branch code may only contain letters, digits, and hyphens.');
    }
    if (suffix && !/^[A-Z0-9-]+$/.test(suffix)) {
      throw new BadRequestException('Suffix may only contain letters, digits, and hyphens.');
    }
    const [ay, crs, br] = await Promise.all([
      this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId } }),
      this.prisma.course.findUnique({ where: { id: dto.courseId } }),
      this.prisma.branch.findUnique({ where: { id: dto.branchId } }),
    ]);
    if (!ay || !crs || !br) {
      throw new NotFoundException('Academic year, course, or branch not found.');
    }
    if (br.courseId !== crs.id) {
      throw new BadRequestException('Selected branch does not belong to the selected course.');
    }
    const saved = await this.prisma.rollNumberConfig.upsert({
      where: {
        academicYearId_courseId_branchId: {
          academicYearId: dto.academicYearId,
          courseId: dto.courseId,
          branchId: dto.branchId,
        },
      },
      update: {
        prefix,
        yearCode,
        branchCode,
        sequenceLength: dto.sequenceLength,
        nextSequence: dto.nextSequence,
        suffix: suffix || null,
      },
      create: {
        academicYearId: dto.academicYearId,
        courseId: dto.courseId,
        branchId: dto.branchId,
        prefix,
        yearCode,
        branchCode,
        sequenceLength: dto.sequenceLength,
        nextSequence: dto.nextSequence,
        suffix: suffix || null,
      },
      include: { academicYear: true, course: true, branch: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPSERT_ROLL_CONFIG',
      module: 'Students',
      entityId: saved.id,
      details: `Saved roll rule ${prefix}-${yearCode}-${branchCode} (next #${dto.nextSequence})`,
    });
    return saved;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('roll-config/:id')
  async deleteRollConfig(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.rollNumberConfig.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Roll number config not found');
    await this.prisma.rollNumberConfig.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_ROLL_CONFIG',
      module: 'Students',
      entityId: id,
      details: `Deleted roll rule ${existing.prefix}-${existing.yearCode}-${existing.branchCode}`,
    });
    return { deleted: true };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('roll-config/preview')
  previewRollConfig(@Body() dto: RollConfigDto) {
    return {
      sampleRollNumber: formatRollNumber(dto, dto.nextSequence),
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('import/batches')
  listImportBatches() {
    return this.prisma.studentImportBatch.findMany({
      include: { errors: true },
      orderBy: { uploadedAt: 'desc' },
      take: 25,
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('import/validate')
  async validateImportBatch(@CurrentUser() user: AuthUser, @Body() dto: BulkValidateDto) {
    if (!dto.rows || dto.rows.length === 0) {
      throw new BadRequestException('Import file contains zero rows');
    }
    if (dto.rows.length > 500) {
      throw new BadRequestException('Bulk student import is limited to 500 rows per batch.');
    }
    const [existingStudents, existingUsers, validBatches] = await Promise.all([
      this.prisma.student.findMany({
        select: { institutionalEmail: true, rollNumber: true, admissionNumber: true },
      }),
      this.prisma.user.findMany({
        select: { email: true, role: true },
      }),
      this.prisma.batch.findMany({
        select: { id: true, branchId: true, semesterId: true },
      }),
    ]);
    const existingEmails = new Set(existingStudents.map((s) => s.institutionalEmail.toLowerCase()));
    const nonStudentEmails = new Set(
      existingUsers.filter((u) => u.role !== UserRole.STUDENT).map((u) => u.email.toLowerCase())
    );
    const existingRolls = new Set(existingStudents.map((s) => s.rollNumber.trim().toUpperCase()));
    const existingAdmissions = new Set(
      existingStudents.map((s) => s.admissionNumber?.trim().toUpperCase()).filter((v): v is string => Boolean(v))
    );
    const batchMap = new Map(validBatches.map((b) => [b.id, b]));
    const seenEmails = new Set<string>();
    const seenRolls = new Set<string>();
    const seenAdmissions = new Set<string>();
    const errors: Array<{ rowNumber: number; field: string; message: string; rawRow: Prisma.InputJsonValue }> = [];
    const validRows: BulkImportRowDto[] = [];

    for (let i = 0; i < dto.rows.length; i++) {
      const row = dto.rows[i];
      const rowNum = i + 1;
      const roll = (row.rollNumber ?? '').trim().toUpperCase();
      if (!roll) {
        errors.push({ rowNumber: rowNum, field: 'rollNumber', message: 'Roll number is required for bulk import', rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,28}[A-Za-z0-9]$/.test(roll)) {
        errors.push({ rowNumber: rowNum, field: 'rollNumber', message: `Invalid roll number format: ${roll}`, rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      if (seenRolls.has(roll) || existingRolls.has(roll)) {
        errors.push({ rowNumber: rowNum, field: 'rollNumber', message: `Duplicate roll number: ${roll}`, rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      const email = (row.institutionalEmail ?? '').trim().toLowerCase();
      const check = validateStudentRowInput({ name: row.name, email, mobile: row.mobile });
      if (!check.valid) {
        errors.push({ rowNumber: rowNum, field: check.field!, message: check.message!, rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      if (seenEmails.has(email) || existingEmails.has(email) || nonStudentEmails.has(email)) {
        errors.push({ rowNumber: rowNum, field: 'institutionalEmail', message: `Duplicate or already registered email: ${email}`, rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      const adm = (row.admissionNumber ?? '').trim();
      if (adm) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_/-]{1,30}[A-Za-z0-9]$/.test(adm)) {
          errors.push({ rowNumber: rowNum, field: 'admissionNumber', message: `Invalid admission number format: ${adm}`, rawRow: row as unknown as Prisma.InputJsonValue });
          continue;
        }
        const admKey = adm.toUpperCase();
        if (seenAdmissions.has(admKey) || existingAdmissions.has(admKey)) {
          errors.push({ rowNumber: rowNum, field: 'admissionNumber', message: `Duplicate admission number: ${adm}`, rawRow: row as unknown as Prisma.InputJsonValue });
          continue;
        }
      }
      const rawGender = (row.gender ?? '').trim();
      let canonicalGender: string | undefined;
      if (rawGender) {
        const gMap: Record<string, string> = { male: 'Male', m: 'Male', female: 'Female', f: 'Female', other: 'Other', o: 'Other' };
        canonicalGender = gMap[rawGender.toLowerCase()];
        if (!canonicalGender) {
          errors.push({ rowNumber: rowNum, field: 'gender', message: 'Gender must be Male, Female, or Other.', rawRow: row as unknown as Prisma.InputJsonValue });
          continue;
        }
      }
      if (!row.academicYearId || !row.courseId || !row.branchId || !row.semesterId || !row.batchId || !row.departmentId) {
        errors.push({ rowNumber: rowNum, field: 'academic', message: 'Missing academic master references', rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      const batch = batchMap.get(row.batchId);
      if (!batch || batch.branchId !== row.branchId || batch.semesterId !== row.semesterId) {
        errors.push({ rowNumber: rowNum, field: 'batchId', message: 'Batch does not match selected branch and semester', rawRow: row as unknown as Prisma.InputJsonValue });
        continue;
      }
      seenRolls.add(roll);
      seenEmails.add(email);
      if (adm) seenAdmissions.add(adm.toUpperCase());
      const cleanValidRow: BulkImportRowDto = {
        rollNumber: roll,
        name: row.name,
        institutionalEmail: row.institutionalEmail,
        mobile: row.mobile,
        ...(canonicalGender ? { gender: canonicalGender } : {}),
        ...(adm ? { admissionNumber: adm } : {}),
        departmentId: row.departmentId,
        courseId: row.courseId,
        branchId: row.branchId,
        batchId: row.batchId,
        academicYearId: row.academicYearId,
        semesterId: row.semesterId,
      };
      validRows.push(cleanValidRow);
    }

    const batch = await this.prisma.studentImportBatch.create({
      data: {
        fileName: dto.fileName,
        uploadedBy: user.name,
        totalRows: dto.rows.length,
        validCount: validRows.length,
        failedCount: errors.length,
        status: 'VALIDATED',
        errors: { create: errors },
      },
      include: { errors: true },
    });

    return { batch, validRows };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('import/:batchId/confirm')
  async confirmImportBatch(
    @CurrentUser() user: AuthUser,
    @Param('batchId') batchId: string,
    @Body() dto: BulkConfirmDto
  ) {
    const batch = await this.prisma.studentImportBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException('Import batch not found');
    if (batch.status === 'CONFIRMED') {
      throw new ConflictException('This import batch was already confirmed');
    }

    let importedCount = 0;
    const runtimeErrors: Array<{ rowNumber: number; field: string; message: string }> = [];
    const createdStudents: Array<{ id: string; name: string }> = [];

    for (let i = 0; i < dto.rows.length; i++) {
      try {
        const created = await this.prisma.$transaction((tx) => this.registerStudentTx(tx, dto.rows[i], user.name), {
          maxWait: 10000,
          timeout: 30000,
        });
        createdStudents.push({ id: created.id, name: created.name });
        importedCount++;
      } catch (err) {
        runtimeErrors.push({
          rowNumber: i + 1,
          field: 'row',
          message: err instanceof Error ? err.message : 'Registration failed',
        });
      }
    }
    for (const student of createdStudents) {
      await this.notifyNewStudent(student);
    }

    const updated = await this.prisma.studentImportBatch.update({
      where: { id: batchId },
      data: {
        importedCount,
        failedCount: batch.failedCount + runtimeErrors.length,
        status: 'CONFIRMED',
      },
      include: { errors: true },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_IMPORT_STUDENTS',
      module: 'Students',
      entityId: batchId,
      details: `Imported ${importedCount}/${batch.totalRows} students from ${batch.fileName}`,
    });

    return { batch: updated, runtimeErrors };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateStudentDto) {
    const created = await this.prisma.$transaction((tx) => this.registerStudentTx(tx, dto, user.name), {
      maxWait: 10000,
      timeout: 30000,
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

    await this.notifyNewStudent({ id: created.id, name: created.name });

    const { aadhaarEncrypted: _, ...safe } = created;
    void _;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get(':id')
  async getById(@Param('id') id: string) {
    const stu = await this.prisma.student.findUnique({
      where: { id },
      include: {
        course: true,
        branch: true,
        batch: true,
        semester: true,
        academicYear: true,
        enrolments: { include: { semesterEnrolments: true, subjectEnrolments: { include: { subject: true } } } },
        profileHistory: { orderBy: { modifiedAt: 'desc' } },
        statusHistory: { orderBy: { changedAt: 'desc' } },
        archiveRecord: true,
        certificates: true,
        documentSubmissions: { include: { request: true } },
      },
    });
    if (!stu) throw new NotFoundException('Student not found');
    const { aadhaarEncrypted: _, ...safe } = stu;
    void _;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.STUDENT)
  @Get(':id/archive')
  async getHistoricalArchive(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (user.role === UserRole.STUDENT && user.studentId !== id) {
      throw new ForbiddenException('Students may only access their own historical records');
    }
    const stu = await this.prisma.student.findUnique({
      where: { id },
      include: {
        course: true,
        branch: true,
        semester: true,
        academicYear: true,
        archiveRecord: true,
        statusHistory: { orderBy: { changedAt: 'desc' } },
        enrolments: { include: { semesterEnrolments: true, subjectEnrolments: { include: { subject: true } } } },
        examRegistrations: { include: { exam: true }, orderBy: { registeredAt: 'desc' } },
        marksRecords: { where: { status: 'PUBLISHED' }, include: { subject: true, exam: true } },
        marksMemos: { include: { exam: true }, orderBy: { publishedAt: 'desc' } },
        certificates: true,
        documentSubmissions: { include: { request: true } },
        receipts: true,
      },
    });
    if (!stu) throw new NotFoundException('Student archive not found');
    const { aadhaarEncrypted: _, ...safe } = stu;
    void _;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/enrolments')
  async createAcademicEnrolment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: EnrolAcademicDto
  ) {
    const stu = await this.prisma.student.findUnique({ where: { id } });
    if (!stu) throw new NotFoundException('Student not found');
    if (stu.status !== StudentStatus.ACTIVE) {
      throw new ConflictException(
        `Only Active students can be enrolled or progressed (current status: ${stu.status}). Reactivate the student first.`
      );
    }
    const [ay, crs, br, sem, batch] = await Promise.all([
      this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId } }),
      this.prisma.course.findUnique({ where: { id: dto.courseId } }),
      this.prisma.branch.findUnique({ where: { id: dto.branchId } }),
      this.prisma.semester.findUnique({ where: { id: dto.semesterId } }),
      this.prisma.batch.findUnique({ where: { id: dto.batchId } }),
    ]);
    if (!ay || !crs || !br || !sem || !batch) {
      throw new NotFoundException('Academic year, course, branch, semester, or batch not found');
    }
    if (br.courseId !== crs.id) {
      throw new BadRequestException('Branch does not belong to the selected course');
    }
    if (batch.branchId !== br.id || batch.semesterId !== sem.id) {
      throw new BadRequestException('Selected batch does not match the student branch and target semester');
    }

    const enrolment = await this.prisma.$transaction(async (tx) => {
      const existingAnnual = await tx.academicEnrolment.findUnique({
        where: { studentId_academicYearId: { studentId: id, academicYearId: dto.academicYearId } },
      });
      const annual =
        existingAnnual ??
        (await tx.academicEnrolment.create({
          data: {
            studentId: id,
            academicYearId: dto.academicYearId,
            courseId: dto.courseId,
            branchId: dto.branchId,
            batchId: dto.batchId,
            semesterId: dto.semesterId,
          },
        }));

      await tx.studentSemesterEnrolment.upsert({
        where: { academicEnrolmentId_semesterId: { academicEnrolmentId: annual.id, semesterId: dto.semesterId } },
        update: { batchId: dto.batchId, status: 'Active' },
        create: { academicEnrolmentId: annual.id, studentId: id, semesterId: dto.semesterId, batchId: dto.batchId },
      });

      await tx.student.update({
        where: { id },
        data: {
          academicYearId: dto.academicYearId,
          courseId: dto.courseId,
          branchId: dto.branchId,
          batchId: dto.batchId,
          semesterId: dto.semesterId,
        },
      });

      if (dto.subjectIds && dto.subjectIds.length > 0) {
        for (const subjectId of dto.subjectIds) {
          const already = await tx.studentSubjectEnrolment.findFirst({
            where: { academicEnrolmentId: annual.id, subjectId, active: true },
          });
          if (!already) {
            await tx.studentSubjectEnrolment.create({
              data: { academicEnrolmentId: annual.id, studentId: id, subjectId },
            });
          }
        }
      }
      return annual;
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ACADEMIC_ENROLMENT',
      module: 'Students',
      entityId: id,
      details: `Updated enrolment/semester progression for ${stu.rollNumber}`,
    });
    return enrolment;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('bulk-enrol')
  async bulkAcademicEnrolment(
    @CurrentUser() user: AuthUser,
    @Body() dto: BulkEnrolDto,
  ) {
    const uniqueStudentIds = Array.from(new Set(dto.studentIds.map((s) => s.trim()).filter(Boolean)));
    if (uniqueStudentIds.length === 0) {
      throw new BadRequestException('Select at least one active student to promote.');
    }
    const [ay, sem, batch] = await Promise.all([
      this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId } }),
      this.prisma.semester.findUnique({ where: { id: dto.semesterId } }),
      this.prisma.batch.findUnique({ where: { id: dto.batchId }, include: { branch: true } }),
    ]);
    if (!ay || !sem || !batch) {
      throw new NotFoundException('Academic year, semester, or target batch not found.');
    }
    if (batch.semesterId !== sem.id) {
      throw new BadRequestException('Selected batch does not belong to target semester.');
    }
    const students = await this.prisma.student.findMany({
      where: { id: { in: uniqueStudentIds } },
    });
    if (students.length !== uniqueStudentIds.length) {
      throw new NotFoundException('One or more selected student records were not found.');
    }
    const inactive = students.filter((s) => s.status !== StudentStatus.ACTIVE);
    if (inactive.length > 0) {
      throw new ConflictException(`Only Active students can be promoted (${inactive[0].rollNumber} is ${inactive[0].status}).`);
    }
    const mismatched = students.filter((s) => s.branchId !== batch.branchId);
    if (mismatched.length > 0) {
      throw new BadRequestException(`Student ${mismatched[0].rollNumber} belongs to a different branch than batch ${batch.name}.`);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const stu of students) {
        const existingAnnual = await tx.academicEnrolment.findUnique({
          where: { studentId_academicYearId: { studentId: stu.id, academicYearId: dto.academicYearId } },
        });
        const annual =
          existingAnnual ??
          (await tx.academicEnrolment.create({
            data: {
              studentId: stu.id,
              academicYearId: dto.academicYearId,
              courseId: stu.courseId,
              branchId: stu.branchId,
              batchId: dto.batchId,
              semesterId: dto.semesterId,
            },
          }));
        await tx.studentSemesterEnrolment.upsert({
          where: { academicEnrolmentId_semesterId: { academicEnrolmentId: annual.id, semesterId: dto.semesterId } },
          update: { batchId: dto.batchId, status: 'Active' },
          create: { academicEnrolmentId: annual.id, studentId: stu.id, semesterId: dto.semesterId, batchId: dto.batchId },
        });
        await tx.student.update({
          where: { id: stu.id },
          data: {
            academicYearId: dto.academicYearId,
            batchId: dto.batchId,
            semesterId: dto.semesterId,
          },
        });
      }
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'BULK_ENROL_STUDENTS',
      module: 'Students',
      entityId: batch.id,
      details: `Promoted ${students.length} student(s) to ${sem.label} · ${batch.name}`,
    });
    return { promotedCount: students.length };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch(':id/status')
  async updateLifecycleStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateLifecycleStatusDto
  ) {
    const stu = await this.prisma.student.findUnique({ where: { id } });
    if (!stu) throw new NotFoundException('Student not found');
    if (!dto.reason.trim()) throw new BadRequestException('Mandatory reason is required for lifecycle transition');

    const effectiveDate = dto.effectiveDate || new Date().toISOString().slice(0, 10);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.studentStatusHistory.create({
        data: {
          studentId: id,
          previousStatus: stu.status,
          newStatus: dto.status,
          effectiveDate,
          reason: dto.reason.trim(),
          changedBy: user.name,
        },
      });
      const savedStu = await tx.student.update({
        where: { id },
        data: {
          status: dto.status,
          statusReason: dto.reason.trim(),
          statusEffectiveDate: effectiveDate,
        },
      });
      if (stu.userId) {
        const allowLogin = dto.status === StudentStatus.ACTIVE || dto.status === StudentStatus.PASSED_OUT;
        await tx.user.update({
          where: { id: stu.userId },
          data: { active: allowLogin },
        });
        if (!allowLogin) {
          await tx.refreshToken.updateMany({
            where: { userId: stu.userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      }
      if (dto.status === StudentStatus.PASSED_OUT) {
        const memos = await tx.marksMemo.findMany({ where: { studentId: id } });
        const totalCreditsEarned = memos.reduce((s, m) => s + m.earnedCredits, 0);
        const backlogsPending = memos.reduce((s, m) => s + m.backlogCount, 0);
        const sgpas = memos.map((m) => m.sgpa).filter((x): x is number => typeof x === 'number');
        const finalCgpa = sgpas.length ? Math.round((sgpas.reduce((a, b) => a + b, 0) / sgpas.length) * 100) / 100 : null;
        await tx.studentArchiveRecord.upsert({
          where: { studentId: id },
          update: {
            graduationAcademicYearId: stu.academicYearId,
            graduatedAt: effectiveDate,
            finalCgpa,
            totalCreditsEarned,
            backlogsPending,
            archivedBy: user.name,
            readOnlyVerified: true,
          },
          create: {
            studentId: id,
            graduationAcademicYearId: stu.academicYearId,
            graduatedAt: effectiveDate,
            finalCgpa,
            totalCreditsEarned,
            backlogsPending,
            archivedBy: user.name,
            readOnlyVerified: true,
          },
        });
      }
      return savedStu;
    });

    if (stu.userId) {
      invalidateJwtUserCache(stu.userId);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'LIFECYCLE_STATUS_CHANGE',
      module: 'Students',
      entityId: id,
      details: `${stu.rollNumber}: ${stu.status} -> ${dto.status} (${dto.reason.trim()})`,
    });
    const { aadhaarEncrypted: _, ...safe } = updated;
    void _;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch(':id')
  async updateByAdmin(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateStudentAdminDto) {
    const existing = await this.prisma.student.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Student not found');

    if (dto.name !== undefined) {
      const nameErr = validateStrictPersonName(dto.name, 'Student name');
      if (nameErr) throw new BadRequestException(nameErr);
    }

    if (dto.mobile !== undefined) {
      const mobileErr = validateStrictMobile(dto.mobile, 'Mobile number');
      if (mobileErr) throw new BadRequestException(mobileErr);
    }

    const nextEmail = dto.institutionalEmail?.trim().toLowerCase();
    if (nextEmail !== undefined) {
      const emailErr = validateStrictEmail(nextEmail, 'Institutional email');
      if (emailErr) throw new BadRequestException(emailErr);
      if (nextEmail !== existing.institutionalEmail.toLowerCase()) {
        const [dupUser, dupStu] = await Promise.all([
          this.prisma.user.findUnique({ where: { email: nextEmail } }),
          this.prisma.student.findUnique({ where: { institutionalEmail: nextEmail } }),
        ]);
        if ((dupUser && dupUser.id !== existing.userId) || (dupStu && dupStu.id !== existing.id)) {
          throw new ConflictException(`An account with institutional email "${nextEmail}" already exists.`);
        }
      }
    }

    const data: Prisma.StudentUncheckedUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.mobile !== undefined ? { mobile: dto.mobile.trim() } : {}),
      ...(nextEmail !== undefined ? { institutionalEmail: nextEmail } : {}),
      ...(dto.personalEmail !== undefined ? { personalEmail: dto.personalEmail.trim().toLowerCase() } : {}),
      ...(dto.emergencyContactName !== undefined ? { emergencyContactName: dto.emergencyContactName.trim() } : {}),
      ...(dto.guardianName !== undefined ? { guardianName: dto.guardianName.trim() } : {}),
      ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
      ...(dto.courseId !== undefined ? { courseId: dto.courseId } : {}),
      ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
      ...(dto.semesterId !== undefined ? { semesterId: dto.semesterId } : {}),
      ...(dto.batchId !== undefined ? { batchId: dto.batchId } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
    };
    const trackedFields: Array<keyof UpdateStudentAdminDto> = [
      'name',
      'mobile',
      'institutionalEmail',
      'guardianName',
      'branchId',
      'semesterId',
      'batchId',
    ];
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.student.update({ where: { id }, data });
      for (const field of trackedFields) {
        if (dto[field] !== undefined && String(dto[field]) !== String(existing[field] ?? '')) {
          await tx.studentProfileHistory.create({
            data: {
              studentId: id,
              field,
              previousValue: String(existing[field] ?? ''),
              newValue: String(dto[field]),
              modifiedBy: user.name,
            },
          });
        }
      }
      if (nextEmail && existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            email: nextEmail,
            ...(dto.name ? { name: dto.name.trim() } : {}),
            ...(dto.status !== undefined
              ? { active: dto.status === StudentStatus.ACTIVE || dto.status === StudentStatus.PASSED_OUT }
              : {}),
          },
        });
      } else if ((dto.name || dto.status !== undefined) && existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(dto.name ? { name: dto.name.trim() } : {}),
            ...(dto.status !== undefined
              ? { active: dto.status === StudentStatus.ACTIVE || dto.status === StudentStatus.PASSED_OUT }
              : {}),
          },
        });
      }
      if (
        existing.userId &&
        dto.status !== undefined &&
        dto.status !== StudentStatus.ACTIVE &&
        dto.status !== StudentStatus.PASSED_OUT
      ) {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return saved;
    });
    if (existing.userId && (nextEmail || dto.name || dto.status !== undefined)) {
      invalidateJwtUserCache(existing.userId);
    }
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

  @Roles(UserRole.SUPER_ADMIN)
  @Post(':id/reset-password')
  async resetStudentPassword(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.student.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Student not found');
    if (!existing.userId) {
      throw new NotFoundException('No login account is linked to this student profile.');
    }

    const passwordHash = await bcrypt.hash(DEFAULT_INITIAL_PASSWORD, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId! },
        data: { passwordHash, mustResetPassword: true },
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
      action: 'RESET_STUDENT_PASSWORD',
      module: 'Students',
      entityId: existing.id,
      details: `Reset password to default initial credentials for ${existing.rollNumber} (${existing.institutionalEmail})`,
    });

    return {
      id: existing.id,
      rollNumber: existing.rollNumber,
      email: existing.institutionalEmail,
      mustResetPassword: true,
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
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
      emergencyContactName: stu.emergencyContactName,
      emergencyContactRelation: stu.emergencyContactRelation,
      emergencyContactNumber: stu.emergencyContactNumber,
      aadhaarMasked: stu.aadhaarMasked,
      ...(aadhaarPlain ? { aadhaar: aadhaarPlain } : {}),
    };
  }
}

@Module({ imports: [NotificationsModule], controllers: [StudentsController] })
export class StudentsModule {}
