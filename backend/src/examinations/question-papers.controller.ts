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
import { NotificationType, Prisma, QuestionPaperStatus, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { IsArray, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P5-01 Question Paper Security & Moderation.
 *
 * Roles/workflows are derived from existing precedents (no PRD section defines
 * question-paper moderation):
 * - Setter: FACULTY with an active FacultyAllocation for the subject (same
 *   allocation rule as faculty marks entry), or EXAMINATION/SUPER_ADMIN staff.
 * - Moderator: EXAMINATION (Controller), mirroring timetable-version review.
 * - Final approval/rejection: SUPER_ADMIN, mirroring result approval/publication
 *   where the Admin holds final authority.
 * Files are stored only via the existing private StorageService; clients never
 * receive storage URIs or credentials — download/view goes through a short-lived
 * signed URL issued here after an authorization check, and is audit-logged.
 */

class CreateQuestionPaperDto {
  @IsString() @IsNotEmpty() subjectId!: string;
  @IsOptional() @IsString() slotId?: string;
  @IsOptional() @IsString() title?: string;
}

class UploadQuestionPaperVersionDto {
  @IsString() @IsNotEmpty() fileName!: string;
  @IsString() @IsNotEmpty() contentBase64!: string;
  @IsOptional() @IsString() mimeType?: string;
  // Optional setter-declared blueprint: [{ questionNo, marks, coCode?, bloomLevel? }].
  // Items are re-validated and sanitized in the handler before storage.
  @IsOptional() @IsArray() blueprint?: unknown[];
}

class AssignSetterDto {
  @IsString() @IsNotEmpty() facultyId!: string;
}

class TransitionQuestionPaperDto {
  @IsEnum(QuestionPaperStatus) toStatus!: QuestionPaperStatus;
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() notes?: string;
}

const PAPER_INCLUDE = {
  subject: { select: { id: true, code: true, name: true } },
  slot: { select: { id: true, date: true, shift: true, subjectId: true } },
  setterFaculty: { select: { id: true, name: true, facultyCode: true } },
  // storageUri deliberately excluded: clients only ever receive short-lived
  // signed URLs from the access-url endpoint.
  versions: {
    orderBy: { versionNumber: 'desc' as const },
    select: {
      id: true, paperId: true, versionNumber: true, fileName: true, contentType: true,
      byteLength: true, checksumSha256: true, status: true, remarks: true, blueprint: true,
      submittedById: true, submittedByName: true, submittedAt: true,
      reviewedById: true, reviewedByName: true, reviewedAt: true,
      approvedById: true, approvedByName: true, approvedAt: true,
      rejectedReason: true, createdById: true, createdByName: true,
      createdAt: true, updatedAt: true,
    },
  },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.QuestionPaperInclude;

const ALLOWED_TRANSITIONS: Record<QuestionPaperStatus, QuestionPaperStatus[]> = {
  [QuestionPaperStatus.DRAFT]: [QuestionPaperStatus.SUBMITTED],
  [QuestionPaperStatus.SUBMITTED]: [QuestionPaperStatus.UNDER_REVIEW],
  [QuestionPaperStatus.UNDER_REVIEW]: [QuestionPaperStatus.APPROVED, QuestionPaperStatus.REVISION_REQUIRED, QuestionPaperStatus.REJECTED],
  [QuestionPaperStatus.REVISION_REQUIRED]: [],
  [QuestionPaperStatus.APPROVED]: [],
  [QuestionPaperStatus.REJECTED]: [],
};

// Question-paper files: documents only (existing StorageService validator still
// enforces size/MIME/PDF-signature checks on top of this allow-list).
const PAPER_FILE_EXTENSIONS = ['pdf', 'doc', 'docx', 'txt', 'rtf'];
const PAPER_MAX_SIZE_MB = 10;

type PaperScopeRow = {
  examId: string;
  setterFacultyId?: string | null;
  createdById?: string | null;
};

@Injectable()
@Controller()
@ApiTags('Question Papers')
@ApiBearerAuth()
export class QuestionPapersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private async notifyQuietly(params: {
    title: string; message: string; targetRoles: UserRole[]; targetFacultyIds?: string[]; targetExamId: string; createdBy: string;
  }): Promise<void> {
    if (!this.dispatcher) return;
    try {
      await this.dispatcher.createAndDispatch({ ...params, type: NotificationType.EXAM });
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  // Blueprint items are setter-declared labels (question number + marks with
  // optional course-outcome/Bloom tags). No institutional CO master or
  // attainment rule is assumed; only shape sanity is enforced.
  private sanitizeBlueprint(raw: unknown): Array<Record<string, unknown>> | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) throw new BadRequestException('blueprint must be an array of question items');
    if (raw.length > 200) throw new BadRequestException('blueprint cannot exceed 200 items');
    return raw.map((item, idx) => {
      if (!item || typeof item !== 'object') throw new BadRequestException(`blueprint item ${idx + 1} must be an object`);
      const row = item as Record<string, unknown>;
      const questionNo = row.questionNo;
      if (typeof questionNo !== 'string' && typeof questionNo !== 'number') {
        throw new BadRequestException(`blueprint item ${idx + 1} requires a questionNo`);
      }
      const marks = row.marks;
      if (typeof marks !== 'number' || !Number.isFinite(marks) || marks <= 0) {
        throw new BadRequestException(`blueprint item ${idx + 1} requires positive numeric marks`);
      }
      const clean: Record<string, unknown> = { questionNo: String(questionNo), marks };
      if (typeof row.coCode === 'string' && row.coCode.trim()) clean.coCode = row.coCode.trim().slice(0, 100);
      if (typeof row.bloomLevel === 'string' && row.bloomLevel.trim()) clean.bloomLevel = row.bloomLevel.trim().slice(0, 100);
      if (typeof row.unit === 'string' && row.unit.trim()) clean.unit = row.unit.trim().slice(0, 200);
      return clean;
    });
  }

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private isSetter(user: AuthUser, paper: PaperScopeRow): boolean {
    if (user.role !== UserRole.FACULTY) return false;
    if (user.facultyId && paper.setterFacultyId === user.facultyId) return true;
    return paper.createdById === user.id;
  }

  private assertCanView(user: AuthUser, paper: PaperScopeRow) {
    if (this.isStaff(user) || this.isSetter(user, paper)) return;
    throw new ForbiddenException('You do not have access to this question paper');
  }

  private visibilityWhere(user: AuthUser): Prisma.QuestionPaperWhereInput {
    if (this.isStaff(user)) return {};
    if (user.role === UserRole.FACULTY) {
      const ids = [user.facultyId, user.id].filter(Boolean) as string[];
      return {
        OR: [
          ...(user.facultyId ? [{ setterFacultyId: user.facultyId }] : []),
          { createdById: { in: ids } },
        ],
      };
    }
    throw new ForbiddenException('You do not have access to question papers');
  }

  private async assertFacultyAllocated(tx: Prisma.TransactionClient, user: AuthUser, subjectId: string, branchId: string) {
    if (user.role !== UserRole.FACULTY) return;
    if (!user.facultyId) throw new ForbiddenException('Faculty profile is not linked to this account');
    const alloc = await tx.facultyAllocation.findFirst({
      where: { facultyId: user.facultyId, subjectId, branchId, status: 'Active' },
      select: { id: true },
    });
    if (!alloc) {
      throw new ForbiddenException('Only faculty allocated to this subject may set its question paper');
    }
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/question-papers')
  async createPaper(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Body() dto: CreateQuestionPaperDto,
  ) {
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exam = await tx.examination.findUnique({
          where: { id: examId },
          select: { id: true, branchId: true },
        });
        if (!exam) throw new NotFoundException('Examination not found');
        if (!dto.subjectId?.trim()) throw new BadRequestException('subjectId is required');

        const examSubject = await tx.examinationSubject.findUnique({
          where: { examId_subjectId: { examId, subjectId: dto.subjectId } },
          select: { id: true },
        });
        if (!examSubject) throw new BadRequestException('Subject is not part of this examination');

        if (dto.slotId) {
          const slot = await tx.examTimetableSlot.findUnique({
            where: { id: dto.slotId },
            select: { id: true, examId: true, subjectId: true },
          });
          if (!slot || slot.examId !== examId) throw new BadRequestException('Timetable slot does not belong to this examination');
          if (slot.subjectId !== dto.subjectId) throw new BadRequestException('slotId does not match the given subjectId');
        }

        await this.assertFacultyAllocated(tx, user, dto.subjectId, exam.branchId);

        const paper = await tx.questionPaper.create({
          data: {
            examId,
            subjectId: dto.subjectId,
            slotId: dto.slotId ?? null,
            title: dto.title?.trim() || null,
            setterFacultyId: user.role === UserRole.FACULTY ? (user.facultyId ?? null) : null,
            status: QuestionPaperStatus.DRAFT,
            createdById: user.id,
            createdByName: user.name,
          },
        });

        await tx.questionPaperHistory.create({
          data: {
            paperId: paper.id,
            action: 'CREATED',
            toStatus: QuestionPaperStatus.DRAFT,
            actorId: user.id,
            actorName: user.name,
            actorRole: user.role,
            notes: dto.title?.trim() || null,
          },
        });

        return tx.questionPaper.findUnique({ where: { id: paper.id }, include: PAPER_INCLUDE });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'CREATE_QUESTION_PAPER', module: 'Examinations', entityId: created!.id,
        details: `Question paper created for examination ${examId}, subject ${dto.subjectId}`,
      });
      return created;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('A question paper already exists for this subject in this examination');
      }
      throw err;
    }
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/question-papers')
  async listPapers(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('status') status?: string,
    @Query('subjectId') subjectId?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (status && !Object.values(QuestionPaperStatus).includes(status as QuestionPaperStatus)) {
      throw new BadRequestException(`Invalid question paper status: ${status}`);
    }
    const and: Prisma.QuestionPaperWhereInput[] = [{ examId }, this.visibilityWhere(user)];
    if (status) and.push({ status: status as QuestionPaperStatus });
    if (subjectId) and.push({ subjectId });
    if (search?.trim()) {
      const term = search.trim();
      and.push({
        OR: [
          { title: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { subject: { code: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { subject: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { setterFaculty: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }
    return this.prisma.questionPaper.findMany({
      where: { AND: and },
      include: PAPER_INCLUDE,
      orderBy: { updatedAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/question-papers/:paperId')
  async getPaper(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('paperId') paperId: string) {
    const paper = await this.prisma.questionPaper.findUnique({ where: { id: paperId }, include: PAPER_INCLUDE });
    if (!paper || paper.examId !== examId) throw new NotFoundException('Question paper not found in this examination');
    this.assertCanView(user, paper);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'VIEW_QUESTION_PAPER', module: 'Examinations', entityId: paperId,
      details: `Question paper viewed for examination ${examId}, subject ${paper.subjectId}`,
    });
    return paper;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/question-papers/:paperId/versions')
  async uploadVersion(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('paperId') paperId: string,
    @Body() dto: UploadQuestionPaperVersionDto,
  ) {
    const paper = await this.prisma.questionPaper.findUnique({
      where: { id: paperId },
      select: { id: true, examId: true, subjectId: true, setterFacultyId: true, createdById: true, status: true },
    });
    if (!paper || paper.examId !== examId) throw new NotFoundException('Question paper not found in this examination');
    this.assertCanView(user, paper);
    if (user.role === UserRole.FACULTY && !this.isSetter(user, paper)) {
      throw new ForbiddenException('Only the question setter may upload paper versions');
    }
    if (!dto.fileName?.trim()) throw new BadRequestException('fileName is required');
    if (!dto.contentBase64?.trim()) throw new BadRequestException('File content is required');
    const blueprint = this.sanitizeBlueprint(dto.blueprint);

    // Upload first (existing validated private storage path); DB writes follow in one tx.
    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'question-papers',
      ownerId: paperId,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.mimeType,
      maxSizeMb: PAPER_MAX_SIZE_MB,
      allowedExtensions: PAPER_FILE_EXTENSIONS,
    });
    const checksumSha256 = createHash('sha256')
      .update(Buffer.from(dto.contentBase64.includes(',') && dto.contentBase64.startsWith('data:') ? dto.contentBase64.split(',').slice(1).join(',') : dto.contentBase64, 'base64'))
      .digest('hex');

    try {
      const version = await this.prisma.$transaction(async (tx) => {
        const current = await tx.questionPaperVersion.findFirst({
          where: { paperId },
          orderBy: { versionNumber: 'desc' },
        });
        if (
          current &&
          current.status !== QuestionPaperStatus.REVISION_REQUIRED &&
          current.status !== QuestionPaperStatus.REJECTED
        ) {
          throw new ConflictException(
            `A new version cannot be uploaded while the current version is ${current.status}; only initial (no version), REVISION_REQUIRED or REJECTED papers can receive a new version (resubmission always restarts review from DRAFT)`,
          );
        }
        const nextNumber = (current?.versionNumber ?? 0) + 1;
        const row = await tx.questionPaperVersion.create({
          data: {
            paperId,
            versionNumber: nextNumber,
            fileName: dto.fileName,
            storageUri: uploaded.storageUri,
            contentType: uploaded.contentType,
            byteLength: uploaded.byteLength,
            checksumSha256,
            status: QuestionPaperStatus.DRAFT,
            blueprint: blueprint ? (blueprint as Prisma.InputJsonValue) : undefined,
            createdById: user.id,
            createdByName: user.name,
          },
        });
        await tx.questionPaper.update({
          where: { id: paperId },
          data: { status: QuestionPaperStatus.DRAFT },
        });
        await tx.questionPaperHistory.create({
          data: {
            paperId,
            versionId: row.id,
            action: 'VERSION_UPLOADED',
            fromStatus: current?.status ?? null,
            toStatus: QuestionPaperStatus.DRAFT,
            actorId: user.id,
            actorName: user.name,
            actorRole: user.role,
            notes: dto.fileName,
            metadata: {
              versionNumber: nextNumber, byteLength: uploaded.byteLength, checksumSha256,
              ...(blueprint ? { blueprintItems: blueprint.length, blueprintTotalMarks: blueprint.reduce((s, i) => s + Number(i.marks), 0) } : {}),
            } as Prisma.InputJsonValue,
          },
        });
        return row;
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'UPLOAD_QUESTION_PAPER_VERSION', module: 'Examinations', entityId: paperId,
        details: `Question paper v${version.versionNumber} uploaded ("${dto.fileName}") for examination ${examId}`,
      });
      // Never return the storage URI to the client.
      const { storageUri: _hidden, ...safe } = version;
      return safe;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('A version upload for this paper is already in progress; please retry');
      }
      throw err;
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/question-papers/:paperId/assign-setter')
  async assignSetter(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('paperId') paperId: string,
    @Body() dto: AssignSetterDto,
  ) {
    if (!this.isStaff(user)) throw new ForbiddenException('Only Examination Cell staff may assign a question setter');
    const paper = await this.prisma.questionPaper.findUnique({
      where: { id: paperId },
      select: { id: true, examId: true, subjectId: true, setterFacultyId: true },
    });
    if (!paper || paper.examId !== examId) throw new NotFoundException('Question paper not found in this examination');

    const [exam, faculty] = await Promise.all([
      this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true, branchId: true, name: true } }),
      this.prisma.faculty.findUnique({ where: { id: dto.facultyId }, select: { id: true, name: true } }),
    ]);
    if (!exam) throw new NotFoundException('Examination not found');
    if (!faculty) throw new NotFoundException('Faculty not found');
    // Same allocation gate as faculty paper creation, applied to the assignee.
    const allocation = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId: dto.facultyId, subjectId: paper.subjectId, branchId: exam.branchId, status: 'Active' },
      select: { id: true },
    });
    if (!allocation) {
      throw new BadRequestException('Only faculty allocated to this subject and branch may be assigned as question setter');
    }
    if (paper.setterFacultyId === dto.facultyId) {
      throw new ConflictException('Faculty is already the assigned question setter for this paper');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.questionPaper.update({ where: { id: paperId }, data: { setterFacultyId: dto.facultyId } });
      await tx.questionPaperHistory.create({
        data: {
          paperId,
          action: 'SETTER_ASSIGNED',
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: `Setter assigned to ${faculty.name}`,
          metadata: { facultyId: dto.facultyId, previousSetterFacultyId: paper.setterFacultyId } as Prisma.InputJsonValue,
        },
      });
      return tx.questionPaper.findUnique({ where: { id: paperId }, include: PAPER_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'ASSIGN_QUESTION_SETTER', module: 'Examinations', entityId: paperId,
      details: `${faculty.name} assigned as question setter for examination ${examId}`,
    });
    await this.notifyQuietly({
      title: `Question Paper Setting Assigned: ${updated?.subject.code ?? ''}`,
      message: `You have been assigned as question paper setter for ${updated?.subject.code ?? 'a subject'} (${exam.name}). Please prepare and upload the paper version.`,
      targetRoles: [UserRole.FACULTY],
      targetFacultyIds: [dto.facultyId],
      targetExamId: examId,
      createdBy: user.name,
    });
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/question-papers/:paperId/transition')
  async transitionPaper(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('paperId') paperId: string,
    @Body() dto: TransitionQuestionPaperDto,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const paper = await tx.questionPaper.findUnique({
        where: { id: paperId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!paper || paper.examId !== examId) throw new NotFoundException('Question paper not found in this examination');
      this.assertCanView(user, paper);
      const current = paper.versions[0] ?? null;
      if (!current) throw new ConflictException('Cannot transition a question paper with no uploaded version');

      const from = current.status;
      const to = dto.toStatus;
      if (from === to) throw new ConflictException(`Question paper version is already ${to}`);
      if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
        throw new ConflictException(`Invalid question paper transition ${from} -> ${to}`);
      }

      // Role gates (precedents: timetable review by Controller; final
      // approval/publication authority rests with SUPER_ADMIN).
      if (to === QuestionPaperStatus.SUBMITTED) {
        if (!this.isStaff(user) && !this.isSetter(user, paper)) {
          throw new ForbiddenException('Only the question setter may submit this paper');
        }
      } else if (to === QuestionPaperStatus.UNDER_REVIEW || to === QuestionPaperStatus.REVISION_REQUIRED) {
        if (!this.isStaff(user)) throw new ForbiddenException('Only Examination Cell staff may review question papers');
      } else if (to === QuestionPaperStatus.APPROVED || to === QuestionPaperStatus.REJECTED) {
        if (user.role !== UserRole.SUPER_ADMIN) {
          throw new ForbiddenException('Only an authorized administrator (SUPER_ADMIN) may approve or reject a question paper');
        }
      }

      if (to === QuestionPaperStatus.REVISION_REQUIRED && !dto.remarks?.trim()) {
        throw new BadRequestException('Moderation remarks are required when requesting revision');
      }
      if (to === QuestionPaperStatus.REJECTED && !dto.remarks?.trim()) {
        throw new BadRequestException('A rejection reason is required');
      }

      const now = new Date();
      const versionData: Prisma.QuestionPaperVersionUpdateInput = { status: to };
      if (to === QuestionPaperStatus.SUBMITTED) {
        versionData.submittedById = user.id;
        versionData.submittedByName = user.name;
        versionData.submittedAt = now;
      }
      if (to === QuestionPaperStatus.UNDER_REVIEW) {
        versionData.reviewedById = user.id;
        versionData.reviewedByName = user.name;
        versionData.reviewedAt = now;
      }
      if (to === QuestionPaperStatus.APPROVED) {
        versionData.approvedById = user.id;
        versionData.approvedByName = user.name;
        versionData.approvedAt = now;
      }
      if (to === QuestionPaperStatus.REVISION_REQUIRED) versionData.remarks = dto.remarks!.trim();
      if (to === QuestionPaperStatus.REJECTED) versionData.rejectedReason = dto.remarks!.trim();

      const res = await tx.questionPaperVersion.updateMany({
        where: { id: current.id, status: from },
        data: versionData,
      });
      if (res.count !== 1) throw new ConflictException('Question paper was modified concurrently; reload and retry');

      await tx.questionPaper.update({ where: { id: paperId }, data: { status: to } });
      await tx.questionPaperHistory.create({
        data: {
          paperId,
          versionId: current.id,
          action: 'STATUS_TRANSITION',
          fromStatus: from,
          toStatus: to,
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          notes: dto.notes?.trim() || dto.remarks?.trim() || null,
          metadata: { versionNumber: current.versionNumber } as Prisma.InputJsonValue,
        },
      });
      return tx.questionPaper.findUnique({ where: { id: paperId }, include: PAPER_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'TRANSITION_QUESTION_PAPER', module: 'Examinations', entityId: paperId,
      details: `Question paper transitioned to ${dto.toStatus} for examination ${examId}`,
    });

    const subjectCode = updated!.subject?.code ?? 'question paper';
    if (dto.toStatus === QuestionPaperStatus.SUBMITTED || dto.toStatus === QuestionPaperStatus.UNDER_REVIEW) {
      await this.notifyQuietly({
        title: `Question Paper ${dto.toStatus === QuestionPaperStatus.SUBMITTED ? 'Submitted' : 'Under Review'}: ${subjectCode}`,
        message: `Question paper for ${subjectCode} is ${dto.toStatus.replace(/_/g, ' ')} and awaits moderation.`,
        targetRoles: [UserRole.EXAMINATION],
        targetExamId: examId,
        createdBy: user.name,
      });
    }
    if (updated!.setterFaculty?.id) {
      const setterNotices: Partial<Record<QuestionPaperStatus, string>> = {
        [QuestionPaperStatus.REVISION_REQUIRED]: 'revision is required',
        [QuestionPaperStatus.REJECTED]: 'was rejected',
        [QuestionPaperStatus.APPROVED]: 'was approved',
      };
      const notice = setterNotices[dto.toStatus];
      if (notice) {
        const remarks = dto.remarks?.trim();
        await this.notifyQuietly({
          title: `Question Paper ${notice}: ${subjectCode}`,
          message: `Your question paper for ${subjectCode} ${notice}${remarks ? `. Remarks: ${remarks}` : '.'}`,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [updated!.setterFaculty!.id],
          targetExamId: examId,
          createdBy: user.name,
        });
      }
    }
    return updated;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/question-papers/:paperId/versions/:versionId/access-url')
  async versionAccessUrl(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('paperId') paperId: string,
    @Param('versionId') versionId: string,
    @Query('disposition') disposition?: string,
  ) {
    const paper = await this.prisma.questionPaper.findUnique({
      where: { id: paperId },
      select: { id: true, examId: true, setterFacultyId: true, createdById: true, subjectId: true },
    });
    if (!paper || paper.examId !== examId) throw new NotFoundException('Question paper not found in this examination');
    this.assertCanView(user, paper);
    const version = await this.prisma.questionPaperVersion.findUnique({ where: { id: versionId } });
    if (!version || version.paperId !== paperId) throw new NotFoundException('Question paper version not found for this paper');

    const mode = disposition === 'download' ? 'DOWNLOAD' : 'VIEW';
    const url = await this.storage.getSignedUrl(version.storageUri, 300);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: `${mode}_QUESTION_PAPER`, module: 'Examinations', entityId: paperId,
      details: `Signed ${mode.toLowerCase()} URL issued for question paper v${version.versionNumber} ("${version.fileName}") in examination ${examId}`,
    });
    return { url, expiresInSeconds: 300, fileName: version.fileName, versionNumber: version.versionNumber };
  }
}
