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
  CurriculumComponentCategory,
  CurriculumSemesterType,
  ElectiveSelectionStatus,
  ExamRegistrationStatus,
  ExamStatus,
  NotificationType,
  ProjectInternshipStatus,
  SessionStatus,
  UserRole,
} from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { AssignmentsModule, InternalAssessmentService } from '../assignments/assignments.module';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import {
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_WEIGHTS,
  defaultCurriculumSemesterType,
  findBlockingLinksMessage,
  validateElectiveSelectionRules,
} from '../common/domain.util';
import { getElectiveAttendanceTransitionPolicy } from '../common/settings.util';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

class CreateCurriculumStructureDto {
  @IsString() academicYearId!: string;
  @IsString() courseId!: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() regulationName?: string;
  @IsString() name!: string;
}

class UpdateCurriculumStructureDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() regulationName?: string;
}

class UpdateElectiveGroupDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() @Min(0) minSelections?: number;
  @IsOptional() @IsInt() @Min(1) maxSelections?: number;
  @IsOptional() @IsString() selectionStartDate?: string | null;
  @IsOptional() @IsString() selectionEndDate?: string | null;
  @IsOptional() @IsString() changeDeadlineDate?: string | null;
}

class UpdateElectiveOptionDto {
  @IsOptional() @IsString() facultyId?: string | null;
  @IsOptional() @IsInt() @Min(1) maxCapacity?: number | null;
}

class UpdateCurriculumSemesterDto {
  @IsOptional() @IsEnum(CurriculumSemesterType) structureType?: CurriculumSemesterType;
  @IsOptional() @IsBoolean() hasCoreSubjects?: boolean;
  @IsOptional() @IsBoolean() hasElectives?: boolean;
  @IsOptional() @IsBoolean() hasMajorProject?: boolean;
  @IsOptional() @IsBoolean() hasInternship?: boolean;
  @IsOptional() @IsInt() @Min(0) minElectives?: number;
  @IsOptional() @IsInt() @Min(0) maxElectives?: number;
  @IsOptional() @IsString() selectionStartDate?: string;
  @IsOptional() @IsString() selectionEndDate?: string;
  @IsOptional() @IsString() changeDeadlineDate?: string;
  @IsOptional() @IsString() notes?: string;
}

class MapCurriculumSubjectDto {
  @IsString() subjectId!: string;
  @IsEnum(CurriculumComponentCategory) category!: CurriculumComponentCategory;
  @IsOptional() @IsString() electiveGroupId?: string;
  @IsOptional() @IsInt() @Min(1) credits?: number;
  @IsOptional() @IsBoolean() isMandatory?: boolean;
}

class CreateElectiveGroupDto {
  @IsString() curriculumSemesterId!: string;
  @IsString() name!: string;
  @IsInt() @Min(1) minSelections!: number;
  @IsInt() @Min(1) maxSelections!: number;
  @IsOptional() @IsString() selectionStartDate?: string;
  @IsOptional() @IsString() selectionEndDate?: string;
  @IsOptional() @IsString() changeDeadlineDate?: string;
}

class CreateElectiveOptionDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsString() facultyId?: string;
  @IsOptional() @IsInt() @Min(1) maxCapacity?: number;
  @IsOptional() @IsArray() prerequisiteSubjectIds?: string[];
}

class SelectElectivesDto {
  @IsString() electiveGroupId!: string;
  @IsArray() optionIds!: string[];
}

class ConfirmElectiveSelectionsDto {
  @IsOptional() @IsString() electiveGroupId?: string;
  @IsOptional() @IsArray() selectionIds?: string[];
}

class CreateElectiveChangeRequestDto {
  @IsOptional() @IsString() electiveGroupId?: string;
  @IsString() currentSubjectId!: string;
  @IsString() requestedSubjectId!: string;
  @IsString() reason!: string;
  @IsOptional() @IsBoolean() isDraft?: boolean;
}

class ElectiveChangeStatusDto {
  @IsEnum(['SUBMITTED', 'UNDER_REVIEW', 'CANCELLED']) status!: 'SUBMITTED' | 'UNDER_REVIEW' | 'CANCELLED';
  @IsOptional() @IsString() remarks?: string;
}

class ReviewDecisionDto {
  @IsOptional() @IsString() remarks?: string;
  @IsBoolean() approve!: boolean;
}

class SubmitMajorProjectDto {
  @IsString() title!: string;
  @IsString() description!: string;
  @IsOptional() @IsString() domain?: string;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
}

class AssignSupervisorDto {
  @IsString() facultyId!: string;
}

class AddMilestoneDto {
  @IsString() title!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsInt() @Min(1) sortOrder?: number;
}

class SubmitProjectDeliverableDto {
  @IsString() submissionType!: string;
  @IsString() fileName!: string;
  @IsOptional() @IsString() notes?: string;
}

class AddProjectReviewDto {
  @IsOptional() @IsString() milestoneId?: string;
  @IsString() reviewDate!: string;
  @IsString() feedback!: string;
  @IsInt() @Min(0) @Max(100) progressPct!: number;
  @IsOptional() @IsString() status?: string;
}

class EvaluateProjectDto {
  @IsNumber() @Min(0) marksAwarded!: number;
  @IsOptional() @IsInt() @Min(1) maxMarks?: number;
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
}

class SubmitInternshipDto {
  @IsString() organizationName!: string;
  @IsString() roleTitle!: string;
  @IsOptional() @IsString() location?: string;
  @IsString() startDate!: string;
  @IsString() endDate!: string;
  @IsInt() @Min(1) durationWeeks!: number;
  @IsOptional() @IsString() externalMentorName?: string;
  @IsOptional() @IsString() externalMentorContact?: string;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
}

class VerifyInternshipDto {
  @IsBoolean() verified!: boolean;
  @IsOptional() @IsString() facultyId?: string;
}

class SubmitInternshipDocDto {
  @IsString() documentType!: string;
  @IsString() fileName!: string;
  @IsOptional() @IsString() notes?: string;
}

class EvaluateInternshipDto {
  @IsNumber() @Min(0) supervisorMarks!: number;
  @IsNumber() @Min(0) vivaMarks!: number;
  @IsNumber() @Min(0) reportMarks!: number;
  @IsOptional() @IsInt() @Min(1) maxMarks?: number;
  @IsOptional() @IsString() feedback?: string;
  @IsOptional() @IsBoolean() finalized?: boolean;
  @IsOptional() @IsString() internalAssessmentComponentId?: string;
}

@ApiTags('Curriculum, Electives & Semester 8')
@ApiBearerAuth()
@Controller()
export class CurriculumController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly internalAssessment: InternalAssessmentService,
    private readonly notifier: NotificationDispatchService
  ) {}

  private async ensureSemester8Student(studentId: string) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { semester: true, enrolments: { orderBy: { academicYearId: 'desc' }, take: 1 } },
    });
    if (!student) throw new NotFoundException('Student not found');
    const curSem = await this.prisma.curriculumSemester.findFirst({
      where: { semesterId: student.semesterId },
      orderBy: { semesterNumber: 'desc' },
    });
    const isFinal =
      student.semester.number === 8 ||
      curSem?.structureType === CurriculumSemesterType.FINAL_YEAR ||
      Boolean(curSem?.hasMajorProject || curSem?.hasInternship);
    if (!isFinal) {
      throw new BadRequestException('Major Project and Internship apply only to Semester 8 (Final Year) enrolments');
    }
    const enrolment =
      student.enrolments.find((e) => e.academicYearId === student.academicYearId) ??
      (await this.prisma.academicEnrolment.create({
        data: {
          studentId: student.id,
          academicYearId: student.academicYearId,
          courseId: student.courseId,
          branchId: student.branchId,
          batchId: student.batchId,
          semesterId: student.semesterId,
        },
      }));
    return { student, enrolment };
  }

  private async syncComponentEntry(params: {
    componentId?: string | null;
    studentId: string;
    semesterId: string;
    marksAwarded: number;
    maxMarks: number;
    remarks: string;
    actorName: string;
  }) {
    if (!params.componentId) return null;
    const comp = await this.prisma.internalAssessmentComponent.findUnique({ where: { id: params.componentId } });
    if (!comp) return null;
    if (params.marksAwarded > comp.maxMarks) {
      throw new BadRequestException(`Marks (${params.marksAwarded}) exceed linked IA component max (${comp.maxMarks})`);
    }
    const existing = await this.prisma.internalAssessmentEntry.findFirst({
      where: {
        componentId: comp.id,
        studentId: params.studentId,
        subjectId: comp.subjectId,
        semesterId: params.semesterId,
        sourceAssignmentId: null,
      },
    });
    if (existing) {
      await this.prisma.internalAssessmentEntry.update({
        where: { id: existing.id },
        data: {
          marksAwarded: params.marksAwarded,
          maxMarks: comp.maxMarks,
          remarks: params.remarks,
          updatedBy: params.actorName,
        },
      });
    } else {
      await this.prisma.internalAssessmentEntry.create({
        data: {
          componentId: comp.id,
          studentId: params.studentId,
          subjectId: comp.subjectId,
          semesterId: params.semesterId,
          maxMarks: comp.maxMarks,
          marksAwarded: params.marksAwarded,
          remarks: params.remarks,
          updatedBy: params.actorName,
        },
      });
    }
    return this.internalAssessment.recalculateForStudentSubject(
      params.studentId,
      comp.subjectId,
      params.semesterId,
      params.actorName,
      params.remarks
    );
  }

  // ---- CURRICULUM CONFIGURATION ----

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.FACULTY)
  @Get('curriculum/structures')
  listStructures(
    @Query('academicYearId') academicYearId?: string,
    @Query('courseId') courseId?: string,
    @Query('branchId') branchId?: string
  ) {
    return this.prisma.curriculumStructure.findMany({
      where: {
        ...(academicYearId ? { academicYearId } : {}),
        ...(courseId ? { courseId } : {}),
        ...(branchId ? { branchId } : {}),
      },
      include: {
        academicYear: true,
        course: true,
        branch: true,
        semesters: {
          orderBy: { semesterNumber: 'asc' },
          include: {
            semester: true,
            subjects: { include: { subject: true, electiveGroup: true } },
            electiveGroups: { include: { options: { include: { subject: true, faculty: true, selections: true } } } },
          },
        },
      },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('curriculum/structures')
  async createStructure(@CurrentUser() user: AuthUser, @Body() dto: CreateCurriculumStructureDto) {
    const semesters = await this.prisma.semester.findMany({ orderBy: { number: 'asc' } });
    const created = await this.prisma.curriculumStructure.create({
      data: {
        academicYearId: dto.academicYearId,
        courseId: dto.courseId,
        branchId: dto.branchId ?? null,
        regulationName: dto.regulationName ?? 'R26',
        name: dto.name,
        semesters: {
          create: semesters.map((sem) => {
            const type = defaultCurriculumSemesterType(sem.number) as CurriculumSemesterType;
            return {
              semesterId: sem.id,
              semesterNumber: sem.number,
              structureType: type,
              hasCoreSubjects: type !== CurriculumSemesterType.FINAL_YEAR,
              hasElectives: type === CurriculumSemesterType.ELECTIVE,
              hasMajorProject: type === CurriculumSemesterType.FINAL_YEAR,
              hasInternship: type === CurriculumSemesterType.FINAL_YEAR,
              minElectives: type === CurriculumSemesterType.ELECTIVE ? 1 : 0,
              maxElectives: type === CurriculumSemesterType.ELECTIVE ? 2 : 0,
            };
          }),
        },
      },
      include: { semesters: { orderBy: { semesterNumber: 'asc' } } },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_CURRICULUM_STRUCTURE',
      module: 'Curriculum',
      entityId: created.id,
      details: `${created.name} (${created.regulationName}) with Sem 1-4 Regular, Sem 5-7 Elective, Sem 8 Project+Internship`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('curriculum/structures/:id')
  async updateStructure(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateCurriculumStructureDto,
  ) {
    const existing = await this.prisma.curriculumStructure.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Curriculum structure not found.');
    const updated = await this.prisma.curriculumStructure.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.regulationName !== undefined ? { regulationName: dto.regulationName.trim() } : {}),
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_CURRICULUM_STRUCTURE',
      module: 'Curriculum',
      entityId: id,
      details: `Updated curriculum structure ${updated.name} (${updated.regulationName})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('curriculum/structures/:id')
  async deleteStructure(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const structure = await this.prisma.curriculumStructure.findUnique({
      where: { id },
      include: {
        semesters: {
          include: {
            _count: { select: { electiveGroups: true, subjects: true } },
          },
        },
      },
    });
    if (!structure) throw new NotFoundException('Curriculum structure not found.');

    const groupCount = structure.semesters.reduce((sum, s) => sum + s._count.electiveGroups, 0);
    const subjectMapCount = structure.semesters.reduce((sum, s) => sum + s._count.subjects, 0);
    const blocked = findBlockingLinksMessage('Curriculum Structure', `${structure.name} (${structure.regulationName})`, [
      ['elective group(s)', groupCount],
      ['mapped curriculum subject(s)', subjectMapCount],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.curriculumStructure.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_CURRICULUM_STRUCTURE',
      module: 'Curriculum',
      entityId: id,
      details: `Deleted unused curriculum structure ${structure.name} (${structure.regulationName})`,
    });
    return { deleted: true, id };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('curriculum/semesters/:id')
  async updateCurriculumSemester(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCurriculumSemesterDto) {
    const existing = await this.prisma.curriculumSemester.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Curriculum semester not found');
    const updated = await this.prisma.curriculumSemester.update({ where: { id }, data: dto });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_CURRICULUM_SEMESTER',
      module: 'Curriculum',
      entityId: id,
      details: `Updated curriculum semester S${updated.semesterNumber} rules (type=${updated.structureType})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('curriculum/semesters/:id/subjects')
  async mapCurriculumSubject(@CurrentUser() user: AuthUser, @Param('id') curriculumSemesterId: string, @Body() dto: MapCurriculumSubjectDto) {
    const curSem = await this.prisma.curriculumSemester.findUnique({ where: { id: curriculumSemesterId } });
    if (!curSem) throw new NotFoundException('Curriculum semester not found');
    if (dto.category === CurriculumComponentCategory.ELECTIVE && !curSem.hasElectives) {
      throw new BadRequestException('Elective subjects are only permitted in Elective semesters (Semesters 5–7)');
    }
    const mapped = await this.prisma.curriculumSubject.upsert({
      where: { curriculumSemesterId_subjectId: { curriculumSemesterId, subjectId: dto.subjectId } },
      update: {
        category: dto.category,
        electiveGroupId: dto.electiveGroupId ?? null,
        credits: dto.credits ?? 3,
        isMandatory: dto.isMandatory ?? dto.category === CurriculumComponentCategory.CORE,
      },
      create: {
        curriculumSemesterId,
        subjectId: dto.subjectId,
        category: dto.category,
        electiveGroupId: dto.electiveGroupId ?? null,
        credits: dto.credits ?? 3,
        isMandatory: dto.isMandatory ?? dto.category === CurriculumComponentCategory.CORE,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'MAP_CURRICULUM_SUBJECT',
      module: 'Curriculum',
      entityId: curriculumSemesterId,
      details: `Mapped subject ${dto.subjectId} (${dto.category}) to curriculum semester S${curSem.semesterNumber}`,
    });
    return mapped;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('curriculum/semesters/:id/subjects/:subjectId')
  async unmapCurriculumSubject(
    @CurrentUser() user: AuthUser,
    @Param('id') curriculumSemesterId: string,
    @Param('subjectId') subjectId: string,
  ) {
    const existing = await this.prisma.curriculumSubject.findUnique({
      where: { curriculumSemesterId_subjectId: { curriculumSemesterId, subjectId } },
      include: { subject: { select: { code: true } } },
    });
    if (!existing) throw new NotFoundException('Mapped curriculum subject not found.');
    await this.prisma.curriculumSubject.delete({
      where: { curriculumSemesterId_subjectId: { curriculumSemesterId, subjectId } },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UNMAP_CURRICULUM_SUBJECT',
      module: 'Curriculum',
      entityId: curriculumSemesterId,
      details: `Removed subject ${existing.subject.code} from curriculum semester`,
    });
    return { deleted: true };
  }

  // ---- ELECTIVE MANAGEMENT (SEMESTERS 5-7) ----

  @Roles(UserRole.SUPER_ADMIN)
  @Post('electives/groups')
  async createElectiveGroup(@CurrentUser() user: AuthUser, @Body() dto: CreateElectiveGroupDto) {
    const curSem = await this.prisma.curriculumSemester.findUnique({
      where: { id: dto.curriculumSemesterId },
      include: { curriculumStructure: true },
    });
    if (!curSem) throw new NotFoundException('Curriculum semester not found');
    if (!curSem.hasElectives || curSem.structureType !== CurriculumSemesterType.ELECTIVE) {
      throw new BadRequestException('Elective groups can only be configured for Elective semesters (Semesters 5, 6, 7)');
    }
    if (!curSem.curriculumStructure.branchId) {
      throw new BadRequestException('Curriculum structure must specify branchId to configure branch elective groups');
    }
    if (dto.maxSelections < dto.minSelections) {
      throw new BadRequestException('maxSelections must be greater than or equal to minSelections');
    }
    const group = await this.prisma.electiveGroup.create({
      data: {
        curriculumSemesterId: curSem.id,
        academicYearId: curSem.curriculumStructure.academicYearId,
        courseId: curSem.curriculumStructure.courseId,
        branchId: curSem.curriculumStructure.branchId,
        semesterId: curSem.semesterId,
        name: dto.name,
        minSelections: dto.minSelections,
        maxSelections: dto.maxSelections,
        selectionStartDate: dto.selectionStartDate ?? curSem.selectionStartDate,
        selectionEndDate: dto.selectionEndDate ?? curSem.selectionEndDate,
        changeDeadlineDate: dto.changeDeadlineDate ?? curSem.changeDeadlineDate,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_ELECTIVE_GROUP',
      module: 'Electives',
      entityId: group.id,
      details: `${group.name} (Sem ${curSem.semesterNumber}, min=${group.minSelections}, max=${group.maxSelections})`,
    });
    return group;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('electives/groups/:id')
  async updateElectiveGroup(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateElectiveGroupDto,
  ) {
    const existing = await this.prisma.electiveGroup.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Elective group not found.');
    const minSel = dto.minSelections ?? existing.minSelections;
    const maxSel = dto.maxSelections ?? existing.maxSelections;
    if (maxSel < minSel) {
      throw new BadRequestException('maxSelections must be greater than or equal to minSelections.');
    }
    const updated = await this.prisma.electiveGroup.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        minSelections: minSel,
        maxSelections: maxSel,
        ...(dto.selectionStartDate !== undefined ? { selectionStartDate: dto.selectionStartDate } : {}),
        ...(dto.selectionEndDate !== undefined ? { selectionEndDate: dto.selectionEndDate } : {}),
        ...(dto.changeDeadlineDate !== undefined ? { changeDeadlineDate: dto.changeDeadlineDate } : {}),
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ELECTIVE_GROUP',
      module: 'Electives',
      entityId: id,
      details: `Updated ${updated.name} (min=${updated.minSelections}, max=${updated.maxSelections})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('electives/groups/:id')
  async deleteElectiveGroup(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const group = await this.prisma.electiveGroup.findUnique({
      where: { id },
      include: {
        _count: { select: { selections: true, changeRequests: true, curriculumSubjects: true } },
      },
    });
    if (!group) throw new NotFoundException('Elective group not found.');
    const blocked = findBlockingLinksMessage('Elective Group', group.name, [
      ['student selection(s)', group._count.selections],
      ['change request(s)', group._count.changeRequests],
      ['curriculum subject mapping(s)', group._count.curriculumSubjects],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.electiveGroup.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_ELECTIVE_GROUP',
      module: 'Electives',
      entityId: id,
      details: `Deleted unused elective group ${group.name}`,
    });
    return { deleted: true, id };
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('electives/groups/:groupId/options')
  async addElectiveOption(@CurrentUser() user: AuthUser, @Param('groupId') electiveGroupId: string, @Body() dto: CreateElectiveOptionDto) {
    const created = await this.prisma.electiveOption.create({
      data: {
        electiveGroupId,
        subjectId: dto.subjectId,
        facultyId: dto.facultyId ?? null,
        maxCapacity: dto.maxCapacity ?? null,
        prerequisiteSubjectIds: dto.prerequisiteSubjectIds ?? [],
      },
      include: { subject: true, faculty: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADD_ELECTIVE_OPTION',
      module: 'Electives',
      entityId: created.id,
      details: `Added elective option ${created.subject.code} to group ${electiveGroupId}`,
    });
    return created;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('electives/options/:id')
  async updateElectiveOption(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateElectiveOptionDto,
  ) {
    const existing = await this.prisma.electiveOption.findUnique({
      where: { id },
      include: { subject: { select: { code: true } } },
    });
    if (!existing) throw new NotFoundException('Elective option not found.');
    const updated = await this.prisma.electiveOption.update({
      where: { id },
      data: {
        ...(dto.facultyId !== undefined ? { facultyId: dto.facultyId } : {}),
        ...(dto.maxCapacity !== undefined ? { maxCapacity: dto.maxCapacity } : {}),
      },
      include: { subject: true, faculty: true },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_ELECTIVE_OPTION',
      module: 'Electives',
      entityId: id,
      details: `Updated elective option ${existing.subject.code} (cap=${updated.maxCapacity ?? 'Unlimited'})`,
    });
    return updated;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('electives/options/:id')
  async deleteElectiveOption(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const option = await this.prisma.electiveOption.findUnique({
      where: { id },
      include: {
        subject: { select: { code: true, name: true } },
        _count: { select: { selections: true } },
      },
    });
    if (!option) throw new NotFoundException('Elective option not found.');
    const blocked = findBlockingLinksMessage('Elective Option', `${option.subject.code} — ${option.subject.name}`, [
      ['student selection(s)', option._count.selections],
    ]);
    if (blocked) throw new ConflictException(blocked);

    await this.prisma.electiveOption.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DELETE_ELECTIVE_OPTION',
      module: 'Electives',
      entityId: id,
      details: `Removed unpicked elective option ${option.subject.code} — ${option.subject.name}`,
    });
    return { deleted: true, id };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('electives/overview')
  async electiveOverview(@Query('semesterId') semesterId?: string) {
    const groups = await this.prisma.electiveGroup.findMany({
      where: { ...(semesterId ? { semesterId } : {}) },
      include: {
        semester: true,
        branch: true,
        options: { include: { subject: true, faculty: true, selections: true } },
        selections: { include: { student: { select: { id: true, rollNumber: true, name: true } }, subject: true } },
      },
    });
    const changeRequests = await this.prisma.electiveChangeRequest.findMany({
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        semester: true,
        currentSubject: true,
        requestedSubject: true,
      },
      orderBy: { submittedAt: 'desc' },
    });
    const semesterIds = Array.from(new Set(groups.map((g) => g.semesterId)));
    const studentsInScope = semesterIds.length
      ? await this.prisma.student.findMany({
          where: { semesterId: { in: semesterIds }, status: 'ACTIVE' },
          select: { id: true, rollNumber: true, name: true, semesterId: true, branchId: true },
        })
      : [];
    const selectedIds = new Set(groups.flatMap((g) => g.selections.map((s) => s.studentId)));
    const pendingStudents = studentsInScope.filter((st) => !selectedIds.has(st.id));
    return { groups, pendingStudents, changeRequests };
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/electives/available')
  async availableElectivesForStudent(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: { semester: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    const curSem = await this.prisma.curriculumSemester.findFirst({
      where: { semesterId: student.semesterId },
    });
    const groups = await this.prisma.electiveGroup.findMany({
      where: {
        academicYearId: student.academicYearId,
        courseId: student.courseId,
        branchId: student.branchId,
        semesterId: student.semesterId,
        isActive: true,
      },
      include: {
        options: {
          where: { isActive: true },
          include: {
            subject: true,
            faculty: { select: { id: true, name: true } },
            selections: { select: { id: true, studentId: true, status: true } },
          },
        },
      },
    });
    const [selections, changeRequests] = await Promise.all([
      this.prisma.studentElectiveSelection.findMany({
        where: { studentId: student.id },
        include: { electiveGroup: true, subject: true },
      }),
      this.prisma.electiveChangeRequest.findMany({
        where: { studentId: student.id },
        include: { currentSubject: true, requestedSubject: true },
        orderBy: { submittedAt: 'desc' },
      }),
    ]);
    return { semester: student.semester, curriculumSemester: curSem, groups, selections, changeRequests };
  }

  @Roles(UserRole.STUDENT)
  @Post('students/me/electives/select')
  async submitElectiveSelection(@CurrentUser() user: AuthUser, @Body() dto: SelectElectivesDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: {
        semester: true,
        enrolments: true,
        subjectEnrolments: { select: { subjectId: true } },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    const group = await this.prisma.electiveGroup.findUnique({
      where: { id: dto.electiveGroupId },
      include: {
        curriculumSemester: true,
        options: { include: { selections: true } },
      },
    });
    if (!group || !group.isActive) throw new NotFoundException('Elective group not found or inactive');

    const validation = validateElectiveSelectionRules({
      studentSemesterId: student.semesterId,
      studentCourseId: student.courseId,
      studentBranchId: student.branchId,
      curriculumAllowsElectives:
        group.curriculumSemester.hasElectives &&
        group.curriculumSemester.structureType === CurriculumSemesterType.ELECTIVE,
      group,
      selectedOptionIds: dto.optionIds,
      options: group.options.map((o) => ({
        id: o.id,
        subjectId: o.subjectId,
        maxCapacity: o.maxCapacity,
        currentCount: o.selections.filter((s) => s.status !== ElectiveSelectionStatus.CHANGED).length,
        prerequisiteSubjectIds: o.prerequisiteSubjectIds,
        alreadySelectedByStudent: o.selections.some(
          (s) => s.studentId === student.id && s.status !== ElectiveSelectionStatus.CHANGED
        ),
      })),
      completedSubjectIds: student.subjectEnrolments.map((e) => e.subjectId),
    });
    if (!validation.ok) throw new BadRequestException(validation.reason);

    const enrolment =
      student.enrolments.find((e) => e.academicYearId === student.academicYearId) ??
      (await this.prisma.academicEnrolment.create({
        data: {
          studentId: student.id,
          academicYearId: student.academicYearId,
          courseId: student.courseId,
          branchId: student.branchId,
          batchId: student.batchId,
          semesterId: student.semesterId,
        },
      }));
    const semEnrol = await this.prisma.studentSemesterEnrolment.upsert({
      where: { academicEnrolmentId_semesterId: { academicEnrolmentId: enrolment.id, semesterId: student.semesterId } },
      update: {},
      create: {
        academicEnrolmentId: enrolment.id,
        studentId: student.id,
        semesterId: student.semesterId,
        batchId: student.batchId,
      },
    });

    const uniqueOptionIds = Array.from(new Set(dto.optionIds));
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.studentElectiveSelection.deleteMany({
        where: { studentId: student.id, electiveGroupId: group.id, status: { in: [ElectiveSelectionStatus.DRAFT, ElectiveSelectionStatus.SUBMITTED] } },
      });
      const rows = [];
      for (const optId of uniqueOptionIds) {
        const opt = group.options.find((o) => o.id === optId)!;
        rows.push(
          await tx.studentElectiveSelection.create({
            data: {
              studentId: student.id,
              academicEnrolmentId: enrolment.id,
              semesterEnrolmentId: semEnrol.id,
              electiveGroupId: group.id,
              electiveOptionId: opt.id,
              subjectId: opt.subjectId,
              status: ElectiveSelectionStatus.SUBMITTED,
            },
            include: { subject: true },
          })
        );
      }
      return rows;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_ELECTIVE_SELECTION',
      module: 'Electives',
      entityId: group.id,
      details: `${student.rollNumber} selected ${saved.length} elective(s) in ${group.name}`,
    });
    return saved;
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('electives/selections/confirm')
  async confirmElectiveSelections(@CurrentUser() user: AuthUser, @Body() dto: ConfirmElectiveSelectionsDto) {
    const targets = await this.prisma.studentElectiveSelection.findMany({
      where: {
        status: ElectiveSelectionStatus.SUBMITTED,
        ...(dto.electiveGroupId ? { electiveGroupId: dto.electiveGroupId } : {}),
        ...(dto.selectionIds?.length ? { id: { in: dto.selectionIds } } : {}),
      },
    });
    if (targets.length === 0) return { confirmed: 0 };

    await this.prisma.$transaction(async (tx) => {
      for (const sel of targets) {
        await tx.studentElectiveSelection.update({
          where: { id: sel.id },
          data: { status: ElectiveSelectionStatus.CONFIRMED, confirmedBy: user.name, confirmedAt: new Date() },
        });
        const existingEnrol = await tx.studentSubjectEnrolment.findFirst({
          where: { studentId: sel.studentId, subjectId: sel.subjectId, active: true },
        });
        if (!existingEnrol) {
          await tx.studentSubjectEnrolment.create({
            data: {
              academicEnrolmentId: sel.academicEnrolmentId,
              studentId: sel.studentId,
              subjectId: sel.subjectId,
              enrollmentType: 'ELECTIVE',
              active: true,
            },
          });
        }
      }
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CONFIRM_ELECTIVE_SELECTIONS',
      module: 'Electives',
      details: `Confirmed ${targets.length} elective selection(s) and created subject enrolments`,
    });
    return { confirmed: targets.length };
  }

  private async computeSubjectAttendanceSnapshot(studentId: string, subjectId: string) {
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        studentId,
        session: { subjectId, status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } },
      },
      include: { session: true },
    });
    return computeWeightedSessionTotals(
      records.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
      DEFAULT_ATTENDANCE_WEIGHTS
    );
  }

  @Roles(UserRole.STUDENT)
  @Post('students/me/electives/change-requests')
  async submitElectiveChangeRequest(@CurrentUser() user: AuthUser, @Body() dto: CreateElectiveChangeRequestDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const student = await this.prisma.student.findUnique({ where: { id: user.studentId } });
    if (!student) throw new NotFoundException('Student not found');
    if (dto.currentSubjectId === dto.requestedSubjectId) {
      throw new BadRequestException('Requested elective must differ from current elective');
    }
    if (dto.electiveGroupId) {
      const group = await this.prisma.electiveGroup.findUnique({ where: { id: dto.electiveGroupId } });
      const today = new Date().toISOString().slice(0, 10);
      if (group?.changeDeadlineDate && today > group.changeDeadlineDate) {
        throw new BadRequestException(`Elective change deadline (${group.changeDeadlineDate}) has passed`);
      }
    }
    const [attSnapshot, openReg] = await Promise.all([
      this.computeSubjectAttendanceSnapshot(student.id, dto.currentSubjectId),
      this.prisma.examRegistration.findFirst({
        where: {
          studentId: student.id,
          status: { not: ExamRegistrationStatus.WITHDRAWN },
          exam: { semesterId: student.semesterId, status: { notIn: [ExamStatus.COMPLETED, ExamStatus.RESULTS_PUBLISHED] } },
        },
        include: { exam: true },
      }),
    ]);

    const workflowStatus = dto.isDraft ? 'DRAFT' : 'SUBMITTED';
    const created = await this.prisma.$transaction(async (tx) => {
      const req = await tx.electiveChangeRequest.create({
        data: {
          studentId: student.id,
          semesterId: student.semesterId,
          electiveGroupId: dto.electiveGroupId ?? null,
          currentSubjectId: dto.currentSubjectId,
          requestedSubjectId: dto.requestedSubjectId,
          examId: openReg?.examId ?? null,
          reason: dto.reason,
          attendancePctSnapshot: attSnapshot.percentage,
          examRegistrationStatus: openReg ? `${openReg.status}${openReg.feePaid ? ' (Fee Paid)' : ' (Fee Pending)'}` : 'NOT_REGISTERED',
          workflowStatus,
        },
      });
      await tx.electiveChangeRequestHistory.create({
        data: {
          requestId: req.id,
          fromStatus: null,
          toStatus: workflowStatus,
          actorId: user.id,
          actorRole: user.role,
          remarks: dto.reason,
        },
      });
      return req;
    });

    if (!dto.isDraft) {
      const notif = await this.prisma.notification.create({
        data: {
          title: 'New Elective Change Request Submitted',
          message: `${student.rollNumber} (${student.name}) submitted an elective subject change request (current attendance: ${attSnapshot.percentage}%).`,
          type: NotificationType.GENERAL,
          targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
          targetSemesterId: student.semesterId,
          createdBy: user.name,
        },
      });
      await this.notifier.dispatch(notif.id);
    }
    return created;
  }

  @Roles(UserRole.STUDENT)
  @Get('students/me/electives/change-requests')
  myElectiveChangeRequests(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    return this.prisma.electiveChangeRequest.findMany({
      where: { studentId: user.studentId },
      include: {
        currentSubject: true,
        requestedSubject: true,
        semester: true,
        history: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('electives/change-requests')
  async listElectiveChangeRequests(@Query('status') status?: string) {
    const rows = await this.prisma.electiveChangeRequest.findMany({
      where: { ...(status ? { workflowStatus: status } : {}) },
      include: {
        student: {
          select: {
            id: true,
            rollNumber: true,
            name: true,
            institutionalEmail: true,
            course: true,
            branch: true,
            semester: true,
            batch: true,
          },
        },
        semester: true,
        currentSubject: true,
        requestedSubject: true,
        history: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { submittedAt: 'desc' },
    });

    return Promise.all(
      rows.map(async (r) => {
        const [liveAtt, latestReg] = await Promise.all([
          this.computeSubjectAttendanceSnapshot(r.studentId, r.currentSubjectId),
          this.prisma.examRegistration.findFirst({
            where: {
              studentId: r.studentId,
              status: { not: ExamRegistrationStatus.WITHDRAWN },
              exam: { semesterId: r.semesterId },
            },
            include: { exam: { select: { id: true, name: true, status: true } } },
          }),
        ]);
        return {
          ...r,
          liveAttendance: liveAtt,
          examRegistrationContext: latestReg
            ? {
                examId: latestReg.examId,
                examName: latestReg.exam.name,
                examStatus: latestReg.exam.status,
                registrationStatus: latestReg.status,
                feePaid: latestReg.feePaid,
              }
            : null,
        };
      })
    );
  }

  @Roles(UserRole.STUDENT, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('electives/change-requests/:id/status')
  async transitionElectiveChangeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ElectiveChangeStatusDto
  ) {
    const req = await this.prisma.electiveChangeRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Elective change request not found');
    if (user.role === UserRole.STUDENT) {
      if (req.studentId !== user.studentId) throw new ForbiddenException('Not your request');
      if (dto.status === 'UNDER_REVIEW') throw new ForbiddenException('Only Examination Controller or Super Admin can mark UNDER_REVIEW');
      if (req.status !== ApprovalStatus.PENDING) throw new ConflictException('Processed requests cannot be modified');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.electiveChangeRequest.update({
        where: { id },
        data: {
          workflowStatus: dto.status,
          ...(dto.status === 'CANCELLED' ? { status: ApprovalStatus.REJECTED, remarks: dto.remarks ?? 'Cancelled by student' } : {}),
        },
      });
      await tx.electiveChangeRequestHistory.create({
        data: {
          requestId: id,
          fromStatus: req.workflowStatus,
          toStatus: dto.status,
          actorId: user.id,
          actorRole: user.role,
          remarks: dto.remarks,
        },
      });
      return updated;
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('electives/change-requests/:id/review')
  async reviewElectiveChangeRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ReviewDecisionDto
  ) {
    const req = await this.prisma.electiveChangeRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Elective change request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new ConflictException('Request already processed');

    const effectiveDate = new Date().toISOString().slice(0, 10);
    const transitionPolicy = await getElectiveAttendanceTransitionPolicy(this.prisma);
    const nextWorkflow = dto.approve ? 'APPROVED' : 'REJECTED';

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.approve) {
        const oldEnrol = await tx.studentSubjectEnrolment.findFirst({
          where: { studentId: req.studentId, subjectId: req.currentSubjectId, active: true },
        });
        if (oldEnrol) {
          await tx.studentSubjectEnrolment.update({
            where: { id: oldEnrol.id },
            data: { active: false, effectiveTo: new Date() },
          });
          await tx.studentSubjectEnrolment.create({
            data: {
              academicEnrolmentId: oldEnrol.academicEnrolmentId,
              studentId: req.studentId,
              subjectId: req.requestedSubjectId,
              enrollmentType: 'ELECTIVE',
              effectiveFrom: new Date(),
              active: true,
            },
          });
        }
        const prevSel =
          typeof (tx.studentElectiveSelection as { findFirst?: unknown }).findFirst === 'function'
            ? await tx.studentElectiveSelection.findFirst({
                where: { studentId: req.studentId, subjectId: req.currentSubjectId },
              })
            : null;
        await tx.studentElectiveSelection.updateMany({
          where: { studentId: req.studentId, subjectId: req.currentSubjectId },
          data: { status: ElectiveSelectionStatus.CHANGED },
        });
        if (prevSel && req.electiveGroupId && typeof (tx as { electiveOption?: { findFirst?: unknown } }).electiveOption?.findFirst === 'function') {
          const targetOpt = await tx.electiveOption.findFirst({
            where: { electiveGroupId: req.electiveGroupId, subjectId: req.requestedSubjectId },
          });
          if (targetOpt) {
            await tx.studentElectiveSelection.create({
              data: {
                studentId: req.studentId,
                academicEnrolmentId: prevSel.academicEnrolmentId,
                semesterEnrolmentId: prevSel.semesterEnrolmentId,
                electiveGroupId: req.electiveGroupId,
                electiveOptionId: targetOpt.id,
                subjectId: req.requestedSubjectId,
                status: ElectiveSelectionStatus.CONFIRMED,
                confirmedAt: new Date(),
              },
            });
          }
        }

        // Sync open non-completed examination registration subjects when permitted
        const openRegs = await tx.examRegistration.findMany({
          where: {
            studentId: req.studentId,
            status: { not: ExamRegistrationStatus.WITHDRAWN },
            exam: { status: { notIn: [ExamStatus.COMPLETED, ExamStatus.RESULTS_PUBLISHED] } },
          },
        });
        for (const reg of openRegs) {
          if (reg.subjectIds.includes(req.currentSubjectId)) {
            const nextSubjects = Array.from(
              new Set(reg.subjectIds.map((sid) => (sid === req.currentSubjectId ? req.requestedSubjectId : sid)))
            );
            await tx.examRegistration.update({
              where: { id: reg.id },
              data: { subjectIds: nextSubjects },
            });
          }
        }

        // Only write AttendanceAdjustment if institution explicitly enabled CARRY_FORWARD policy (D2);
        // original AttendanceRecord rows always remain untouched.
        if (transitionPolicy === 'CARRY_FORWARD') {
          const snap = await this.computeSubjectAttendanceSnapshot(req.studentId, req.currentSubjectId);
          if (snap.conducted > 0) {
            await tx.attendanceAdjustment.upsert({
              where: {
                electiveChangeRequestId_targetSubjectId: {
                  electiveChangeRequestId: id,
                  targetSubjectId: req.requestedSubjectId,
                },
              },
              update: {
                creditedWeightedSessions: snap.attended,
                creditedConductedSessions: snap.conducted,
              },
              create: {
                studentId: req.studentId,
                semesterId: req.semesterId,
                sourceSubjectId: req.currentSubjectId,
                targetSubjectId: req.requestedSubjectId,
                electiveChangeRequestId: id,
                creditedWeightedSessions: snap.attended,
                creditedConductedSessions: snap.conducted,
                policyMode: 'CARRY_FORWARD',
                approvedBy: user.name,
              },
            });
          }
        }
      }

      const savedReq = await tx.electiveChangeRequest.update({
        where: { id },
        data: {
          status: dto.approve ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
          workflowStatus: nextWorkflow,
          effectiveDate: dto.approve ? effectiveDate : null,
          reviewedBy: user.name,
          reviewedAt: new Date(),
          remarks:
            dto.remarks ??
            (dto.approve
              ? `Approved (${transitionPolicy === 'CARRY_FORWARD' ? 'carry-forward adjustment created; ' : ''}historical enrolment & raw attendance preserved).`
              : 'Rejected'),
        },
        include: { history: { orderBy: { createdAt: 'asc' } } },
      });
      await tx.electiveChangeRequestHistory.create({
        data: {
          requestId: id,
          fromStatus: req.workflowStatus,
          toStatus: nextWorkflow,
          actorId: user.id,
          actorRole: user.role,
          remarks: dto.remarks ?? (dto.approve ? 'Approved' : 'Rejected'),
        },
      });
      return savedReq;
    });

    const stuNotif = await this.prisma.notification.create({
      data: {
        title: `Elective Change Request ${dto.approve ? 'Approved' : 'Rejected'}`,
        message: dto.approve
          ? `Your elective change request was approved effective ${effectiveDate}. Your enrolment and exam registration have been updated.`
          : `Your elective change request was rejected${dto.remarks ? `: ${dto.remarks}` : ''}.`,
        type: NotificationType.GENERAL,
        targetRoles: [UserRole.STUDENT],
        targetStudentId: req.studentId,
        createdBy: user.name,
      },
    });
    await this.notifier.dispatch(stuNotif.id);

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto.approve ? 'APPROVE_ELECTIVE_CHANGE' : 'REJECT_ELECTIVE_CHANGE',
      module: 'Electives',
      entityId: id,
      details: `Elective change (${user.role}) for ${req.studentId}: ${req.currentSubjectId} -> ${req.requestedSubjectId} [policy=${transitionPolicy}]`,
    });
    return updated;
  }

  // ---- SEMESTER 8: MAJOR PROJECT & INTERNSHIP ----

  @Roles(UserRole.STUDENT)
  @Get('students/me/sem8')
  async studentSem8Overview(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const student = await this.prisma.student.findUnique({
      where: { id: user.studentId },
      include: { semester: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    const [majorProject, internship] = await Promise.all([
      this.prisma.majorProject.findFirst({
        where: { studentId: student.id, semesterId: student.semesterId },
        include: {
          supervisors: { include: { faculty: true } },
          milestones: { orderBy: { sortOrder: 'asc' } },
          submissions: { orderBy: { submittedAt: 'desc' } },
          reviews: { include: { faculty: true }, orderBy: { reviewDate: 'desc' } },
        },
      }),
      this.prisma.internshipRecord.findFirst({
        where: { studentId: student.id, semesterId: student.semesterId },
        include: {
          supervisors: { include: { faculty: true } },
          submissions: { orderBy: { submittedAt: 'desc' } },
          evaluations: { orderBy: { evaluatedAt: 'desc' } },
        },
      }),
    ]);
    return { semester: student.semester, majorProject, internship };
  }

  @Roles(UserRole.STUDENT)
  @Post('sem8/projects')
  async submitMajorProject(@CurrentUser() user: AuthUser, @Body() dto: SubmitMajorProjectDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const { student, enrolment } = await this.ensureSemester8Student(user.studentId);
    const project = await this.prisma.majorProject.upsert({
      where: { studentId_semesterId: { studentId: student.id, semesterId: student.semesterId } },
      update: {
        title: dto.title,
        description: dto.description,
        domain: dto.domain ?? null,
        internalAssessmentComponentId: dto.internalAssessmentComponentId ?? undefined,
        status: ProjectInternshipStatus.SUBMITTED,
      },
      create: {
        studentId: student.id,
        academicEnrolmentId: enrolment.id,
        academicYearId: student.academicYearId,
        semesterId: student.semesterId,
        internalAssessmentComponentId: dto.internalAssessmentComponentId ?? null,
        title: dto.title,
        description: dto.description,
        domain: dto.domain ?? null,
        status: ProjectInternshipStatus.SUBMITTED,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'SUBMIT_MAJOR_PROJECT',
      module: 'Semester8',
      entityId: project.id,
      details: `${student.rollNumber} submitted major project "${project.title}"`,
    });
    return project;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.EXAMINATION)
  @Get('sem8/projects')
  listMajorProjects(@CurrentUser() user: AuthUser) {
    return this.prisma.majorProject.findMany({
      where:
        user.role === UserRole.FACULTY && user.facultyId
          ? { supervisors: { some: { facultyId: user.facultyId, isActive: true } } }
          : undefined,
      include: {
        student: { select: { id: true, rollNumber: true, name: true, branchId: true } },
        supervisors: { include: { faculty: true } },
        milestones: { orderBy: { sortOrder: 'asc' } },
        submissions: { orderBy: { submittedAt: 'desc' } },
        reviews: { include: { faculty: true }, orderBy: { reviewDate: 'desc' } },
      },
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('sem8/projects/:id/supervisor')
  async assignProjectSupervisor(
    @CurrentUser() user: AuthUser,
    @Param('id') majorProjectId: string,
    @Body() dto: AssignSupervisorDto
  ) {
    const [proj, fac] = await Promise.all([
      this.prisma.majorProject.findUnique({ where: { id: majorProjectId } }),
      this.prisma.faculty.findUnique({ where: { id: dto.facultyId } }),
    ]);
    if (!proj) throw new NotFoundException('Major project not found.');
    if (!fac) throw new NotFoundException('Selected faculty supervisor not found.');

    await this.prisma.projectSupervisorAssignment.updateMany({
      where: { majorProjectId, isActive: true },
      data: { isActive: false },
    });
    const assignment = await this.prisma.projectSupervisorAssignment.upsert({
      where: { majorProjectId_facultyId: { majorProjectId, facultyId: dto.facultyId } },
      update: { isActive: true, assignedBy: user.name, assignedAt: new Date() },
      create: { majorProjectId, facultyId: dto.facultyId, assignedBy: user.name },
      include: { faculty: true },
    });
    await this.prisma.majorProject.update({
      where: { id: majorProjectId },
      data: { status: ProjectInternshipStatus.IN_PROGRESS },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ASSIGN_PROJECT_SUPERVISOR',
      module: 'Curriculum',
      entityId: majorProjectId,
      details: `Assigned ${fac.name} to project "${proj.title}"`,
    });
    return assignment;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Post('sem8/projects/:id/milestones')
  addProjectMilestone(@Param('id') majorProjectId: string, @Body() dto: AddMilestoneDto) {
    return this.prisma.projectMilestone.create({
      data: {
        majorProjectId,
        title: dto.title,
        description: dto.description ?? null,
        dueDate: dto.dueDate ?? null,
        sortOrder: dto.sortOrder ?? 1,
      },
    });
  }

  @Roles(UserRole.STUDENT)
  @Post('sem8/projects/:id/submissions')
  async submitProjectDeliverable(
    @CurrentUser() user: AuthUser,
    @Param('id') majorProjectId: string,
    @Body() dto: SubmitProjectDeliverableDto
  ) {
    const project = await this.prisma.majorProject.findUnique({ where: { id: majorProjectId } });
    if (!project || project.studentId !== user.studentId) {
      throw new ForbiddenException('You can only upload deliverables to your own Major Project');
    }
    const sub = await this.prisma.projectSubmission.create({
      data: {
        majorProjectId,
        submissionType: dto.submissionType.toUpperCase(),
        fileName: dto.fileName,
        notes: dto.notes ?? null,
      },
    });
    if (dto.submissionType.toUpperCase() === 'FINAL_REPORT') {
      await this.prisma.majorProject.update({
        where: { id: majorProjectId },
        data: { status: ProjectInternshipStatus.FINAL_SUBMITTED },
      });
    }
    return sub;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
  @Post('sem8/projects/:id/reviews')
  async addProjectReview(
    @CurrentUser() user: AuthUser,
    @Param('id') majorProjectId: string,
    @Body() dto: AddProjectReviewDto
  ) {
    const facultyId =
      user.facultyId ??
      (await this.prisma.projectSupervisorAssignment.findFirst({ where: { majorProjectId, isActive: true } }))?.facultyId;
    if (!facultyId) throw new BadRequestException('No faculty reviewer linked or assigned to this project');
    const review = await this.prisma.projectReview.create({
      data: {
        majorProjectId,
        facultyId,
        milestoneId: dto.milestoneId ?? null,
        reviewDate: dto.reviewDate,
        feedback: dto.feedback,
        progressPct: dto.progressPct,
        status: dto.status ?? 'SATISFACTORY',
      },
    });
    if (dto.milestoneId && dto.status === 'APPROVED') {
      await this.prisma.projectMilestone.update({
        where: { id: dto.milestoneId },
        data: { status: 'COMPLETED' },
      });
    }
    return review;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('sem8/projects/:id/evaluate')
  async evaluateMajorProject(
    @CurrentUser() user: AuthUser,
    @Param('id') majorProjectId: string,
    @Body() dto: EvaluateProjectDto
  ) {
    const project = await this.prisma.majorProject.findUnique({ where: { id: majorProjectId } });
    if (!project) throw new NotFoundException('Major Project not found');
    const maxMarks = dto.maxMarks ?? project.maxMarks;
    if (dto.marksAwarded > maxMarks) {
      throw new BadRequestException(`Marks (${dto.marksAwarded}) cannot exceed maxMarks (${maxMarks})`);
    }
    const compId = dto.internalAssessmentComponentId ?? project.internalAssessmentComponentId;
    const updated = await this.prisma.majorProject.update({
      where: { id: majorProjectId },
      data: {
        marksAwarded: dto.marksAwarded,
        maxMarks,
        remarks: dto.remarks ?? project.remarks,
        internalAssessmentComponentId: compId ?? null,
        status: ProjectInternshipStatus.EVALUATED,
        evaluatedAt: new Date(),
      },
    });
    await this.syncComponentEntry({
      componentId: compId,
      studentId: project.studentId,
      semesterId: project.semesterId,
      marksAwarded: dto.marksAwarded,
      maxMarks,
      remarks: `Major Project Evaluation: ${project.title}`,
      actorName: user.name,
    });
    return updated;
  }

  @Roles(UserRole.STUDENT)
  @Post('sem8/internships')
  async submitInternship(@CurrentUser() user: AuthUser, @Body() dto: SubmitInternshipDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile not linked');
    const { student, enrolment } = await this.ensureSemester8Student(user.studentId);
    return this.prisma.internshipRecord.upsert({
      where: { studentId_semesterId: { studentId: student.id, semesterId: student.semesterId } },
      update: {
        organizationName: dto.organizationName,
        roleTitle: dto.roleTitle,
        location: dto.location ?? null,
        startDate: dto.startDate,
        endDate: dto.endDate,
        durationWeeks: dto.durationWeeks,
        externalMentorName: dto.externalMentorName ?? null,
        externalMentorContact: dto.externalMentorContact ?? null,
        internalAssessmentComponentId: dto.internalAssessmentComponentId ?? undefined,
        status: ProjectInternshipStatus.SUBMITTED,
      },
      create: {
        studentId: student.id,
        academicEnrolmentId: enrolment.id,
        academicYearId: student.academicYearId,
        semesterId: student.semesterId,
        internalAssessmentComponentId: dto.internalAssessmentComponentId ?? null,
        organizationName: dto.organizationName,
        roleTitle: dto.roleTitle,
        location: dto.location ?? null,
        startDate: dto.startDate,
        endDate: dto.endDate,
        durationWeeks: dto.durationWeeks,
        externalMentorName: dto.externalMentorName ?? null,
        externalMentorContact: dto.externalMentorContact ?? null,
        status: ProjectInternshipStatus.SUBMITTED,
      },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.EXAMINATION)
  @Get('sem8/internships')
  listInternships(@CurrentUser() user: AuthUser) {
    return this.prisma.internshipRecord.findMany({
      where:
        user.role === UserRole.FACULTY && user.facultyId
          ? { supervisors: { some: { facultyId: user.facultyId, isActive: true } } }
          : undefined,
      include: {
        student: { select: { id: true, rollNumber: true, name: true, branchId: true } },
        supervisors: { include: { faculty: true } },
        submissions: { orderBy: { submittedAt: 'desc' } },
        evaluations: { orderBy: { evaluatedAt: 'desc' } },
      },
      orderBy: { startDate: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('sem8/internships/:id/verify')
  async verifyInternship(
    @CurrentUser() user: AuthUser,
    @Param('id') internshipRecordId: string,
    @Body() dto: VerifyInternshipDto
  ) {
    const existing = await this.prisma.internshipRecord.findUnique({ where: { id: internshipRecordId } });
    if (!existing) throw new NotFoundException('Internship record not found.');
    if (dto.facultyId) {
      const fac = await this.prisma.faculty.findUnique({ where: { id: dto.facultyId } });
      if (!fac) throw new NotFoundException('Selected faculty coordinator not found.');
      await this.prisma.internshipSupervisorAssignment.updateMany({
        where: { internshipRecordId, isActive: true },
        data: { isActive: false },
      });
      await this.prisma.internshipSupervisorAssignment.upsert({
        where: { internshipRecordId_facultyId: { internshipRecordId, facultyId: dto.facultyId } },
        update: { isActive: true, assignedBy: user.name, assignedAt: new Date() },
        create: { internshipRecordId, facultyId: dto.facultyId, assignedBy: user.name },
      });
    }
    const updated = await this.prisma.internshipRecord.update({
      where: { id: internshipRecordId },
      data: {
        status: dto.verified ? ProjectInternshipStatus.APPROVED : ProjectInternshipStatus.UNDER_REVIEW,
        verifiedBy: dto.verified ? user.name : null,
        verifiedAt: dto.verified ? new Date() : null,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: dto.verified ? 'VERIFY_INTERNSHIP' : 'UPDATE_INTERNSHIP',
      module: 'Curriculum',
      entityId: internshipRecordId,
      details: `${dto.verified ? 'Verified' : 'Updated'} internship "${existing.organizationName}"`,
    });
    return updated;
  }

  @Roles(UserRole.STUDENT)
  @Post('sem8/internships/:id/submissions')
  async submitInternshipDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') internshipRecordId: string,
    @Body() dto: SubmitInternshipDocDto
  ) {
    const rec = await this.prisma.internshipRecord.findUnique({ where: { id: internshipRecordId } });
    if (!rec || rec.studentId !== user.studentId) {
      throw new ForbiddenException('You can only upload documents to your own Internship record');
    }
    const sub = await this.prisma.internshipSubmission.create({
      data: {
        internshipRecordId,
        documentType: dto.documentType.toUpperCase(),
        fileName: dto.fileName,
        notes: dto.notes ?? null,
      },
    });
    if (dto.documentType.toUpperCase() === 'FINAL_REPORT') {
      await this.prisma.internshipRecord.update({
        where: { id: internshipRecordId },
        data: { status: ProjectInternshipStatus.FINAL_SUBMITTED },
      });
    }
    return sub;
  }

  @Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('sem8/internships/:id/evaluate')
  async evaluateInternship(
    @CurrentUser() user: AuthUser,
    @Param('id') internshipRecordId: string,
    @Body() dto: EvaluateInternshipDto
  ) {
    const rec = await this.prisma.internshipRecord.findUnique({ where: { id: internshipRecordId } });
    if (!rec) throw new NotFoundException('Internship record not found');
    const maxMarks = dto.maxMarks ?? rec.maxMarks;
    const totalMarks = Math.round((dto.supervisorMarks + dto.vivaMarks + dto.reportMarks) * 100) / 100;
    if (totalMarks > maxMarks) {
      throw new BadRequestException(`Combined marks (${totalMarks}) exceed maxMarks (${maxMarks})`);
    }
    const compId = dto.internalAssessmentComponentId ?? rec.internalAssessmentComponentId;
    const finalized = dto.finalized ?? true;
    const evaluation = await this.prisma.internshipEvaluation.create({
      data: {
        internshipRecordId,
        evaluatorName: user.name,
        supervisorMarks: dto.supervisorMarks,
        vivaMarks: dto.vivaMarks,
        reportMarks: dto.reportMarks,
        totalMarks,
        maxMarks,
        feedback: dto.feedback ?? null,
        finalized,
      },
    });
    await this.prisma.internshipRecord.update({
      where: { id: internshipRecordId },
      data: {
        marksAwarded: totalMarks,
        maxMarks,
        internalAssessmentComponentId: compId ?? null,
        status: finalized ? ProjectInternshipStatus.EVALUATED : ProjectInternshipStatus.UNDER_REVIEW,
      },
    });
    if (finalized) {
      await this.syncComponentEntry({
        componentId: compId,
        studentId: rec.studentId,
        semesterId: rec.semesterId,
        marksAwarded: totalMarks,
        maxMarks,
        remarks: `Internship Evaluation: ${rec.organizationName}`,
        actorName: user.name,
      });
    }
    return evaluation;
  }
}

@Module({
  imports: [AssignmentsModule, NotificationsModule],
  controllers: [CurriculumController],
})
export class CurriculumModule {}
