import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GraceMarkRequestStatus, MarksWorkflowStatus, Prisma, UserRole } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { computeGrade, computeGradePoint } from '../common/domain.util';
import { getGradeBands } from '../common/settings.util';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P5-04 Grace Marks Management.
 *
 * No grace-mark regulation exists in the codebase or docs, so NO eligibility
 * policy is invented here. Eligibility is derived solely from existing data:
 * a MarksRecord whose marksObtained is below the subject's existing
 * passingMarks (ExaminationSubject.passingMarks, falling back to
 * Examination.defaultPassingMarks), with resultCase PRESENT and no
 * malpractice/withheld flags. Grace is capped at that exact shortfall and at
 * maxMarks — it can never raise a mark beyond passing (or beyond the maximum).
 * Per-exam grace limits, attempt restrictions and windows remain open
 * institutional decisions (see PHASE5_P5-04_REPORT.md).
 *
 * Application uses the existing grade computation (computeGrade + configured
 * grade bands) and only ever runs on pre-finalized marks (DRAFT/SENT_BACK);
 * published results keep flowing through the existing correction workflow.
 * Original marks are always preserved (request snapshot + MarksRecord.originalMarks).
 */

class CreateGraceMarkRequestDto {
  @IsString() studentId!: string;
  @IsString() subjectId!: string;
  @IsOptional() @IsInt() @Min(0) requestedGraceMarks?: number;
  @IsOptional() @IsString() regulationReference?: string;
  @IsOptional() @IsString() reason?: string;
}

class TransitionGraceMarkRequestDto {
  @IsEnum(GraceMarkRequestStatus) toStatus!: GraceMarkRequestStatus;
  @IsOptional() @IsString() remarks?: string;
}

const REQUEST_SELECT = {
  id: true, requestReference: true, examId: true, subjectId: true, studentId: true, marksRecordId: true,
  status: true, regulationReference: true, passingMarksSnapshot: true, originalMarks: true,
  requiredGraceMarks: true, requestedGraceMarks: true, adjustedMarks: true,
  resultingGrade: true, resultingPassed: true, reason: true, reviewRemarks: true,
  reviewedById: true, reviewedByName: true, reviewedAt: true,
  appliedById: true, appliedByName: true, appliedAt: true,
  reversedById: true, reversedByName: true, reversedAt: true, reversalReason: true,
  createdById: true, createdByName: true, createdAt: true, updatedAt: true,
  subject: { select: { id: true, code: true, name: true } },
  student: { select: { id: true, rollNumber: true, name: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.GraceMarkRequestSelect;

const ALLOWED_TRANSITIONS: Record<GraceMarkRequestStatus, GraceMarkRequestStatus[]> = {
  [GraceMarkRequestStatus.REQUESTED]: [GraceMarkRequestStatus.APPROVED, GraceMarkRequestStatus.REJECTED],
  [GraceMarkRequestStatus.APPROVED]: [GraceMarkRequestStatus.APPLIED],
  [GraceMarkRequestStatus.APPLIED]: [GraceMarkRequestStatus.REVERSED],
  [GraceMarkRequestStatus.REJECTED]: [],
  [GraceMarkRequestStatus.REVERSED]: [],
};

const APPLYABLE_MARKS_STATUSES: MarksWorkflowStatus[] = [
  MarksWorkflowStatus.DRAFT,
  MarksWorkflowStatus.SENT_BACK,
];

type Eligibility = {
  eligible: boolean;
  reason: string | null;
  marksRecordId: string | null;
  passingMarks: number | null;
  originalMarks: number | null;
  maxMarks: number | null;
  requiredGraceMarks: number | null;
  marksStatus: MarksWorkflowStatus | null;
};

@Injectable()
@Controller()
@ApiTags('Grace Marks')
@ApiBearerAuth()
export class GraceMarksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private assertCanView(user: AuthUser, req: { studentId: string }) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.STUDENT && user.studentId && req.studentId === user.studentId) return;
    throw new ForbiddenException('You do not have access to this grace mark request');
  }

  private generateReference(): string {
    return `GM-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  private async evaluateEligibility(
    tx: Prisma.TransactionClient,
    examId: string,
    studentId: string,
    subjectId: string,
  ): Promise<Eligibility> {
    const base: Eligibility = {
      eligible: false, reason: null, marksRecordId: null,
      passingMarks: null, originalMarks: null, maxMarks: null,
      requiredGraceMarks: null, marksStatus: null,
    };
    const examSubject = await tx.examinationSubject.findUnique({
      where: { examId_subjectId: { examId, subjectId } },
      select: { passingMarks: true, maximumMarks: true },
    });
    if (!examSubject) return { ...base, reason: 'Subject is not part of this examination' };

    const exam = await tx.examination.findUnique({
      where: { id: examId },
      select: { defaultPassingMarks: true, defaultMaxMarks: true },
    });
    if (!exam) return { ...base, reason: 'Examination not found' };

    const marks = await tx.marksRecord.findUnique({
      where: { examId_studentId_subjectId: { examId, studentId, subjectId } },
    });
    if (!marks) return { ...base, reason: 'No marks record exists for this student and subject' };

    const passingMarks = examSubject.passingMarks ?? exam.defaultPassingMarks;
    const maxMarks = marks.maxMarks || examSubject.maximumMarks || exam.defaultMaxMarks;
    const common = {
      marksRecordId: marks.id, passingMarks, originalMarks: marks.marksObtained,
      maxMarks, marksStatus: marks.status,
    };
    if (marks.malpracticeFlag || marks.withheldFlag) {
      return { ...base, ...common, reason: 'Marks are flagged malpractice/withheld; grace marks do not apply' };
    }
    if ((marks.resultCase ?? 'PRESENT') !== 'PRESENT') {
      return { ...base, ...common, reason: `Result case ${marks.resultCase} is not eligible for grace marks` };
    }
    if (marks.marksObtained >= passingMarks) {
      return { ...base, ...common, requiredGraceMarks: 0, reason: 'Marks already meet the passing threshold; no grace required' };
    }
    const required = passingMarks - marks.marksObtained;
    return {
      ...base, ...common, eligible: true, requiredGraceMarks: required,
    };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/grace-marks/eligibility')
  async eligibility(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('studentId') studentId?: string,
    @Query('subjectId') subjectId?: string,
  ) {
    const targetStudentId = user.role === UserRole.STUDENT ? user.studentId : studentId;
    if (!targetStudentId) throw new BadRequestException('studentId is required');
    if (!subjectId) throw new BadRequestException('subjectId is required');
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const result = await this.evaluateEligibility(
      this.prisma as Prisma.TransactionClient, examId, targetStudentId, subjectId,
    );
    return {
      examId, studentId: targetStudentId, subjectId,
      eligible: result.eligible,
      reason: result.reason,
      passingMarks: result.passingMarks,
      originalMarks: result.originalMarks,
      maxMarks: result.maxMarks,
      requiredGraceMarks: result.requiredGraceMarks,
      marksStatus: result.marksStatus,
    };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/grace-marks')
  async createRequest(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Body() dto: CreateGraceMarkRequestDto,
  ) {
    if (!dto.studentId?.trim()) throw new BadRequestException('studentId is required');
    if (!dto.subjectId?.trim()) throw new BadRequestException('subjectId is required');

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true } });
        if (!exam) throw new NotFoundException('Examination not found');

        const elig = await this.evaluateEligibility(tx, examId, dto.studentId, dto.subjectId);
        if (!elig.eligible) {
          throw new BadRequestException(`Student is not eligible for grace marks: ${elig.reason ?? 'unknown reason'}`);
        }
        if (elig.marksStatus === MarksWorkflowStatus.PUBLISHED) {
          throw new BadRequestException(
            'Results for this subject are already published; use the existing published-result correction workflow instead of grace marks',
          );
        }
        const required = elig.requiredGraceMarks!;
        const requested = dto.requestedGraceMarks ?? required;
        if (!Number.isInteger(requested) || requested < 1) {
          throw new BadRequestException('requestedGraceMarks must be a positive integer');
        }
        if (requested > required) {
          throw new BadRequestException(
            `Requested grace (${requested}) exceeds the shortfall to passing (${required}); grace cannot raise marks beyond the passing threshold`,
          );
        }
        if ((elig.originalMarks ?? 0) + requested > (elig.maxMarks ?? 0)) {
          throw new BadRequestException('Adjusted marks would exceed the maximum marks');
        }

        const duplicate = await tx.graceMarkRequest.findFirst({
          where: {
            examId, studentId: dto.studentId, subjectId: dto.subjectId,
            status: { notIn: [GraceMarkRequestStatus.REJECTED, GraceMarkRequestStatus.REVERSED] },
          },
          select: { id: true, requestReference: true },
        });
        if (duplicate) {
          throw new ConflictException(`An active grace mark request already exists for this subject (${duplicate.requestReference})`);
        }

        let requestReference = this.generateReference();
        for (let attempt = 0; attempt < 5; attempt++) {
          const clash = await tx.graceMarkRequest.findUnique({ where: { requestReference }, select: { id: true } });
          if (!clash) break;
          requestReference = this.generateReference();
          if (attempt === 4) throw new ConflictException('Could not generate a unique request reference; please retry');
        }

        const row = await tx.graceMarkRequest.create({
          data: {
            requestReference, examId, subjectId: dto.subjectId, studentId: dto.studentId,
            marksRecordId: elig.marksRecordId,
            status: GraceMarkRequestStatus.REQUESTED,
            regulationReference: dto.regulationReference?.trim() || null,
            passingMarksSnapshot: elig.passingMarks!,
            originalMarks: elig.originalMarks!,
            requiredGraceMarks: required,
            requestedGraceMarks: requested,
            reason: dto.reason?.trim() || null,
            createdById: user.id, createdByName: user.name,
          },
        });
        await tx.graceMarkRequestHistory.create({
          data: {
            requestId: row.id, action: 'REQUESTED', toStatus: GraceMarkRequestStatus.REQUESTED,
            actorId: user.id, actorName: user.name, actorRole: user.role,
            notes: dto.reason?.trim() || null,
            metadata: { requiredGraceMarks: required, requestedGraceMarks: requested } as Prisma.InputJsonValue,
          },
        });
        return tx.graceMarkRequest.findUnique({ where: { id: row.id }, select: REQUEST_SELECT });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'REQUEST_GRACE_MARKS', module: 'Examinations', entityId: created!.id,
        details: `Grace marks requested (${created!.requestReference}): +${created!.requestedGraceMarks} on original ${created!.originalMarks} for examination ${examId}, subject ${dto.subjectId}`,
      });
      return created;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('An active grace mark request already exists for this subject (concurrent submission)');
      }
      throw err;
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/grace-marks')
  async listRequests(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('status') status?: string,
    @Query('subjectId') subjectId?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and: Prisma.GraceMarkRequestWhereInput[] = [{ examId }];
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
      and.push({ studentId: user.studentId });
    } else if (!this.isStaff(user)) {
      throw new ForbiddenException('You do not have access to grace mark requests');
    }
    if (status && Object.values(GraceMarkRequestStatus).includes(status as GraceMarkRequestStatus)) {
      and.push({ status: status as GraceMarkRequestStatus });
    }
    if (subjectId) and.push({ subjectId });
    if (search?.trim()) {
      const term = search.trim();
      and.push({
        OR: [
          { requestReference: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { student: { rollNumber: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { student: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }
    return this.prisma.graceMarkRequest.findMany({
      where: { AND: and },
      select: REQUEST_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/grace-marks/:requestId')
  async getRequest(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('requestId') requestId: string) {
    const row = await this.prisma.graceMarkRequest.findUnique({ where: { id: requestId }, select: REQUEST_SELECT });
    if (!row || row.examId !== examId) throw new NotFoundException('Grace mark request not found in this examination');
    this.assertCanView(user, row);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'VIEW_GRACE_MARK_REQUEST', module: 'Examinations', entityId: requestId,
      details: `Grace mark request viewed for examination ${examId}`,
    });
    return row;
  }

  private async recomputeGrade(
    tx: Prisma.TransactionClient,
    marks: { marksObtained: number; maxMarks: number },
  ) {
    const bands = await getGradeBands(this.prisma as PrismaService);
    return computeGrade(marks.marksObtained, marks.maxMarks, bands);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/grace-marks/:requestId/transition')
  async transitionRequest(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('requestId') requestId: string,
    @Body() dto: TransitionGraceMarkRequestDto,
  ) {
    if (user.role === UserRole.STUDENT) throw new ForbiddenException('Only examination staff may process grace mark requests');
    const to = dto.toStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.graceMarkRequest.findUnique({ where: { id: requestId } });
      if (!current || current.examId !== examId) throw new NotFoundException('Grace mark request not found in this examination');
      const from = current.status;
      if (from === to) throw new ConflictException(`Grace mark request is already ${to}`);
      if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
        throw new ConflictException(`Invalid grace mark transition ${from} -> ${to}`);
      }

      // Role gates derived from the results precedent: final approval/reversal
      // authority rests with SUPER_ADMIN; application is staff work after approval.
      if ((to === GraceMarkRequestStatus.APPROVED || to === GraceMarkRequestStatus.REJECTED || to === GraceMarkRequestStatus.REVERSED)
        && user.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException('Only an authorized administrator (SUPER_ADMIN) may approve, reject or reverse grace marks');
      }
      if (to === GraceMarkRequestStatus.REJECTED && !dto.remarks?.trim()) {
        throw new BadRequestException('Remarks are required when rejecting a grace mark request');
      }
      if (to === GraceMarkRequestStatus.REVERSED && !dto.remarks?.trim()) {
        throw new BadRequestException('A reversal reason is required');
      }

      const now = new Date();
      let resultingGrade: string | null = current.resultingGrade;
      let resultingPassed: boolean | null = current.resultingPassed;
      let adjustedMarks: number | null = current.adjustedMarks;

      if (to === GraceMarkRequestStatus.APPLIED) {
        if (!current.marksRecordId) throw new ConflictException('Grace request has no linked marks record to apply to');
        const marks = await tx.marksRecord.findUnique({ where: { id: current.marksRecordId } });
        if (!marks) throw new NotFoundException('Linked marks record not found');
        if (!APPLYABLE_MARKS_STATUSES.includes(marks.status)) {
          throw new ConflictException(
            `Marks are ${marks.status} and can no longer be adjusted here; use the existing controlled correction workflow`,
          );
        }
        if (marks.marksObtained !== current.originalMarks) {
          throw new ConflictException(
            `Marks have changed since the request (now ${marks.marksObtained}, request snapshot ${current.originalMarks}); reload and re-evaluate eligibility`,
          );
        }
        adjustedMarks = Math.min(marks.maxMarks, marks.marksObtained + current.requestedGraceMarks);
        const recomputed = await this.recomputeGrade(tx, { marksObtained: adjustedMarks, maxMarks: marks.maxMarks });
        resultingGrade = recomputed.grade;
        resultingPassed = recomputed.passed;

        const marksRes = await tx.marksRecord.updateMany({
          where: { id: marks.id, status: marks.status, marksObtained: current.originalMarks },
          data: {
            marksObtained: adjustedMarks,
            grade: recomputed.grade,
            gradePoints: computeGradePoint(recomputed.grade),
            passed: recomputed.passed,
            originalMarks: marks.originalMarks ?? current.originalMarks,
            remarks: marks.remarks?.trim() ? marks.remarks : `Grace marks +${current.requestedGraceMarks} applied (${current.requestReference})`,
          },
        });
        if (marksRes.count !== 1) {
          throw new ConflictException('Marks record was modified concurrently; reload and retry');
        }
      }

      if (to === GraceMarkRequestStatus.REVERSED) {
        if (!current.marksRecordId) throw new ConflictException('Grace request has no linked marks record to reverse');
        const marks = await tx.marksRecord.findUnique({ where: { id: current.marksRecordId } });
        if (!marks) throw new NotFoundException('Linked marks record not found');
        if (!APPLYABLE_MARKS_STATUSES.includes(marks.status)) {
          throw new ConflictException(
            `Marks are ${marks.status} and can no longer be adjusted here; use the existing controlled correction workflow`,
          );
        }
        const expectedAdjusted = current.adjustedMarks ?? current.originalMarks + current.requestedGraceMarks;
        if (marks.marksObtained !== expectedAdjusted) {
          throw new ConflictException(
            `Marks have changed since application (now ${marks.marksObtained}, expected ${expectedAdjusted}); reload and re-evaluate`,
          );
        }
        const restored = Math.max(0, marks.marksObtained - current.requestedGraceMarks);
        const recomputed = await this.recomputeGrade(tx, { marksObtained: restored, maxMarks: marks.maxMarks });
        const marksRes = await tx.marksRecord.updateMany({
          where: { id: marks.id, status: marks.status, marksObtained: expectedAdjusted },
          data: {
            marksObtained: restored,
            grade: recomputed.grade,
            gradePoints: computeGradePoint(recomputed.grade),
            passed: recomputed.passed,
          },
        });
        if (marksRes.count !== 1) {
          throw new ConflictException('Marks record was modified concurrently; reload and retry');
        }
        resultingGrade = recomputed.grade;
        resultingPassed = recomputed.passed;
        adjustedMarks = restored;
      }

      const data: Prisma.GraceMarkRequestUpdateInput = { status: to };
      if (to === GraceMarkRequestStatus.APPROVED || to === GraceMarkRequestStatus.REJECTED) {
        data.reviewedById = user.id;
        data.reviewedByName = user.name;
        data.reviewedAt = now;
        if (dto.remarks?.trim()) data.reviewRemarks = dto.remarks.trim();
      }
      if (to === GraceMarkRequestStatus.APPLIED) {
        data.appliedById = user.id;
        data.appliedByName = user.name;
        data.appliedAt = now;
        data.adjustedMarks = adjustedMarks;
        data.resultingGrade = resultingGrade;
        data.resultingPassed = resultingPassed;
      }
      if (to === GraceMarkRequestStatus.REVERSED) {
        data.reversedById = user.id;
        data.reversedByName = user.name;
        data.reversedAt = now;
        data.reversalReason = dto.remarks!.trim();
        data.adjustedMarks = adjustedMarks;
        data.resultingGrade = resultingGrade;
        data.resultingPassed = resultingPassed;
      }

      const res = await tx.graceMarkRequest.updateMany({
        where: { id: requestId, status: from },
        data,
      });
      if (res.count !== 1) throw new ConflictException('Grace mark request was modified concurrently; reload and retry');

      await tx.graceMarkRequestHistory.create({
        data: {
          requestId, action: 'STATUS_TRANSITION',
          fromStatus: from, toStatus: to,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.remarks?.trim() || null,
          metadata: {
            originalMarks: current.originalMarks,
            requestedGraceMarks: current.requestedGraceMarks,
            ...(adjustedMarks !== null ? { adjustedMarks } : {}),
          } as Prisma.InputJsonValue,
        },
      });
      return tx.graceMarkRequest.findUnique({ where: { id: requestId }, select: REQUEST_SELECT });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'TRANSITION_GRACE_MARK_REQUEST', module: 'Examinations', entityId: requestId,
      details: `Grace mark request transitioned to ${to} for examination ${examId} (original ${updated!.originalMarks}, grace +${updated!.requestedGraceMarks})`,
    });
    return updated;
  }
}
