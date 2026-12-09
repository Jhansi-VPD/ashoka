import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExaminationSessionStatus, ExamStatus, Prisma, UserRole } from '@prisma/client';
import { IsDateString, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * P4-01 Examination Session Master.
 * Verified-defect fix (final audit): this module was previously reported complete
 * but no model/endpoints existed. Sessions are first-class rows linked from
 * Examination.sessionId; deleting a session is blocked while examinations use it.
 */

class CreateExaminationSessionDto {
  @IsString() name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() sessionType?: string;
  @IsString() academicYearId!: string;
  @IsString() semesterId!: string;
  @IsDateString() startDate!: string;
  @IsDateString() endDate!: string;
}

class UpdateExaminationSessionDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() sessionType?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
}

class AssociateSessionDto {
  @IsString() sessionId!: string;
}

const SESSION_INCLUDE = {
  academicYear: { select: { id: true, label: true } },
  semester: { select: { id: true, number: true, label: true } },
  _count: { select: { examinations: true } },
} satisfies Prisma.ExaminationSessionInclude;

const IN_FLIGHT_EXAM_STATUSES: ExamStatus[] = [
  ExamStatus.REGISTRATION_OPEN,
  ExamStatus.REGISTRATION_CLOSED,
  ExamStatus.ELIGIBILITY_EVALUATED,
  ExamStatus.TIMETABLE_SEATING_APPROVED,
];

@Injectable()
@Controller()
@ApiTags('Examination Sessions')
@ApiBearerAuth()
export class ExaminationSessionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapUniqueViolation(err: unknown, message: string): never {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw err;
  }

  private parseRange(startDate: string, endDate: string): { start: Date; end: Date } {
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('startDate and endDate must be valid dates');
    }
    if (end < start) throw new BadRequestException('endDate cannot precede startDate');
    return { start, end };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/sessions')
  async createSession(@CurrentUser() user: AuthUser, @Body() dto: CreateExaminationSessionDto) {
    if (!dto.name?.trim()) throw new BadRequestException('Session name is required');
    if (!dto.academicYearId?.trim() || !dto.semesterId?.trim()) {
      throw new BadRequestException('academicYearId and semesterId are required');
    }
    const { start, end } = this.parseRange(dto.startDate, dto.endDate);

    try {
      const [ay, sem] = await Promise.all([
        this.prisma.academicYear.findUnique({ where: { id: dto.academicYearId }, select: { id: true } }),
        this.prisma.semester.findUnique({ where: { id: dto.semesterId }, select: { id: true } }),
      ]);
      if (!ay) throw new NotFoundException('Academic year not found');
      if (!sem) throw new NotFoundException('Semester not found');

      const created = await this.prisma.examinationSession.create({
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          sessionType: dto.sessionType?.trim() || 'SEMESTER',
          academicYearId: dto.academicYearId,
          semesterId: dto.semesterId,
          startDate: start,
          endDate: end,
          status: ExaminationSessionStatus.DRAFT,
          createdById: user.id,
          createdByName: user.name,
        },
        include: SESSION_INCLUDE,
      });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'CREATE_EXAMINATION_SESSION', module: 'Examinations', entityId: created.id,
        details: `Examination session "${created.name}" created`,
      });
      return created;
    } catch (err) {
      this.mapUniqueViolation(err, 'A session with this name already exists for the academic year and semester');
    }
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/sessions')
  async listSessions(
    @Query('status') status?: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('semesterId') semesterId?: string,
    @Query('sessionType') sessionType?: string,
    @Query('search') search?: string,
  ) {
    if (status && !Object.values(ExaminationSessionStatus).includes(status as ExaminationSessionStatus)) {
      throw new BadRequestException(`Invalid session status: ${status}`);
    }
    const where: Prisma.ExaminationSessionWhereInput = {
      ...(status ? { status: status as ExaminationSessionStatus } : {}),
      ...(academicYearId ? { academicYearId } : {}),
      ...(semesterId ? { semesterId } : {}),
      ...(sessionType ? { sessionType } : {}),
      ...(search?.trim() ? { name: { contains: search.trim(), mode: Prisma.QueryMode.insensitive } } : {}),
    };
    return this.prisma.examinationSession.findMany({
      where,
      include: SESSION_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/sessions/:id')
  async getSession(@Param('id') id: string) {
    const row = await this.prisma.examinationSession.findUnique({
      where: { id },
      include: {
        academicYear: { select: { id: true, label: true } },
        semester: { select: { id: true, number: true, label: true } },
        examinations: {
          select: {
            id: true, name: true, type: true, status: true, examStart: true, examEnd: true,
            _count: { select: { registrations: true, subjects: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!row) throw new NotFoundException('Examination session not found');
    return row;
  }

  @Roles(UserRole.EXAMINATION)
  @Patch('examinations/sessions/:id')
  async updateSession(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateExaminationSessionDto) {
    const existing = await this.prisma.examinationSession.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Examination session not found');
    if (existing.status === ExaminationSessionStatus.LOCKED) {
      throw new ConflictException('Locked examination sessions cannot be modified');
    }
    const startIso = dto.startDate ?? existing.startDate.toISOString();
    const endIso = dto.endDate ?? existing.endDate.toISOString();
    const { start, end } = this.parseRange(startIso, endIso);

    try {
      const updated = await this.prisma.examinationSession.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          ...(dto.sessionType !== undefined ? { sessionType: dto.sessionType.trim() || 'SEMESTER' } : {}),
          startDate: start,
          endDate: end,
        },
        include: SESSION_INCLUDE,
      });
      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'UPDATE_EXAMINATION_SESSION', module: 'Examinations', entityId: id,
        details: `Examination session "${updated.name}" updated`,
      });
      return updated;
    } catch (err) {
      this.mapUniqueViolation(err, 'A session with this name already exists for the academic year and semester');
    }
  }

  @Roles(UserRole.EXAMINATION)
  @Delete('examinations/sessions/:id')
  async deleteSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.examinationSession.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!existing) throw new NotFoundException('Examination session not found');
    const linked = await this.prisma.examination.count({ where: { sessionId: id } });
    if (linked > 0) {
      throw new ConflictException(
        `Cannot delete examination session: ${linked} examination(s) are associated with it. Detach or close those examinations first.`,
      );
    }
    await this.prisma.examinationSession.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'DELETE_EXAMINATION_SESSION', module: 'Examinations', entityId: id,
      details: `Examination session "${existing.name}" deleted`,
    });
    return { message: 'Examination session deleted successfully' };
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/sessions/:id/activate')
  async activateSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.setSessionStatus(user, id, ExaminationSessionStatus.ACTIVE, 'ACTIVATE_EXAMINATION_SESSION');
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/sessions/:id/deactivate')
  async deactivateSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.examinationSession.findUnique({ where: { id }, select: { status: true } });
    if (!existing) throw new NotFoundException('Examination session not found');
    if (existing.status !== ExaminationSessionStatus.ACTIVE) {
      throw new ConflictException(`Only an ACTIVE session can be deactivated (current: ${existing.status})`);
    }
    const inFlight = await this.prisma.examination.count({
      where: { sessionId: id, status: { in: IN_FLIGHT_EXAM_STATUSES } },
    });
    if (inFlight > 0) {
      throw new ConflictException(
        `Cannot deactivate session: ${inFlight} associated examination(s) are still in progress. Complete or move them to DRAFT first.`,
      );
    }
    return this.setSessionStatus(user, id, ExaminationSessionStatus.INACTIVE, 'DEACTIVATE_EXAMINATION_SESSION');
  }

  private async setSessionStatus(user: AuthUser, id: string, to: ExaminationSessionStatus, action: string) {
    const existing = await this.prisma.examinationSession.findUnique({ where: { id }, select: { status: true, name: true } });
    if (!existing) throw new NotFoundException('Examination session not found');
    const allowedFrom: ExaminationSessionStatus[] =
      to === ExaminationSessionStatus.ACTIVE
        ? [ExaminationSessionStatus.DRAFT, ExaminationSessionStatus.INACTIVE]
        : [ExaminationSessionStatus.ACTIVE];
    if (!allowedFrom.includes(existing.status)) {
      throw new ConflictException(`Cannot move examination session from ${existing.status} to ${to}`);
    }
    const updated = await this.prisma.examinationSession.update({
      where: { id },
      data: { status: to },
      include: SESSION_INCLUDE,
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action, module: 'Examinations', entityId: id,
      details: `Examination session "${updated.name}" ${to === ExaminationSessionStatus.ACTIVE ? 'activated' : 'deactivated'}`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION)
  @Post('examinations/:examId/session')
  async associateExamWithSession(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: AssociateSessionDto) {
    if (!dto.sessionId?.trim()) throw new BadRequestException('sessionId is required');
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true, sessionId: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const session = await this.prisma.examinationSession.findUnique({
      where: { id: dto.sessionId },
      select: { id: true, status: true, name: true },
    });
    if (!session) throw new NotFoundException('Examination session not found');
    if (session.status === ExaminationSessionStatus.LOCKED) {
      throw new ConflictException('Locked examination sessions cannot accept new examinations');
    }
    if (exam.sessionId && exam.sessionId !== session.id) {
      throw new ConflictException('Examination is already associated with a different session; detach it first');
    }
    const updated = await this.prisma.examination.update({
      where: { id: examId },
      data: { sessionId: session.id },
      include: { session: { select: { id: true, name: true, status: true } } },
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'ASSOCIATE_EXAM_WITH_SESSION', module: 'Examinations', entityId: examId,
      details: `Examination associated with session "${session.name}"`,
    });
    return updated;
  }

  @Roles(UserRole.EXAMINATION)
  @Delete('examinations/:examId/session')
  async detachExamFromSession(@CurrentUser() user: AuthUser, @Param('examId') examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      select: { id: true, sessionId: true, status: true },
    });
    if (!exam) throw new NotFoundException('Examination not found');
    if (!exam.sessionId) throw new ConflictException('Examination is not associated with any session');
    if (exam.status !== ExamStatus.DRAFT) {
      throw new ConflictException('Only DRAFT examinations can be detached from a session');
    }
    const updated = await this.prisma.examination.update({
      where: { id: examId },
      data: { sessionId: null },
      include: { session: { select: { id: true, name: true, status: true } } },
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'DETACH_EXAM_FROM_SESSION', module: 'Examinations', entityId: examId,
      details: 'Examination detached from its session',
    });
    return updated;
  }
}
