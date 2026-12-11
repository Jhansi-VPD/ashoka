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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  NotificationType,
  Prisma,
  RemunerationBasis,
  RemunerationClaimStatus,
  RemunerationDutyType,
  UserRole,
} from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { getExaminerRemunerationRatePaise } from '../common/settings.util';

/*
 * P5-05 Examiner Remuneration Management.
 *
 * No examiner remuneration rate, allowance, eligibility, deduction or payment
 * schedule exists in the codebase, settings or docs, so NO monetary policy is
 * invented here. A claim is linked to a real, completed duty in an existing
 * source system, and its amount is either:
 *   (a) RATE_CONFIGURED - an institution-configured
 *       `examinerRemuneration.*Paise` InstitutionSetting (admin-managed, no
 *       code default) multiplied by the factual quantity of completed work
 *       (1 duty/session, or evaluated scripts for an evaluation batch), or
 *   (b) MANUAL - an amount in paise entered on the claim and verified by the
 *       approver before approval.
 * Completed-duty evidence is derived only from existing records: ACCEPTED
 * invigilation duty + hall-attendance submission by that examiner for the
 * slot/room; COMPLETED evaluation batch (evaluated-script count); COMPLETED
 * practical session naming the examiner. Approval of money rests with
 * ACCOUNTS/SUPER_ADMIN (fees precedent), duty verification with
 * EXAMINATION/SUPER_ADMIN, reversal with SUPER_ADMIN only. APPROVED means
 * cleared for payment outside this system - no money transfer is performed.
 */

class CreateRemunerationClaimDto {
  @IsOptional() @IsString() facultyId?: string;
  @IsEnum(RemunerationDutyType) dutyType!: RemunerationDutyType;
  @IsString() dutyId!: string;
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
  @IsOptional() @IsString() rateReference?: string;
  @IsOptional() @IsString() notes?: string;
}

class TransitionRemunerationClaimDto {
  @IsEnum(RemunerationClaimStatus) toStatus!: RemunerationClaimStatus;
  @IsOptional() @IsString() remarks?: string;
}

const CLAIM_SELECT = {
  id: true, claimReference: true, examId: true, facultyId: true, subjectId: true,
  dutyType: true, dutyId: true, dutyRole: true, dutyDate: true, status: true,
  quantity: true, unitPaiseSnapshot: true, amountPaise: true, calculationBasis: true,
  rateReference: true, claimNotes: true, reviewRemarks: true,
  reviewedById: true, reviewedByName: true, reviewedAt: true,
  reversedById: true, reversedByName: true, reversedAt: true, reversalReason: true,
  createdById: true, createdByName: true, createdAt: true, updatedAt: true,
  subject: { select: { id: true, code: true, name: true } },
  faculty: { select: { id: true, facultyCode: true, name: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.ExaminerRemunerationClaimSelect;

const ALLOWED_TRANSITIONS: Record<RemunerationClaimStatus, RemunerationClaimStatus[]> = {
  [RemunerationClaimStatus.SUBMITTED]: [RemunerationClaimStatus.UNDER_REVIEW, RemunerationClaimStatus.REJECTED],
  [RemunerationClaimStatus.UNDER_REVIEW]: [RemunerationClaimStatus.APPROVED, RemunerationClaimStatus.REJECTED],
  [RemunerationClaimStatus.APPROVED]: [RemunerationClaimStatus.REVERSED],
  [RemunerationClaimStatus.REJECTED]: [],
  [RemunerationClaimStatus.REVERSED]: [],
};

const STAFF_VIEW_ROLES: UserRole[] = [UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN];

// Faculty/subject ids are UUID columns; a malformed id must resolve to
// "no match" instead of a Prisma UUID-parse 500 (P5-02 precedent).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
function uuidOrNil(value: string): string {
  return UUID_RE.test(value) ? value : NIL_UUID;
}

type Eligibility = {
  eligible: boolean;
  reason: string | null;
  subjectId: string | null;
  dutyRole: string | null;
  dutyDate: string | null;
  quantity: number | null;
  sourceStatus: string | null;
};

@Injectable()
@Controller()
@ApiTags('Examiner Remuneration')
@ApiBearerAuth()
export class RemunerationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private isStaffViewer(user: AuthUser): boolean {
    return STAFF_VIEW_ROLES.includes(user.role);
  }

  private assertCanView(user: AuthUser, claim: { facultyId: string }) {
    if (this.isStaffViewer(user)) return;
    if (user.role === UserRole.FACULTY && user.facultyId && claim.facultyId === user.facultyId) return;
    throw new ForbiddenException('You do not have access to this remuneration claim');
  }

  private generateReference(): string {
    return `RM-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  private async evaluateEligibility(
    tx: Prisma.TransactionClient,
    examId: string,
    facultyId: string,
    dutyType: RemunerationDutyType,
    dutyId: string,
  ): Promise<Eligibility> {
    const base: Eligibility = {
      eligible: false, reason: null, subjectId: null, dutyRole: null,
      dutyDate: null, quantity: null, sourceStatus: null,
    };

    if (dutyType === RemunerationDutyType.INVIGILATION) {
      const duty = await tx.invigilationDuty.findUnique({
        where: { id: dutyId },
        include: { slot: { select: { subjectId: true } } },
      });
      if (!duty) return { ...base, reason: 'Invigilation duty not found' };
      const common = {
        subjectId: duty.subjectId ?? duty.slot?.subjectId ?? null,
        dutyRole: duty.role, dutyDate: duty.date, sourceStatus: duty.status,
      };
      if (duty.examId !== examId) return { ...base, ...common, reason: 'Duty does not belong to this examination' };
      if (duty.facultyId !== facultyId) return { ...base, ...common, reason: 'Duty is assigned to a different examiner' };
      if (duty.status !== 'ACCEPTED') {
        return { ...base, ...common, reason: `Duty is ${duty.status}; only ACCEPTED duties with submitted hall attendance are eligible` };
      }
      if (!duty.slotId) {
        return { ...base, ...common, reason: 'Duty is not linked to an exam timetable slot, so no hall-attendance completion record exists' };
      }
      const hall = await tx.hallAttendanceSubmission.findUnique({
        where: { slotId_roomId: { slotId: duty.slotId, roomId: duty.roomId } },
      });
      if (!hall || hall.submittedByFacultyId !== facultyId) {
        return { ...base, ...common, reason: 'No hall attendance was submitted by this examiner for this slot and room' };
      }
      return { ...base, ...common, eligible: true, quantity: 1 };
    }

    if (dutyType === RemunerationDutyType.EVALUATION) {
      const batch = await tx.evaluationBatch.findUnique({
        where: { id: dutyId },
        include: { scripts: { select: { status: true, totalMarks: true } } },
      });
      if (!batch) return { ...base, reason: 'Evaluation batch not found' };
      const common = {
        subjectId: batch.subjectId, dutyRole: batch.role,
        dutyDate: batch.submittedAt ? batch.submittedAt.toISOString().slice(0, 10) : batch.deadline,
        sourceStatus: batch.status,
      };
      if (batch.examId !== examId) return { ...base, ...common, reason: 'Evaluation batch does not belong to this examination' };
      if (batch.facultyId !== facultyId) return { ...base, ...common, reason: 'Evaluation batch is assigned to a different examiner' };
      if (batch.conflictFlagged) return { ...base, ...common, reason: 'Evaluation batch is conflict-flagged and is not eligible for remuneration' };
      if (batch.status !== 'COMPLETED') {
        return { ...base, ...common, reason: `Evaluation batch is ${batch.status}; only COMPLETED batches are eligible` };
      }
      const quantity = (batch.scripts ?? []).filter(
        (s: { status: string; totalMarks: number | null }) => s.status !== 'PENDING' && s.totalMarks !== null,
      ).length;
      if (quantity < 1) return { ...base, ...common, reason: 'No evaluated scripts are recorded for this batch' };
      return { ...base, ...common, eligible: true, quantity };
    }

    const session = await tx.practicalSession.findUnique({ where: { id: dutyId } });
    if (!session) return { ...base, reason: 'Practical session not found' };
    const common = {
      subjectId: session.subjectId, dutyRole: 'PRACTICAL_EXAMINER',
      dutyDate: session.date, sourceStatus: session.status,
    };
    if (session.examId !== examId) return { ...base, ...common, reason: 'Practical session does not belong to this examination' };
    if (session.examinerFacultyId !== facultyId) {
      return { ...base, ...common, reason: 'Practical session examiner is a different faculty member' };
    }
    if (session.status !== 'COMPLETED') {
      return { ...base, ...common, reason: `Practical session is ${session.status}; only COMPLETED sessions are eligible` };
    }
    return { ...base, ...common, eligible: true, quantity: 1 };
  }

  private resolveExaminerId(user: AuthUser, dtoFacultyId?: string): string {
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new ForbiddenException('Faculty profile is not linked to this account');
      return user.facultyId;
    }
    if (!dtoFacultyId?.trim()) throw new BadRequestException('facultyId is required');
    return dtoFacultyId.trim();
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/remuneration/eligibility')
  async eligibility(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('dutyType') dutyType?: string,
    @Query('dutyId') dutyId?: string,
    @Query('facultyId') facultyId?: string,
  ) {
    if (!dutyId?.trim()) throw new BadRequestException('dutyId is required');
    if (!dutyType || !Object.values(RemunerationDutyType).includes(dutyType as RemunerationDutyType)) {
      throw new BadRequestException(`dutyType must be one of ${Object.values(RemunerationDutyType).join(', ')}`);
    }
    const type = dutyType as RemunerationDutyType;
    const targetFacultyId = this.resolveExaminerId(user, facultyId);
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const result = await this.evaluateEligibility(
      this.prisma as Prisma.TransactionClient, examId, targetFacultyId, type, dutyId.trim(),
    );
    const configuredRatePaise = await getExaminerRemunerationRatePaise(this.prisma, type);
    return {
      examId, facultyId: targetFacultyId, dutyType: type, dutyId: dutyId.trim(),
      eligible: result.eligible,
      reason: result.reason,
      subjectId: result.subjectId,
      dutyRole: result.dutyRole,
      dutyDate: result.dutyDate,
      quantity: result.quantity,
      sourceStatus: result.sourceStatus,
      configuredRatePaise,
      suggestedAmountPaise: result.eligible && configuredRatePaise !== null && result.quantity !== null
        ? configuredRatePaise * result.quantity
        : null,
    };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/remuneration-claims')
  async createClaim(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Body() dto: CreateRemunerationClaimDto,
  ) {
    if (!dto.dutyId?.trim()) throw new BadRequestException('dutyId is required');
    const facultyId = this.resolveExaminerId(user, dto.facultyId);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true } });
        if (!exam) throw new NotFoundException('Examination not found');
        const examiner = UUID_RE.test(facultyId)
          ? await tx.faculty.findUnique({ where: { id: facultyId }, select: { id: true } })
          : null;
        if (!examiner) throw new NotFoundException('Examiner (faculty) not found');

        const elig = await this.evaluateEligibility(tx, examId, facultyId, dto.dutyType, dto.dutyId.trim());
        if (!elig.eligible) {
          throw new BadRequestException(`Examiner is not eligible for remuneration for this duty: ${elig.reason ?? 'unknown reason'}`);
        }

        let amountPaise: number;
        let unitPaiseSnapshot: number | null = null;
        let calculationBasis: RemunerationBasis;
        if (dto.amountPaise !== undefined) {
          if (!Number.isInteger(dto.amountPaise) || dto.amountPaise < 1) {
            throw new BadRequestException('amountPaise must be a positive integer (paise)');
          }
          amountPaise = dto.amountPaise;
          calculationBasis = RemunerationBasis.MANUAL;
        } else {
          const rate = await getExaminerRemunerationRatePaise(tx as unknown as PrismaService, dto.dutyType);
          if (rate === null) {
            throw new BadRequestException(
              'No institution-approved remuneration rate is configured for this duty type and no manual amount was provided; configure the examinerRemuneration.*Paise setting or enter an approved amountPaise',
            );
          }
          unitPaiseSnapshot = rate;
          amountPaise = rate * elig.quantity!;
          calculationBasis = RemunerationBasis.RATE_CONFIGURED;
        }

        const duplicate = await tx.examinerRemunerationClaim.findFirst({
          where: {
            dutyType: dto.dutyType, dutyId: dto.dutyId.trim(),
            status: { notIn: [RemunerationClaimStatus.REJECTED, RemunerationClaimStatus.REVERSED] },
          },
          select: { id: true, claimReference: true },
        });
        if (duplicate) {
          throw new ConflictException(`An active remuneration claim already exists for this duty (${duplicate.claimReference})`);
        }

        let claimReference = this.generateReference();
        for (let attempt = 0; attempt < 5; attempt++) {
          const clash = await tx.examinerRemunerationClaim.findUnique({ where: { claimReference }, select: { id: true } });
          if (!clash) break;
          claimReference = this.generateReference();
          if (attempt === 4) throw new ConflictException('Could not generate a unique claim reference; please retry');
        }

        const row = await tx.examinerRemunerationClaim.create({
          data: {
            claimReference, examId, facultyId,
            subjectId: elig.subjectId,
            dutyType: dto.dutyType, dutyId: dto.dutyId.trim(),
            dutyRole: elig.dutyRole!, dutyDate: elig.dutyDate,
            status: RemunerationClaimStatus.SUBMITTED,
            quantity: elig.quantity!,
            unitPaiseSnapshot, amountPaise, calculationBasis,
            rateReference: dto.rateReference?.trim() || null,
            claimNotes: dto.notes?.trim() || null,
            createdById: user.id, createdByName: user.name,
          },
        });
        await tx.examinerRemunerationClaimHistory.create({
          data: {
            claimId: row.id, action: 'CREATED', toStatus: RemunerationClaimStatus.SUBMITTED,
            actorId: user.id, actorName: user.name, actorRole: user.role,
            notes: dto.notes?.trim() || null,
            metadata: {
              dutyType: dto.dutyType, dutyId: dto.dutyId.trim(), quantity: elig.quantity,
              amountPaise, calculationBasis, unitPaiseSnapshot,
            } as Prisma.InputJsonValue,
          },
        });
        return tx.examinerRemunerationClaim.findUnique({ where: { id: row.id }, select: CLAIM_SELECT });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'REQUEST_EXAMINER_REMUNERATION', module: 'Examinations', entityId: created!.id,
        details: `Remuneration claimed (${created!.claimReference}): ${created!.amountPaise} paise (${calculationBasisLabel(created!.calculationBasis)}), quantity ${created!.quantity} for duty ${created!.dutyType}/${created!.dutyId} in examination ${examId}`,
      });
      return created;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('An active remuneration claim already exists for this duty (concurrent submission)');
      }
      throw err;
    }
  }

  private scopedWhere(user: AuthUser, examId: string, query: {
    status?: string; dutyType?: string; facultyId?: string; subjectId?: string; search?: string;
  }): Prisma.ExaminerRemunerationClaimWhereInput[] {
    const and: Prisma.ExaminerRemunerationClaimWhereInput[] = [{ examId }];
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new ForbiddenException('Faculty profile is not linked to this account');
      and.push({ facultyId: uuidOrNil(user.facultyId) });
    } else if (!this.isStaffViewer(user)) {
      throw new ForbiddenException('You do not have access to remuneration claims');
    } else if (query.facultyId?.trim()) {
      and.push({ facultyId: uuidOrNil(query.facultyId.trim()) });
    }
    if (query.status && Object.values(RemunerationClaimStatus).includes(query.status as RemunerationClaimStatus)) {
      and.push({ status: query.status as RemunerationClaimStatus });
    }
    if (query.dutyType && Object.values(RemunerationDutyType).includes(query.dutyType as RemunerationDutyType)) {
      and.push({ dutyType: query.dutyType as RemunerationDutyType });
    }
    if (query.subjectId) and.push({ subjectId: uuidOrNil(query.subjectId) });
    if (query.search?.trim()) {
      const term = query.search.trim();
      and.push({
        OR: [
          { claimReference: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { faculty: { facultyCode: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { faculty: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }
    return and;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/remuneration-claims')
  async listClaims(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('status') status?: string,
    @Query('dutyType') dutyType?: string,
    @Query('facultyId') facultyId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and = this.scopedWhere(user, examId, { status, dutyType, facultyId, subjectId, search });
    return this.prisma.examinerRemunerationClaim.findMany({
      where: { AND: and },
      select: CLAIM_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/remuneration-summary')
  async summary(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('facultyId') facultyId?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and = this.scopedWhere(user, examId, { facultyId });
    const rows = await this.prisma.examinerRemunerationClaim.findMany({
      where: { AND: and },
      select: { status: true, dutyType: true, amountPaise: true },
    });
    const byStatus: Record<string, { count: number; amountPaise: number }> = {};
    const byDutyType: Record<string, { count: number; amountPaise: number }> = {};
    let approvedTotalPaise = 0;
    for (const row of rows) {
      byStatus[row.status] ??= { count: 0, amountPaise: 0 };
      byStatus[row.status].count += 1;
      byStatus[row.status].amountPaise += row.amountPaise;
      byDutyType[row.dutyType] ??= { count: 0, amountPaise: 0 };
      byDutyType[row.dutyType].count += 1;
      byDutyType[row.dutyType].amountPaise += row.amountPaise;
      if (row.status === RemunerationClaimStatus.APPROVED) approvedTotalPaise += row.amountPaise;
    }
    return {
      examId,
      totalClaims: rows.length,
      approvedTotalPaise,
      byStatus,
      byDutyType,
    };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/remuneration-claims/:claimId')
  async getClaim(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('claimId') claimId: string) {
    const row = await this.prisma.examinerRemunerationClaim.findUnique({ where: { id: claimId }, select: CLAIM_SELECT });
    if (!row || row.examId !== examId) throw new NotFoundException('Remuneration claim not found in this examination');
    this.assertCanView(user, row);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'VIEW_REMUNERATION_CLAIM', module: 'Examinations', entityId: claimId,
      details: `Remuneration claim viewed for examination ${examId}`,
    });
    return row;
  }

  @Roles(UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/remuneration-claims/:claimId/transition')
  async transitionClaim(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('claimId') claimId: string,
    @Body() dto: TransitionRemunerationClaimDto,
  ) {
    const to = dto.toStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.examinerRemunerationClaim.findUnique({ where: { id: claimId } });
      if (!current || current.examId !== examId) throw new NotFoundException('Remuneration claim not found in this examination');
      const from = current.status;
      if (from === to) throw new ConflictException(`Remuneration claim is already ${to}`);
      if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
        throw new ConflictException(`Invalid remuneration transition ${from} -> ${to}`);
      }

      // Role gates derived from existing precedents: examination staff verify
      // the duty; accounts/administrator approve the money; only the final
      // administrator reverses an approval.
      if (to === RemunerationClaimStatus.UNDER_REVIEW
        && user.role !== UserRole.EXAMINATION && user.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException('Only examination staff may verify remuneration claims');
      }
      if ((to === RemunerationClaimStatus.APPROVED || to === RemunerationClaimStatus.REJECTED)
        && user.role !== UserRole.ACCOUNTS && user.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException('Only accounts or an administrator may approve or reject remuneration claims');
      }
      if (to === RemunerationClaimStatus.REVERSED && user.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException('Only an administrator (SUPER_ADMIN) may reverse a remuneration approval');
      }
      if (to === RemunerationClaimStatus.REJECTED && !dto.remarks?.trim()) {
        throw new BadRequestException('Remarks are required when rejecting a remuneration claim');
      }
      if (to === RemunerationClaimStatus.REVERSED && !dto.remarks?.trim()) {
        throw new BadRequestException('A reversal reason is required');
      }

      const now = new Date();
      const data: Prisma.ExaminerRemunerationClaimUpdateInput = { status: to };
      if (to === RemunerationClaimStatus.UNDER_REVIEW || to === RemunerationClaimStatus.APPROVED || to === RemunerationClaimStatus.REJECTED) {
        data.reviewedById = user.id;
        data.reviewedByName = user.name;
        data.reviewedAt = now;
        if (dto.remarks?.trim()) data.reviewRemarks = dto.remarks.trim();
      }
      if (to === RemunerationClaimStatus.REVERSED) {
        data.reversedById = user.id;
        data.reversedByName = user.name;
        data.reversedAt = now;
        data.reversalReason = dto.remarks!.trim();
      }

      const res = await tx.examinerRemunerationClaim.updateMany({
        where: { id: claimId, status: from },
        data,
      });
      if (res.count !== 1) throw new ConflictException('Remuneration claim was modified concurrently; reload and retry');

      await tx.examinerRemunerationClaimHistory.create({
        data: {
          claimId, action: 'STATUS_TRANSITION', fromStatus: from, toStatus: to,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.remarks?.trim() || null,
          metadata: {
            dutyType: current.dutyType, dutyId: current.dutyId,
            quantity: current.quantity, amountPaise: current.amountPaise,
            calculationBasis: current.calculationBasis,
          } as Prisma.InputJsonValue,
        },
      });
      return tx.examinerRemunerationClaim.findUnique({ where: { id: claimId }, select: CLAIM_SELECT });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'TRANSITION_REMUNERATION_CLAIM', module: 'Examinations', entityId: claimId,
      details: `Remuneration claim transitioned to ${to} for examination ${examId} (${updated!.amountPaise} paise, ${updated!.dutyType})`,
    });

    // Best-effort examiner notification after commit; never fails the transition.
    if (to === RemunerationClaimStatus.APPROVED || to === RemunerationClaimStatus.REJECTED || to === RemunerationClaimStatus.REVERSED) {
      try {
        const notif = await this.prisma.notification.create({
          data: {
            title: `Remuneration Claim ${to}`,
            message: `Your remuneration claim ${updated!.claimReference} (${updated!.amountPaise} paise) was ${to.toLowerCase()}${dto.remarks?.trim() ? `: ${dto.remarks.trim()}` : ''}.`,
            type: NotificationType.EXAM,
            targetRoles: [UserRole.FACULTY],
            targetFacultyIds: [updated!.facultyId],
            targetExamId: examId,
            createdBy: user.name,
          },
        });
        await this.dispatcher?.dispatch(notif.id);
      } catch { /* best-effort */ }
    }
    return updated;
  }
}

function calculationBasisLabel(basis: RemunerationBasis): string {
  return basis === RemunerationBasis.RATE_CONFIGURED ? 'rate-configured' : 'manual amount';
}
