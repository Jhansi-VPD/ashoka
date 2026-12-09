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
import { MarksWorkflowStatus, NotificationType, PhotocopyRequestStatus, Prisma, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { StorageService } from '../common/storage.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P5-03 Script Photocopy Management.
 *
 * Existing evaluation stores no scanned script files (ScriptEvaluation holds
 * barcode + questionMarks JSON), so staff upload the scan during processing.
 * Eligibility derives from existing data only: a PUBLISHED MarksRecord for the
 * student/subject — scripts are never exposed before the institutionally
 * authorized release stage (result publication). No photocopy fee or request
 * window setting exists in the platform, so none is assumed: `feeReference`
 * is an optional staff-entered accounting reference, and no deadline is enforced
 * until the institution confirms one (documented open decision).
 */

class CreatePhotocopyRequestDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsString() scriptEvaluationId?: string;
  @IsOptional() @IsString() reason?: string;
}

class UploadScanDto {
  @IsString() fileName!: string;
  @IsString() contentBase64!: string;
  @IsOptional() @IsString() mimeType?: string;
  @IsOptional() @IsString() feeReference?: string;
}

class TransitionPhotocopyRequestDto {
  @IsEnum(PhotocopyRequestStatus) toStatus!: PhotocopyRequestStatus;
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() deliveryNote?: string;
  @IsOptional() @IsString() feeReference?: string;
}

// scanStorageUri deliberately excluded from every client-facing select.
const REQUEST_SELECT = {
  id: true, requestReference: true, examId: true, subjectId: true, studentId: true,
  scriptEvaluationId: true, marksRecordId: true, status: true, reason: true,
  scanFileName: true, scanContentType: true, scanByteLength: true, scanChecksumSha256: true,
  feeReference: true, reviewedById: true, reviewedByName: true, reviewedAt: true, reviewRemarks: true,
  uploadedById: true, uploadedByName: true, uploadedAt: true,
  releasedById: true, releasedByName: true, releasedAt: true, deliveryNote: true,
  createdAt: true, updatedAt: true,
  subject: { select: { id: true, code: true, name: true } },
  student: { select: { id: true, rollNumber: true, name: true } },
  scriptEvaluation: { select: { id: true, barcode: true, status: true, totalMarks: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.PhotocopyRequestSelect;

const ALLOWED_TRANSITIONS: Record<PhotocopyRequestStatus, PhotocopyRequestStatus[]> = {
  [PhotocopyRequestStatus.SUBMITTED]: [PhotocopyRequestStatus.UNDER_REVIEW],
  [PhotocopyRequestStatus.UNDER_REVIEW]: [PhotocopyRequestStatus.APPROVED, PhotocopyRequestStatus.REJECTED],
  [PhotocopyRequestStatus.APPROVED]: [PhotocopyRequestStatus.READY],
  [PhotocopyRequestStatus.READY]: [PhotocopyRequestStatus.RELEASED],
  [PhotocopyRequestStatus.RELEASED]: [],
  [PhotocopyRequestStatus.REJECTED]: [],
};
const SCAN_UPLOAD_STATES: PhotocopyRequestStatus[] = [
  PhotocopyRequestStatus.SUBMITTED,
  PhotocopyRequestStatus.UNDER_REVIEW,
  PhotocopyRequestStatus.APPROVED,
];
const SCAN_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png'];
const SCAN_MAX_SIZE_MB = 10;

@Injectable()
@Controller()
@ApiTags('Script Photocopies')
@ApiBearerAuth()
export class PhotocopiesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifier: NotificationDispatchService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private assertCanView(user: AuthUser, req: { studentId: string }) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.STUDENT && user.studentId && req.studentId === user.studentId) return;
    throw new ForbiddenException('You do not have access to this photocopy request');
  }

  private withoutScan<T extends Record<string, unknown>>(row: T): Omit<T, 'scanStorageUri'> {
    const { scanStorageUri: _hidden, ...safe } = row as T & { scanStorageUri?: string };
    return safe;
  }

  private generateReference(): string {
    return `PC-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  private async notifyStudent(req: { id: string; examId: string; requestReference: string }, title: string, message: string, createdBy: string) {
    try {
      const notif = await this.notifier.createAndDispatch({
        title, message,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.STUDENT],
        targetExamId: req.examId,
        createdBy,
      });
      const notifId = (notif as { notification?: { id?: string }; id?: string })?.notification?.id ?? (notif as { id?: string })?.id;
      if (notifId) await this.notifier.dispatch(notifId);
    } catch {
      // Notification is best-effort; the request state change already committed.
    }
  }

  @Roles(UserRole.STUDENT)
  @Post('examinations/:examId/photocopy-requests')
  async createRequest(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: CreatePhotocopyRequestDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
    if (!dto.subjectId?.trim()) throw new BadRequestException('subjectId is required');
    const studentId = user.studentId;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true } });
        if (!exam) throw new NotFoundException('Examination not found');
        const examSubject = await tx.examinationSubject.findUnique({
          where: { examId_subjectId: { examId, subjectId: dto.subjectId } },
          select: { id: true },
        });
        if (!examSubject) throw new BadRequestException('Subject is not part of this examination');

        const marks = await tx.marksRecord.findUnique({
          where: { examId_studentId_subjectId: { examId, studentId, subjectId: dto.subjectId } },
          select: { id: true, status: true },
        });
        if (!marks) {
          throw new BadRequestException('No evaluated marks record exists for this student and subject; a photocopy request requires an evaluated answer script');
        }
        if (marks.status !== MarksWorkflowStatus.PUBLISHED) {
          throw new BadRequestException('Answer scripts can be requested only after results for this subject are published');
        }

        let scriptEvaluationId: string | null = null;
        if (dto.scriptEvaluationId) {
          const script = await tx.scriptEvaluation.findUnique({
            where: { id: dto.scriptEvaluationId },
            include: { batch: { select: { examId: true, subjectId: true } } },
          });
          if (!script || script.batch.examId !== examId || script.batch.subjectId !== dto.subjectId || script.studentId !== studentId) {
            throw new BadRequestException('Answer script does not belong to this student, examination and subject');
          }
          scriptEvaluationId = script.id;
        }

        const duplicate = await tx.photocopyRequest.findFirst({
          where: { examId, studentId, subjectId: dto.subjectId, status: { not: PhotocopyRequestStatus.REJECTED } },
          select: { id: true, requestReference: true },
        });
        if (duplicate) {
          throw new ConflictException(`An open photocopy request already exists for this subject (${duplicate.requestReference})`);
        }

        let requestReference = this.generateReference();
        for (let attempt = 0; attempt < 5; attempt++) {
          const clash = await tx.photocopyRequest.findUnique({ where: { requestReference }, select: { id: true } });
          if (!clash) break;
          requestReference = this.generateReference();
          if (attempt === 4) throw new ConflictException('Could not generate a unique request reference; please retry');
        }

        const row = await tx.photocopyRequest.create({
          data: {
            requestReference, examId, subjectId: dto.subjectId, studentId,
            scriptEvaluationId, marksRecordId: marks.id,
            status: PhotocopyRequestStatus.SUBMITTED,
            reason: dto.reason?.trim() || null,
          },
        });
        await tx.photocopyRequestHistory.create({
          data: {
            requestId: row.id, action: 'REQUESTED', toStatus: PhotocopyRequestStatus.SUBMITTED,
            actorId: user.id, actorName: user.name, actorRole: user.role,
            notes: dto.reason?.trim() || null,
          },
        });
        return tx.photocopyRequest.findUnique({ where: { id: row.id }, select: REQUEST_SELECT });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'REQUEST_PHOTOCOPY', module: 'Examinations', entityId: created!.id,
        details: `Photocopy requested (${created!.requestReference}) for examination ${examId}, subject ${dto.subjectId}`,
      });
      return this.withoutScan(created!);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('An open photocopy request already exists for this subject (concurrent submission)');
      }
      throw err;
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/photocopy-requests')
  async listRequests(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('status') status?: string,
    @Query('subjectId') subjectId?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and: Prisma.PhotocopyRequestWhereInput[] = [{ examId }];
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
      and.push({ studentId: user.studentId });
    } else if (!this.isStaff(user)) {
      throw new ForbiddenException('You do not have access to photocopy requests');
    }
    if (status && Object.values(PhotocopyRequestStatus).includes(status as PhotocopyRequestStatus)) {
      and.push({ status: status as PhotocopyRequestStatus });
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
    const rows = await this.prisma.photocopyRequest.findMany({
      where: { AND: and },
      select: REQUEST_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.withoutScan(r as unknown as Record<string, unknown>));
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/photocopy-requests/:requestId')
  async getRequest(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('requestId') requestId: string) {
    const row = await this.prisma.photocopyRequest.findUnique({ where: { id: requestId }, select: REQUEST_SELECT });
    if (!row || row.examId !== examId) throw new NotFoundException('Photocopy request not found in this examination');
    this.assertCanView(user, row);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'VIEW_PHOTOCOPY_REQUEST', module: 'Examinations', entityId: requestId,
      details: `Photocopy request viewed for examination ${examId}`,
    });
    return this.withoutScan(row as unknown as Record<string, unknown>);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/photocopy-requests/:requestId/transition')
  async transitionRequest(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('requestId') requestId: string,
    @Body() dto: TransitionPhotocopyRequestDto,
  ) {
    if (user.role === UserRole.STUDENT) throw new ForbiddenException('Only examination staff may process photocopy requests');
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.photocopyRequest.findUnique({ where: { id: requestId } });
      if (!current || current.examId !== examId) throw new NotFoundException('Photocopy request not found in this examination');
      const from = current.status;
      const to = dto.toStatus;
      if (from === to) throw new ConflictException(`Photocopy request is already ${to}`);
      if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
        throw new ConflictException(`Invalid photocopy transition ${from} -> ${to}`);
      }
      if (to === PhotocopyRequestStatus.REJECTED && !dto.remarks?.trim()) {
        throw new BadRequestException('Remarks are required when rejecting a photocopy request');
      }
      if (to === PhotocopyRequestStatus.READY && !current.scanStorageUri) {
        throw new BadRequestException('A scanned answer script must be uploaded before the request can be marked READY');
      }
      if (to === PhotocopyRequestStatus.RELEASED && !current.scanStorageUri) {
        throw new BadRequestException('A scanned answer script must be uploaded before release');
      }

      const now = new Date();
      const data: Prisma.PhotocopyRequestUpdateInput = { status: to };
      if (to === PhotocopyRequestStatus.UNDER_REVIEW || to === PhotocopyRequestStatus.APPROVED || to === PhotocopyRequestStatus.REJECTED) {
        data.reviewedById = user.id;
        data.reviewedByName = user.name;
        data.reviewedAt = now;
        if (dto.remarks?.trim()) data.reviewRemarks = dto.remarks.trim();
      }
      if (to === PhotocopyRequestStatus.RELEASED) {
        data.releasedById = user.id;
        data.releasedByName = user.name;
        data.releasedAt = now;
        if (dto.deliveryNote?.trim()) data.deliveryNote = dto.deliveryNote.trim();
      }
      if (dto.feeReference?.trim()) data.feeReference = dto.feeReference.trim();

      const res = await tx.photocopyRequest.updateMany({
        where: { id: requestId, status: from },
        data,
      });
      if (res.count !== 1) throw new ConflictException('Photocopy request was modified concurrently; reload and retry');

      await tx.photocopyRequestHistory.create({
        data: {
          requestId, action: 'STATUS_TRANSITION',
          fromStatus: from, toStatus: to,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.remarks?.trim() || dto.deliveryNote?.trim() || null,
        },
      });
      return tx.photocopyRequest.findUnique({ where: { id: requestId }, select: REQUEST_SELECT });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'TRANSITION_PHOTOCOPY_REQUEST', module: 'Examinations', entityId: requestId,
      details: `Photocopy request transitioned to ${dto.toStatus} for examination ${examId}`,
    });

    if (dto.toStatus === PhotocopyRequestStatus.RELEASED) {
      await this.notifyStudent(
        updated!, 'Answer script photocopy released',
        `Your photocopy request ${updated!.requestReference} has been released. You can now view/download the scanned answer script in your dashboard.`,
        user.name,
      );
    } else if (dto.toStatus === PhotocopyRequestStatus.REJECTED) {
      await this.notifyStudent(
        updated!, 'Photocopy request update',
        `Your photocopy request ${updated!.requestReference} was rejected. ${dto.remarks?.trim() ?? ''}`.trim(),
        user.name,
      );
    }
    return this.withoutScan(updated! as unknown as Record<string, unknown>);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/photocopy-requests/:requestId/upload-scan')
  async uploadScan(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('requestId') requestId: string,
    @Body() dto: UploadScanDto,
  ) {
    if (!dto.fileName?.trim()) throw new BadRequestException('fileName is required');
    if (!dto.contentBase64?.trim()) throw new BadRequestException('File content is required');

    const current = await this.prisma.photocopyRequest.findUnique({
      where: { id: requestId },
      select: { id: true, examId: true, status: true },
    });
    if (!current || current.examId !== examId) throw new NotFoundException('Photocopy request not found in this examination');
    if (!SCAN_UPLOAD_STATES.includes(current.status)) {
      throw new ConflictException(`Scanned scripts cannot be uploaded or replaced while the request is ${current.status}`);
    }

    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'script-photocopies',
      ownerId: requestId,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.mimeType,
      maxSizeMb: SCAN_MAX_SIZE_MB,
      allowedExtensions: SCAN_EXTENSIONS,
    });
    const checksum = createHash('sha256')
      .update(Buffer.from(dto.contentBase64.includes(',') && dto.contentBase64.startsWith('data:') ? dto.contentBase64.split(',').slice(1).join(',') : dto.contentBase64, 'base64'))
      .digest('hex');

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.photocopyRequest.findUnique({ where: { id: requestId }, select: { id: true, status: true } });
      if (!row || !SCAN_UPLOAD_STATES.includes(row.status)) {
        throw new ConflictException('Scanned scripts cannot be uploaded or replaced in the current request state');
      }
      const res = await tx.photocopyRequest.updateMany({
        where: { id: requestId, status: row.status },
        data: {
          scanFileName: dto.fileName,
          scanStorageUri: uploaded.storageUri,
          scanContentType: uploaded.contentType,
          scanByteLength: uploaded.byteLength,
          scanChecksumSha256: checksum,
          uploadedById: user.id,
          uploadedByName: user.name,
          uploadedAt: new Date(),
          ...(dto.feeReference?.trim() ? { feeReference: dto.feeReference.trim() } : {}),
        },
      });
      if (res.count !== 1) throw new ConflictException('Photocopy request was modified concurrently; reload and retry');
      await tx.photocopyRequestHistory.create({
        data: {
          requestId, action: 'SCAN_UPLOADED',
          fromStatus: row.status, toStatus: row.status,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.fileName,
          metadata: { byteLength: uploaded.byteLength, checksumSha256: checksum } as Prisma.InputJsonValue,
        },
      });
      return tx.photocopyRequest.findUnique({ where: { id: requestId }, select: REQUEST_SELECT });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'UPLOAD_PHOTOCOPY_SCAN', module: 'Examinations', entityId: requestId,
      details: `Scanned answer script uploaded ("${dto.fileName}") for photocopy request in examination ${examId}`,
    });
    return this.withoutScan(updated as unknown as Record<string, unknown>);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('examinations/:examId/photocopy-requests/:requestId/scan-access-url')
  async scanAccessUrl(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('requestId') requestId: string,
    @Query('disposition') disposition?: string,
  ) {
    const row = await this.prisma.photocopyRequest.findUnique({
      where: { id: requestId },
      select: { id: true, examId: true, studentId: true, status: true, scanStorageUri: true, scanFileName: true, requestReference: true },
    });
    if (!row || row.examId !== examId) throw new NotFoundException('Photocopy request not found in this examination');
    this.assertCanView(user, row);
    if (user.role === UserRole.STUDENT && row.status !== PhotocopyRequestStatus.RELEASED) {
      throw new ForbiddenException('The scanned answer script is not available to students until the request is RELEASED');
    }
    if (!row.scanStorageUri) throw new ConflictException('No scanned answer script has been uploaded for this request yet');
    const mode = disposition === 'download' ? 'DOWNLOAD' : 'VIEW';
    const url = await this.storage.getSignedUrl(row.scanStorageUri, 300);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: `${mode}_PHOTOCOPY_SCAN`, module: 'Examinations', entityId: requestId,
      details: `Signed ${mode.toLowerCase()} URL issued for photocopy scan on request ${row.requestReference}`,
    });
    return { url, expiresInSeconds: 300, fileName: row.scanFileName ?? 'answer-script' };
  }
}
