import {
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
import { ApprovalStatus, DocumentSubmissionStatus, StudentRequestType, UserRole } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

class ElectiveChangeDto {
  @IsString() currentSubjectId!: string;
  @IsString() requestedSubjectId!: string;
  @IsString() reason!: string;
}

class CondonationRequestDto {
  @IsString() reason!: string;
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

@ApiTags('Requests, Documents & Certificates')
@ApiBearerAuth()
@Controller()
export class RequestsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService
  ) {}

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
  createCondonation(@CurrentUser() user: AuthUser, @Body() dto: CondonationRequestDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.studentRequest.create({
      data: {
        studentId: user.studentId,
        type: StudentRequestType.CONDONATION,
        reason: dto.reason,
      },
    });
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('requests')
  listRequests(@Query('type') type?: StudentRequestType, @Query('status') status?: ApprovalStatus) {
    return this.prisma.studentRequest.findMany({
      where: { ...(type ? { type } : {}), ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } } },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('requests/:id/approve')
  async approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewDecisionDto) {
    const req = await this.prisma.studentRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new ConflictException('Request already processed');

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
}

@Module({ controllers: [RequestsController] })
export class RequestsModule {}
