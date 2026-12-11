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
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamRegistrationStatus, ExamStatus, LabRecordStatus, NotificationType, PracticalSessionStatus, Prisma, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { IsArray, IsEnum, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P5-02 Practical Batch Scheduling & Lab Record Management.
 *
 * Derived from existing infrastructure (no institutional batch-size/ratio policy
 * exists in the codebase, so none is assumed):
 * - Eligibility = existing ExamRegistration (CONFIRMED, subject included) and,
 *   when an EligibilityRecord exists, a passing status (ELIGIBLE/APPROVED_OVERRIDE).
 * - Batch capacity is an explicit per-batch value entered by staff; session room
 *   capacity derives from the existing ExamRoom record (capacity minus blockedSeats).
 * - Conflicts reuse the InvigilationDuty room/faculty date+shift model.
 * - Files use the existing private StorageService; storage URIs are never returned.
 */

class CreatePracticalBatchDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsString() name!: string;
  @IsInt() @Min(1) maxStudents!: number;
}

class AllocateStudentsDto {
  @IsArray() @IsString({ each: true }) studentIds!: string[];
}

class RemoveStudentDto {
  @IsOptional() @IsString() reason?: string;
}

class CreatePracticalSessionDto {
  @IsString() batchId!: string;
  @IsString() roomId!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @IsString() shift!: string;
  @IsOptional() @IsString() startTime?: string;
  @IsOptional() @IsString() endTime?: string;
  @IsOptional() @IsString() examinerFacultyId?: string;
  @IsOptional() @IsString() externalExaminerFacultyId?: string;
  @IsOptional() @IsString() submissionDeadline?: string;
  @IsOptional() @IsString() notes?: string;
}

// Empty string clears the corresponding examiner assignment.
class AssignSessionExaminerDto {
  @IsOptional() @IsString() examinerFacultyId?: string;
  @IsOptional() @IsString() externalExaminerFacultyId?: string;
}

class SubmitLabRecordDto {
  @IsString() subjectId!: string;
  @IsOptional() @IsString() practicalBatchId?: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() @IsString() deadline?: string;
  @IsString() fileName!: string;
  @IsString() contentBase64!: string;
  @IsOptional() @IsString() mimeType?: string;
}

class ReviewLabRecordDto {
  @IsEnum(LabRecordStatus) toStatus!: LabRecordStatus;
  @IsOptional() @IsString() remarks?: string;
}

const LAB_FILE_EXTENSIONS = ['pdf', 'doc', 'docx', 'txt', 'rtf', 'jpg', 'jpeg', 'png'];
const LAB_MAX_SIZE_MB = 10;

const BATCH_INCLUDE = {
  subject: { select: { id: true, code: true, name: true } },
  session: { select: { id: true, name: true, status: true } },
  students: {
    where: { active: true },
    include: { student: { select: { id: true, rollNumber: true, name: true } } },
    orderBy: { allocatedAt: 'asc' as const },
  },
  sessions: { orderBy: { createdAt: 'desc' as const } },
  _count: { select: { students: true } },
} satisfies Prisma.PracticalBatchInclude;

const SESSION_INCLUDE = {
  batch: { select: { id: true, name: true, maxStudents: true } },
  subject: { select: { id: true, code: true, name: true } },
  room: { select: { id: true, roomNumber: true, building: true, capacity: true } },
  examinerFaculty: { select: { id: true, name: true, facultyCode: true, isExternalExaminer: true } },
  externalExaminerFaculty: { select: { id: true, name: true, facultyCode: true, isExternalExaminer: true, externalInstitution: true } },
} satisfies Prisma.PracticalSessionInclude;

// storageUri deliberately excluded from every client-facing select.
const LAB_RECORD_SELECT = {
  id: true, examId: true, subjectId: true, studentId: true, practicalBatchId: true, sessionId: true,
  fileName: true, contentType: true, byteLength: true, checksumSha256: true, version: true,
  status: true, deadline: true, reviewRemarks: true, reviewedById: true, reviewedByName: true,
  reviewedAt: true, submittedAt: true, updatedAt: true,
  subject: { select: { id: true, code: true, name: true } },
  student: { select: { id: true, rollNumber: true, name: true } },
  practicalBatch: { select: { id: true, name: true } },
  session: { select: { id: true, date: true, shift: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.LabRecordSubmissionSelect;

const BLOCKING_ELIGIBILITY = ['ATTENDANCE_SHORTAGE', 'FEE_DUE', 'ATTENDANCE_AND_FEE_BLOCK', 'INELIGIBLE', 'NOT_ENROLLED'];

@Injectable()
@Controller()
@ApiTags('Practicals')
@ApiBearerAuth()
export class PracticalsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private async notifyExaminerQuietly(facultyId: string | null | undefined, title: string, message: string, examId: string, createdBy: string): Promise<void> {
    if (!facultyId || !this.dispatcher) return;
    try {
      await this.dispatcher.createAndDispatch({
        title, message, type: NotificationType.EXAM,
        targetRoles: [UserRole.FACULTY], targetFacultyIds: [facultyId], targetExamId: examId, createdBy,
      });
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private async assertExamOpenForAdjustments(tx: Prisma.TransactionClient, examId: string) {
    const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true, status: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (exam.status === ExamStatus.COMPLETED || exam.status === ExamStatus.RESULTS_PUBLISHED) {
      throw new ConflictException(`Batch adjustments are closed for a ${exam.status} examination`);
    }
    return exam;
  }

  private async assertStudentEligible(
    tx: Prisma.TransactionClient,
    examId: string,
    studentId: string,
    subjectId: string,
  ): Promise<string | null> {
    const reg = await tx.examRegistration.findUnique({
      where: { examId_studentId: { examId, studentId } },
      select: { id: true, status: true, subjectIds: true },
    });
    if (!reg) return 'not registered for this examination';
    if (reg.status === ExamRegistrationStatus.WITHDRAWN) return 'registration withdrawn';
    if (Array.isArray(reg.subjectIds) && reg.subjectIds.length > 0 && !reg.subjectIds.includes(subjectId)) {
      return 'not registered for this subject';
    }
    const elig = await tx.eligibilityRecord.findUnique({
      where: { examId_studentId_subjectId: { examId, studentId, subjectId } },
      select: { status: true },
    });
    if (elig && BLOCKING_ELIGIBILITY.includes(elig.status)) return `eligibility blocked (${elig.status})`;
    return null;
  }

  private async facultySubjectIds(tx: Prisma.TransactionClient, user: AuthUser, branchId?: string): Promise<string[]> {
    if (user.role !== UserRole.FACULTY || !user.facultyId) return [];
    try {
      const rows = await tx.facultyAllocation.findMany({
        where: { facultyId: user.facultyId, status: 'Active', ...(branchId ? { branchId } : {}) },
        select: { subjectId: true },
      });
      return Array.from(new Set(rows.map((r) => r.subjectId)));
    } catch (err) {
      // facultyId columns are UUID-typed; a non-UUID value can never match an allocation.
      if (err instanceof Error && /UUID/i.test(err.message)) return [];
      throw err;
    }
  }

  private mapUnique(err: unknown, message: string): never {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw err;
  }

  // ---------- Practical batches ----------

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-batches')
  async createBatch(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: CreatePracticalBatchDto) {
    if (!dto.name?.trim()) throw new BadRequestException('Batch name is required');
    if (!Number.isInteger(dto.maxStudents) || dto.maxStudents < 1) {
      throw new BadRequestException('maxStudents must be a positive integer');
    }
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true } });
        if (!exam) throw new NotFoundException('Examination not found');
        if (!dto.subjectId?.trim()) throw new BadRequestException('subjectId is required');
        const examSubject = await tx.examinationSubject.findUnique({
          where: { examId_subjectId: { examId, subjectId: dto.subjectId } },
          select: { id: true },
        });
        if (!examSubject) throw new BadRequestException('Subject is not part of this examination');
        if (dto.sessionId) {
          const session = await tx.examinationSession.findUnique({ where: { id: dto.sessionId }, select: { id: true } });
          if (!session) throw new NotFoundException('Examination session not found');
        }
        return tx.practicalBatch.create({
          data: {
            examId, subjectId: dto.subjectId, sessionId: dto.sessionId ?? null,
            name: dto.name.trim(), maxStudents: dto.maxStudents,
            createdById: user.id, createdByName: user.name,
          },
          include: BATCH_INCLUDE,
        });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'CREATE_PRACTICAL_BATCH', module: 'Examinations', entityId: created.id,
        details: `Practical batch "${created.name}" created for examination ${examId}`,
      });
      return created;
    } catch (err) {
      this.mapUnique(err, 'A practical batch with this name already exists for the subject in this examination');
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('examinations/:examId/practical-batches')
  async listBatches(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('subjectId') subjectId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true, branchId: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and: Prisma.PracticalBatchWhereInput[] = [{ examId }];
    if (user.role === UserRole.FACULTY) {
      const subjectIds = await this.facultySubjectIds(this.prisma as Prisma.TransactionClient, user, exam.branchId);
      and.push({ subjectId: { in: subjectIds } });
    }
    if (subjectId) and.push({ subjectId });
    if (status) and.push({ status });
    if (search?.trim()) {
      and.push({
        OR: [
          { name: { contains: search.trim(), mode: Prisma.QueryMode.insensitive } },
          { subject: { code: { contains: search.trim(), mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }
    return this.prisma.practicalBatch.findMany({
      where: { AND: and },
      include: BATCH_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('examinations/:examId/practical-batches/:batchId')
  async getBatch(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('batchId') batchId: string) {
    const batch = await this.prisma.practicalBatch.findUnique({ where: { id: batchId }, include: BATCH_INCLUDE });
    if (!batch || batch.examId !== examId) throw new NotFoundException('Practical batch not found in this examination');
    if (user.role === UserRole.FACULTY) {
      const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { branchId: true } });
      const subjectIds = await this.facultySubjectIds(this.prisma as Prisma.TransactionClient, user, exam?.branchId);
      if (!subjectIds.includes(batch.subjectId)) throw new ForbiddenException('Faculty can only view batches for allocated subjects');
    }
    return batch;
  }

  private async allocateStudentsTx(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    examId: string,
    batchId: string,
    studentIds: string[],
  ): Promise<{ allocated: number; studentIds: string[] }> {
    const batch = await tx.practicalBatch.findUnique({ where: { id: batchId } });
    if (!batch || batch.examId !== examId) throw new NotFoundException('Practical batch not found in this examination');
    await this.assertExamOpenForAdjustments(tx, examId);

    const uniqueIds = Array.from(new Set(studentIds.filter((s) => typeof s === 'string' && s.trim())));
    if (uniqueIds.length === 0) throw new BadRequestException('At least one studentId is required');

    const activeCount = await tx.practicalBatchStudent.count({ where: { batchId, active: true } });
    if (activeCount + uniqueIds.length > batch.maxStudents) {
      throw new BadRequestException(
        `Batch capacity exceeded: ${activeCount} active + ${uniqueIds.length} new > maxStudents ${batch.maxStudents}`,
      );
    }

    for (const studentId of uniqueIds) {
      const reason = await this.assertStudentEligible(tx, examId, studentId, batch.subjectId);
      if (reason) throw new BadRequestException(`Student ${studentId} is ${reason}`);
      const elsewhere = await tx.practicalBatchStudent.findFirst({
        where: { examId, subjectId: batch.subjectId, studentId, active: true },
        select: { id: true },
      });
      if (elsewhere) {
        throw new ConflictException(`Student ${studentId} is already actively allocated to a practical batch for this subject`);
      }
      const historical = await tx.practicalBatchStudent.findUnique({
        where: { batchId_studentId: { batchId, studentId } },
        select: { id: true, active: true },
      });
      if (historical && !historical.active) {
        // Preserve history: reactivate the same row instead of creating a duplicate.
        await tx.practicalBatchStudent.update({
          where: { id: historical.id },
          data: {
            active: true, allocatedById: user.id, allocatedByName: user.name,
            allocatedAt: new Date(), removedAt: null, removedById: null, removedByName: null, removedReason: null,
          },
        });
      } else if (!historical) {
        await tx.practicalBatchStudent.create({
          data: {
            batchId, examId, subjectId: batch.subjectId, studentId,
            allocatedById: user.id, allocatedByName: user.name,
          },
        });
      }
    }
    return { allocated: uniqueIds.length, studentIds: uniqueIds };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-batches/:batchId/students')
  async allocateStudents(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('batchId') batchId: string,
    @Body() dto: AllocateStudentsDto,
  ) {
    try {
      const result = await this.prisma.$transaction(
        (tx) => this.allocateStudentsTx(tx, user, examId, batchId, dto.studentIds ?? []),
        { maxWait: 10000, timeout: 30000 },
      );
      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'ALLOCATE_PRACTICAL_BATCH_STUDENTS', module: 'Examinations', entityId: batchId,
        details: `Allocated ${result.allocated} student(s) to practical batch ${batchId} in examination ${examId}`,
      });
      return result;
    } catch (err) {
      this.mapUnique(err, 'Student is already actively allocated to a practical batch for this subject (concurrent allocation)');
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-batches/:batchId/students/auto-allocate')
  async autoAllocate(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('batchId') batchId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.practicalBatch.findUnique({ where: { id: batchId } });
      if (!batch || batch.examId !== examId) throw new NotFoundException('Practical batch not found in this examination');
      await this.assertExamOpenForAdjustments(tx, examId);
      const activeCount = await tx.practicalBatchStudent.count({ where: { batchId, active: true } });
      const remaining = batch.maxStudents - activeCount;
      if (remaining <= 0) return { allocated: 0, skipped: 0, studentIds: [] as string[] };

      const regs = await tx.examRegistration.findMany({
        where: { examId, status: ExamRegistrationStatus.CONFIRMED },
        select: { studentId: true, subjectIds: true },
        orderBy: { registeredAt: 'asc' },
      });
      const candidates = regs
        .filter((r) => !r.subjectIds?.length || r.subjectIds.includes(batch.subjectId))
        .map((r) => r.studentId);
      const alreadyAllocated = await tx.practicalBatchStudent.findMany({
        where: { examId, subjectId: batch.subjectId, active: true },
        select: { studentId: true },
      });
      const taken = new Set(alreadyAllocated.map((a) => a.studentId));
      const eligible: string[] = [];
      for (const studentId of candidates) {
        if (taken.has(studentId) || eligible.length >= remaining) continue;
        const reason = await this.assertStudentEligible(tx, examId, studentId, batch.subjectId);
        if (!reason) eligible.push(studentId);
      }
      if (eligible.length === 0) return { allocated: 0, skipped: candidates.length, studentIds: [] as string[] };
      const allocated = await this.allocateStudentsTx(tx, user, examId, batchId, eligible);
      return { allocated: allocated.allocated, skipped: candidates.length - eligible.length, studentIds: allocated.studentIds };
    }, { maxWait: 15000, timeout: 60000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'AUTO_ALLOCATE_PRACTICAL_BATCH', module: 'Examinations', entityId: batchId,
      details: `Auto-allocated ${result.allocated} eligible student(s) to practical batch ${batchId}`,
    });
    return result;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-batches/:batchId/students/:studentId/remove')
  async removeStudent(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('batchId') batchId: string,
    @Param('studentId') studentId: string,
    @Body() dto: RemoveStudentDto,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.practicalBatch.findUnique({ where: { id: batchId }, select: { id: true, examId: true } });
      if (!batch || batch.examId !== examId) throw new NotFoundException('Practical batch not found in this examination');
      await this.assertExamOpenForAdjustments(tx, examId);
      const alloc = await tx.practicalBatchStudent.findUnique({
        where: { batchId_studentId: { batchId, studentId } },
      });
      if (!alloc || !alloc.active) throw new NotFoundException('No active allocation for this student in this batch');
      // Soft-remove: historical allocation row is preserved.
      return tx.practicalBatchStudent.update({
        where: { id: alloc.id },
        data: {
          active: false, removedAt: new Date(),
          removedById: user.id, removedByName: user.name,
          removedReason: dto.reason?.trim() || null,
        },
      });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'REMOVE_PRACTICAL_BATCH_STUDENT', module: 'Examinations', entityId: batchId,
      details: `Student ${studentId} removed from practical batch ${batchId} (record preserved inactive)`,
    });
    return updated;
  }

  // ---------- Practical sessions ----------

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-sessions')
  async createSession(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: CreatePracticalSessionDto) {
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const batch = await tx.practicalBatch.findUnique({ where: { id: dto.batchId } });
        if (!batch || batch.examId !== examId) throw new NotFoundException('Practical batch not found in this examination');
        await this.assertExamOpenForAdjustments(tx, examId);

        const room = await tx.examRoom.findUnique({
          where: { id: dto.roomId },
          select: { id: true, capacity: true, blockedSeats: true, status: true },
        });
        if (!room) throw new NotFoundException('Room/laboratory not found');
        if (room.status !== 'Available') throw new BadRequestException(`Room is not Available (status: ${room.status})`);

        const activeStudents = await tx.practicalBatchStudent.count({ where: { batchId: batch.id, active: true } });
        const effectiveCapacity = room.capacity - (room.blockedSeats?.length ?? 0);
        if (activeStudents > effectiveCapacity) {
          throw new ConflictException(
            `Laboratory capacity exceeded: batch has ${activeStudents} active student(s) but room capacity is ${effectiveCapacity} (${room.capacity} minus ${room.blockedSeats?.length ?? 0} blocked seats)`,
          );
        }

        const roomClash = await tx.practicalSession.findFirst({
          where: { roomId: dto.roomId, date: dto.date, shift: dto.shift, status: PracticalSessionStatus.SCHEDULED },
          select: { id: true },
        });
        if (roomClash) throw new ConflictException('Room/laboratory is already booked for a practical session on this date and shift');
        const dutyClash = await tx.invigilationDuty.findFirst({
          where: { roomId: dto.roomId, date: dto.date, shift: dto.shift, status: { notIn: ['DECLINED', 'CANCELLED'] } },
          select: { id: true },
        });
        if (dutyClash) throw new ConflictException('Room/laboratory is already assigned to an invigilation duty on this date and shift');

        if (dto.examinerFacultyId) {
          const examiner = await tx.faculty.findUnique({ where: { id: dto.examinerFacultyId }, select: { id: true } });
          if (!examiner) throw new NotFoundException('Examiner faculty not found');
          const examClash = await tx.practicalSession.findFirst({
            where: { examinerFacultyId: dto.examinerFacultyId, date: dto.date, shift: dto.shift, status: PracticalSessionStatus.SCHEDULED },
            select: { id: true },
          });
          if (examClash) throw new ConflictException('Examiner is already assigned to a practical session on this date and shift');
          const examinerDutyClash = await tx.invigilationDuty.findFirst({
            where: { facultyId: dto.examinerFacultyId, date: dto.date, shift: dto.shift, status: { notIn: ['DECLINED', 'CANCELLED'] } },
            select: { id: true },
          });
          if (examinerDutyClash) throw new ConflictException('Examiner already has an invigilation duty on this date and shift');
        }

        if (dto.externalExaminerFacultyId) {
          if (dto.externalExaminerFacultyId === dto.examinerFacultyId) {
            throw new BadRequestException('Internal and external examiners for a session must be different people');
          }
          const external = await tx.faculty.findUnique({ where: { id: dto.externalExaminerFacultyId }, select: { id: true } });
          if (!external) throw new NotFoundException('External examiner faculty not found');
          const extClash = await tx.practicalSession.findFirst({
            where: {
              OR: [
                { externalExaminerFacultyId: dto.externalExaminerFacultyId, date: dto.date, shift: dto.shift, status: PracticalSessionStatus.SCHEDULED },
                { examinerFacultyId: dto.externalExaminerFacultyId, date: dto.date, shift: dto.shift, status: PracticalSessionStatus.SCHEDULED },
              ],
            },
            select: { id: true },
          });
          if (extClash) throw new ConflictException('External examiner is already assigned to a practical session on this date and shift');
          const extDutyClash = await tx.invigilationDuty.findFirst({
            where: { facultyId: dto.externalExaminerFacultyId, date: dto.date, shift: dto.shift, status: { notIn: ['DECLINED', 'CANCELLED'] } },
            select: { id: true },
          });
          if (extDutyClash) throw new ConflictException('External examiner already has an invigilation duty on this date and shift');
        }

        return tx.practicalSession.create({
          data: {
            batchId: batch.id, examId, subjectId: batch.subjectId, roomId: dto.roomId,
            examinerFacultyId: dto.examinerFacultyId ?? null,
            externalExaminerFacultyId: dto.externalExaminerFacultyId ?? null,
            date: dto.date, shift: dto.shift,
            startTime: dto.startTime ?? null, endTime: dto.endTime ?? null,
            submissionDeadline: dto.submissionDeadline ?? null,
            notes: dto.notes?.trim() || null,
            createdById: user.id, createdByName: user.name,
          },
          include: SESSION_INCLUDE,
        });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'CREATE_PRACTICAL_SESSION', module: 'Examinations', entityId: created.id,
        details: `Practical session scheduled ${dto.date} ${dto.shift} in room ${dto.roomId}, examination ${examId}`,
      });
      const createdSubjectCode = created.subject?.code ?? 'practical';
      const sessionMsg = `Practical session for ${createdSubjectCode} scheduled on ${created.date} (${created.shift}) in room ${created.room?.roomNumber ?? dto.roomId}.`;
      await this.notifyExaminerQuietly(created.examinerFacultyId, `Practical Session Assigned: ${createdSubjectCode}`, sessionMsg, examId, user.name);
      if (created.externalExaminerFacultyId && created.externalExaminerFacultyId !== created.examinerFacultyId) {
        await this.notifyExaminerQuietly(created.externalExaminerFacultyId, `Practical Session Assigned (External Examiner): ${createdSubjectCode}`, sessionMsg, examId, user.name);
      }
      return created;
    } catch (err) {
      this.mapUnique(err, 'Practical session conflicts with an existing booking (concurrent scheduling)');
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('examinations/:examId/practical-sessions')
  async listSessions(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('batchId') batchId?: string,
    @Query('date') date?: string,
    @Query('status') status?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true, branchId: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and: Prisma.PracticalSessionWhereInput[] = [{ examId }];
    if (user.role === UserRole.FACULTY) {
      const subjectIds = await this.facultySubjectIds(this.prisma as Prisma.TransactionClient, user, exam.branchId);
      and.push({
        OR: [
          { subjectId: { in: subjectIds } },
          ...(user.facultyId ? [{ examinerFacultyId: user.facultyId }, { externalExaminerFacultyId: user.facultyId }] : []),
        ],
      });
    }
    if (batchId) and.push({ batchId });
    if (date) and.push({ date });
    if (status && Object.values(PracticalSessionStatus).includes(status as PracticalSessionStatus)) {
      and.push({ status: status as PracticalSessionStatus });
    }
    return this.prisma.practicalSession.findMany({
      where: { AND: and },
      include: SESSION_INCLUDE,
      orderBy: [{ date: 'asc' }, { shift: 'asc' }],
    });
  }

  private async setSessionStatus(
    user: AuthUser, examId: string, sessionId: string,
    to: PracticalSessionStatus, action: string,
  ) {
    const session = await this.prisma.practicalSession.findUnique({ where: { id: sessionId } });
    if (!session || session.examId !== examId) throw new NotFoundException('Practical session not found in this examination');
    if (session.status !== PracticalSessionStatus.SCHEDULED) {
      throw new ConflictException(`Only SCHEDULED sessions can change status (current: ${session.status})`);
    }
    const updated = await this.prisma.practicalSession.update({
      where: { id: sessionId },
      data: { status: to },
      include: SESSION_INCLUDE,
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action, module: 'Examinations', entityId: sessionId,
      details: `Practical session ${sessionId} moved to ${to}`,
    });
    const statusSubjectCode = updated.subject?.code ?? 'practical';
    const statusMsg = `Practical session for ${statusSubjectCode} on ${updated.date} (${updated.shift}) was marked ${to}.`;
    await this.notifyExaminerQuietly(updated.examinerFacultyId, `Practical Session ${to}: ${statusSubjectCode}`, statusMsg, examId, user.name);
    if (updated.externalExaminerFacultyId && updated.externalExaminerFacultyId !== updated.examinerFacultyId) {
      await this.notifyExaminerQuietly(updated.externalExaminerFacultyId, `Practical Session ${to}: ${statusSubjectCode}`, statusMsg, examId, user.name);
    }
    return updated;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Patch('examinations/:examId/practical-sessions/:sessionId/examiner')
  async assignSessionExaminers(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('sessionId') sessionId: string,
    @Body() dto: AssignSessionExaminerDto,
  ) {
    const session = await this.prisma.practicalSession.findUnique({ where: { id: sessionId } });
    if (!session || session.examId !== examId) throw new NotFoundException('Practical session not found in this examination');
    if (session.status !== PracticalSessionStatus.SCHEDULED) {
      throw new ConflictException(`Examiners can only be assigned to SCHEDULED sessions (current: ${session.status})`);
    }
    const normalize = (v: string | undefined) => (v === undefined ? undefined : v.trim() === '' ? null : v.trim());
    const nextInternal = normalize(dto.examinerFacultyId);
    const nextExternal = normalize(dto.externalExaminerFacultyId);
    const finalInternal = nextInternal === undefined ? session.examinerFacultyId : nextInternal;
    const finalExternal = nextExternal === undefined ? session.externalExaminerFacultyId : nextExternal;
    if (finalInternal && finalExternal && finalInternal === finalExternal) {
      throw new BadRequestException('Internal and external examiners for a session must be different people');
    }

    const checkAvailable = async (facultyId: string, label: string) => {
      const faculty = await this.prisma.faculty.findUnique({ where: { id: facultyId }, select: { id: true } });
      if (!faculty) throw new NotFoundException(`${label} faculty not found`);
      const clash = await this.prisma.practicalSession.findFirst({
        where: {
          id: { not: sessionId },
          date: session.date, shift: session.shift, status: PracticalSessionStatus.SCHEDULED,
          OR: [{ examinerFacultyId: facultyId }, { externalExaminerFacultyId: facultyId }],
        },
        select: { id: true },
      });
      if (clash) throw new ConflictException(`${label} is already assigned to a practical session on this date and shift`);
      const dutyClash = await this.prisma.invigilationDuty.findFirst({
        where: { facultyId, date: session.date, shift: session.shift, status: { notIn: ['DECLINED', 'CANCELLED'] } },
        select: { id: true },
      });
      if (dutyClash) throw new ConflictException(`${label} already has an invigilation duty on this date and shift`);
    };
    if (nextInternal) await checkAvailable(nextInternal, 'Internal examiner');
    if (nextExternal) await checkAvailable(nextExternal, 'External examiner');

    const updated = await this.prisma.practicalSession.update({
      where: { id: sessionId },
      data: {
        ...(nextInternal !== undefined ? { examinerFacultyId: nextInternal } : {}),
        ...(nextExternal !== undefined ? { externalExaminerFacultyId: nextExternal } : {}),
      },
      include: SESSION_INCLUDE,
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'ASSIGN_PRACTICAL_EXAMINERS', module: 'Examinations', entityId: sessionId,
      details: `Practical session examiners updated (internal=${updated.examinerFacultyId ?? 'none'}, external=${updated.externalExaminerFacultyId ?? 'none'}) for examination ${examId}`,
    });
    const assignSubjectCode = updated.subject?.code ?? 'practical';
    const msg = `Practical session for ${assignSubjectCode} on ${updated.date} (${updated.shift}) in room ${updated.room?.roomNumber ?? session.roomId}: you are assigned as an examiner.`;
    if (nextInternal && nextInternal !== session.examinerFacultyId) {
      await this.notifyExaminerQuietly(nextInternal, `Practical Session Assigned: ${assignSubjectCode}`, msg, examId, user.name);
    }
    if (nextExternal && nextExternal !== session.externalExaminerFacultyId) {
      await this.notifyExaminerQuietly(nextExternal, `Practical Session Assigned (External Examiner): ${assignSubjectCode}`, msg, examId, user.name);
    }
    return updated;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-sessions/:sessionId/complete')
  async completeSession(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('sessionId') sessionId: string) {
    return this.setSessionStatus(user, examId, sessionId, PracticalSessionStatus.COMPLETED, 'COMPLETE_PRACTICAL_SESSION');
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/practical-sessions/:sessionId/cancel')
  async cancelSession(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('sessionId') sessionId: string) {
    return this.setSessionStatus(user, examId, sessionId, PracticalSessionStatus.CANCELLED, 'CANCEL_PRACTICAL_SESSION');
  }

  // ---------- Lab records ----------

  private async assertCanViewLabRecord(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    record: { examId: string; subjectId: string; studentId: string; sessionId?: string | null },
  ) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.STUDENT) {
      if (user.studentId && record.studentId === user.studentId) return;
      throw new ForbiddenException('Students can only access their own lab records');
    }
    if (user.role === UserRole.FACULTY) {
      if (record.sessionId) {
        const session = await tx.practicalSession.findUnique({
          where: { id: record.sessionId },
          select: { examinerFacultyId: true },
        });
        if (user.facultyId && session?.examinerFacultyId === user.facultyId) return;
      }
      const exam = await tx.examination.findUnique({ where: { id: record.examId }, select: { branchId: true } });
      const subjectIds = await this.facultySubjectIds(tx, user, exam?.branchId);
      if (subjectIds.includes(record.subjectId)) return;
      throw new ForbiddenException('Faculty can only access lab records for allocated subjects or sessions they examine');
    }
    throw new ForbiddenException('You do not have access to lab records');
  }

  @Roles(UserRole.STUDENT)
  @Post('examinations/:examId/lab-records')
  async submitLabRecord(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: SubmitLabRecordDto) {
    if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
    if (!dto.subjectId?.trim()) throw new BadRequestException('subjectId is required');
    if (!dto.fileName?.trim()) throw new BadRequestException('fileName is required');
    if (!dto.contentBase64?.trim()) throw new BadRequestException('File content is required');
    const studentId = user.studentId;

    const context = await this.prisma.$transaction(async (tx) => {
      const exam = await tx.examination.findUnique({ where: { id: examId }, select: { id: true } });
      if (!exam) throw new NotFoundException('Examination not found');
      const examSubject = await tx.examinationSubject.findUnique({
        where: { examId_subjectId: { examId, subjectId: dto.subjectId } },
        select: { id: true },
      });
      if (!examSubject) throw new BadRequestException('Subject is not part of this examination');
      const reason = await this.assertStudentEligible(tx, examId, studentId, dto.subjectId);
      if (reason) throw new BadRequestException(`Student is ${reason}`);
      let sessionDeadline: string | null = null;
      if (dto.sessionId) {
        const session = await tx.practicalSession.findUnique({ where: { id: dto.sessionId } });
        if (!session || session.examId !== examId) throw new BadRequestException('Practical session does not belong to this examination');
        if (session.subjectId !== dto.subjectId) throw new BadRequestException('sessionId does not match the given subjectId');
        if (dto.practicalBatchId && session.batchId !== dto.practicalBatchId) {
          throw new BadRequestException('sessionId does not belong to the given practical batch');
        }
        sessionDeadline = session.submissionDeadline;
      }
      if (dto.practicalBatchId) {
        const batch = await tx.practicalBatch.findUnique({ where: { id: dto.practicalBatchId } });
        if (!batch || batch.examId !== examId || batch.subjectId !== dto.subjectId) {
          throw new BadRequestException('Practical batch does not belong to this examination/subject');
        }
        const alloc = await tx.practicalBatchStudent.findUnique({
          where: { batchId_studentId: { batchId: dto.practicalBatchId, studentId } },
          select: { active: true },
        });
        if (!alloc?.active) throw new BadRequestException('Student is not actively allocated to this practical batch');
      }
      return { sessionDeadline };
    }, { maxWait: 10000, timeout: 30000 });

    const deadline = dto.deadline?.trim() || context.sessionDeadline;
    if (deadline && /^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      const today = new Date().toISOString().slice(0, 10);
      if (today > deadline) throw new BadRequestException(`Lab record submission deadline (${deadline}) has passed`);
    }

    const uploaded = await this.storage.uploadValidatedBase64({
      folder: 'lab-records',
      ownerId: studentId,
      fileName: dto.fileName,
      contentBase64: dto.contentBase64,
      mimeType: dto.mimeType,
      maxSizeMb: LAB_MAX_SIZE_MB,
      allowedExtensions: LAB_FILE_EXTENSIONS,
    });
    const checksumSha256 = createHash('sha256')
      .update(Buffer.from(dto.contentBase64.includes(',') && dto.contentBase64.startsWith('data:') ? dto.contentBase64.split(',').slice(1).join(',') : dto.contentBase64, 'base64'))
      .digest('hex');

    try {
      const saved = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.labRecordSubmission.findUnique({
          where: { examId_studentId_subjectId: { examId, studentId, subjectId: dto.subjectId } },
        });
        if (existing && existing.status !== LabRecordStatus.RETURNED) {
          throw new ConflictException(`A lab record already exists for this subject (status ${existing.status}); resubmission is allowed only after it is returned for correction`);
        }
        if (existing) {
          const updated = await tx.labRecordSubmission.update({
            where: { id: existing.id },
            data: {
              fileName: dto.fileName, storageUri: uploaded.storageUri, contentType: uploaded.contentType,
              byteLength: uploaded.byteLength, checksumSha256, version: existing.version + 1,
              status: LabRecordStatus.SUBMITTED, deadline: deadline ?? existing.deadline,
              practicalBatchId: dto.practicalBatchId ?? existing.practicalBatchId,
              sessionId: dto.sessionId ?? existing.sessionId,
              reviewRemarks: null, reviewedById: null, reviewedByName: null, reviewedAt: null,
              submittedAt: new Date(),
            },
            select: LAB_RECORD_SELECT,
          });
          await tx.labRecordHistory.create({
            data: {
              submissionId: existing.id, action: 'RESUBMITTED',
              fromStatus: existing.status, toStatus: LabRecordStatus.SUBMITTED,
              actorId: user.id, actorName: user.name, actorRole: user.role,
              notes: dto.fileName, metadata: { version: existing.version + 1 } as Prisma.InputJsonValue,
            },
          });
          return updated;
        }
        const created = await tx.labRecordSubmission.create({
          data: {
            examId, subjectId: dto.subjectId, studentId,
            practicalBatchId: dto.practicalBatchId ?? null, sessionId: dto.sessionId ?? null,
            fileName: dto.fileName, storageUri: uploaded.storageUri, contentType: uploaded.contentType,
            byteLength: uploaded.byteLength, checksumSha256, deadline: deadline ?? null,
          },
          select: LAB_RECORD_SELECT,
        });
        await tx.labRecordHistory.create({
          data: {
            submissionId: created.id, action: 'SUBMITTED',
            toStatus: LabRecordStatus.SUBMITTED,
            actorId: user.id, actorName: user.name, actorRole: user.role, notes: dto.fileName,
          },
        });
        return created;
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'SUBMIT_LAB_RECORD', module: 'Examinations', entityId: saved.id,
        details: `Lab record submitted for examination ${examId}, subject ${dto.subjectId}`,
      });
      const { storageUri: _hiddenSubmit, ...safeSaved } = saved as typeof saved & { storageUri?: string };
      return safeSaved;
    } catch (err) {
      this.mapUnique(err, 'A lab record already exists for this student and subject (concurrent submission)');
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.STUDENT)
  @Get('examinations/:examId/lab-records')
  async listLabRecords(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('subjectId') subjectId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true, branchId: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const and: Prisma.LabRecordSubmissionWhereInput[] = [{ examId }];
    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new ForbiddenException('Student profile is not linked to this account');
      and.push({ studentId: user.studentId });
    } else if (user.role === UserRole.FACULTY) {
      const subjectIds = await this.facultySubjectIds(this.prisma as Prisma.TransactionClient, user, exam.branchId);
      and.push({
        OR: [
          { subjectId: { in: subjectIds } },
          ...(user.facultyId ? [{ session: { examinerFacultyId: user.facultyId } }] : []),
        ],
      });
    } else if (!this.isStaff(user)) {
      throw new ForbiddenException('You do not have access to lab records');
    }
    if (subjectId) and.push({ subjectId });
    if (status && Object.values(LabRecordStatus).includes(status as LabRecordStatus)) {
      and.push({ status: status as LabRecordStatus });
    }
    if (search?.trim()) {
      const term = search.trim();
      and.push({
        OR: [
          { fileName: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { student: { rollNumber: { contains: term, mode: Prisma.QueryMode.insensitive } } },
          { student: { name: { contains: term, mode: Prisma.QueryMode.insensitive } } },
        ],
      });
    }
    return this.prisma.labRecordSubmission.findMany({
      where: { AND: and },
      select: LAB_RECORD_SELECT,
      orderBy: { submittedAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.STUDENT)
  @Get('examinations/:examId/lab-records/:recordId')
  async getLabRecord(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Param('recordId') recordId: string) {
    const record = await this.prisma.labRecordSubmission.findUnique({
      where: { id: recordId },
      select: LAB_RECORD_SELECT,
    });
    if (!record || record.examId !== examId) throw new NotFoundException('Lab record not found in this examination');
    await this.assertCanViewLabRecord(this.prisma as Prisma.TransactionClient, user, record);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'VIEW_LAB_RECORD', module: 'Examinations', entityId: recordId,
      details: `Lab record viewed for examination ${examId}`,
    });
    return record;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/lab-records/:recordId/review')
  async reviewLabRecord(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('recordId') recordId: string,
    @Body() dto: ReviewLabRecordDto,
  ) {
    if (user.role === UserRole.STUDENT) {
      throw new ForbiddenException('Students cannot review lab records');
    }
    if (dto.toStatus !== LabRecordStatus.VERIFIED && dto.toStatus !== LabRecordStatus.RETURNED) {
      throw new BadRequestException('Review decision must be VERIFIED or RETURNED');
    }
    if (dto.toStatus === LabRecordStatus.RETURNED && !dto.remarks?.trim()) {
      throw new BadRequestException('Remarks are required when returning a lab record for correction');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.labRecordSubmission.findUnique({ where: { id: recordId } });
      if (!record || record.examId !== examId) throw new NotFoundException('Lab record not found in this examination');
      await this.assertCanViewLabRecord(tx, user, record);
      if (record.status !== LabRecordStatus.SUBMITTED) {
        throw new ConflictException(`Only SUBMITTED lab records can be reviewed (current: ${record.status})`);
      }
      const res = await tx.labRecordSubmission.updateMany({
        where: { id: recordId, status: LabRecordStatus.SUBMITTED },
        data: {
          status: dto.toStatus, reviewRemarks: dto.remarks?.trim() || null,
          reviewedById: user.id, reviewedByName: user.name, reviewedAt: new Date(),
        },
      });
      if (res.count !== 1) throw new ConflictException('Lab record was modified concurrently; reload and retry');
      await tx.labRecordHistory.create({
        data: {
          submissionId: recordId, action: 'REVIEWED',
          fromStatus: record.status, toStatus: dto.toStatus,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.remarks?.trim() || null,
        },
      });
      return tx.labRecordSubmission.findUnique({ where: { id: recordId }, select: LAB_RECORD_SELECT });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'REVIEW_LAB_RECORD', module: 'Examinations', entityId: recordId,
      details: `Lab record ${dto.toStatus} for examination ${examId}`,
    });
    const { storageUri: _hiddenReview, ...safeUpdated } = updated as typeof updated & { storageUri?: string };
    return safeUpdated;
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN, UserRole.FACULTY, UserRole.STUDENT)
  @Get('examinations/:examId/lab-records/:recordId/access-url')
  async labRecordAccessUrl(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Param('recordId') recordId: string,
    @Query('disposition') disposition?: string,
  ) {
    const record = await this.prisma.labRecordSubmission.findUnique({
      where: { id: recordId },
      select: { id: true, examId: true, subjectId: true, studentId: true, sessionId: true, fileName: true, storageUri: true },
    });
    if (!record || record.examId !== examId) throw new NotFoundException('Lab record not found in this examination');
    await this.assertCanViewLabRecord(this.prisma as Prisma.TransactionClient, user, record);
    const mode = disposition === 'download' ? 'DOWNLOAD' : 'VIEW';
    const url = await this.storage.getSignedUrl(record.storageUri, 300);
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: `${mode}_LAB_RECORD`, module: 'Examinations', entityId: recordId,
      details: `Signed ${mode.toLowerCase()} URL issued for lab record "${record.fileName}"`,
    });
    return { url, expiresInSeconds: 300, fileName: record.fileName };
  }
}
