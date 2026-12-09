import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AssignmentEvaluationStatus,
  AssignmentStatus,
  AssignmentSubmissionStatus,
  NotificationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import {
  ALLOWED_ASSIGNMENT_EXTENSIONS,
  computeInternalAssessmentSummary,
  evaluateSubmissionWindow,
  validateAssignmentFileUpload,
} from '../common/domain.util';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateComponentDto {
  @IsString() subjectId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsString() academicYearId?: string;
  @IsString() name!: string;
  @IsString() componentType!: string;
  @IsInt() @Min(1) @Max(200) maxMarks!: number;
  @IsOptional() @IsNumber() @Min(1) @Max(100) weightagePct?: number;
}

class ImportInternalEntryDto {
  @IsString() componentId!: string;
  @IsString() studentId!: string;
  @IsString() subjectId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsString() sourceAssignmentId?: string;
  @IsNumber() @Min(1) maxMarks!: number;
  @IsNumber() @Min(0) marksAwarded!: number;
  @IsOptional() @IsString() remarks?: string;
}

class CreateAssignmentDto {
  @IsString() title!: string;
  @IsString() description!: string;
  @IsString() subjectId!: string;
  @IsString() batchId!: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
  @IsInt() @Min(1) @Max(200) maxMarks!: number;
  @IsString() assignedDate!: string;
  @IsString() dueDate!: string;
  @IsOptional() @IsArray() allowedFileTypes?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(50) maxFileSizeMb?: number;
  @IsOptional() @IsBoolean() allowResubmission?: boolean;
  @IsOptional() @IsBoolean() allowLateSubmission?: boolean;
  @IsOptional() @IsArray() selectedStudentIds?: string[];
  @IsOptional() @IsString() attachmentFileName?: string;
  @IsOptional() @IsString() attachmentFileType?: string;
  @IsOptional() @IsString() attachmentContentBase64?: string;
  @IsOptional() @IsBoolean() publishNow?: boolean;
}

class UpdateAssignmentDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(200) maxMarks?: number;
  @IsOptional() @IsArray() selectedStudentIds?: string[];
}

class PublishAssignmentDto {
  @IsOptional() @IsArray() selectedStudentIds?: string[];
}

class SubmitAssignmentDto {
  @IsString() fileName!: string;
  @IsOptional() @IsString() fileType?: string;
  @IsOptional() @IsInt() @Min(1) fileSizeBytes?: number;
  @IsString() contentBase64!: string;
}

class GrantExtensionDto {
  @IsString() studentId!: string;
  @IsString() extendedDeadline!: string;
  @IsString() extensionReason!: string;
}

class EnterEvaluationDto {
  @IsString() studentId!: string;
  @IsOptional() @IsString() submissionId?: string;
  @IsNumber() @Min(0) marksAwarded!: number;
  @IsOptional() @IsString() feedback?: string;
  @IsOptional() @IsString() changeReason?: string;
}

class UpdateEvaluationDto {
  @IsNumber() @Min(0) marksAwarded!: number;
  @IsOptional() @IsString() feedback?: string;
  @IsOptional() @IsString() changeReason?: string;
}

@Injectable()
export class InternalAssessmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  async recalculateForStudentSubject(
    studentId: string,
    subjectId: string,
    semesterId: string,
    actorName: string,
    reason: string
  ) {
    const [components, rule, entries] = await Promise.all([
      this.prisma.internalAssessmentComponent.findMany({ where: { subjectId, semesterId } }),
      this.prisma.internalAssessmentRule.findFirst({ where: { isActive: true, OR: [{ subjectId }, { subjectId: null }] } }),
      this.prisma.internalAssessmentEntry.findMany({ where: { studentId, subjectId, semesterId } }),
    ]);

    const summary = computeInternalAssessmentSummary(components, entries, rule?.calculationMethod ?? 'SUM_CAPPED');
    const prev = await this.prisma.internalAssessmentResult.findUnique({
      where: { studentId_subjectId_semesterId: { studentId, subjectId, semesterId } },
    });

    const result = await this.prisma.internalAssessmentResult.upsert({
      where: { studentId_subjectId_semesterId: { studentId, subjectId, semesterId } },
      update: {
        totalMarks: summary.totalMarks,
        maxMarks: summary.maxMarks,
        breakdownJson: summary.breakdown as unknown as Prisma.InputJsonValue,
        calculatedAt: new Date(),
      },
      create: {
        studentId,
        subjectId,
        semesterId,
        totalMarks: summary.totalMarks,
        maxMarks: summary.maxMarks,
        breakdownJson: summary.breakdown as unknown as Prisma.InputJsonValue,
      },
    });

    if (!prev || prev.totalMarks !== summary.totalMarks) {
      await this.prisma.internalAssessmentHistory.create({
        data: {
          resultId: result.id,
          studentId,
          subjectId,
          previousTotal: prev?.totalMarks ?? 0,
          updatedTotal: summary.totalMarks,
          changeReason: reason,
          changedBy: actorName,
        },
      });
    }

    return result;
  }

  async syncAssessmentToInternalAssessment(assessmentId: string, actorName: string, reason: string) {
    const assessment = await this.prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: { subject: true, marks: true },
    });
    if (!assessment || !assessment.subject) return null;

    const semesterId = assessment.subject.semesterId;
    const compName = assessment.title.trim();
    const existingComp = await this.prisma.internalAssessmentComponent.findUnique({
      where: { subjectId_semesterId_name: { subjectId: assessment.subjectId, semesterId, name: compName } },
    });
    const currentYear = existingComp
      ? null
      : (await this.prisma.academicYear.findFirst({ where: { isCurrent: true } })) ??
        (await this.prisma.academicYear.findFirst());

    const component = existingComp
      ? await this.prisma.internalAssessmentComponent.update({
          where: { id: existingComp.id },
          data: {
            componentType: assessment.type.toUpperCase(),
            maxMarks: assessment.maxMarks,
            weightagePct: assessment.weightagePct,
          },
        })
      : await this.prisma.internalAssessmentComponent.create({
          data: {
            subjectId: assessment.subjectId,
            semesterId,
            academicYearId: currentYear?.id ?? null,
            name: compName,
            componentType: assessment.type.toUpperCase(),
            maxMarks: assessment.maxMarks,
            weightagePct: assessment.weightagePct,
            createdBy: actorName,
          },
        });

    for (const mark of assessment.marks) {
      const flagged = Boolean(mark.isAbsent || mark.isMalpractice || mark.isWithheld);
      const awarded = flagged
        ? 0
        : Math.min(component.maxMarks, Math.max(0, Math.round(((mark.marksObtained ?? 0) * 100)) / 100));

      const existingManual = await this.prisma.internalAssessmentEntry.findFirst({
        where: {
          componentId: component.id,
          studentId: mark.studentId,
          sourceAssignmentId: null,
        },
      });
      if (existingManual) {
        await this.prisma.internalAssessmentEntry.update({
          where: { id: existingManual.id },
          data: {
            subjectId: assessment.subjectId,
            semesterId,
            maxMarks: component.maxMarks,
            marksAwarded: awarded,
            remarks: mark.remarks ?? reason,
            updatedBy: actorName,
          },
        });
      } else {
        await this.prisma.internalAssessmentEntry.create({
          data: {
            componentId: component.id,
            studentId: mark.studentId,
            subjectId: assessment.subjectId,
            semesterId,
            sourceAssignmentId: null,
            maxMarks: component.maxMarks,
            marksAwarded: awarded,
            remarks: mark.remarks ?? reason,
            updatedBy: actorName,
          },
        });
      }

      await this.recalculateForStudentSubject(mark.studentId, assessment.subjectId, semesterId, actorName, reason);
    }

    return { componentId: component.id, syncedCount: assessment.marks.length };
  }

  async syncAssignmentMarkIdempotent(dto: ImportInternalEntryDto, actorName: string) {
    if (dto.marksAwarded < 0 || dto.marksAwarded > dto.maxMarks) {
      throw new BadRequestException(`Marks must be between 0 and ${dto.maxMarks}`);
    }
    if (!dto.sourceAssignmentId) {
      const existingManual = await this.prisma.internalAssessmentEntry.findFirst({
        where: {
          componentId: dto.componentId,
          studentId: dto.studentId,
          sourceAssignmentId: null,
        },
      });
      if (existingManual) {
        throw new ConflictException(
          'Duplicate manual internal assessment entry already exists for this component and student'
        );
      }
    }
    const existing = dto.sourceAssignmentId
      ? await this.prisma.internalAssessmentEntry.findFirst({
          where: {
            studentId: dto.studentId,
            subjectId: dto.subjectId,
            semesterId: dto.semesterId,
            sourceAssignmentId: dto.sourceAssignmentId,
          },
        })
      : null;

    let entry;
    try {
      entry = existing
        ? await this.prisma.internalAssessmentEntry.update({
            where: { id: existing.id },
            data: {
              componentId: dto.componentId,
              maxMarks: dto.maxMarks,
              marksAwarded: dto.marksAwarded,
              remarks: dto.remarks,
              updatedBy: actorName,
            },
          })
        : await this.prisma.internalAssessmentEntry.create({
            data: {
              componentId: dto.componentId,
              studentId: dto.studentId,
              subjectId: dto.subjectId,
              semesterId: dto.semesterId,
              sourceAssignmentId: dto.sourceAssignmentId ?? null,
              maxMarks: dto.maxMarks,
              marksAwarded: dto.marksAwarded,
              remarks: dto.remarks,
              updatedBy: actorName,
            },
          });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          'Duplicate internal assessment entry violates uniqueness constraint for this component and student'
        );
      }
      throw err;
    }

    const result = await this.recalculateForStudentSubject(
      dto.studentId,
      dto.subjectId,
      dto.semesterId,
      actorName,
      dto.sourceAssignmentId ? `Synced assignment ${dto.sourceAssignmentId}` : 'Created manual component marks'
    );
    return { entry, result };
  }
}

@ApiTags('Internal Assessment')
@ApiBearerAuth()
@Controller('internal-assessment')
export class InternalAssessmentController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly iaService: InternalAssessmentService,
    private readonly audit: AuditService
  ) {}

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.STUDENT)
  @Get('subjects/:id/components')
  getSubjectComponents(@Param('id') subjectId: string, @Query('semesterId') semesterId?: string) {
    return this.prisma.internalAssessmentComponent.findMany({
      where: { subjectId, ...(semesterId ? { semesterId } : {}) },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('subjects/:id/results')
  getSubjectIaResults(@Param('id') subjectId: string, @Query('semesterId') semesterId?: string) {
    return this.prisma.internalAssessmentResult.findMany({
      where: { subjectId, ...(semesterId ? { semesterId } : {}) },
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
      orderBy: { calculatedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('components')
  async createComponent(@CurrentUser() user: AuthUser, @Body() dto: CreateComponentDto) {
    const created = await this.prisma.internalAssessmentComponent.create({
      data: {
        subjectId: dto.subjectId,
        semesterId: dto.semesterId,
        academicYearId: dto.academicYearId,
        name: dto.name.trim(),
        componentType: dto.componentType.toUpperCase(),
        maxMarks: dto.maxMarks,
        weightagePct: dto.weightagePct ?? 100,
        createdBy: user.name,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_IA_COMPONENT',
      module: 'InternalAssessment',
      entityId: created.id,
      details: `${created.name} (${created.componentType}, max ${created.maxMarks})`,
    });
    return created;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Post('entries/import-assignment-marks')
  async importAssignmentMarks(@CurrentUser() user: AuthUser, @Body() dto: ImportInternalEntryDto) {
    const res = await this.iaService.syncAssignmentMarkIdempotent(dto, user.name);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SYNC_IA_ENTRY',
      module: 'InternalAssessment',
      entityId: res.entry.id,
      details: `Student ${dto.studentId}, Subject ${dto.subjectId}: ${dto.marksAwarded}/${dto.maxMarks}`,
    });
    return res;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('students/:id/summary')
  async getStudentSummary(@Param('id') studentId: string) {
    const [results, entries] = await Promise.all([
      this.prisma.internalAssessmentResult.findMany({
        where: { studentId },
        include: { subject: true, semester: true },
      }),
      this.prisma.internalAssessmentEntry.findMany({
        where: { studentId },
        include: { component: true, sourceAssignment: { select: { id: true, title: true } } },
      }),
    ]);
    return { studentId, results, entries };
  }
}

@ApiTags('Assignments')
@ApiBearerAuth()
@Controller()
export class AssignmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly iaService: InternalAssessmentService,
    private readonly storage: StorageService,
    private readonly audit: AuditService
  ) {}

  private async validateFacultyAllocation(facultyId: string, subjectId: string, batchId: string) {
    const alloc = await this.prisma.facultyAllocation.findFirst({
      where: { facultyId, subjectId, batchId, status: 'Active' },
    });
    if (!alloc) throw new ForbiddenException('You are not allocated to this subject and batch');
    return alloc;
  }

  private async validateIaComponent(componentId: string, subjectId: string, semesterId: string, maxMarks: number) {
    const comp = await this.prisma.internalAssessmentComponent.findUnique({ where: { id: componentId } });
    if (!comp) throw new NotFoundException('Selected internal assessment component not found');
    if (comp.subjectId !== subjectId || comp.semesterId !== semesterId) {
      throw new BadRequestException('Selected internal assessment component does not match subject and semester');
    }
    if (maxMarks > comp.maxMarks) {
      throw new BadRequestException(`Assignment max marks (${maxMarks}) exceeds component limit (${comp.maxMarks})`);
    }
    return comp;
  }

  private async assignRecipients(tx: Prisma.TransactionClient, assignmentId: string, batchId: string, subjectId: string, selectedStudentIds?: string[]) {
    const enrolled = await tx.student.findMany({
      where: {
        batchId,
        status: 'ACTIVE',
        subjectEnrolments: { some: { subjectId, active: true } },
        ...(selectedStudentIds && selectedStudentIds.length > 0 ? { id: { in: selectedStudentIds } } : {}),
      },
      select: { id: true },
    });
    for (const s of enrolled) {
      await tx.assignmentRecipient.upsert({
        where: { assignmentId_studentId: { assignmentId, studentId: s.id } },
        update: {},
        create: { assignmentId, studentId: s.id, submissionStatus: AssignmentSubmissionStatus.ASSIGNED },
      });
    }
    return enrolled.length;
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments')
  async createAssignment(@CurrentUser() user: AuthUser, @Body() dto: CreateAssignmentDto) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    await this.validateFacultyAllocation(user.facultyId, dto.subjectId, dto.batchId);
    if (dto.internalAssessmentComponentId) {
      await this.validateIaComponent(dto.internalAssessmentComponentId, dto.subjectId, dto.semesterId, dto.maxMarks);
    }

    const uploadedAttachment =
      dto.attachmentFileName && dto.attachmentContentBase64
        ? await this.storage.uploadValidatedBase64({
            folder: 'assignment-materials',
            ownerId: user.facultyId,
            fileName: dto.attachmentFileName,
            contentBase64: dto.attachmentContentBase64,
            mimeType: dto.attachmentFileType,
            maxSizeMb: dto.maxFileSizeMb ?? 10,
          })
        : null;
    if (dto.attachmentFileName && !uploadedAttachment) {
      throw new BadRequestException('Attachment file bytes (attachmentContentBase64) are required');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const assignment = await tx.assignment.create({
        data: {
          title: dto.title.trim(),
          description: dto.description.trim(),
          subjectId: dto.subjectId,
          batchId: dto.batchId,
          facultyId: user.facultyId!,
          academicYearId: dto.academicYearId,
          semesterId: dto.semesterId,
          internalAssessmentComponentId: dto.internalAssessmentComponentId,
          maxMarks: dto.maxMarks,
          assignedDate: dto.assignedDate,
          dueDate: dto.dueDate,
          allowedFileTypes:
            dto.allowedFileTypes && dto.allowedFileTypes.length > 0
              ? dto.allowedFileTypes
              : ALLOWED_ASSIGNMENT_EXTENSIONS,
          maxFileSizeMb: dto.maxFileSizeMb ?? 10,
          allowResubmission: dto.allowResubmission ?? true,
          allowLateSubmission: dto.allowLateSubmission ?? true,
          status: dto.publishNow ? AssignmentStatus.PUBLISHED : AssignmentStatus.DRAFT,
        },
      });
      if (uploadedAttachment && dto.attachmentFileName) {
        await tx.assignmentAttachment.create({
          data: {
            assignmentId: assignment.id,
            fileName: dto.attachmentFileName,
            storageKey: uploadedAttachment.storageUri,
            fileType: uploadedAttachment.contentType,
            fileSizeBytes: uploadedAttachment.byteLength,
          },
        });
      }
      await this.assignRecipients(tx, assignment.id, dto.batchId, dto.subjectId, dto.selectedStudentIds);
      if (dto.publishNow) {
        await tx.assignmentNotification.create({
          data: {
            assignmentId: assignment.id,
            title: `New Assignment: ${assignment.title}`,
            message: `Due on ${assignment.dueDate} (${assignment.maxMarks} marks)`,
          },
        });
        await tx.notification.create({
          data: {
            title: `New Assignment Published: ${assignment.title}`,
            message: `Submission deadline: ${assignment.dueDate}. Maximum marks: ${assignment.maxMarks}.`,
            type: NotificationType.DOCUMENT,
            targetRoles: [UserRole.STUDENT],
            targetBatchId: dto.batchId,
            targetSemesterId: dto.semesterId,
            createdBy: user.name,
          },
        });
      }
      return tx.assignment.findUnique({
        where: { id: assignment.id },
        include: { subject: true, batch: true, internalComponent: true, recipients: true, attachments: true },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto.publishNow ? 'CREATE_AND_PUBLISH_ASSIGNMENT' : 'CREATE_ASSIGNMENT_DRAFT',
      module: 'Assignments',
      entityId: created?.id,
      details: `${dto.title} (${dto.maxMarks} marks)`,
    });
    return created;
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/assignments')
  listFacultyAssignments(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.assignment.findMany({
      where: { facultyId: user.facultyId },
      include: {
        subject: true,
        batch: true,
        internalComponent: true,
        attachments: true,
        _count: { select: { recipients: true, submissions: true, evaluations: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('assignments/:id')
  async getAssignmentDetails(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id },
      include: {
        subject: true,
        batch: true,
        faculty: true,
        internalComponent: true,
        attachments: true,
        recipients: { include: { student: { select: { id: true, rollNumber: true, name: true } } } },
        extensions: true,
      },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role === UserRole.FACULTY && assignment.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your assignment');
    }
    return assignment;
  }

  @Roles(UserRole.FACULTY)
  @Patch('assignments/:id')
  async updateAssignment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAssignmentDto) {
    const existing = await this.prisma.assignment.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Assignment not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');

    const nextMax = dto.maxMarks ?? existing.maxMarks;
    if (dto.internalAssessmentComponentId) {
      await this.validateIaComponent(dto.internalAssessmentComponentId, existing.subjectId, existing.semesterId, nextMax);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.assignment.update({
        where: { id },
        data: {
          title: dto.title?.trim(),
          description: dto.description?.trim(),
          dueDate: dto.dueDate,
          internalAssessmentComponentId: dto.internalAssessmentComponentId,
          maxMarks: nextMax,
        },
      });
      if (dto.selectedStudentIds) {
        await this.assignRecipients(tx, id, existing.batchId, existing.subjectId, dto.selectedStudentIds);
      }
      return saved;
    });

    if (dto.internalAssessmentComponentId && dto.internalAssessmentComponentId !== existing.internalAssessmentComponentId) {
      const publishedEvals = await this.prisma.assignmentEvaluation.findMany({
        where: { assignmentId: id, evaluationStatus: AssignmentEvaluationStatus.PUBLISHED },
      });
      for (const ev of publishedEvals) {
        await this.prisma.assignmentEvaluation.update({
          where: { id: ev.id },
          data: { internalAssessmentComponentId: dto.internalAssessmentComponentId },
        });
        await this.iaService.syncAssignmentMarkIdempotent(
          {
            componentId: dto.internalAssessmentComponentId,
            studentId: ev.studentId,
            subjectId: existing.subjectId,
            semesterId: existing.semesterId,
            sourceAssignmentId: id,
            maxMarks: nextMax,
            marksAwarded: ev.marksAwarded,
            remarks: `Component updated on ${existing.title}`,
          },
          user.name
        );
      }
    }
    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments/:id/publish')
  async publishAssignment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PublishAssignmentDto) {
    const existing = await this.prisma.assignment.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Assignment not found');
    if (existing.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');
    return this.prisma.$transaction(async (tx) => {
      await this.assignRecipients(tx, id, existing.batchId, existing.subjectId, dto.selectedStudentIds);
      const published = await tx.assignment.update({
        where: { id },
        data: { status: AssignmentStatus.PUBLISHED },
      });
      await tx.assignmentNotification.create({
        data: {
          assignmentId: id,
          title: `Assignment Published: ${published.title}`,
          message: `Due on ${published.dueDate} (${published.maxMarks} marks)`,
        },
      });
      await tx.notification.create({
        data: {
          title: `New Assignment: ${published.title}`,
          message: `Submit before ${published.dueDate}. Maximum marks: ${published.maxMarks}.`,
          type: NotificationType.DOCUMENT,
          targetRoles: [UserRole.STUDENT],
          targetBatchId: existing.batchId,
          targetSemesterId: existing.semesterId,
          createdBy: user.name,
        },
      });
      return published;
    });
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('assignments/:id/submissions')
  async viewSubmissions(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role === UserRole.FACULTY && assignment.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your assignment');
    }
    const [recipients, submissions, evaluations, extensions] = await Promise.all([
      this.prisma.assignmentRecipient.findMany({
        where: { assignmentId },
        include: { student: { select: { id: true, rollNumber: true, name: true } } },
        orderBy: { student: { rollNumber: 'asc' } },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { assignmentId },
        include: { files: true, history: true },
        orderBy: { versionNumber: 'desc' },
      }),
      this.prisma.assignmentEvaluation.findMany({
        where: { assignmentId },
        include: { history: true },
      }),
      this.prisma.assignmentExtension.findMany({ where: { assignmentId } }),
    ]);

    return Promise.all(
      recipients.map(async (r) => {
        const stuSubs = submissions.filter((s) => s.studentId === r.studentId);
        const latest = stuSubs.find((s) => s.isLatestVersion) ?? stuSubs[0] ?? null;
        const latestFiles = latest
          ? await Promise.all(
              latest.files.map(async (f) => ({
                ...f,
                signedUrl: await this.storage.getSignedUrl(f.storageKey),
              }))
            )
          : [];
        return {
          recipient: r,
          latestSubmission: latest ? { ...latest, files: latestFiles } : null,
          versions: stuSubs,
          evaluation: evaluations.find((e) => e.studentId === r.studentId) ?? null,
          extensions: extensions.filter((ex) => ex.studentId === r.studentId),
        };
      })
    );
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('assignments/:id/submissions/:studentId')
  async viewSingleSubmission(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string, @Param('studentId') studentId: string) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role === UserRole.FACULTY && assignment.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your assignment');
    }
    const versions = await this.prisma.assignmentSubmission.findMany({
      where: { assignmentId, studentId },
      include: { files: true, history: true },
      orderBy: { versionNumber: 'desc' },
    });
    const evaluation = await this.prisma.assignmentEvaluation.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId } },
      include: { history: true },
    });
    return { versions, evaluation };
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments/:id/extensions')
  async grantExtension(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string, @Body() dto: GrantExtensionDto) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (assignment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');

    const recipient = await this.prisma.assignmentRecipient.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: dto.studentId } },
    });
    if (!recipient) throw new NotFoundException('Student is not assigned to this assignment');

    const ext = await this.prisma.$transaction(async (tx) => {
      await tx.assignmentRecipient.update({
        where: { id: recipient.id },
        data: { individualDeadline: dto.extendedDeadline },
      });
      return tx.assignmentExtension.create({
        data: {
          assignmentId,
          studentId: dto.studentId,
          originalDeadline: assignment.dueDate,
          extendedDeadline: dto.extendedDeadline,
          extensionReason: dto.extensionReason.trim(),
          approvedBy: user.name,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'GRANT_ASSIGNMENT_EXTENSION',
      module: 'Assignments',
      entityId: ext.id,
      details: `Student ${dto.studentId} extended to ${dto.extendedDeadline}: ${dto.extensionReason}`,
    });
    return ext;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Get('assignments/:id/extensions')
  async listExtensions(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role === UserRole.FACULTY && assignment.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your assignment');
    }
    return this.prisma.assignmentExtension.findMany({
      where: { assignmentId },
      include: { student: { select: { id: true, rollNumber: true, name: true } } },
      orderBy: { approvedAt: 'desc' },
    });
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments/:id/evaluations')
  async enterEvaluation(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string, @Body() dto: EnterEvaluationDto) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (assignment.facultyId !== user.facultyId) throw new ForbiddenException('Only assigned faculty can evaluate');
    if (dto.marksAwarded < 0 || dto.marksAwarded > assignment.maxMarks) {
      throw new BadRequestException(`Marks must be between 0 and ${assignment.maxMarks}`);
    }

    const existing = await this.prisma.assignmentEvaluation.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: dto.studentId } },
    });
    const latestSub =
      dto.submissionId
        ? await this.prisma.assignmentSubmission.findUnique({ where: { id: dto.submissionId } })
        : await this.prisma.assignmentSubmission.findFirst({
            where: { assignmentId, studentId: dto.studentId, isLatestVersion: true },
          });

    const evalRec = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.assignmentEvaluation.upsert({
        where: { assignmentId_studentId: { assignmentId, studentId: dto.studentId } },
        update: {
          submissionId: latestSub?.id,
          marksAwarded: dto.marksAwarded,
          feedback: dto.feedback,
          evaluatedBy: user.name,
          evaluatedAt: new Date(),
        },
        create: {
          assignmentId,
          studentId: dto.studentId,
          submissionId: latestSub?.id,
          internalAssessmentComponentId: assignment.internalAssessmentComponentId,
          maxMarks: assignment.maxMarks,
          marksAwarded: dto.marksAwarded,
          feedback: dto.feedback,
          evaluationStatus: AssignmentEvaluationStatus.DRAFT,
          evaluatedBy: user.name,
        },
      });
      await tx.assignmentEvaluationHistory.create({
        data: {
          evaluationId: saved.id,
          previousMarks: existing?.marksAwarded ?? null,
          updatedMarks: dto.marksAwarded,
          previousFeedback: existing?.feedback ?? null,
          updatedFeedback: dto.feedback,
          changedBy: user.name,
          changeReason: dto.changeReason ?? (existing ? 'Marks revised' : 'Initial evaluation'),
        },
      });
      await tx.assignmentRecipient.updateMany({
        where: { assignmentId, studentId: dto.studentId },
        data: { submissionStatus: AssignmentSubmissionStatus.EVALUATED },
      });
      return saved;
    });

    if (evalRec.evaluationStatus === AssignmentEvaluationStatus.PUBLISHED && assignment.internalAssessmentComponentId) {
      await this.iaService.syncAssignmentMarkIdempotent(
        {
          componentId: assignment.internalAssessmentComponentId,
          studentId: dto.studentId,
          subjectId: assignment.subjectId,
          semesterId: assignment.semesterId,
          sourceAssignmentId: assignment.id,
          maxMarks: assignment.maxMarks,
          marksAwarded: evalRec.marksAwarded,
          remarks: `Updated marks for ${assignment.title}`,
        },
        user.name
      );
    }

    return evalRec;
  }

  @Roles(UserRole.FACULTY)
  @Patch('assignments/evaluations/:id')
  async updateEvaluation(@CurrentUser() user: AuthUser, @Param('id') evalId: string, @Body() dto: UpdateEvaluationDto) {
    const existing = await this.prisma.assignmentEvaluation.findUnique({
      where: { id: evalId },
      include: { assignment: true },
    });
    if (!existing) throw new NotFoundException('Evaluation not found');
    if (existing.assignment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');
    if (dto.marksAwarded < 0 || dto.marksAwarded > existing.maxMarks) {
      throw new BadRequestException(`Marks must be between 0 and ${existing.maxMarks}`);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.assignmentEvaluationHistory.create({
        data: {
          evaluationId: evalId,
          previousMarks: existing.marksAwarded,
          updatedMarks: dto.marksAwarded,
          previousFeedback: existing.feedback,
          updatedFeedback: dto.feedback ?? existing.feedback,
          changedBy: user.name,
          changeReason: dto.changeReason ?? 'Draft/evaluation updated',
        },
      });
      return tx.assignmentEvaluation.update({
        where: { id: evalId },
        data: { marksAwarded: dto.marksAwarded, feedback: dto.feedback ?? existing.feedback, evaluatedBy: user.name, evaluatedAt: new Date() },
      });
    });

    if (updated.evaluationStatus === AssignmentEvaluationStatus.PUBLISHED && existing.assignment.internalAssessmentComponentId) {
      await this.iaService.syncAssignmentMarkIdempotent(
        {
          componentId: existing.assignment.internalAssessmentComponentId,
          studentId: existing.studentId,
          subjectId: existing.assignment.subjectId,
          semesterId: existing.assignment.semesterId,
          sourceAssignmentId: existing.assignmentId,
          maxMarks: existing.maxMarks,
          marksAwarded: updated.marksAwarded,
          remarks: `Re-evaluated ${existing.assignment.title}`,
        },
        user.name
      );
    }
    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments/evaluations/:id/finalize')
  async finalizeEvaluation(@CurrentUser() user: AuthUser, @Param('id') evalId: string) {
    const existing = await this.prisma.assignmentEvaluation.findUnique({
      where: { id: evalId },
      include: { assignment: true },
    });
    if (!existing) throw new NotFoundException('Evaluation not found');
    if (existing.assignment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');
    return this.prisma.assignmentEvaluation.update({
      where: { id: evalId },
      data: { evaluationStatus: AssignmentEvaluationStatus.FINALIZED, finalizedAt: existing.finalizedAt ?? new Date() },
    });
  }

  @Roles(UserRole.FACULTY)
  @Post('assignments/evaluations/:id/publish')
  async publishEvaluation(@CurrentUser() user: AuthUser, @Param('id') evalId: string) {
    const existing = await this.prisma.assignmentEvaluation.findUnique({
      where: { id: evalId },
      include: { assignment: true },
    });
    if (!existing) throw new NotFoundException('Evaluation not found');
    if (existing.assignment.facultyId !== user.facultyId) throw new ForbiddenException('Not your assignment');

    const published = await this.prisma.assignmentEvaluation.update({
      where: { id: evalId },
      data: {
        evaluationStatus: AssignmentEvaluationStatus.PUBLISHED,
        finalizedAt: existing.finalizedAt ?? new Date(),
        publishedAt: existing.publishedAt ?? new Date(),
      },
    });

    const componentId = existing.internalAssessmentComponentId ?? existing.assignment.internalAssessmentComponentId;
    let iaSync = null;
    if (componentId) {
      iaSync = await this.iaService.syncAssignmentMarkIdempotent(
        {
          componentId,
          studentId: existing.studentId,
          subjectId: existing.assignment.subjectId,
          semesterId: existing.assignment.semesterId,
          sourceAssignmentId: existing.assignmentId,
          maxMarks: existing.maxMarks,
          marksAwarded: published.marksAwarded,
          remarks: existing.assignment.title,
        },
        user.name
      );
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PUBLISH_ASSIGNMENT_EVALUATION',
      module: 'Assignments',
      entityId: evalId,
      details: `Published ${published.marksAwarded}/${published.maxMarks} for student ${existing.studentId}`,
    });

    return { evaluation: published, internalAssessmentSync: iaSync };
  }

  // Student Endpoints (/me strictly enforced)
  @Roles(UserRole.STUDENT)
  @Get('students/me/assignments')
  async myAssignments(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const recipients = await this.prisma.assignmentRecipient.findMany({
      where: {
        studentId: user.studentId,
        assignment: { status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.CLOSED] } },
      },
      include: {
        assignment: {
          include: {
            subject: true,
            faculty: { select: { id: true, name: true } },
            attachments: true,
            internalComponent: true,
          },
        },
      },
      orderBy: { assignedAt: 'desc' },
    });
    const [submissions, evaluations] = await Promise.all([
      this.prisma.assignmentSubmission.findMany({
        where: { studentId: user.studentId, isLatestVersion: true },
        include: { files: true },
      }),
      this.prisma.assignmentEvaluation.findMany({
        where: { studentId: user.studentId, evaluationStatus: AssignmentEvaluationStatus.PUBLISHED },
      }),
    ]);

    return Promise.all(
      recipients.map(async (r) => {
        const sub = submissions.find((s) => s.assignmentId === r.assignmentId) ?? null;
        const ev = evaluations.find((e) => e.assignmentId === r.assignmentId) ?? null;
        const win = evaluateSubmissionWindow(r.assignment.dueDate, r.individualDeadline);
        const signedAttachments = await Promise.all(
          (r.assignment.attachments ?? []).map(async (att) => ({
            ...att,
            signedUrl: await this.storage.getSignedUrl(att.storageKey),
          }))
        );
        const signedSubFiles = sub
          ? await Promise.all(
              sub.files.map(async (f) => ({
                ...f,
                signedUrl: await this.storage.getSignedUrl(f.storageKey),
              }))
            )
          : [];
        return {
          assignment: { ...r.assignment, attachments: signedAttachments },
          recipient: r,
          effectiveDeadline: win.effectiveDeadline,
          canSubmit: r.assignment.status === AssignmentStatus.PUBLISHED && win.allowed && (r.assignment.allowResubmission || !sub),
          latestSubmission: sub ? { ...sub, files: signedSubFiles } : null,
          publishedResult: ev,
        };
      })
    );
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/assignments/:id')
  async myAssignmentDetail(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string) {
    const all = await this.myAssignments(user);
    const match = all.find((x) => x.assignment.id === assignmentId);
    if (!match) throw new NotFoundException('Assigned work not found');
    return match;
  }

  @Roles(UserRole.STUDENT)
  @Post('students/me/assignments/:id/submissions')
  async submitMyAssignment(
    @CurrentUser() user: AuthUser,
    @Param('id') assignmentId: string,
    @Body() dto: SubmitAssignmentDto
  ) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const recipient = await this.prisma.assignmentRecipient.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: user.studentId } },
      include: { assignment: true },
    });
    if (!recipient || recipient.assignment.status !== AssignmentStatus.PUBLISHED) {
      throw new ForbiddenException('Assignment is not open for your account');
    }

    const win = evaluateSubmissionWindow(recipient.assignment.dueDate, recipient.individualDeadline);
    if (!win.allowed) {
      throw new ConflictException(`Submission deadline (${win.effectiveDeadline}) has passed`);
    }
    if (win.isLate && !recipient.assignment.allowLateSubmission) {
      throw new ConflictException(`Late submissions are disabled for this assignment (deadline: ${win.effectiveDeadline})`);
    }

    const prevLatest = await this.prisma.assignmentSubmission.findFirst({
      where: { assignmentId, studentId: user.studentId, isLatestVersion: true },
      orderBy: { versionNumber: 'desc' },
    });
    if (prevLatest && !recipient.assignment.allowResubmission) {
      throw new ConflictException('Resubmission is disabled for this assignment');
    }

    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'assignment-submissions',
      ownerId: user.studentId,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.fileType,
      maxSizeMb: recipient.assignment.maxFileSizeMb,
      allowedExtensions: recipient.assignment.allowedFileTypes,
    });
    const fileSizeBytes = uploaded.byteLength;
    const nextVersion = (prevLatest?.versionNumber ?? 0) + 1;
    const nextStatus = win.isLate ? AssignmentSubmissionStatus.LATE_SUBMITTED : AssignmentSubmissionStatus.SUBMITTED;

    const submission = await this.prisma.$transaction(async (tx) => {
      if (prevLatest) {
        await tx.assignmentSubmission.updateMany({
          where: { assignmentId, studentId: user.studentId! },
          data: { isLatestVersion: false },
        });
      }
      const created = await tx.assignmentSubmission.create({
        data: {
          assignmentId,
          studentId: user.studentId!,
          versionNumber: nextVersion,
          submissionStatus: nextStatus,
          isLate: win.isLate,
          isLatestVersion: true,
          submittedBy: user.name,
          files: {
            create: {
              fileName: dto.fileName,
              storageKey: uploaded.storageUri,
              fileType: uploaded.contentType,
              fileSizeBytes,
            },
          },
          history: {
            create: {
              assignmentId,
              studentId: user.studentId!,
              versionNumber: nextVersion,
              action: nextVersion > 1 ? 'RESUBMITTED' : 'SUBMITTED',
              details: `${dto.fileName} (v${nextVersion}${win.isLate ? ', Extended Deadline' : ''})`,
            },
          },
        },
        include: { files: true, history: true },
      });
      await tx.assignmentRecipient.update({
        where: { id: recipient.id },
        data: { submissionStatus: nextStatus },
      });
      return created;
    });

    return submission;
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/assignments/:id/submission')
  async mySubmission(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    return this.prisma.assignmentSubmission.findMany({
      where: { assignmentId, studentId: user.studentId },
      include: { files: true, history: true },
      orderBy: { versionNumber: 'desc' },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/assignments/:id/result')
  async myAssignmentResult(@CurrentUser() user: AuthUser, @Param('id') assignmentId: string) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const ev = await this.prisma.assignmentEvaluation.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: user.studentId } },
    });
    if (!ev || ev.evaluationStatus !== AssignmentEvaluationStatus.PUBLISHED) {
      return { published: false, message: 'Marks are not yet published' };
    }
    return { published: true, evaluation: ev };
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/internal-assessment')
  async myInternalAssessment(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const [results, entries] = await Promise.all([
      this.prisma.internalAssessmentResult.findMany({
        where: { studentId: user.studentId },
        include: { subject: true, semester: true },
      }),
      this.prisma.internalAssessmentEntry.findMany({
        where: { studentId: user.studentId },
        include: { component: true, sourceAssignment: { select: { id: true, title: true } } },
      }),
    ]);
    return { results, entries };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('admin/assignments/overview')
  async adminAssignmentOverview() {
    const assignments = await this.prisma.assignment.findMany({
      include: {
        subject: true,
        batch: true,
        faculty: { select: { id: true, name: true } },
        recipients: true,
        evaluations: true,
        extensions: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return assignments.map((a) => ({
      id: a.id,
      title: a.title,
      subject: a.subject,
      batch: a.batch,
      faculty: a.faculty,
      status: a.status,
      dueDate: a.dueDate,
      maxMarks: a.maxMarks,
      recipientCount: a.recipients.length,
      submittedCount: a.recipients.filter((r) => r.submissionStatus !== AssignmentSubmissionStatus.ASSIGNED && r.submissionStatus !== AssignmentSubmissionStatus.MISSING).length,
      evaluatedCount: a.evaluations.filter((e) => e.evaluationStatus === AssignmentEvaluationStatus.PUBLISHED || e.evaluationStatus === AssignmentEvaluationStatus.FINALIZED).length,
      extensionCount: a.extensions.length,
    }));
  }
}

@Module({
  providers: [InternalAssessmentService],
  controllers: [InternalAssessmentController, AssignmentsController],
  exports: [InternalAssessmentService],
})
export class AssignmentsModule {}
