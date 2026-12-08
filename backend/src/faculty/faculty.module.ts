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
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { DEFAULT_INITIAL_PASSWORD } from '../common/domain.util';
import { getGradeBands, getMinAttendancePct } from '../common/settings.util';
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

class CreateFacultyDto {
  @IsOptional() @IsString() facultyCode?: string;
  @IsString() name!: string;
  @IsEmail() institutionalEmail!: string;
  @IsOptional() @IsString() mobile?: string;
  @IsString() departmentId!: string;
  @IsString() designation!: string;
  @IsOptional() @IsString() @MinLength(6) password?: string;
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
    },
  });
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

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('faculty')
  listFaculty() {
    return this.prisma.faculty.findMany({ include: { department: true, allocations: true } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('faculty')
  async createFaculty(@CurrentUser() user: AuthUser, @Body() dto: CreateFacultyDto) {
    const created = await this.prisma.$transaction((tx) => provisionFacultyInTx(tx, dto));
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_FACULTY',
      module: 'Faculty',
      entityId: created.id,
      details: `${created.facultyCode} (${created.name}) with provisioned faculty credentials`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('faculty-allocations')
  listAllocations() {
    return this.prisma.facultyAllocation.findMany({
      include: { faculty: true, subject: true, batch: true, semester: true },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('faculty-allocations/:id')
  deactivateAllocation(@Param('id') id: string) {
    return this.prisma.facultyAllocation.update({ where: { id }, data: { status: 'Inactive' } });
  }

  // Overview Summary & Live Badges
  @Roles(UserRole.FACULTY)
  @Get('faculty/overview-summary')
  async overviewSummary(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const fid = user.facultyId;
    const fac = await this.prisma.faculty.findUnique({ where: { id: fid } });
    const today = new Date().toISOString().slice(0, 10);

    const [
      evalBatches,
      duties,
      assessments,
      revals,
      queries,
      notifications,
    ] = await Promise.all([
      this.prisma.evaluationBatch.findMany({
        where: { facultyId: fid, status: { not: 'COMPLETED' } },
        include: { scripts: { select: { status: true, totalMarks: true } } },
      }),
      this.prisma.invigilationDuty.findMany({
        where: { facultyId: fid },
        include: { exam: { select: { name: true } }, room: { select: { roomNumber: true, building: true } }, subject: { select: { code: true, name: true } } },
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

@Module({ controllers: [FacultyController] })
export class FacultyModule {}
