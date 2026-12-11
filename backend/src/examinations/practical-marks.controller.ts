import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, UserRole } from '@prisma/client';
import { IsIn, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * Practical & Viva evaluation records (Examiner Workflow Enhancement P5).
 *
 * Scheduling/batches/lab records remain the existing P5-02 workflow; this
 * controller adds the missing marks layer: per-student practical and viva
 * component marks captured by the session examiner against staff-entered
 * maxima. No institutional weightage, pass minimum or result-combination
 * rule is assumed — maxima are explicit inputs validated per record, and
 * records do NOT alter MarksRecord or result publication (that combination
 * rule is a documented pending institutional decision). Flow:
 * DRAFT (examiner entry) -> SUBMITTED (locked) -> VERIFIED by Examination
 * Cell staff, or RETURNED to DRAFT with mandatory remarks.
 */

class UpsertPracticalMarkDto {
  @IsOptional() @IsIn(['PRESENT', 'ABSENT']) attendanceStatus?: string;
  @IsOptional() @IsNumber() @Min(0) practicalMaxMarks?: number;
  @IsOptional() @IsNumber() @Min(0) practicalMarks?: number;
  @IsOptional() @IsNumber() @Min(0) vivaMaxMarks?: number;
  @IsOptional() @IsNumber() @Min(0) vivaMarks?: number;
  @IsOptional() @IsString() remarks?: string;
}

class VerifyPracticalMarkDto {
  @IsIn(['VERIFIED', 'RETURNED']) toStatus!: string;
  @IsOptional() @IsString() remarks?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
function uuidOrNil(value: string): string {
  return UUID_RE.test(value) ? value : NIL_UUID;
}

const RECORD_INCLUDE = {
  student: { select: { id: true, rollNumber: true, name: true } },
  examinerFaculty: { select: { id: true, name: true, facultyCode: true, isExternalExaminer: true } },
  subject: { select: { id: true, code: true, name: true } },
} satisfies Prisma.PracticalEvaluationRecordInclude;

@Injectable()
@Controller()
@ApiTags('Practical Marks')
@ApiBearerAuth()
export class PracticalMarksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private async loadSession(examId: string, sessionId: string) {
    const session = await this.prisma.practicalSession.findUnique({
      where: { id: uuidOrNil(sessionId) },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        room: { select: { id: true, roomNumber: true } },
        exam: { select: { id: true, name: true } },
      },
    });
    if (!session || session.examId !== uuidOrNil(examId)) {
      throw new NotFoundException('Practical session not found in this examination');
    }
    return session;
  }

  private assertExaminerAccess(user: AuthUser, session: { examinerFacultyId: string | null; externalExaminerFacultyId: string | null }) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.FACULTY && user.facultyId) {
      if (session.examinerFacultyId === user.facultyId || session.externalExaminerFacultyId === user.facultyId) return;
    }
    throw new ForbiddenException('Only the assigned practical/viva examiner or Examination Cell staff may access these marks');
  }

  private validateMarks(dto: UpsertPracticalMarkDto, attendanceStatus: string) {
    const check = (marks: number | undefined | null, max: number | undefined | null, label: string) => {
      if (marks !== undefined && marks !== null) {
        if (max === undefined || max === null) throw new BadRequestException(`${label} maximum marks are required when ${label} marks are entered`);
        if (!Number.isFinite(marks) || !Number.isFinite(max)) throw new BadRequestException(`${label} marks must be finite numbers`);
        if (max <= 0) throw new BadRequestException(`${label} maximum marks must be greater than zero`);
        if (marks < 0 || marks > max) throw new BadRequestException(`${label} marks must be between 0 and the maximum (${max})`);
      }
    };
    if (attendanceStatus === 'ABSENT' && ((dto.practicalMarks ?? null) !== null || (dto.vivaMarks ?? null) !== null)) {
      throw new BadRequestException('Absent students cannot be awarded practical or viva marks');
    }
    check(dto.practicalMarks, dto.practicalMaxMarks, 'Practical');
    check(dto.vivaMarks, dto.vivaMaxMarks, 'Viva');
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/practical-sessions/:sessionId/evaluations')
  async listEvaluations(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('sessionId') sessionId: string) {
    const session = await this.loadSession(examId, sessionId);
    this.assertExaminerAccess(user, session);
    const [records, roster] = await Promise.all([
      this.prisma.practicalEvaluationRecord.findMany({
        where: { examId: session.examId, practicalSessionId: session.id },
        include: RECORD_INCLUDE,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.practicalBatchStudent.findMany({
        where: { batchId: session.batchId, active: true },
        include: { student: { select: { id: true, rollNumber: true, name: true } } },
        orderBy: { allocatedAt: 'asc' },
      }),
    ]);
    return {
      session: {
        id: session.id, examId: session.examId, subject: session.subject, room: session.room,
        date: session.date, shift: session.shift, status: session.status,
        examinerFacultyId: session.examinerFacultyId, externalExaminerFacultyId: session.externalExaminerFacultyId,
        submissionDeadline: session.submissionDeadline,
      },
      roster: roster.map((r) => r.student),
      records,
      summaryByStatus: records.reduce<Record<string, number>>((acc, r) => {
        acc[r.status] = (acc[r.status] ?? 0) + 1;
        return acc;
      }, {}),
    };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Put('examinations/:examId/practical-sessions/:sessionId/evaluations/:studentId')
  async upsertEvaluation(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('sessionId') sessionId: string,
    @Param('studentId') studentIdParam: string,
    @Body() dto: UpsertPracticalMarkDto,
  ) {
    const session = await this.loadSession(examId, sessionId);
    this.assertExaminerAccess(user, session);
    if ((session.status as string) === 'CANCELLED') {
      throw new ConflictException('Marks cannot be entered for a cancelled practical session');
    }
    const studentId = uuidOrNil(studentIdParam);
    const membership = await this.prisma.practicalBatchStudent.findFirst({
      where: { batchId: session.batchId, studentId, active: true },
      select: { id: true },
    });
    if (!membership) throw new BadRequestException('Student is not an active member of this practical batch');

    const attendanceStatus = dto.attendanceStatus ?? 'PRESENT';
    this.validateMarks(dto, attendanceStatus);
    const examinerFacultyId = user.role === UserRole.FACULTY
      ? (user.facultyId ?? null)
      : (session.examinerFacultyId ?? session.externalExaminerFacultyId ?? null);

    const existing = await this.prisma.practicalEvaluationRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: session.examId, studentId, subjectId: session.subjectId } },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== 'DRAFT') {
      throw new ConflictException(`Evaluation record is ${existing.status}; only DRAFT records can be edited`);
    }

    const data = {
      practicalSessionId: session.id,
      examinerFacultyId,
      attendanceStatus,
      practicalMaxMarks: dto.practicalMaxMarks ?? null,
      practicalMarks: attendanceStatus === 'ABSENT' ? null : (dto.practicalMarks ?? null),
      vivaMaxMarks: dto.vivaMaxMarks ?? null,
      vivaMarks: attendanceStatus === 'ABSENT' ? null : (dto.vivaMarks ?? null),
      remarks: dto.remarks ?? null,
    };
    const metadata = {
      practicalMarks: data.practicalMarks, vivaMarks: data.vivaMarks, attendanceStatus,
    } as Prisma.InputJsonValue;

    const record = await this.prisma.$transaction(async (tx) => {
      const row = existing
        ? await tx.practicalEvaluationRecord.update({ where: { id: existing.id }, data })
        : await tx.practicalEvaluationRecord.create({
            data: {
              examId: session.examId, subjectId: session.subjectId, studentId,
              status: 'DRAFT', createdById: user.id, createdByName: user.name, ...data,
            },
          });
      await tx.practicalEvaluationRecordHistory.create({
        data: {
          recordId: row.id, action: existing ? 'UPDATED' : 'CREATED',
          fromStatus: existing?.status ?? null, toStatus: 'DRAFT',
          actorId: user.id, actorName: user.name, actorRole: user.role, metadata,
        },
      });
      return tx.practicalEvaluationRecord.findUniqueOrThrow({ where: { id: row.id }, include: RECORD_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: existing ? 'UPDATE_PRACTICAL_EVALUATION' : 'CREATE_PRACTICAL_EVALUATION',
      module: 'Examinations', entityId: record.id,
      details: `Practical/viva record ${existing ? 'updated' : 'created'} for a student in session ${session.id} (attendance ${attendanceStatus})`,
    });
    return record;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-sessions/:sessionId/evaluations/:studentId/submit')
  async submitEvaluation(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('sessionId') sessionId: string,
    @Param('studentId') studentIdParam: string,
  ) {
    const session = await this.loadSession(examId, sessionId);
    this.assertExaminerAccess(user, session);
    const studentId = uuidOrNil(studentIdParam);
    const record = await this.prisma.practicalEvaluationRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: session.examId, studentId, subjectId: session.subjectId } },
    });
    if (!record) throw new NotFoundException('Practical evaluation record not found for this student');
    if (record.practicalSessionId && record.practicalSessionId !== session.id) {
      throw new NotFoundException('Practical evaluation record not found for this student in this session');
    }
    if (record.status !== 'DRAFT') throw new ConflictException(`Only DRAFT records can be submitted (current: ${record.status})`);
    if (record.attendanceStatus === 'PRESENT' && record.practicalMarks === null && record.vivaMarks === null) {
      throw new BadRequestException('Enter practical and/or viva marks before submitting a PRESENT record');
    }
    if (record.attendanceStatus === 'ABSENT' && (record.practicalMarks !== null || record.vivaMarks !== null)) {
      throw new BadRequestException('Absent records cannot carry practical or viva marks');
    }
    this.validateMarks(
      {
        practicalMarks: record.practicalMarks ?? undefined,
        practicalMaxMarks: record.practicalMaxMarks ?? undefined,
        vivaMarks: record.vivaMarks ?? undefined,
        vivaMaxMarks: record.vivaMaxMarks ?? undefined,
      },
      record.attendanceStatus,
    );

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.practicalEvaluationRecord.updateMany({
        where: { id: record.id, status: 'DRAFT' },
        data: {
          status: 'SUBMITTED', evaluatedAt: now,
          submittedById: user.id, submittedByName: user.name, submittedAt: now,
          practicalSessionId: session.id,
        },
      });
      if (res.count !== 1) throw new ConflictException('Practical evaluation record was modified concurrently; reload and retry');
      await tx.practicalEvaluationRecordHistory.create({
        data: {
          recordId: record.id, action: 'SUBMITTED', fromStatus: 'DRAFT', toStatus: 'SUBMITTED',
          actorId: user.id, actorName: user.name, actorRole: user.role,
          metadata: { practicalMarks: record.practicalMarks, vivaMarks: record.vivaMarks } as Prisma.InputJsonValue,
        },
      });
      return tx.practicalEvaluationRecord.findUniqueOrThrow({ where: { id: record.id }, include: RECORD_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'SUBMIT_PRACTICAL_EVALUATION', module: 'Examinations', entityId: record.id,
      details: `Practical/viva record submitted for session ${session.id}`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-sessions/:sessionId/evaluations/:studentId/verify')
  async verifyEvaluation(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('sessionId') sessionId: string,
    @Param('studentId') studentIdParam: string,
    @Body() dto: VerifyPracticalMarkDto,
  ) {
    if (!this.isStaff(user)) throw new ForbiddenException('Only Examination Cell staff may verify or return practical/viva records');
    const session = await this.loadSession(examId, sessionId);
    const studentId = uuidOrNil(studentIdParam);
    const record = await this.prisma.practicalEvaluationRecord.findUnique({
      where: { examId_studentId_subjectId: { examId: session.examId, studentId, subjectId: session.subjectId } },
    });
    if (!record) throw new NotFoundException('Practical evaluation record not found for this student');
    if (record.status !== 'SUBMITTED') {
      throw new ConflictException(`Only SUBMITTED records can be verified or returned (current: ${record.status})`);
    }
    if (dto.toStatus === 'RETURNED' && !dto.remarks?.trim()) {
      throw new BadRequestException('Remarks are required when returning a practical/viva record for correction');
    }

    const now = new Date();
    const toDraft = dto.toStatus === 'RETURNED';
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.practicalEvaluationRecord.updateMany({
        where: { id: record.id, status: 'SUBMITTED' },
        data: {
          status: toDraft ? 'DRAFT' : 'VERIFIED',
          verifiedById: user.id, verifiedByName: user.name, verifiedAt: now,
          returnRemarks: toDraft ? dto.remarks!.trim() : record.returnRemarks,
        },
      });
      if (res.count !== 1) throw new ConflictException('Practical evaluation record was modified concurrently; reload and retry');
      await tx.practicalEvaluationRecordHistory.create({
        data: {
          recordId: record.id, action: dto.toStatus, fromStatus: 'SUBMITTED',
          toStatus: toDraft ? 'DRAFT' : 'VERIFIED',
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.remarks?.trim() || null,
        },
      });
      return tx.practicalEvaluationRecord.findUniqueOrThrow({ where: { id: record.id }, include: RECORD_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: dto.toStatus === 'VERIFIED' ? 'VERIFY_PRACTICAL_EVALUATION' : 'RETURN_PRACTICAL_EVALUATION',
      module: 'Examinations', entityId: record.id,
      details: `Practical/viva record ${dto.toStatus.toLowerCase()} for session ${session.id}`,
    });

    if (record.examinerFacultyId && this.dispatcher) {
      try {
        await this.dispatcher.createAndDispatch({
          title: `Practical/Viva Record ${dto.toStatus}: ${session.subject.code}`,
          message: `Your submitted practical/viva record for ${session.subject.code} was ${dto.toStatus.toLowerCase()}${dto.remarks ? `: ${dto.remarks}` : ''}.`,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [record.examinerFacultyId],
          targetExamId: session.examId,
          createdBy: user.name,
        });
      } catch {
        // Notification delivery never fails the primary operation.
      }
    }
    return updated;
  }
}
