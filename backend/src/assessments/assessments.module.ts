import {
  BadRequestException,
  Body,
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
import { NotificationType, UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AssignmentsModule, InternalAssessmentService } from '../assignments/assignments.module';
import { AuditService } from '../common/audit.module';
import { computeGrade, computeGradePoint, computeWeightedSgpa } from '../common/domain.util';
import { getGradeBands, type GradeBand } from '../common/settings.util';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

function getClientIp(req: Request): string {
  return req.ip || req.headers['x-forwarded-for']?.toString() || '127.0.0.1';
}

function resolveGrade(pct: number, bands: GradeBand[]): { grade: string; passed: boolean } {
  const sorted = [...bands].sort((a, b) => b.minPct - a.minPct);
  const hit = sorted.find((b) => pct >= b.minPct);
  return { grade: hit?.grade ?? 'F', passed: hit?.passed ?? false };
}

class CreateAssessmentDto {
  @IsString() title!: string;
  @IsIn(['INTERNAL_TEST', 'QUIZ', 'PRACTICAL', 'MID_TERM']) type!: string;
  @IsString() subjectId!: string;
  @IsString() batchId!: string;
  @IsInt() @Min(1) @Max(500) maxMarks!: number;
  @IsInt() @Min(0) passMarks!: number;
  @IsNumber() @Min(1) @Max(100) weightagePct!: number;
  @IsString() date!: string;
  @IsInt() @Min(5) @Max(360) durationMinutes!: number;
  @IsOptional() @IsString() syllabusCoverage?: string;
}

class UpdateAssessmentDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsIn(['INTERNAL_TEST', 'QUIZ', 'PRACTICAL', 'MID_TERM']) type?: string;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxMarks?: number;
  @IsOptional() @IsInt() @Min(0) passMarks?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(100) weightagePct?: number;
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsInt() @Min(5) @Max(360) durationMinutes?: number;
  @IsOptional() @IsString() syllabusCoverage?: string;
}

class UpdateAssessmentStatusDto {
  @IsIn(['DRAFT', 'SCHEDULED', 'CONDUCTED', 'MARKS_ENTERED', 'LOCKED'])
  status!: string;
}

class MarkRowInputDto {
  @IsString() studentId!: string;
  @IsOptional() @IsNumber() @Min(0) marksObtained?: number | null;
  @IsOptional() @IsBoolean() isAbsent?: boolean;
  @IsOptional() @IsBoolean() isMalpractice?: boolean;
  @IsOptional() @IsBoolean() isWithheld?: boolean;
  @IsOptional() @IsString() remarks?: string;
}

class SaveAssessmentMarksDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MarkRowInputDto)
  rows!: MarkRowInputDto[];
}

class ImportAssessmentMarkRowDto {
  @IsString() rollNumber!: string;
  @IsOptional() @IsNumber() marksObtained?: number;
  @IsOptional() @IsString() flag?: string;
  @IsOptional() @IsString() remarks?: string;
}

class ImportAssessmentMarksDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportAssessmentMarkRowDto)
  rows!: ImportAssessmentMarkRowDto[];

  @IsOptional() @IsBoolean() commit?: boolean;
}

class CreateCorrectionRequestDto {
  @IsString() studentId!: string;
  @IsNumber() @Min(0) requestedMarks!: number;
  @IsOptional() @IsString() requestedFlag?: string;
  @IsString() reason!: string;
}

class ReviewCorrectionRequestDto {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() reviewRemarks?: string;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SCHEDULED', 'CONDUCTED'],
  SCHEDULED: ['CONDUCTED', 'DRAFT'],
  CONDUCTED: ['MARKS_ENTERED', 'SCHEDULED'],
  MARKS_ENTERED: ['LOCKED', 'CONDUCTED'],
  LOCKED: [],
};

@ApiTags('Assessments & Marks')
@ApiBearerAuth()
@Controller()
export class AssessmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dispatcher: NotificationDispatchService,
    private readonly iaService?: InternalAssessmentService
  ) {}

  private async ensureAllocation(facultyId: string, subjectId: string, batchId: string) {
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId, subjectId, batchId, status: 'Active' },
    });
    if (!alloc) {
      throw new ForbiddenException('You are not allocated to this subject and batch');
    }
    return alloc;
  }

  @Roles(UserRole.FACULTY)
  @Get('assessments')
  async listMyAssessments(
    @CurrentUser() user: AuthUser,
    @Query('subjectId') subjectId?: string,
    @Query('batchId') batchId?: string,
    @Query('type') type?: string,
    @Query('status') status?: string
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.assessment.findMany({
      where: {
        facultyId: user.facultyId,
        ...(subjectId ? { subjectId } : {}),
        ...(batchId ? { batchId } : {}),
        ...(type ? { type } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        batch: { select: { id: true, name: true } },
        _count: { select: { marks: true } },
      },
      orderBy: { date: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY)
  @Post('assessments')
  async createAssessment(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateAssessmentDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    await this.ensureAllocation(user.facultyId, dto.subjectId, dto.batchId);

    if (dto.passMarks > dto.maxMarks) {
      throw new BadRequestException('Pass marks cannot exceed max marks');
    }

    const existing = await this.prisma.assessment.findMany({
      where: { facultyId: user.facultyId, subjectId: dto.subjectId, batchId: dto.batchId },
      select: { weightagePct: true },
    });
    const usedWeight = existing.reduce((sum, a) => sum + a.weightagePct, 0);
    if (usedWeight + dto.weightagePct > 100.0001) {
      throw new BadRequestException(
        `Total weightage per subject cannot exceed 100% (currently ${usedWeight}%, requested +${dto.weightagePct}%)`
      );
    }

    const created = await this.prisma.assessment.create({
      data: {
        title: dto.title.trim(),
        type: dto.type,
        facultyId: user.facultyId,
        subjectId: dto.subjectId,
        batchId: dto.batchId,
        maxMarks: dto.maxMarks,
        passMarks: dto.passMarks,
        weightagePct: dto.weightagePct,
        date: dto.date,
        durationMinutes: dto.durationMinutes,
        syllabusCoverage: dto.syllabusCoverage?.trim() ?? '',
        status: 'DRAFT',
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        batch: { select: { id: true, name: true } },
        _count: { select: { marks: true } },
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_ASSESSMENT',
      module: 'Assessments',
      entityId: created.id,
      details: `Created assessment "${created.title}" (${created.weightagePct}%)`,
      newValue: JSON.stringify({ title: created.title, weightagePct: created.weightagePct, maxMarks: created.maxMarks }),
      ipAddress: getClientIp(req),
    });

    return created;
  }

  @Roles(UserRole.FACULTY)
  @Patch('assessments/:id')
  async updateAssessment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAssessmentDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const existing = await this.prisma.assessment.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Assessment not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');
    if (existing.status === 'LOCKED') {
      throw new BadRequestException('Locked assessments cannot be edited');
    }

    const nextMax = dto.maxMarks ?? existing.maxMarks;
    const nextPass = dto.passMarks ?? existing.passMarks;
    if (nextPass > nextMax) {
      throw new BadRequestException('Pass marks cannot exceed max marks');
    }

    if (dto.weightagePct !== undefined) {
      const others = await this.prisma.assessment.findMany({
        where: {
          facultyId: user.facultyId,
          subjectId: existing.subjectId,
          batchId: existing.batchId,
          id: { not: id },
        },
        select: { weightagePct: true },
      });
      const usedWeight = others.reduce((sum, a) => sum + a.weightagePct, 0);
      if (usedWeight + dto.weightagePct > 100.0001) {
        throw new BadRequestException(
          `Total weightage per subject cannot exceed 100% (other assessments use ${usedWeight}%)`
        );
      }
    }

    const updated = await this.prisma.assessment.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.maxMarks !== undefined ? { maxMarks: dto.maxMarks } : {}),
        ...(dto.passMarks !== undefined ? { passMarks: dto.passMarks } : {}),
        ...(dto.weightagePct !== undefined ? { weightagePct: dto.weightagePct } : {}),
        ...(dto.date !== undefined ? { date: dto.date } : {}),
        ...(dto.durationMinutes !== undefined ? { durationMinutes: dto.durationMinutes } : {}),
        ...(dto.syllabusCoverage !== undefined ? { syllabusCoverage: dto.syllabusCoverage.trim() } : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        batch: { select: { id: true, name: true } },
        _count: { select: { marks: true } },
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ASSESSMENT',
      module: 'Assessments',
      entityId: id,
      details: `Updated assessment "${updated.title}"`,
      oldValue: JSON.stringify({ title: existing.title, maxMarks: existing.maxMarks, weightagePct: existing.weightagePct }),
      newValue: JSON.stringify({ title: updated.title, maxMarks: updated.maxMarks, weightagePct: updated.weightagePct }),
      ipAddress: getClientIp(req),
    });

    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Patch('assessments/:id/status')
  async transitionStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAssessmentStatusDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const existing = await this.prisma.assessment.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Assessment not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');

    const allowed = VALID_TRANSITIONS[existing.status] ?? [];
    if (dto.status !== existing.status && !allowed.includes(dto.status)) {
      throw new BadRequestException(`Cannot move assessment from ${existing.status} to ${dto.status}`);
    }

    const updated = await this.prisma.assessment.update({
      where: { id },
      data: { status: dto.status },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        batch: { select: { id: true, name: true } },
        _count: { select: { marks: true } },
      },
    });

    if (dto.status === 'LOCKED' || dto.status === 'MARKS_ENTERED') {
      await this.iaService?.syncAssessmentToInternalAssessment?.(
        id,
        user.name,
        `Assessment "${existing.title}" transitioned to ${dto.status}`
      );
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ASSESSMENT_STATUS',
      module: 'Assessments',
      entityId: id,
      details: `Assessment "${existing.title}" transitioned ${existing.status} -> ${dto.status}`,
      oldValue: existing.status,
      newValue: dto.status,
      ipAddress: getClientIp(req),
    });

    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Delete('assessments/:id')
  async deleteAssessment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const existing = await this.prisma.assessment.findUnique({
      where: { id },
      include: { _count: { select: { marks: true } } },
    });
    if (!existing) throw new NotFoundException('Assessment not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');
    if (existing._count.marks > 0) {
      throw new BadRequestException('Cannot delete assessment once marks exist');
    }

    await this.prisma.assessment.delete({ where: { id } });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_ASSESSMENT',
      module: 'Assessments',
      entityId: id,
      details: `Deleted assessment "${existing.title}"`,
      oldValue: existing.title,
      ipAddress: getClientIp(req),
    });

    return { ok: true };
  }

  @Roles(UserRole.FACULTY)
  @Get('marks/context')
  async marksContext(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const [allocations, assessments, examAuths, gradeBands] = await Promise.all([
      this.prisma.facultyAllocation.findMany({
        where: { facultyId: user.facultyId, status: 'Active' },
        include: { subject: true, batch: true },
      }),
      this.prisma.assessment.findMany({
        where: { facultyId: user.facultyId },
        include: { subject: true, batch: true },
        orderBy: { date: 'desc' },
      }),
      this.prisma.examFacultyAuthorization.findMany({
        where: { facultyId: user.facultyId },
        include: { exam: true, subject: true, batch: true },
      }),
      getGradeBands(this.prisma),
    ]);

    return { allocations, assessments, examAuthorizations: examAuths, gradeBands };
  }

  @Roles(UserRole.FACULTY)
  @Get('assessments/:id/marks')
  async getAssessmentMarks(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const assessment = await this.prisma.assessment.findUnique({
      where: { id },
      include: { subject: true, batch: true },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (assessment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');

    const [students, marks, corrections, gradeBands] = await Promise.all([
      this.prisma.student.findMany({
        where: {
          batchId: assessment.batchId,
          status: 'ACTIVE',
          subjectEnrolments: { some: { subjectId: assessment.subjectId, active: true } },
        },
        select: { id: true, rollNumber: true, name: true },
        orderBy: { rollNumber: 'asc' },
      }),
      this.prisma.assessmentMark.findMany({ where: { assessmentId: id } }),
      this.prisma.marksCorrectionRequest.findMany({
        where: { assessmentId: id },
        orderBy: { createdAt: 'desc' },
      }),
      getGradeBands(this.prisma),
    ]);

    const markByStu = new Map(marks.map((m) => [m.studentId, m]));
    const rows = students.map((s) => {
      const m = markByStu.get(s.id);
      return {
        studentId: s.id,
        rollNumber: s.rollNumber,
        name: s.name,
        marksObtained: m?.marksObtained ?? null,
        isAbsent: m?.isAbsent ?? false,
        isMalpractice: m?.isMalpractice ?? false,
        isWithheld: m?.isWithheld ?? false,
        remarks: m?.remarks ?? '',
        grade: m?.grade ?? '',
        passed: m?.passed ?? false,
        status: m?.status ?? 'DRAFT',
      };
    });

    return { assessment, rows, corrections, gradeBands };
  }

  @Roles(UserRole.FACULTY)
  @Put('assessments/:id/marks')
  async saveAssessmentMarksDraft(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SaveAssessmentMarksDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const assessment = await this.prisma.assessment.findUnique({ where: { id } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (assessment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');
    if (assessment.status === 'LOCKED') {
      throw new BadRequestException('Assessment is locked; submit a correction request instead');
    }

    const existingMarks = await this.prisma.assessmentMark.findMany({ where: { assessmentId: id } });
    if (existingMarks.some((m) => m.status === 'SUBMITTED' || m.status === 'HOD_VERIFIED' || m.status === 'APPROVED')) {
      throw new BadRequestException('Marks are already submitted/locked; use Correction Request to edit');
    }

    const bands = await getGradeBands(this.prisma);
    const saved = [];
    for (const row of dto.rows) {
      const hasFlag = Boolean(row.isAbsent || row.isMalpractice || row.isWithheld);
      if (!hasFlag && row.marksObtained !== null && row.marksObtained !== undefined) {
        if (row.marksObtained < 0 || row.marksObtained > assessment.maxMarks) {
          throw new BadRequestException(`Marks must be between 0 and ${assessment.maxMarks}`);
        }
      }
      const val = hasFlag ? 0 : (row.marksObtained ?? null);
      const pct = val !== null ? (val / assessment.maxMarks) * 100 : 0;
      const computed = hasFlag
        ? { grade: row.isAbsent ? 'AB' : row.isMalpractice ? 'MP' : 'WH', passed: false }
        : val !== null
        ? {
            grade: resolveGrade(pct, bands).grade,
            passed: val >= assessment.passMarks && resolveGrade(pct, bands).passed,
          }
        : { grade: '', passed: false };

      const upserted = await this.prisma.assessmentMark.upsert({
        where: { assessmentId_studentId: { assessmentId: id, studentId: row.studentId } },
        update: {
          marksObtained: val,
          isAbsent: Boolean(row.isAbsent),
          isMalpractice: Boolean(row.isMalpractice),
          isWithheld: Boolean(row.isWithheld),
          remarks: row.remarks?.trim() || null,
          grade: computed.grade,
          passed: computed.passed,
          status: 'DRAFT',
        },
        create: {
          assessmentId: id,
          studentId: row.studentId,
          marksObtained: val,
          isAbsent: Boolean(row.isAbsent),
          isMalpractice: Boolean(row.isMalpractice),
          isWithheld: Boolean(row.isWithheld),
          remarks: row.remarks?.trim() || null,
          grade: computed.grade,
          passed: computed.passed,
          status: 'DRAFT',
        },
      });
      saved.push(upserted);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SAVE_ASSESSMENT_MARKS_DRAFT',
      module: 'MarksEntry',
      entityId: id,
      details: `Saved draft marks for ${saved.length} students on "${assessment.title}"`,
      ipAddress: getClientIp(req),
    });

    return { ok: true, count: saved.length };
  }

  @Roles(UserRole.FACULTY)
  @Post('assessments/:id/marks/import')
  async importAssessmentMarks(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ImportAssessmentMarksDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const assessment = await this.prisma.assessment.findUnique({ where: { id } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (assessment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');

    const students = await this.prisma.student.findMany({
      where: {
        batchId: assessment.batchId,
        status: 'ACTIVE',
        subjectEnrolments: { some: { subjectId: assessment.subjectId, active: true } },
      },
      select: { id: true, rollNumber: true, name: true },
    });
    const byRoll = new Map(students.map((s) => [s.rollNumber.toUpperCase(), s]));
    const bands = await getGradeBands(this.prisma);

    const preview = dto.rows.map((r, idx) => {
      const stu = byRoll.get(r.rollNumber.trim().toUpperCase());
      if (!stu) {
        return { row: idx + 1, rollNumber: r.rollNumber, valid: false, reason: 'Student not enrolled in this batch/subject' };
      }
      const flag = (r.flag ?? '').trim().toUpperCase();
      const isAbsent = flag === 'AB' || flag === 'ABSENT';
      const isMalpractice = flag === 'MP' || flag === 'MALPRACTICE';
      const isWithheld = flag === 'WH' || flag === 'WITHHELD';
      if (!isAbsent && !isMalpractice && !isWithheld) {
        if (r.marksObtained === undefined || Number.isNaN(r.marksObtained)) {
          return { row: idx + 1, rollNumber: r.rollNumber, valid: false, reason: 'Missing marks or valid flag (AB/MP/WH)' };
        }
        if (r.marksObtained < 0 || r.marksObtained > assessment.maxMarks) {
          return { row: idx + 1, rollNumber: r.rollNumber, valid: false, reason: `Marks out of range (0-${assessment.maxMarks})` };
        }
      }
      return {
        row: idx + 1,
        rollNumber: stu.rollNumber,
        studentId: stu.id,
        studentName: stu.name,
        marksObtained: isAbsent || isMalpractice || isWithheld ? 0 : r.marksObtained!,
        isAbsent,
        isMalpractice,
        isWithheld,
        remarks: r.remarks ?? '',
        valid: true,
        reason: 'Valid',
      };
    });

    if (dto.commit) {
      const validRows = preview.filter((p) => p.valid && p.studentId);
      for (const vr of validRows) {
        const hasFlag = vr.isAbsent || vr.isMalpractice || vr.isWithheld;
        const val = vr.marksObtained ?? 0;
        const pct = (val / assessment.maxMarks) * 100;
        const computed = hasFlag
          ? { grade: vr.isAbsent ? 'AB' : vr.isMalpractice ? 'MP' : 'WH', passed: false }
          : { grade: resolveGrade(pct, bands).grade, passed: val >= assessment.passMarks && resolveGrade(pct, bands).passed };

        await this.prisma.assessmentMark.upsert({
          where: { assessmentId_studentId: { assessmentId: id, studentId: vr.studentId! } },
          update: {
            marksObtained: val,
            isAbsent: Boolean(vr.isAbsent),
            isMalpractice: Boolean(vr.isMalpractice),
            isWithheld: Boolean(vr.isWithheld),
            remarks: vr.remarks || null,
            grade: computed.grade,
            passed: computed.passed,
            status: 'DRAFT',
          },
          create: {
            assessmentId: id,
            studentId: vr.studentId!,
            marksObtained: val,
            isAbsent: Boolean(vr.isAbsent),
            isMalpractice: Boolean(vr.isMalpractice),
            isWithheld: Boolean(vr.isWithheld),
            remarks: vr.remarks || null,
            grade: computed.grade,
            passed: computed.passed,
            status: 'DRAFT',
          },
        });
      }
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'IMPORT_ASSESSMENT_MARKS',
        module: 'MarksEntry',
        entityId: id,
        details: `Bulk imported ${validRows.length} marks into "${assessment.title}"`,
        ipAddress: getClientIp(req),
      });
    }

    return { preview, validCount: preview.filter((p) => p.valid).length, errorCount: preview.filter((p) => !p.valid).length };
  }

  @Roles(UserRole.FACULTY)
  @Post('assessments/:id/marks/submit')
  async submitAssessmentMarks(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const assessment = await this.prisma.assessment.findUnique({
      where: { id },
      include: { subject: true, batch: true },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (assessment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');

    const students = await this.prisma.student.findMany({
      where: {
        batchId: assessment.batchId,
        status: 'ACTIVE',
        subjectEnrolments: { some: { subjectId: assessment.subjectId, active: true } },
      },
      select: { id: true, rollNumber: true },
    });
    const marks = await this.prisma.assessmentMark.findMany({ where: { assessmentId: id } });
    const byStu = new Map(marks.map((m) => [m.studentId, m]));

    const missing = students.filter((s) => {
      const m = byStu.get(s.id);
      if (!m) return true;
      return m.marksObtained === null && !m.isAbsent && !m.isMalpractice && !m.isWithheld;
    });
    if (missing.length > 0) {
      throw new BadRequestException(
        `All students must have marks or an Absent/Malpractice/Withheld flag before submission (missing: ${missing.map((m) => m.rollNumber).join(', ')})`
      );
    }

    await this.prisma.$transaction([
      this.prisma.assessmentMark.updateMany({
        where: { assessmentId: id },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      }),
      this.prisma.assessment.update({
        where: { id },
        data: { status: 'MARKS_ENTERED' },
      }),
    ]);

    await this.iaService?.syncAssessmentToInternalAssessment?.(
      id,
      user.name,
      `Submitted assessment "${assessment.title}" marks`
    );

    await this.prisma.notification.create({
      data: {
        title: `Marks Submitted: ${assessment.subject.code} — ${assessment.title}`,
        message: `${user.name} submitted marks for ${students.length} students (${assessment.batch.name}). Ready for Admin & Examination verification and approval.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        createdBy: user.name,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_ASSESSMENT_MARKS',
      module: 'MarksEntry',
      entityId: id,
      details: `Submitted ${students.length} marks for "${assessment.title}"`,
      oldValue: 'DRAFT',
      newValue: 'SUBMITTED',
      ipAddress: getClientIp(req),
    });

    return { ok: true, count: students.length };
  }

  @Roles(UserRole.FACULTY)
  @Post('assessments/:id/marks/correction-request')
  async requestAssessmentMarkCorrection(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateCorrectionRequestDto,
    @Req() req: Request
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const assessment = await this.prisma.assessment.findUnique({ where: { id } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (assessment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assessment');
    if (dto.requestedMarks > assessment.maxMarks) {
      throw new BadRequestException(`Requested marks cannot exceed ${assessment.maxMarks}`);
    }

    const existingMark = await this.prisma.assessmentMark.findUnique({
      where: { assessmentId_studentId: { assessmentId: id, studentId: dto.studentId } },
    });

    const created = await this.prisma.marksCorrectionRequest.create({
      data: {
        targetType: 'ASSESSMENT',
        assessmentId: id,
        subjectId: assessment.subjectId,
        studentId: dto.studentId,
        facultyId: user.facultyId,
        oldMarks: existingMark?.marksObtained ?? null,
        requestedMarks: dto.requestedMarks,
        oldFlag: existingMark?.isAbsent ? 'ABSENT' : existingMark?.isMalpractice ? 'MALPRACTICE' : 'PRESENT',
        requestedFlag: dto.requestedFlag ?? 'PRESENT',
        reason: dto.reason.trim(),
        status: 'PENDING',
      },
    });

    await this.prisma.notification.create({
      data: {
        title: 'Marks Correction Request Pending Approval',
        message: `${user.name} requested marks correction on "${assessment.title}" (${existingMark?.marksObtained ?? 0} -> ${dto.requestedMarks}). Reason: ${dto.reason}`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
        createdBy: user.name,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REQUEST_MARKS_CORRECTION',
      module: 'MarksEntry',
      entityId: created.id,
      details: `Correction requested for student ${dto.studentId} on "${assessment.title}": ${dto.reason}`,
      oldValue: String(existingMark?.marksObtained ?? 'N/A'),
      newValue: String(dto.requestedMarks),
      ipAddress: getClientIp(req),
    });

    return created;
  }

  @Roles(UserRole.FACULTY)
  @Get('assessments/gradebook')
  async gradebook(
    @CurrentUser() user: AuthUser,
    @Query('subjectId') subjectId: string,
    @Query('batchId') batchId: string
  ) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    if (!subjectId || !batchId) {
      throw new BadRequestException('subjectId and batchId are required');
    }
    await this.ensureAllocation(user.facultyId, subjectId, batchId);

    const [assessments, students, bands] = await Promise.all([
      this.prisma.assessment.findMany({
        where: { facultyId: user.facultyId, subjectId, batchId },
        include: { marks: true },
        orderBy: { date: 'asc' },
      }),
      this.prisma.student.findMany({
        where: {
          batchId,
          status: 'ACTIVE',
          subjectEnrolments: { some: { subjectId, active: true } },
        },
        select: { id: true, rollNumber: true, name: true },
        orderBy: { rollNumber: 'asc' },
      }),
      getGradeBands(this.prisma),
    ]);

    const totalWeight = assessments.reduce((s, a) => s + a.weightagePct, 0);
    const rows = students.map((stu) => {
      let weightedSum = 0;
      const breakdown = assessments.map((a) => {
        const m = a.marks.find((x) => x.studentId === stu.id);
        const pct = m && m.marksObtained !== null && !m.isAbsent ? (m.marksObtained / a.maxMarks) * 100 : 0;
        const contrib = (pct * a.weightagePct) / 100;
        weightedSum += contrib;
        return {
          assessmentId: a.id,
          title: a.title,
          maxMarks: a.maxMarks,
          weightagePct: a.weightagePct,
          marksObtained: m?.marksObtained ?? null,
          flag: m?.isAbsent ? 'AB' : m?.isMalpractice ? 'MP' : m?.isWithheld ? 'WH' : null,
          weightedContribution: Math.round(contrib * 10) / 10,
        };
      });
      const normalizedPct = totalWeight > 0 ? Math.round(((weightedSum / totalWeight) * 100) * 10) / 10 : 0;
      const { grade, passed } = resolveGrade(normalizedPct, bands);
      return {
        studentId: stu.id,
        rollNumber: stu.rollNumber,
        name: stu.name,
        breakdown,
        weightedTotal: Math.round(weightedSum * 10) / 10,
        totalWeight,
        percentage: normalizedPct,
        grade,
        passed,
      };
    });

    const pcts = rows.map((r) => r.percentage);
    const stats = {
      studentCount: rows.length,
      averagePct: pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : 0,
      highestPct: pcts.length ? Math.max(...pcts) : 0,
      lowestPct: pcts.length ? Math.min(...pcts) : 0,
      passRatePct: rows.length ? Math.round((rows.filter((r) => r.passed).length / rows.length) * 1000) / 10 : 0,
    };

    return { assessments: assessments.map(({ marks: _m, ...rest }) => rest), rows, stats };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('marks/correction-requests')
  async listCorrectionRequests(@CurrentUser() user: AuthUser) {
    return this.prisma.marksCorrectionRequest.findMany({
      where: user.role === UserRole.FACULTY && user.facultyId ? { facultyId: user.facultyId } : {},
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        subject: { select: { id: true, code: true, name: true } },
        faculty: { select: { id: true, name: true, facultyCode: true } },
        assessment: { select: { id: true, title: true, maxMarks: true, passMarks: true } },
        exam: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('marks/correction-requests/:id/review')
  async reviewCorrectionRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ReviewCorrectionRequestDto,
    @Req() req: Request
  ) {
    const corr = await this.prisma.marksCorrectionRequest.findUnique({
      where: { id },
      include: { faculty: { select: { id: true, userId: true } }, assessment: true },
    });
    if (!corr) throw new NotFoundException('Correction request not found');
    if (corr.status !== 'PENDING') throw new BadRequestException('Already reviewed');
    if (corr.targetType === 'EXAM' && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only Super Admin can approve published/final examination marks corrections');
    }

    const bands = await getGradeBands(this.prisma);

    if (dto.decision === 'APPROVED') {
      if (corr.targetType === 'ASSESSMENT' && corr.assessmentId && corr.assessment) {
        const pct = (corr.requestedMarks / corr.assessment.maxMarks) * 100;
        const g = resolveGrade(pct, bands);
        await this.prisma.assessmentMark.upsert({
          where: { assessmentId_studentId: { assessmentId: corr.assessmentId, studentId: corr.studentId } },
          update: {
            marksObtained: corr.requestedMarks,
            isAbsent: corr.requestedFlag === 'ABSENT',
            isMalpractice: corr.requestedFlag === 'MALPRACTICE',
            isWithheld: corr.requestedFlag === 'WITHHELD',
            grade: g.grade,
            passed: corr.requestedMarks >= corr.assessment.passMarks && g.passed,
            remarks: `Corrected: ${corr.reason}`,
          },
          create: {
            assessmentId: corr.assessmentId,
            studentId: corr.studentId,
            marksObtained: corr.requestedMarks,
            grade: g.grade,
            passed: corr.requestedMarks >= corr.assessment.passMarks && g.passed,
            status: 'SUBMITTED',
          },
        });
        if (corr.assessment.status === 'MARKS_ENTERED' || corr.assessment.status === 'LOCKED') {
          await this.iaService?.syncAssessmentToInternalAssessment?.(
            corr.assessmentId,
            user.name,
            `Correction approved on "${corr.assessment.title}"`
          );
        }
      } else if (corr.targetType === 'EXAM' && corr.examId) {
        const existingMark = await this.prisma.marksRecord.findFirst({
          where: { examId: corr.examId, studentId: corr.studentId, subjectId: corr.subjectId },
          include: { subject: true },
        });
        const maxMarks = existingMark?.maxMarks || 100;
        const revised = Math.round(corr.requestedMarks);
        const g = computeGrade(revised, maxMarks, bands);
        const gp = computeGradePoint(g.grade);
        await this.prisma.marksRecord.updateMany({
          where: { examId: corr.examId, studentId: corr.studentId, subjectId: corr.subjectId },
          data: {
            originalMarks: corr.oldMarks !== null ? Math.round(corr.oldMarks) : undefined,
            marksObtained: revised,
            grade: g.grade,
            gradePoints: gp,
            passed: g.passed,
            correctionReason: corr.reason,
            correctionStatus: 'APPROVED',
          },
        });
        const allStudentMarks = await this.prisma.marksRecord.findMany({
          where: { examId: corr.examId, studentId: corr.studentId },
          include: { subject: true },
        });
        if (allStudentMarks.length > 0) {
          const totalMarks = allStudentMarks.reduce((a, b) => a + b.marksObtained, 0);
          const memoMax = allStudentMarks.reduce((a, b) => a + b.maxMarks, 0);
          const sgpaSummary = computeWeightedSgpa(
            allStudentMarks.map((m) => ({
              credits: m.credits ?? m.subject?.credits ?? 3,
              grade: m.grade,
              gradePoints: m.gradePoints ?? computeGradePoint(m.grade),
              passed: m.passed ?? (m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH' && m.grade !== 'MP'),
            }))
          );
          await this.prisma.marksMemo.updateMany({
            where: { examId: corr.examId, studentId: corr.studentId },
            data: {
              totalMarks,
              maxMarks: memoMax,
              sgpa: sgpaSummary.sgpa,
              totalCredits: sgpaSummary.totalCredits,
              earnedCredits: sgpaSummary.earnedCredits,
              backlogCount: sgpaSummary.backlogCount,
              overallPass: sgpaSummary.overallPass,
              version: { increment: 1 },
            },
          });
        }
      }
    }

    const updated = await this.prisma.marksCorrectionRequest.update({
      where: { id },
      data: {
        status: dto.decision,
        reviewedBy: user.name,
        reviewRemarks: dto.reviewRemarks?.trim() || null,
        reviewedAt: new Date(),
      },
    });

    const corrNotif = await this.prisma.notification.create({
      data: {
        title: `Marks Correction ${dto.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
        message: `Your marks correction request (${corr.oldMarks ?? 0} -> ${corr.requestedMarks}) was ${dto.decision.toLowerCase()} by ${user.name}.`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [corr.facultyId],
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(corrNotif.id);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: `CORRECTION_${dto.decision}`,
      module: 'MarksEntry',
      entityId: id,
      details: `${dto.decision} marks correction (${corr.oldMarks ?? 0} -> ${corr.requestedMarks}): ${dto.reviewRemarks ?? corr.reason}`,
      oldValue: String(corr.oldMarks ?? 'N/A'),
      newValue: String(corr.requestedMarks),
      ipAddress: getClientIp(req),
    });

    return updated;
  }
}

@Module({
  imports: [NotificationsModule, AssignmentsModule],
  controllers: [AssessmentsController],
})
export class AssessmentsModule {}
