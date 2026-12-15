import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamStatus, ExamType, UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { ExamPlanningService } from './exam-planning.service';

class ExamSubjectItemDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsInt() @Min(1) maximumMarks?: number;
  @IsOptional() @IsInt() @Min(0) passingMarks?: number;
}

class UpdatePlannedExamDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() examinationCode?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() instructions?: string;
  @IsOptional() @IsString() regStart?: string;
  @IsOptional() @IsString() regEnd?: string;
  @IsOptional() @IsString() examStart?: string;
  @IsOptional() @IsString() examEnd?: string;
  @IsOptional() @IsString() timetablePublishDate?: string;
  @IsOptional() @IsString() hallTicketReleaseDate?: string;
  @IsOptional() @IsInt() @Min(1) defaultMaxMarks?: number;
  @IsOptional() @IsInt() @Min(0) defaultPassingMarks?: number;
  @IsOptional() @IsEnum(ExamStatus) status?: ExamStatus;
  @IsOptional() @IsBoolean() outsideCalendarOverride?: boolean;
  @IsOptional() @IsString() overrideJustification?: string;
  @IsOptional() @IsBoolean() clearRevisionFlag?: boolean;
}

class AddExamSubjectsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamSubjectItemDto)
  subjects!: ExamSubjectItemDto[];
}

class CreateTimetableVersionDto {
  @IsOptional() @IsString() revisionReason?: string;
  @IsOptional() @IsString() copyFromVersionId?: string;
}

class TimetableSessionItemDto {
  @IsString() subjectId!: string;
  @IsString() examinationDate!: string;
  @IsString() startTime!: string;
  @IsString() endTime!: string;
  @IsString() reportingTime!: string;
  @IsInt() @Min(15) durationMinutes!: number;
  @IsString() sessionName!: string;
  @IsOptional() @IsString() instructions?: string;
}

class SaveTimetableSessionsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TimetableSessionItemDto)
  sessions!: TimetableSessionItemDto[];
}

class ReviewTimetableDto {
  @IsEnum(['APPROVED', 'REJECTED', 'MODIFICATION_REQUESTED'])
  action!: 'APPROVED' | 'REJECTED' | 'MODIFICATION_REQUESTED';

  @IsOptional() @IsString() comments?: string;
}

@ApiTags('Examination Planning & Timetable')
@ApiBearerAuth()
@Controller()
export class ExamPlanningController {
  constructor(private readonly planning: ExamPlanningService) {}

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examination-planning/windows')
  listApprovedWindows(
    @Query('academicYearId') academicYearId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('examType') examType?: ExamType,
    @Query('scheduleSlot') scheduleSlot?: string,
    @Query('courseId') courseId?: string,
    @Query('branchId') branchId?: string
  ) {
    return this.planning.listApprovedCalendarWindows({
      academicYearId,
      semesterId,
      examType,
      scheduleSlot,
      courseId,
      branchId,
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examination-planning/events')
  listPlanningEvents(
    @Query('academicYearId') academicYearId?: string,
    @Query('courseId') courseId?: string,
    @Query('branchId') branchId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('examType') examType?: ExamType,
    @Query('eventDate') eventDate?: string,
    @Query('planningStatus') planningStatus?: string
  ) {
    return this.planning.listPlanningEvents({
      academicYearId,
      courseId,
      branchId,
      semesterId,
      examType,
      eventDate,
      planningStatus,
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examination-planning/events/:eventId')
  getEventDetails(@Param('eventId') eventId: string) {
    return this.planning.getPlanningEventDetails(eventId);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/applicable-subjects')
  applicableSubjects(@Param('id') id: string) {
    return this.planning.getExamApplicableSubjects(id);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/details')
  examDetails(@Param('id') id: string) {
    return this.planning.getExamDetails(id);
  }

  @Roles(UserRole.EXAMINATION)
  @Patch('examinations/:id/details')
  updateExamDetails(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePlannedExamDto) {
    return this.planning.updateExamination(user, id, dto);
  }

  @Roles(UserRole.EXAMINATION)
  @Delete('examinations/:id')
  deleteDraftExam(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.planning.deleteDraftExam(user, id);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/subjects')
  addSubjects(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AddExamSubjectsDto) {
    return this.planning.addExamSubjects(user, id, dto.subjects);
  }

  @Roles(UserRole.EXAMINATION)
  @Delete('examinations/:id/subjects/:subjectId')
  removeSubject(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('subjectId') subjectId: string) {
    return this.planning.removeExamSubject(user, id, subjectId);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/submit-for-timetable')
  submitForTimetable(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.planning.submitForTimetablePreparation(user, id);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:id/timetable-versions')
  listVersions(@Param('id') id: string) {
    return this.planning.listTimetableVersions(id);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:id/timetable-versions')
  createVersion(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateTimetableVersionDto) {
    return this.planning.createTimetableVersion(user, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('timetable-versions/approvals/pending')
  approvalQueue() {
    return this.planning.listApprovalQueue();
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('timetable-versions/:versionId')
  getVersion(@Param('versionId') versionId: string) {
    return this.planning.getTimetableVersion(versionId);
  }

  @Roles(UserRole.EXAMINATION)
  @Put('timetable-versions/:versionId/sessions')
  saveSessions(@CurrentUser() user: AuthUser, @Param('versionId') versionId: string, @Body() dto: SaveTimetableSessionsDto) {
    return this.planning.saveVersionSessions(user, versionId, dto.sessions);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('timetable-versions/:versionId/validate')
  validateVersion(@Param('versionId') versionId: string) {
    return this.planning.validateTimetableVersion(versionId);
  }

  @Roles(UserRole.EXAMINATION)
  @Post('timetable-versions/:versionId/submit')
  submitVersion(@CurrentUser() user: AuthUser, @Param('versionId') versionId: string) {
    return this.planning.submitTimetableVersion(user, versionId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('timetable-versions/:versionId/review')
  reviewVersion(@CurrentUser() user: AuthUser, @Param('versionId') versionId: string, @Body() dto: ReviewTimetableDto) {
    return this.planning.reviewTimetableVersion(user, versionId, dto);
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('timetable-versions/:versionId/publish')
  publishVersion(@CurrentUser() user: AuthUser, @Param('versionId') versionId: string) {
    return this.planning.publishTimetableVersion(user, versionId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('admin/examination-oversight')
  adminOversight() {
    return this.planning.adminExaminationOversight();
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/examination-schedule')
  facultySchedule(@CurrentUser() user: AuthUser) {
    return this.planning.getFacultyPublishedSchedule(user);
  }

  @Roles(UserRole.STUDENT)
  @Get('student/examination-schedule')
  studentSchedule(@CurrentUser() user: AuthUser) {
    return this.planning.getStudentPublishedSchedule(user);
  }
}
