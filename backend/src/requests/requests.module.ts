import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApprovalStatus,
  CondonationStatus,
  DocumentSubmissionStatus,
  EligibilityStatus,
  NotificationType,
  StudentRequestType,
  UserRole,
} from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { StorageService } from '../common/storage.module';
import { CondonationService, ExaminationsModule } from '../examinations/examinations.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

class ElectiveChangeDto {
  @IsString() currentSubjectId!: string;
  @IsString() requestedSubjectId!: string;
  @IsString() reason!: string;
}

class CondonationRequestDto {
  @IsString() reason!: string;
  @IsOptional() @IsString() examId?: string;
  @IsOptional() @IsString() subjectId?: string;
}

class ReviewDecisionDto {
  @IsOptional() @IsString() remarks?: string;
}

class CreateDocRequestDto {
  @IsString() title!: string;
  @IsString() description!: string;
  @IsString() category!: string;
  @IsOptional() @IsString() subjectId?: string;
  @IsOptional() @IsString() targetBatchId?: string;
  @IsString() deadline!: string;
  @IsString() allowedFormats!: string;
  @IsOptional() @IsInt() maxSizeMb?: number;
}

class SubmitDocDto {
  @IsString() fileName!: string;
  @IsInt() fileSizeKb!: number;
}

class ReviewDocDto {
  @IsEnum(DocumentSubmissionStatus) status!: DocumentSubmissionStatus;
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsBoolean() allowResubmit?: boolean;
}

class IssueCertificateDto {
  @IsString() studentId!: string;
  @IsString() title!: string;
  @IsString() type!: string;
  @IsOptional() @IsString() source?: string;
}

class CreateFeeExtensionDto {
  @IsOptional() @IsString() examId?: string;
  @IsOptional() @IsString() feeRecordId?: string;
  @IsString() reason!: string;
  @IsString() requestedPaymentDate!: string;
}

class ReviewFeeExtensionDto {
  @IsEnum(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() extendedDeadline?: string;
  @IsOptional() @IsString() remarks?: string;
}

@ApiTags('Requests, Documents & Certificates')
@ApiBearerAuth()
@Controller()
export class RequestsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly condonation: CondonationService,
    private readonly dispatcher: NotificationDispatchService
  ) {}

  /** Single open-shortage exam for the student; ambiguous (0 or 2+) returns null. */
  private async inferShortageExamId(studentId: string, subjectId?: string): Promise<string | null> {
    const shortages = await this.prisma.eligibilityRecord.findMany({
      where: {
        studentId,
        ...(subjectId ? { subjectId } : {}),
        condonationStatus: { in: [CondonationStatus.NONE, CondonationStatus.REJECTED] },
        status: { in: [EligibilityStatus.ATTENDANCE_SHORTAGE, EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK] },
      },
      select: { examId: true },
    });
    const distinct = [...new Set(shortages.map((s) => s.examId))];
    return distinct.length === 1 ? distinct[0] : null;
  }

  @Roles(UserRole.STUDENT)
  @Post('requests/elective-change')
  createElectiveChange(@CurrentUser() user: AuthUser, @Body() dto: ElectiveChangeDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.studentRequest.create({
      data: {
        studentId: user.studentId,
        type: StudentRequestType.ELECTIVE_CHANGE,
        currentSubjectId: dto.currentSubjectId,
        requestedSubjectId: dto.requestedSubjectId,
        reason: dto.reason,
      },
    });
  }

  @Roles(UserRole.STUDENT)
  @Post('requests/condonation')
  async createCondonation(@CurrentUser() user: AuthUser, @Body() dto: CondonationRequestDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');

    let examId = dto.examId?.trim() || null;
    if (examId) {
      const exam = await this.prisma.examination.findUnique({ where: { id: examId } });
      if (!exam) throw new NotFoundException('Examination not found');
      if (!exam.condonationAllowed) {
        throw new BadRequestException('Condonation is not allowed for this examination');
      }
    } else {
      examId = await this.inferShortageExamId(user.studentId, dto.subjectId);
      if (!examId) {
        throw new BadRequestException(
          'Could not identify a unique examination with an open attendance shortage; select the examination explicitly'
        );
      }
    }

    const openShortages = await this.prisma.eligibilityRecord.findMany({
      where: {
        examId,
        studentId: user.studentId,
        ...(dto.subjectId ? { subjectId: dto.subjectId } : {}),
        condonationStatus: { in: [CondonationStatus.NONE, CondonationStatus.REJECTED] },
        status: { in: [EligibilityStatus.ATTENDANCE_SHORTAGE, EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK] },
      },
    });
    if (openShortages.length === 0) {
      throw new BadRequestException('No attendance-shortage record is open for condonation in this examination');
    }

    const request = await this.prisma.studentRequest.create({
      data: {
        studentId: user.studentId,
        type: StudentRequestType.CONDONATION,
        examId,
        subjectId: dto.subjectId,
        reason: dto.reason,
      },
    });
    if (this.prisma.condonationRequest?.create) {
      await this.prisma.condonationRequest.create({
        data: {
          studentId: user.studentId,
          examId,
          subjectId: dto.subjectId ?? null,
          eligibilityRecordId: openShortages[0].id,
          attendancePctAtReq: openShortages[0].attendancePct,
          reason: dto.reason,
          status: 'PENDING',
        },
      });
    }
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_CONDONATION_REQUEST',
      module: 'Requests',
      entityId: request.id,
      details: `Condonation requested for exam ${examId}${dto.subjectId ? ` subject ${dto.subjectId}` : ' (all shortage subjects)'}`,
    });
    return request;
  }

  @Roles(UserRole.STUDENT)
  @Get('requests/me')
  myRequests(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.studentRequest.findMany({
      where: { studentId: user.studentId },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.EXAM_ADMIN)
  @Get('requests')
  listRequests(@Query('type') type?: StudentRequestType, @Query('status') status?: ApprovalStatus) {
    return this.prisma.studentRequest.findMany({
      where: { ...(type ? { type } : {}), ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } } },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.EXAM_ADMIN)
  @Post('requests/:id/approve')
  async approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewDecisionDto) {
    const req = await this.prisma.studentRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new ConflictException('Request already processed');

    // PRD §3.1.7: approving a condonation request drives the shared eligibility engine update
    if (req.type === StudentRequestType.CONDONATION) {
      const examId = req.examId ?? (await this.inferShortageExamId(req.studentId, req.subjectId ?? undefined));
      if (!examId) {
        throw new BadRequestException('Cannot apply condonation: no examination context on this request');
      }
      const updatedEligibility = await this.condonation.approveForStudent(
        { examId, studentId: req.studentId, subjectId: req.subjectId },
        user.name
      );
      const updated = await this.prisma.studentRequest.update({
        where: { id },
        data: {
          status: ApprovalStatus.APPROVED,
          reviewedBy: user.name,
          reviewedAt: new Date(),
          remarks:
            dto.remarks ||
            `Condonation approved for ${updatedEligibility.length} subject record(s); condonation fee assignment synced in Accounts.`,
        },
      });
      if (this.prisma.condonationRequest?.findFirst) {
        const cr = await this.prisma.condonationRequest.findFirst({
          where: { studentId: req.studentId, examId, status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
        });
        if (cr) {
          await this.prisma.condonationRequest.update({ where: { id: cr.id }, data: { status: 'APPROVED' } });
          await this.prisma.condonationApproval.upsert({
            where: { condonationRequestId: cr.id },
            update: {
              approved: true,
              feeClearedSnapshot: updatedEligibility.every((e) => e.feeCleared),
              approverId: user.id,
              approverRole: user.role,
              remarks: dto.remarks ?? null,
            },
            create: {
              condonationRequestId: cr.id,
              approved: true,
              feeClearedSnapshot: updatedEligibility.every((e) => e.feeCleared),
              approverId: user.id,
              approverRole: user.role,
              remarks: dto.remarks ?? null,
            },
          });
        }
      }
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'APPROVE_STUDENT_REQUEST',
        module: 'Requests',
        entityId: id,
        details: `CONDONATION approved for student ${req.studentId} (exam ${examId})`,
      });
      return updated;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (req.type === StudentRequestType.ELECTIVE_CHANGE && req.currentSubjectId && req.requestedSubjectId) {
        const currentEnrol = await tx.studentSubjectEnrolment.findFirst({
          where: { studentId: req.studentId, subjectId: req.currentSubjectId, active: true },
        });
        if (currentEnrol) {
          await tx.studentSubjectEnrolment.update({
            where: { id: currentEnrol.id },
            data: { active: false, effectiveTo: new Date() },
          });
          await tx.studentSubjectEnrolment.create({
            data: {
              academicEnrolmentId: currentEnrol.academicEnrolmentId,
              studentId: req.studentId,
              subjectId: req.requestedSubjectId,
              enrollmentType: 'ELECTIVE',
              effectiveFrom: new Date(),
              active: true,
            },
          });
        }
      }
      return tx.studentRequest.update({
        where: { id },
        data: {
          status: ApprovalStatus.APPROVED,
          reviewedBy: user.name,
          reviewedAt: new Date(),
          remarks: dto.remarks || 'Approved with effective date; historical attendance preserved.',
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'APPROVE_STUDENT_REQUEST',
      module: 'Requests',
      entityId: id,
      details: `${req.type} approved for student ${req.studentId}`,
    });
    return updated;
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('requests/:id/reject')
  async reject(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewDecisionDto) {
    const req = await this.prisma.studentRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new ConflictException('Request already processed');

    if (req.type === StudentRequestType.CONDONATION) {
      const examId = req.examId ?? (await this.inferShortageExamId(req.studentId, req.subjectId ?? undefined));
      if (examId) {
        // no-throw when there is nothing left to reject (e.g. already approved & paid)
        await this.condonation.rejectForStudent(
          { examId, studentId: req.studentId, subjectId: req.subjectId },
          user.name
        );
      }
    }

    const updated = await this.prisma.studentRequest.update({
      where: { id },
      data: { status: ApprovalStatus.REJECTED, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks || 'Rejected' },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REJECT_STUDENT_REQUEST',
      module: 'Requests',
      entityId: id,
      details: `${req.type} rejected: ${dto.remarks || 'No reason'}`,
    });
    return updated;
  }

  // Document Requests & Submissions
  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('document-requests')
  createDocRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateDocRequestDto) {
    return this.prisma.documentRequest.create({ data: { ...dto, createdBy: user.name } });
  }

  @Get('document-requests')
  listDocRequests() {
    return this.prisma.documentRequest.findMany({ orderBy: { createdAt: 'desc' } });
  }

  @Roles(UserRole.STUDENT)
  @Post('document-requests/:id/submit')
  async submitDoc(@CurrentUser() user: AuthUser, @Param('id') requestId: string, @Body() dto: SubmitDocDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const existing = await this.prisma.studentDocumentSubmission.findUnique({
      where: { requestId_studentId: { requestId, studentId: user.studentId } },
    });
    const storageUri = this.storage.buildPrivateUri('student-documents', user.studentId, dto.fileName);
    const nextHistory = existing
      ? [
          ...(Array.isArray(existing.reviewHistory) ? (existing.reviewHistory as object[]) : []),
          {
            version: existing.version,
            fileName: existing.fileName,
            status: existing.status,
            remarks: existing.remarks ?? null,
            submittedAt: existing.submittedAt,
          },
        ]
      : [];
    return this.prisma.studentDocumentSubmission.upsert({
      where: { requestId_studentId: { requestId, studentId: user.studentId } },
      update: {
        fileName: dto.fileName,
        fileSizeKb: dto.fileSizeKb,
        storageUri,
        version: (existing?.version ?? 1) + 1,
        reviewHistory: nextHistory,
        status: DocumentSubmissionStatus.SUBMITTED,
        submittedAt: new Date(),
      },
      create: { requestId, studentId: user.studentId, fileName: dto.fileName, fileSizeKb: dto.fileSizeKb, storageUri },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('student-documents')
  async listSubmissions(@CurrentUser() user: AuthUser) {
    const subs = await this.prisma.studentDocumentSubmission.findMany({
      where: user.role === UserRole.STUDENT && user.studentId ? { studentId: user.studentId } : {},
      include: { request: true, student: { select: { rollNumber: true, name: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    return Promise.all(
      subs.map(async (s) => ({
        ...s,
        signedUrl: await this.storage.getSignedUrl(s.storageUri),
      }))
    );
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('student-documents/:id/review')
  reviewDoc(@Param('id') id: string, @Body() dto: ReviewDocDto) {
    return this.prisma.studentDocumentSubmission.update({
      where: { id },
      data: {
        status: dto.status,
        remarks: dto.remarks,
        ...(dto.allowResubmit !== undefined ? { allowResubmit: dto.allowResubmit } : {}),
      },
    });
  }

  // Certificates
  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('certificates')
  async issueCertificate(@CurrentUser() user: AuthUser, @Body() dto: IssueCertificateDto) {
    const certNo = `ASH-CERT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
    const fileName = `${certNo.toLowerCase()}.pdf`;
    const storageUri = this.storage.buildPrivateUri('certificates', dto.studentId, fileName);
    const cert = await this.prisma.certificate.create({
      data: {
        studentId: dto.studentId,
        title: dto.title,
        type: dto.type,
        certificateNo: certNo,
        source: dto.source || 'Template',
        fileName,
        storageUri,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ISSUE_CERTIFICATE',
      module: 'Certificates',
      entityId: cert.id,
      details: `Issued ${certNo} to student ${dto.studentId}`,
    });
    return cert;
  }

  @Roles(UserRole.STUDENT)
  @Get('certificates/me')
  async myCertificates(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const certs = await this.prisma.certificate.findMany({
      where: { studentId: user.studentId },
      orderBy: { issuedAt: 'desc' },
    });
    return Promise.all(
      certs.map(async (c) => ({
        ...c,
        signedUrl: c.storageUri ? await this.storage.getSignedUrl(c.storageUri) : null,
      }))
    );
  }

  // Stage 2: Fee Payment Extension Requests (Student -> Admin Review; approval extends deadline without falsely clearing eligibility!)
  @Roles(UserRole.STUDENT)
  @Post('fee-extension-requests')
  async createFeeExtension(@CurrentUser() user: AuthUser, @Body() dto: CreateFeeExtensionDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const feeRecords = await this.prisma.studentFeeRecord.findMany({
      where: {
        studentId: user.studentId,
        ...(dto.feeRecordId ? { id: dto.feeRecordId } : {}),
        outstandingPaise: { gt: 0 },
      },
    });
    const outstandingPaise = feeRecords.reduce((sum, f) => sum + f.outstandingPaise, 0);
    if (outstandingPaise <= 0) {
      throw new BadRequestException('No outstanding fee balance requiring a payment extension');
    }

    const created = await this.prisma.feeExtensionRequest.create({
      data: {
        studentId: user.studentId,
        examId: dto.examId ?? null,
        feeRecordId: dto.feeRecordId ?? feeRecords[0]?.id ?? null,
        outstandingPaise,
        reason: dto.reason,
        requestedPaymentDate: dto.requestedPaymentDate,
        status: ApprovalStatus.PENDING,
      },
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        examination: { select: { id: true, name: true } },
      },
    });

    const notif = await this.prisma.notification.create({
      data: {
        title: 'Fee Payment Extension Request Submitted',
        message: `${created.student.rollNumber} (${created.student.name}) requested a fee payment extension until ${dto.requestedPaymentDate} (Rs ${Math.round(outstandingPaise / 100)} outstanding).`,
        type: NotificationType.FEE,
        targetRoles: [UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.ACCOUNTS],
        targetExamId: dto.examId ?? null,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_FEE_EXTENSION_REQUEST',
      module: 'Requests',
      entityId: created.id,
      details: `Requested payment extension to ${dto.requestedPaymentDate} for Rs ${Math.round(outstandingPaise / 100)}`,
    });
    return created;
  }

  @Roles(UserRole.STUDENT)
  @Get('fee-extension-requests/me')
  myFeeExtensions(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.feeExtensionRequest.findMany({
      where: { studentId: user.studentId },
      include: { examination: { select: { id: true, name: true, regEnd: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
  @Get('fee-extension-requests')
  listFeeExtensions(@Query('status') status?: ApprovalStatus) {
    return this.prisma.feeExtensionRequest.findMany({
      where: { ...(status ? { status } : {}) },
      include: {
        student: { select: { id: true, rollNumber: true, name: true, branchId: true, semesterId: true } },
        examination: { select: { id: true, name: true, regEnd: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post('fee-extension-requests/:id/review')
  async reviewFeeExtension(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewFeeExtensionDto) {
    const req = await this.prisma.feeExtensionRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Fee extension request not found');
    if (req.status !== ApprovalStatus.PENDING) {
      throw new ConflictException(`Fee extension request already ${req.status.toLowerCase()}`);
    }

    const approved = dto.decision === 'APPROVED';
    const effectiveDeadline = approved ? (dto.extendedDeadline || req.requestedPaymentDate) : null;
    // Note: approving an extension sets an extended deadline only — fee clearance stays false until Accounts confirms full payment.
    const updated = await this.prisma.feeExtensionRequest.update({
      where: { id },
      data: {
        status: approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
        extendedDeadline: effectiveDeadline,
        reviewRemarks: dto.remarks ?? (approved ? `Extended deadline to ${effectiveDeadline}` : 'Rejected by Admin'),
        reviewedBy: user.name,
        reviewedAt: new Date(),
      },
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        examination: { select: { id: true, name: true } },
      },
    });

    const notif = await this.prisma.notification.create({
      data: {
        title: approved ? 'Fee Payment Extension Approved' : 'Fee Payment Extension Rejected',
        message: approved
          ? `Your fee payment extension is approved until ${effectiveDeadline}. Complete payment before final hall-ticket verification to confirm eligibility.`
          : `Your fee payment extension request was rejected${dto.remarks ? `: ${dto.remarks}` : ''}.`,
        type: NotificationType.FEE,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: req.studentId,
        targetExamId: req.examId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: approved ? 'APPROVE_FEE_EXTENSION' : 'REJECT_FEE_EXTENSION',
      module: 'Requests',
      entityId: id,
      details: approved
        ? `Extended deadline to ${effectiveDeadline}; fee clearance remains pending payment`
        : `Rejected: ${dto.remarks || 'No remarks'}`,
    });
    return updated;
  }
}

@Module({ imports: [ExaminationsModule, NotificationsModule], controllers: [RequestsController] })
export class RequestsModule {}
