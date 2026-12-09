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
import { MalpracticeCaseStatus, Prisma, UserRole } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P4-03 Malpractice / UFM case management.
 *
 * Existing behaviour reused (not rebuilt):
 * - Exam-day/hall attendance already propagates MALPRACTICE into MarksRecord
 *   (grade "MP", withheldFlag=true) through MarksProcessingService.
 * - Registering a case here NEVER alters marks. A case only links the
 *   examination, student, subject, slot, room/seat, registration and the
 *   candidate-attendance record that may already carry the MALPRACTICE flag.
 * - A decision is recorded as free text by an authorized decision-maker
 *   (no hardcoded penalties). Applying it to marks/results remains the job of
 *   the existing controlled corrections workflows.
 * - Result publication (results.module publishResults) is blocked while an
 *   open case is linked to a not-yet-published malpractice/withheld mark.
 */

class CreateMalpracticeCaseDto {
  @IsString() studentId!: string;
  @IsOptional() @IsString() subjectId?: string;
  @IsOptional() @IsString() slotId?: string;
  @IsOptional() @IsString() roomId?: string;
  @IsOptional() @IsString() registrationId?: string;
  @IsOptional() @IsString() seatNumber?: string;
  @IsString() caseCategory!: string;
  @IsString() description!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'incidentDate must be YYYY-MM-DD' }) incidentDate?: string;
}

class TransitionMalpracticeCaseDto {
  @IsEnum(MalpracticeCaseStatus) toStatus!: MalpracticeCaseStatus;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() assignedToId?: string;
  @IsOptional() @IsString() recommendation?: string;
  @IsOptional() @IsString() findings?: string;
  @IsOptional() @IsString() decision?: string;
  @IsOptional() @IsString() penaltyOutcome?: string;
  @IsOptional() @IsString() decisionRemarks?: string;
}

class StudentResponseDto {
  @IsString() @IsNotEmpty() response!: string;
}

class UploadCaseEvidenceDto {
  @IsString() @IsNotEmpty() fileName!: string;
  @IsString() @IsNotEmpty() contentBase64!: string;
  @IsOptional() @IsString() mimeType?: string;
}

const ALLOWED_TRANSITIONS: Record<MalpracticeCaseStatus, MalpracticeCaseStatus[]> = {
  [MalpracticeCaseStatus.DRAFT]: [MalpracticeCaseStatus.SUBMITTED],
  [MalpracticeCaseStatus.SUBMITTED]: [MalpracticeCaseStatus.UNDER_REVIEW],
  [MalpracticeCaseStatus.UNDER_REVIEW]: [MalpracticeCaseStatus.INVESTIGATION],
  [MalpracticeCaseStatus.INVESTIGATION]: [MalpracticeCaseStatus.DECISION_PENDING],
  [MalpracticeCaseStatus.DECISION_PENDING]: [MalpracticeCaseStatus.INVESTIGATION, MalpracticeCaseStatus.CLOSED],
  [MalpracticeCaseStatus.CLOSED]: [],
};

const STAFF_ROLES: UserRole[] = [UserRole.EXAMINATION, UserRole.SUPER_ADMIN];

const CASE_INCLUDE = {
  exam: { select: { id: true, name: true, status: true, examinationCode: true } },
  student: { select: { id: true, rollNumber: true, name: true, branchId: true, semesterId: true } },
  subject: { select: { id: true, code: true, name: true } },
  slot: { select: { id: true, date: true, shift: true, subjectId: true } },
  room: { select: { id: true, roomNumber: true, building: true } },
  registration: { select: { id: true, applicationNo: true, status: true } },
  candidateAttendance: { select: { id: true, status: true, seatNumber: true, incidentNote: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
  evidence: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.MalpracticeCaseInclude;

function sessionLabelOf(exam: { sessionConfig?: unknown }): string | null {
  const cfg = exam.sessionConfig as Record<string, unknown> | null | undefined;
  if (!cfg || typeof cfg !== 'object') return null;
  const label = cfg.name ?? cfg.sessionName ?? cfg.label;
  return typeof label === 'string' && label.trim() ? label.trim() : null;
}

@Injectable()
@Controller()
@ApiTags('Malpractice Cases')
@ApiBearerAuth()
export class MalpracticeCasesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return STAFF_ROLES.includes(user.role);
  }

  private assertCanView(user: AuthUser, c: { studentId: string; reportedById?: string | null; assignedToId?: string | null }) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.STUDENT) {
      if (user.studentId && c.studentId === user.studentId) return;
      throw new ForbiddenException('Students can only access their own malpractice cases');
    }
    if (user.role === UserRole.FACULTY) {
      const ids = [user.id, user.facultyId].filter(Boolean) as string[];
      if ((c.reportedById && ids.includes(c.reportedById)) || (c.assignedToId && ids.includes(c.assignedToId))) return;
      throw new ForbiddenException('Faculty can only access cases they reported or are assigned to investigate');
    }
    throw new ForbiddenException('You do not have access to malpractice cases');
  }

  private visibilityWhere(user: AuthUser): Prisma.MalpracticeCaseWhereInput {
    if (this.isStaff(user)) return {};
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
      return { studentId: user.studentId };
    }
    if (user.role === UserRole.FACULTY) {
      const ids = [user.id, user.facultyId].filter(Boolean) as string[];
      return { OR: [{ reportedById: { in: ids } }, { assignedToId: { in: ids } }] };
    }
    throw new ForbiddenException('You do not have access to malpractice cases');
  }

  private generateReference(): string {
    const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `MP-${new Date().getFullYear()}-${rand}`;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/malpractice-cases')
  async registerCase(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: CreateMalpracticeCaseDto) {
    try {
      return await this.registerCaseTx(user, examId, dto);
    } catch (err) {
      // Concurrent duplicate registration loses the race at the partial unique
      // index (malpractice_cases_open_unique_idx) — surface it as a 409, same as
      // the application-level pre-check.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('An open malpractice case already exists for this student, subject and slot');
      }
      throw err;
    }
  }

  private async registerCaseTx(user: AuthUser, examId: string, dto: CreateMalpracticeCaseDto) {
    if (!dto.studentId?.trim()) throw new BadRequestException('studentId is required');
    if (!dto.caseCategory?.trim()) throw new BadRequestException('caseCategory is required');
    if (!dto.description?.trim()) throw new BadRequestException('description is required');

    const created = await this.prisma.$transaction(async (tx) => {
      const exam = await tx.examination.findUnique({ where: { id: examId } });
      if (!exam) throw new NotFoundException('Examination not found');
      const student = await tx.student.findUnique({ where: { id: dto.studentId } });
      if (!student) throw new NotFoundException('Student not found');

      let slot: { id: string; examId: string; subjectId: string; date: string; shift: string } | null = null;
      if (dto.slotId) {
        slot = await tx.examTimetableSlot.findUnique({ where: { id: dto.slotId } });
        if (!slot || slot.examId !== examId) throw new BadRequestException('Timetable slot does not belong to this examination');
      }
      const subjectId = slot ? slot.subjectId : dto.subjectId;
      if (!subjectId) throw new BadRequestException('subjectId is required when no timetable slot is given');
      if (slot && dto.subjectId && dto.subjectId !== slot.subjectId) {
        throw new BadRequestException('subjectId does not match the subject of the given timetable slot');
      }

      const examSubject = await tx.examinationSubject.findUnique({
        where: { examId_subjectId: { examId, subjectId } },
      });
      if (!examSubject) throw new BadRequestException('Subject is not part of this examination');

      const registration = dto.registrationId
        ? await tx.examRegistration.findUnique({ where: { id: dto.registrationId } })
        : await tx.examRegistration.findUnique({ where: { examId_studentId: { examId, studentId: dto.studentId } } });
      if (!registration || registration.examId !== examId || registration.studentId !== dto.studentId) {
        throw new ConflictException('Student has no registration for this examination; a malpractice case requires a registered candidate');
      }
      if (Array.isArray(registration.subjectIds) && registration.subjectIds.length > 0 && !registration.subjectIds.includes(subjectId)) {
        throw new BadRequestException('Student is not registered for this subject in this examination');
      }

      const duplicate = await tx.malpracticeCase.findFirst({
        where: {
          examId,
          studentId: dto.studentId,
          subjectId,
          ...(dto.slotId ? { slotId: dto.slotId } : {}),
          status: { not: MalpracticeCaseStatus.CLOSED },
        },
        select: { id: true, caseReference: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `An open malpractice case already exists for this student and subject (${duplicate.caseReference})`,
        );
      }

      const attendance = dto.slotId
        ? await tx.examCandidateAttendance.findUnique({
            where: { slotId_studentId: { slotId: dto.slotId, studentId: dto.studentId } },
          })
        : null;
      const seating = dto.slotId
        ? await tx.seatingAllocation.findUnique({
            where: { slotId_studentId: { slotId: dto.slotId, studentId: dto.studentId } },
          })
        : null;

      let roomId: string | null = dto.roomId ?? attendance?.roomId ?? seating?.roomId ?? null;
      if (dto.roomId && seating && seating.roomId !== dto.roomId) {
        throw new BadRequestException('roomId does not match the seating allocation for this slot and student');
      }
      if (dto.roomId && attendance && attendance.roomId !== dto.roomId) {
        throw new BadRequestException('roomId does not match the candidate attendance record for this slot and student');
      }
      if (roomId) {
        const room = await tx.examRoom.findUnique({ where: { id: roomId } });
        if (!room) throw new BadRequestException('Room not found');
      }
      const seatNumber = attendance?.seatNumber ?? seating?.seatNumber ?? dto.seatNumber ?? null;

      let caseReference = this.generateReference();
      for (let attempt = 0; attempt < 5; attempt++) {
        const clash = await tx.malpracticeCase.findUnique({ where: { caseReference }, select: { id: true } });
        if (!clash) break;
        caseReference = this.generateReference();
        if (attempt === 4) throw new ConflictException('Could not generate a unique case reference; please retry');
      }

      const row = await tx.malpracticeCase.create({
        data: {
          caseReference,
          examId,
          studentId: dto.studentId,
          subjectId,
          slotId: dto.slotId ?? null,
          roomId,
          registrationId: registration.id,
          candidateAttendanceId: attendance?.id ?? null,
          seatNumber,
          sessionLabel: sessionLabelOf(exam),
          caseCategory: dto.caseCategory.trim(),
          description: dto.description.trim(),
          incidentDate: dto.incidentDate ?? slot?.date ?? null,
          status: MalpracticeCaseStatus.DRAFT,
          reportedById: user.id,
          reportedByName: user.name,
          reportedByRole: user.role,
          createdById: user.id,
          createdByName: user.name,
        },
      });

      await tx.malpracticeCaseHistory.create({
        data: {
          caseId: row.id,
          action: 'REGISTERED',
          toStatus: MalpracticeCaseStatus.DRAFT,
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          notes: dto.description.trim(),
          metadata: { caseCategory: dto.caseCategory.trim() } as Prisma.InputJsonValue,
        },
      });

      return tx.malpracticeCase.findUnique({ where: { id: row.id }, include: CASE_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REGISTER_MALPRACTICE_CASE',
      module: 'Examinations',
      entityId: created!.id,
      details: `Malpractice case ${created!.caseReference} registered for student ${dto.studentId} in examination ${examId}`,
    });
    return created;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/malpractice-cases')
  async listCases(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('status') status?: string,
    @Query('subjectId') subjectId?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');

    const and: Prisma.MalpracticeCaseWhereInput[] = [
      { examId },
      this.visibilityWhere(user),
    ];
    if (status && Object.values(MalpracticeCaseStatus).includes(status as MalpracticeCaseStatus)) {
      and.push({ status: status as MalpracticeCaseStatus });
    }
    if (subjectId) and.push({ subjectId });
    if (search?.trim()) {
      const term = search.trim();
      and.push({
        OR: [
          { caseReference: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { caseCategory: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { student: { rollNumber: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { student: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }

    return this.prisma.malpracticeCase.findMany({
      where: { AND: and },
      include: CASE_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/malpractice-cases/summary')
  async caseSummary(@CurrentUser() user: AuthUser, @Param('examId') examId: string) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const rows = await this.prisma.malpracticeCase.findMany({
      where: { AND: [{ examId }, this.visibilityWhere(user)] },
      select: { status: true },
    });
    const count = (s: MalpracticeCaseStatus) => rows.filter((r) => r.status === s).length;
    return {
      total: rows.length,
      draft: count(MalpracticeCaseStatus.DRAFT),
      submitted: count(MalpracticeCaseStatus.SUBMITTED),
      underReview: count(MalpracticeCaseStatus.UNDER_REVIEW),
      investigation: count(MalpracticeCaseStatus.INVESTIGATION),
      decisionPending: count(MalpracticeCaseStatus.DECISION_PENDING),
      closed: count(MalpracticeCaseStatus.CLOSED),
      open: rows.filter((r) => r.status !== MalpracticeCaseStatus.CLOSED).length,
    };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('malpractice-cases/:id')
  async getCase(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const row = await this.prisma.malpracticeCase.findUnique({ where: { id }, include: CASE_INCLUDE });
    if (!row) throw new NotFoundException('Malpractice case not found');
    this.assertCanView(user, row);
    return row;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('malpractice-cases/:id/transition')
  async transitionCase(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: TransitionMalpracticeCaseDto) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.malpracticeCase.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Malpractice case not found');
      this.assertCanView(user, current);

      const from = current.status;
      const to = dto.toStatus;
      if (from === to) throw new ConflictException(`Malpractice case is already ${to}`);
      if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
        throw new ConflictException(`Invalid malpractice case transition ${from} -> ${to}`);
      }

      // Role gates (also enforced by @Roles; repeated here so direct service use is safe).
      if (to === MalpracticeCaseStatus.CLOSED) {
        if (user.role !== UserRole.SUPER_ADMIN) {
          throw new ForbiddenException('Only an authorized administrator (SUPER_ADMIN) may record the final decision and close a case');
        }
      } else if (to === MalpracticeCaseStatus.SUBMITTED) {
        const isReporter = current.reportedById === user.id;
        if (!this.isStaff(user) && !isReporter) {
          throw new ForbiddenException('Only the reporting staff member or the Examination Cell may submit this case');
        }
      } else if (!this.isStaff(user)) {
        throw new ForbiddenException('Only Examination Cell staff may review, investigate or decide malpractice cases');
      }

      const data: Prisma.MalpracticeCaseUpdateInput = { status: to };
      const now = new Date();

      if (to === MalpracticeCaseStatus.UNDER_REVIEW) {
        data.reviewedById = user.id;
        data.reviewedByName = user.name;
        data.reviewedAt = now;
      }

      if (to === MalpracticeCaseStatus.INVESTIGATION) {
        if (from === MalpracticeCaseStatus.DECISION_PENDING && !dto.notes?.trim()) {
          throw new BadRequestException('Notes are required when sending a case back for further investigation');
        }
        const assignedToId = dto.assignedToId?.trim() || current.assignedToId || null;
        if (!assignedToId) {
          throw new BadRequestException('Assign an investigating officer (assignedToId) before moving the case to INVESTIGATION');
        }
        if (dto.assignedToId?.trim()) {
          const officer = await this.resolveOfficer(tx, assignedToId);
          data.assignedToId = officer.id;
          data.assignedToName = officer.name;
          data.assignedAt = now;
        }
      }

      if (to === MalpracticeCaseStatus.DECISION_PENDING) {
        if (!dto.recommendation?.trim()) {
          throw new BadRequestException('A recommendation is required before the case can move to DECISION_PENDING');
        }
        data.recommendation = dto.recommendation.trim();
        data.recommendationById = user.id;
        data.recommendationByName = user.name;
        data.recommendationAt = now;
      }

      if (to === MalpracticeCaseStatus.CLOSED) {
        if (!dto.findings?.trim()) throw new BadRequestException('Findings are required to close a malpractice case');
        if (!dto.decision?.trim()) throw new BadRequestException('Decision is required to close a malpractice case');
        if (!dto.penaltyOutcome?.trim()) {
          throw new BadRequestException('Penalty/outcome (as decided by the authorized authority) is required to close a malpractice case');
        }
        data.findings = dto.findings.trim();
        data.decision = dto.decision.trim();
        data.penaltyOutcome = dto.penaltyOutcome.trim();
        data.decisionRemarks = dto.decisionRemarks?.trim() || null;
        data.decisionById = user.id;
        data.decisionByName = user.name;
        data.decisionDate = now;
        data.closedAt = now;
      }

      const res = await tx.malpracticeCase.updateMany({
        where: { id, status: from },
        data,
      });
      if (res.count !== 1) {
        throw new ConflictException('Malpractice case was modified concurrently; reload and retry');
      }

      await tx.malpracticeCaseHistory.create({
        data: {
          caseId: id,
          action: 'STATUS_TRANSITION',
          fromStatus: from,
          toStatus: to,
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          notes: dto.notes?.trim() || null,
          metadata: {
            ...(dto.assignedToId ? { assignedToId: dto.assignedToId } : {}),
            ...(dto.recommendation ? { recommendation: dto.recommendation.trim() } : {}),
            ...(to === MalpracticeCaseStatus.CLOSED
              ? { findings: dto.findings?.trim(), decision: dto.decision?.trim(), penaltyOutcome: dto.penaltyOutcome?.trim() }
              : {}),
          } as Prisma.InputJsonValue,
        },
      });

      return tx.malpracticeCase.findUnique({ where: { id }, include: CASE_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'TRANSITION_MALPRACTICE_CASE',
      module: 'Examinations',
      entityId: id,
      details: `Malpractice case ${updated!.caseReference} transitioned to ${dto.toStatus}`,
    });
    return updated;
  }

  private async resolveOfficer(tx: Prisma.TransactionClient, id: string): Promise<{ id: string; name: string }> {
    const faculty = await tx.faculty.findUnique({ where: { id }, select: { id: true, name: true } });
    if (faculty) return faculty;
    const userRow = await tx.user.findUnique({ where: { id }, select: { id: true, name: true, role: true } });
    const officerRoles: UserRole[] = [UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY];
    if (userRow && officerRoles.includes(userRow.role)) {
      return { id: userRow.id, name: userRow.name };
    }
    throw new BadRequestException('assignedToId does not match an authorized investigating officer (faculty or examination staff)');
  }

  @Roles(UserRole.STUDENT)
  @Post('malpractice-cases/:id/student-response')
  async recordStudentResponse(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: StudentResponseDto) {
    if (!dto.response?.trim()) throw new BadRequestException('Student response is required');
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.malpracticeCase.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Malpractice case not found');
      if (!user.studentId || current.studentId !== user.studentId) {
        throw new ForbiddenException('Students can only respond to their own malpractice case');
      }
      const allowed: MalpracticeCaseStatus[] = [
        MalpracticeCaseStatus.UNDER_REVIEW,
        MalpracticeCaseStatus.INVESTIGATION,
        MalpracticeCaseStatus.DECISION_PENDING,
      ];
      if (!allowed.includes(current.status)) {
        throw new ConflictException(`Student response cannot be recorded while the case is ${current.status}`);
      }
      const res = await tx.malpracticeCase.updateMany({
        where: { id, status: current.status },
        data: { studentResponse: dto.response.trim(), studentResponseAt: new Date() },
      });
      if (res.count !== 1) throw new ConflictException('Malpractice case was modified concurrently; reload and retry');
      await tx.malpracticeCaseHistory.create({
        data: {
          caseId: id,
          action: 'STUDENT_RESPONSE',
          fromStatus: current.status,
          toStatus: current.status,
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          notes: dto.response.trim(),
        },
      });
      return tx.malpracticeCase.findUnique({ where: { id }, include: CASE_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RECORD_STUDENT_RESPONSE',
      module: 'Examinations',
      entityId: id,
      details: `Student response recorded for malpractice case ${updated!.caseReference}`,
    });
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Post('malpractice-cases/:id/evidence')
  async uploadEvidence(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UploadCaseEvidenceDto) {
    const current = await this.prisma.malpracticeCase.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Malpractice case not found');
    this.assertCanView(user, current);
    if (current.status === MalpracticeCaseStatus.CLOSED) {
      throw new ConflictException('Evidence cannot be added to a closed malpractice case');
    }

    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'malpractice-evidence',
      ownerId: id,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.mimeType,
      maxSizeMb: 10,
    });

    const evidence = await this.prisma.$transaction(async (tx) => {
      const row = await tx.malpracticeCaseEvidence.create({
        data: {
          caseId: id,
          fileName: dto.fileName,
          storageUri: uploaded.storageUri,
          contentType: uploaded.contentType,
          byteLength: uploaded.byteLength,
          uploadedById: user.id,
          uploadedByName: user.name,
        },
      });
      await tx.malpracticeCaseHistory.create({
        data: {
          caseId: id,
          action: 'EVIDENCE_UPLOADED',
          fromStatus: current.status,
          toStatus: current.status,
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          notes: dto.fileName,
          metadata: { evidenceId: row.id, fileName: dto.fileName, byteLength: uploaded.byteLength } as Prisma.InputJsonValue,
        },
      });
      return row;
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPLOAD_MALPRACTICE_EVIDENCE',
      module: 'Examinations',
      entityId: id,
      details: `Evidence "${dto.fileName}" uploaded to malpractice case ${current.caseReference}`,
    });
    return evidence;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('malpractice-cases/:id/evidence/:evidenceId/access-url')
  async evidenceAccessUrl(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('evidenceId') evidenceId: string) {
    const current = await this.prisma.malpracticeCase.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Malpractice case not found');
    this.assertCanView(user, current);
    const evidence = await this.prisma.malpracticeCaseEvidence.findUnique({ where: { id: evidenceId } });
    if (!evidence || evidence.caseId !== id) throw new NotFoundException('Evidence not found for this case');
    const url = await this.storage.getSignedUrl(evidence.storageUri, 300);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ACCESS_MALPRACTICE_EVIDENCE',
      module: 'Examinations',
      entityId: id,
      details: `Signed access URL issued for evidence "${evidence.fileName}" on case ${current.caseReference}`,
    });
    return { url, expiresInSeconds: 300, fileName: evidence.fileName };
  }
}
