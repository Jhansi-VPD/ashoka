import {
  BadRequestException,
  Body,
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
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationType, UserRole } from '@prisma/client';
import { IsIn, IsOptional, IsString } from 'class-validator';
import type { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

function getClientIp(req: Request): string {
  return req.ip || req.headers['x-forwarded-for']?.toString() || '127.0.0.1';
}

class CreateStudentQueryDto {
  @IsString() facultyId!: string;
  @IsOptional() @IsString() subjectId?: string;
  @IsString() title!: string;
  @IsIn(['MARKS', 'ATTENDANCE', 'SYLLABUS', 'EXAM', 'GENERAL']) category!: string;
  @IsIn(['LOW', 'MEDIUM', 'HIGH']) priority!: string;
  @IsString() message!: string;
}

class ReplyQueryDto {
  @IsString() message!: string;
  @IsOptional() @IsString() attachmentName?: string;
  @IsOptional() @IsString() attachmentUrl?: string;
}

class UpdateQueryStatusDto {
  @IsIn(['OPEN', 'RESOLVED', 'ESCALATED']) status!: string;
  @IsOptional() @IsString() escalatedNote?: string;
}

class CreateCannedReplyDto {
  @IsString() title!: string;
  @IsString() content!: string;
}

@ApiTags('Student Queries')
@ApiBearerAuth()
@Controller('queries')
export class QueriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  @Roles(UserRole.FACULTY, UserRole.STUDENT, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get()
  async listQueries(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('subjectId') subjectId?: string
  ) {
    const where: Record<string, unknown> = {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(priority && priority !== 'ALL' ? { priority } : {}),
      ...(subjectId && subjectId !== 'ALL' ? { subjectId } : {}),
    };
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
      where.facultyId = user.facultyId;
    } else if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new NotFoundException('Student profile not linked');
      where.studentId = user.studentId;
    }

    return this.prisma.studentQuery.findMany({
      where,
      include: {
        student: { select: { id: true, rollNumber: true, name: true, institutionalEmail: true } },
        subject: { select: { id: true, code: true, name: true } },
        replies: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { lastUpdatedAt: 'desc' },
    });
  }

  @Roles(UserRole.STUDENT)
  @Post()
  async createQuery(@CurrentUser() user: AuthUser, @Body() dto: CreateStudentQueryDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const created = await this.prisma.studentQuery.create({
      data: {
        studentId: user.studentId,
        facultyId: dto.facultyId,
        subjectId: dto.subjectId || null,
        title: dto.title.trim(),
        category: dto.category,
        priority: dto.priority,
        status: 'OPEN',
        unreadByFaculty: true,
        replies: {
          create: {
            senderUserId: user.id,
            senderRole: user.role,
            senderName: user.name,
            message: dto.message.trim(),
          },
        },
      },
      include: { replies: true },
    });

    await this.prisma.notification.create({
      data: {
        title: `New Student Query (${dto.priority})`,
        message: `${user.name}: ${dto.title}`,
        type: NotificationType.GENERAL,
        targetRoles: [UserRole.FACULTY],
        targetFacultyIds: [dto.facultyId],
        createdBy: user.name,
      },
    });

    return created;
  }

  @Roles(UserRole.FACULTY)
  @Post(':id/read')
  async markRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const q = await this.prisma.studentQuery.findUnique({ where: { id } });
    if (!q || q.facultyId !== user.facultyId) throw new ForbiddenException('Query not accessible');
    return this.prisma.studentQuery.update({ where: { id }, data: { unreadByFaculty: false } });
  }

  @Roles(UserRole.FACULTY, UserRole.STUDENT, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Post(':id/reply')
  async reply(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReplyQueryDto) {
    const q = await this.prisma.studentQuery.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Query not found');
    if (user.role === UserRole.FACULTY && q.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your student query');
    }
    if (user.role === UserRole.STUDENT && q.studentId !== user.studentId) {
      throw new ForbiddenException('Not your query');
    }
    if (!dto.message.trim()) throw new BadRequestException('Reply message cannot be empty');

    const reply = await this.prisma.queryReply.create({
      data: {
        queryId: id,
        senderUserId: user.id,
        senderRole: user.role,
        senderName: user.name,
        message: dto.message.trim(),
        attachmentName: dto.attachmentName?.trim() || null,
        attachmentUrl: dto.attachmentUrl?.trim() || null,
      },
    });

    await this.prisma.studentQuery.update({
      where: { id },
      data: {
        lastUpdatedAt: new Date(),
        unreadByFaculty: user.role === UserRole.STUDENT,
      },
    });

    return reply;
  }

  @Roles(UserRole.FACULTY, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateQueryStatusDto,
    @Req() req: Request
  ) {
    const q = await this.prisma.studentQuery.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Query not found');
    if (user.role === UserRole.FACULTY && q.facultyId !== user.facultyId) {
      throw new ForbiddenException('Not your student query');
    }

    const updated = await this.prisma.studentQuery.update({
      where: { id },
      data: {
        status: dto.status,
        escalatedNote: dto.escalatedNote?.trim() || q.escalatedNote,
        unreadByFaculty: false,
        lastUpdatedAt: new Date(),
      },
    });

    if (dto.status === 'ESCALATED') {
      await this.prisma.notification.create({
        data: {
          title: `Escalated Student Query: ${q.title}`,
          message: `${user.name} escalated a ${q.priority} query to Admin. ${dto.escalatedNote ?? ''}`,
          type: NotificationType.GENERAL,
          targetRoles: [UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN],
          createdBy: user.name,
        },
      });
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'UPDATE_QUERY_STATUS',
      module: 'StudentQueries',
      entityId: id,
      details: `Query "${q.title}" changed ${q.status} -> ${dto.status}`,
      oldValue: q.status,
      newValue: dto.status,
      ipAddress: getClientIp(req),
    });

    return updated;
  }

  @Roles(UserRole.FACULTY)
  @Get('canned-replies')
  listCanned(@CurrentUser() user: AuthUser) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.cannedReply.findMany({
      where: { facultyId: user.facultyId },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.FACULTY)
  @Post('canned-replies')
  createCanned(@CurrentUser() user: AuthUser, @Body() dto: CreateCannedReplyDto) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    return this.prisma.cannedReply.create({
      data: { facultyId: user.facultyId, title: dto.title.trim(), content: dto.content.trim() },
    });
  }

  @Roles(UserRole.FACULTY)
  @Delete('canned-replies/:id')
  async deleteCanned(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const c = await this.prisma.cannedReply.findUnique({ where: { id } });
    if (!c || c.facultyId !== user.facultyId) throw new ForbiddenException('Not your template');
    await this.prisma.cannedReply.delete({ where: { id } });
    return { ok: true };
  }
}

@Module({
  controllers: [QueriesController],
})
export class QueriesModule {}
