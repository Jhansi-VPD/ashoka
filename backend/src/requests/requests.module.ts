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
import { buildCertificatePdf, buildPdfDocument } from '../common/pdf.util';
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
  @IsOptional() @IsInt() fileSizeKb?: number;
  @IsOptional() @IsString() fileType?: string;
  @IsString() contentBase64!: string;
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
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() fileName?: string;
  @IsOptional() @IsString() mimeType?: string;
  @IsOptional() @IsString() contentBase64?: string;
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

class RevokeCertificateDto {
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsString() replacedByCertId?: string;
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
    const condReqNotif = await this.prisma.notification.create({
      data: {
        title: 'New Attendance Condonation Request',
        message: `${user.name} submitted an attendance condonation request (${dto.reason}).`,
        type: NotificationType.EXAM,
        targetRoles: [UserRole.SUPER_ADMIN, UserRole.EXAMINATION],
        targetExamId: examId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(condReqNotif.id);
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

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('requests')
  listRequests(@Query('type') type?: StudentRequestType, @Query('status') status?: ApprovalStatus) {
    if (type !== undefined && !Object.values(StudentRequestType).includes(type)) {
      throw new BadRequestException(`Invalid request type filter: ${type}`);
    }
    if (status !== undefined && !Object.values(ApprovalStatus).includes(status)) {
      throw new BadRequestException(`Invalid request status filter: ${status}`);
    }
    return this.prisma.studentRequest.findMany({
      where: { ...(type ? { type } : {}), ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } } },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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
      const condAppNotif = await this.prisma.notification.create({
        data: {
          title: 'Attendance Condonation Request Approved',
          message: `Your attendance condonation request has been approved by ${user.name}. Clear any assigned condonation fee to confirm eligibility.`,
          type: NotificationType.EXAM,
          targetRoles: [UserRole.STUDENT],
          targetStudentId: req.studentId,
          targetExamId: examId,
          createdBy: user.name,
        },
      });
      await this.dispatcher.dispatch(condAppNotif.id);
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

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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
        if (this.prisma.condonationRequest?.findFirst) {
          const cr = await this.prisma.condonationRequest.findFirst({
            where: { studentId: req.studentId, examId, status: 'PENDING' },
            orderBy: { createdAt: 'desc' },
          });
          if (cr) {
            await this.prisma.condonationRequest.update({ where: { id: cr.id }, data: { status: 'REJECTED' } });
            await this.prisma.condonationApproval.upsert({
              where: { condonationRequestId: cr.id },
              update: {
                approved: false,
                feeClearedSnapshot: false,
                approverId: user.id,
                approverRole: user.role,
                remarks: dto.remarks ?? 'Rejected',
              },
              create: {
                condonationRequestId: cr.id,
                approved: false,
                feeClearedSnapshot: false,
                approverId: user.id,
                approverRole: user.role,
                remarks: dto.remarks ?? 'Rejected',
              },
            });
          }
        }
      }
    }

    const updated = await this.prisma.studentRequest.update({
      where: { id },
      data: { status: ApprovalStatus.REJECTED, reviewedBy: user.name, reviewedAt: new Date(), remarks: dto.remarks || 'Rejected' },
    });
    const rejNotif = await this.prisma.notification.create({
      data: {
        title: `${req.type === StudentRequestType.CONDONATION ? 'Condonation' : 'Student'} Request Rejected`,
        message: `Your ${req.type.toLowerCase()} request was rejected${dto.remarks ? `: ${dto.remarks}` : '.'}`,
        type: NotificationType.GENERAL,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: req.studentId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(rejNotif.id);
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
  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('document-requests')
  async createDocRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateDocRequestDto) {
    const req = await this.prisma.documentRequest.create({ data: { ...dto, createdBy: user.name } });
    const notif = await this.prisma.notification.create({
      data: {
        title: `Document Submission Required: ${req.title}`,
        message: `${req.description} (Deadline: ${req.deadline}, Allowed: ${req.allowedFormats})`,
        type: NotificationType.DOCUMENT,
        targetRoles: [UserRole.STUDENT],
        targetBatchId: dto.targetBatchId ?? null,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_DOCUMENT_REQUEST',
      module: 'Requests',
      entityId: req.id,
      details: `Created document request "${req.title}" (deadline=${req.deadline})`,
    });
    return req;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.STUDENT)
  @Get('document-requests')
  async listDocRequests(@CurrentUser() user: AuthUser) {
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new NotFoundException('Student profile not linked');
      const stu = await this.prisma.student.findUnique({
        where: { id: user.studentId },
        select: { batchId: true },
      });
      if (!stu) throw new NotFoundException('Student profile not found');
      return this.prisma.documentRequest.findMany({
        where: { OR: [{ targetBatchId: null }, { targetBatchId: stu.batchId }] },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const allocs = await this.prisma.facultyAllocation.findMany({
        where: { facultyId: user.facultyId, status: 'Active' },
        select: { batchId: true },
      });
      const batchIds = [...new Set(allocs.map((a) => a.batchId))];
      return this.prisma.documentRequest.findMany({
        where: {
          OR: [
            { createdBy: user.name },
            { targetBatchId: null },
            ...(batchIds.length > 0 ? [{ targetBatchId: { in: batchIds } }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
      });
    }
    return this.prisma.documentRequest.findMany({ orderBy: { createdAt: 'desc' } });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('document-requests/:id')
  async deleteDocRequest(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.documentRequest.findUnique({
      where: { id },
      include: { _count: { select: { submissions: true } } },
    });
    if (!existing) throw new NotFoundException('Document request not found');
    if (existing._count.submissions > 0) {
      throw new ConflictException(
        `Cannot delete document request "${existing.title}" because ${existing._count.submissions} student submission(s) already exist.`,
      );
    }
    await this.prisma.documentRequest.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_DOCUMENT_REQUEST',
      module: 'Requests',
      entityId: id,
      details: `Deleted document request "${existing.title}"`,
    });
    return { deleted: true };
  }

  @Roles(UserRole.STUDENT)
  @Post('document-requests/:id/submit')
  async submitDoc(@CurrentUser() user: AuthUser, @Param('id') requestId: string, @Body() dto: SubmitDocDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const docReq = await this.prisma.documentRequest.findUnique({ where: { id: requestId } });
    if (!docReq) throw new NotFoundException('Document request not found');
    if (docReq.targetBatchId) {
      const stu = await this.prisma.student.findUnique({
        where: { id: user.studentId },
        select: { batchId: true },
      });
      if (stu && stu.batchId !== docReq.targetBatchId) {
        throw new ForbiddenException('This document request is restricted to another batch');
      }
    }
    if (docReq.deadline) {
      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      if (/^\d{4}-\d{2}-\d{2}/.test(docReq.deadline) && todayIst > docReq.deadline.slice(0, 10)) {
        throw new BadRequestException(`Document submission deadline (${docReq.deadline}) has passed`);
      }
    }
    const existing = await this.prisma.studentDocumentSubmission.findUnique({
      where: { requestId_studentId: { requestId, studentId: user.studentId } },
    });
    if (existing && !existing.allowResubmit) {
      throw new ConflictException('Resubmission is disabled for this document request');
    }

    const allowedExts = docReq.allowedFormats
      .split(/[,/\s]+/)
      .map((s) => s.replace(/^\./, '').trim().toLowerCase())
      .filter(Boolean);
    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'student-documents',
      ownerId: user.studentId,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.fileType,
      maxSizeMb: docReq.maxSizeMb,
      allowedExtensions: allowedExts,
    });
    const fileSizeKb = Math.max(1, Math.ceil(uploaded.byteLength / 1024));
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
    const saved = await this.prisma.studentDocumentSubmission.upsert({
      where: { requestId_studentId: { requestId, studentId: user.studentId } },
      update: {
        fileName: dto.fileName,
        fileSizeKb,
        storageUri: uploaded.storageUri,
        version: (existing?.version ?? 1) + 1,
        reviewHistory: nextHistory,
        status: DocumentSubmissionStatus.SUBMITTED,
        submittedAt: new Date(),
      },
      create: {
        requestId,
        studentId: user.studentId,
        fileName: dto.fileName,
        fileSizeKb,
        storageUri: uploaded.storageUri,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_STUDENT_DOCUMENT',
      module: 'Requests',
      entityId: saved.id,
      details: `${dto.fileName} (${fileSizeKb} KB) uploaded for ${docReq.title}`,
    });
    return {
      ...saved,
      signedUrl: await this.storage.getSignedUrl(saved.storageUri),
    };
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('student-documents')
  async listSubmissions(@CurrentUser() user: AuthUser) {
    let where: Record<string, any> = {};
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new NotFoundException('Student profile not linked');
      where = { studentId: user.studentId };
    } else if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const allocs = await this.prisma.facultyAllocation.findMany({
        where: { facultyId: user.facultyId, status: 'Active' },
        select: { batchId: true },
      });
      const batchIds = [...new Set(allocs.map((a) => a.batchId))];
      where = {
        OR: [
          { request: { createdBy: user.name } },
          ...(batchIds.length > 0 ? [{ student: { batchId: { in: batchIds } } }] : []),
        ],
      };
    }
    const subs = await this.prisma.studentDocumentSubmission.findMany({
      where,
      include: { request: true, student: { select: { rollNumber: true, name: true, batchId: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    return Promise.all(
      subs.map(async (s) => ({
        ...s,
        signedUrl: await this.storage.getSignedUrl(s.storageUri),
      }))
    );
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Patch('student-documents/:id/review')
  async reviewDoc(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewDocDto) {
    const existing = await this.prisma.studentDocumentSubmission.findUnique({
      where: { id },
      include: { request: true, student: { select: { batchId: true } } },
    });
    if (!existing) throw new NotFoundException('Document submission not found');
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      const isCreator = existing.request.createdBy === user.name;
      const alloc = existing.student?.batchId
        ? await this.prisma.facultyAllocation.findFirst({
            where: { facultyId: user.facultyId, status: 'Active', batchId: existing.student.batchId },
            select: { id: true },
          })
        : null;
      if (!isCreator && !alloc) {
        throw new ForbiddenException('You are not authorized to review documents for this student batch');
      }
    }
    const updated = await this.prisma.studentDocumentSubmission.update({
      where: { id },
      data: {
        status: dto.status,
        remarks: dto.remarks,
        ...(dto.allowResubmit !== undefined ? { allowResubmit: dto.allowResubmit } : {}),
      },
      include: { request: true },
    });
    const notif = await this.prisma.notification.create({
      data: {
        title: `Document ${dto.status}: ${updated.request.title}`,
        message: `${updated.fileName} was marked ${dto.status}.${dto.remarks ? ` Remarks: ${dto.remarks}` : ''}`,
        type: NotificationType.DOCUMENT,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: updated.studentId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVIEW_STUDENT_DOCUMENT',
      module: 'Requests',
      entityId: id,
      details: `${updated.fileName} -> ${dto.status}`,
    });
    return updated;
  }

  // Certificates
  @Roles(UserRole.SUPER_ADMIN)
  @Get('certificates')
  async listCertificates() {
    const certs = await this.prisma.certificate.findMany({
      include: { student: { select: { id: true, rollNumber: true, name: true } } },
      orderBy: { issuedAt: 'desc' },
    });
    return Promise.all(
      certs.map(async (c) => ({
        ...c,
        signedUrl: c.storageUri ? await this.storage.getSignedUrl(c.storageUri) : null,
      }))
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('certificates')
  async issueCertificate(@CurrentUser() user: AuthUser, @Body() dto: IssueCertificateDto) {
    const stu = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
      include: { course: true, branch: true, semester: true, academicYear: true },
    });
    if (!stu) throw new NotFoundException('Student not found');
    const cleanTitle = dto.title.trim();
    const cleanType = dto.type.trim() || 'Official';
    if (cleanTitle.length < 3) {
      throw new BadRequestException('Certificate title must be at least 3 characters.');
    }
    const source = dto.source === 'Uploaded' ? 'Uploaded' : 'Template';
    const certNo = `ASH-CERT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
    let fileName = `${certNo.toLowerCase()}.pdf`;
    let storageUri = this.storage.buildPrivateUri('certificates', dto.studentId, fileName);
    if (source === 'Uploaded') {
      const rawBase64 = dto.contentBase64?.trim() ?? '';
      const rawFileName = dto.fileName?.trim() ?? '';
      if (!rawBase64 || !rawFileName) {
        throw new BadRequestException('Uploaded certificates require both a file name and file payload.');
      }
      const ext = rawFileName.split('.').pop()?.toLowerCase() ?? '';
      if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) {
        throw new BadRequestException('Certificate file must be PDF, PNG, JPG, or JPEG.');
      }
      const normalizedB64 = rawBase64.includes(',') ? rawBase64.split(',').pop() ?? '' : rawBase64;
      const estimatedBytes = Buffer.from(normalizedB64, 'base64').byteLength;
      if (estimatedBytes <= 0 || estimatedBytes > 5 * 1024 * 1024) {
        throw new BadRequestException('Uploaded certificate file must be non-empty and 5 MB or smaller.');
      }
      const uploaded = await this.storage.uploadValidatedBase64({
        folder: 'certificates',
        ownerId: dto.studentId,
        fileName: rawFileName,
        contentBase64: rawBase64,
        mimeType: dto.mimeType,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
      });
      fileName = rawFileName;
      storageUri = uploaded.storageUri;
    } else {
      const issuedDate = new Date().toISOString().slice(0, 10);
      const statusText =
        stu.status === 'ACTIVE'
          ? 'Active'
          : stu.status === 'PASSED_OUT'
            ? 'Passed Out'
            : stu.status === 'DISCONTINUED'
              ? 'Discontinued'
              : stu.status === 'SUSPENDED'
                ? 'Suspended'
                : 'Transferred';
      const pdf = buildCertificatePdf({
        certificateNo: certNo,
        title: cleanTitle,
        certificateType: cleanType,
        issuedDate,
        studentName: stu.name,
        rollNumber: stu.rollNumber,
        registrationNumber: stu.registrationNumber,
        courseName: stu.course.name,
        branchName: stu.branch.name,
        academicYearLabel: stu.academicYear.label,
        semesterLabel: stu.semester.label,
        studentStatus: statusText,
        authorizedBy: user.name,
        remarks: dto.remarks?.trim().slice(0, 260) || undefined,
      });
      await this.storage.putObject(storageUri, pdf, 'application/pdf');
    }
    const cert = await this.prisma.certificate.create({
      data: {
        studentId: dto.studentId,
        title: cleanTitle,
        type: cleanType,
        certificateNo: certNo,
        source,
        fileName,
        storageUri,
      },
      include: { student: { select: { id: true, rollNumber: true, name: true } } },
    });
    const notif = await this.prisma.notification.create({
      data: {
        title: `Certificate Issued: ${cleanTitle}`,
        message: `Certificate ${certNo} is now available in your Documents & Certificates portal.`,
        type: NotificationType.DOCUMENT,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: dto.studentId,
        createdBy: user.name,
      },
    });
    await this.dispatcher.dispatch(notif.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ISSUE_CERTIFICATE',
      module: 'Certificates',
      entityId: cert.id,
      details: `Issued ${certNo} to student ${dto.studentId}`,
    });
    return {
      ...cert,
      signedUrl: await this.storage.getSignedUrl(storageUri),
    };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('certificates/:id/revoke')
  async revokeCertificate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RevokeCertificateDto,
  ) {
    const cert = await this.prisma.certificate.findUnique({ where: { id } });
    if (!cert) throw new NotFoundException('Certificate not found');
    const updated = await this.prisma.certificate.update({
      where: { id },
      data: {
        status: dto.replacedByCertId ? 'Replaced' : 'Revoked',
        revokedAt: new Date(),
        revokedBy: user.name,
        revokeReason: dto.reason?.trim() || 'Revoked by Admin',
        ...(dto.replacedByCertId ? { replacedByCertId: dto.replacedByCertId } : {}),
      },
    });
    await this.prisma.notification.create({
      data: {
        title: `Certificate ${updated.status}: ${cert.certificateNo}`,
        message: `Certificate ${cert.title} (${cert.certificateNo}) was marked ${updated.status}. Reason: ${updated.revokeReason}`,
        type: NotificationType.DOCUMENT,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: cert.studentId,
        createdBy: user.name,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REVOKE_CERTIFICATE',
      module: 'Certificates',
      entityId: id,
      details: `${cert.certificateNo} -> ${updated.status}: ${updated.revokeReason}`,
    });
    return updated;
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
        targetRoles: [UserRole.SUPER_ADMIN, UserRole.ACCOUNTS],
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

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
  @Get('fee-extension-requests')
  listFeeExtensions(@Query('status') status?: ApprovalStatus) {
    if (status !== undefined && !Object.values(ApprovalStatus).includes(status)) {
      throw new BadRequestException(`Invalid fee extension status filter: ${status}`);
    }
    return this.prisma.feeExtensionRequest.findMany({
      where: { ...(status ? { status } : {}) },
      include: {
        student: { select: { id: true, rollNumber: true, name: true, branchId: true, semesterId: true } },
        examination: { select: { id: true, name: true, regEnd: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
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
