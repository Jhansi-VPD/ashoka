import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationType, Prisma, UserRole } from '@prisma/client';
import { ArrayNotEmpty, IsArray, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { getNotificationChannels } from '../common/settings.util';
import { getOrLoadSharedCache } from '../common/ttl-cache';
import { PrismaService } from '../prisma/prisma.service';

class CreateCircularDto {
  @IsString() @IsNotEmpty({ message: 'Circular title is required.' }) title!: string;
  @IsString() @IsNotEmpty({ message: 'Circular message is required.' }) message!: string;
  @IsOptional() @IsEnum(NotificationType) type?: NotificationType;
  @IsArray() @ArrayNotEmpty({ message: 'Select at least one target role.' }) @IsEnum(UserRole, { each: true }) targetRoles!: UserRole[];
  @IsOptional() @IsString() targetStudentId?: string;
  @IsOptional() @IsArray() targetFacultyIds?: string[];
  @IsOptional() @IsUUID() targetExamId?: string;
  @IsOptional() @IsUUID() targetCalendarId?: string;
  @IsOptional() @IsUUID() targetCourseId?: string;
  @IsOptional() @IsUUID() targetBranchId?: string;
  @IsOptional() @IsUUID() targetSemesterId?: string;
  @IsOptional() @IsUUID() targetBatchId?: string;
}

interface DispatchableNotification {
  id: string;
  targetRoles: UserRole[];
  targetStudentId: string | null;
  targetFacultyIds: string[];
  targetCalendarId: string | null;
  targetCourseId: string | null;
  targetBranchId: string | null;
  targetSemesterId: string | null;
  targetBatchId: string | null;
}

/**
 * Records per-recipient, per-channel delivery status (PRD §4/§8). Deployment is
 * in-portal only: IN_APP rows are delivered immediately and read receipts stay
 * in NotificationReadState; EMAIL/SMS/PUSH rows record 'Skipped' because no
 * external provider integrations exist.
 */
@Injectable()
export class NotificationDispatchService {
  constructor(private readonly prisma: PrismaService) {}

  async dispatch(
    notificationId: string
  ): Promise<{ notificationId: string; recipients: number; delivered: number; skipped: number; idempotent?: boolean }> {
    const notification = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!notification) throw new NotFoundException('Notification not found');
    const existing = await this.prisma.notificationDelivery.count({ where: { notificationId } });
    if (existing > 0) {
      return { notificationId, recipients: 0, delivered: 0, skipped: 0, idempotent: true };
    }
    const users = await this.resolveRecipients(notification);
    const channels = await getNotificationChannels(this.prisma);
    const rows: Prisma.NotificationDeliveryCreateManyInput[] = [];
    for (const u of users) {
      const mobile = u.student?.mobile ?? null;
      const pushToken = u.pushToken;
      rows.push(
        this.row(
          notificationId,
          'IN_APP',
          u.email,
          channels.IN_APP
            ? { status: 'Delivered', sentAt: new Date() }
            : { status: 'Skipped', error: 'IN_APP channel disabled in settings' }
        )
      );
      rows.push(
        this.row(
          notificationId,
          'EMAIL',
          u.email,
          channels.EMAIL
            ? { status: 'Skipped', error: 'External email provider not integrated (in-portal deployment)' }
            : { status: 'Skipped', error: 'EMAIL channel disabled in settings' }
        )
      );
      rows.push(
        this.row(
          notificationId,
          'SMS',
          mobile ?? 'unavailable',
          !mobile
            ? { status: 'Skipped', error: 'No mobile number on student record' }
            : channels.SMS
              ? { status: 'Skipped', error: 'External SMS provider not integrated (in-portal deployment)' }
              : { status: 'Skipped', error: 'SMS channel disabled in settings' }
        )
      );
      rows.push(
        this.row(
          notificationId,
          'PUSH',
          pushToken ?? 'unavailable',
          !pushToken
            ? { status: 'Skipped', error: 'No push token registered for user' }
            : channels.PUSH
              ? { status: 'Skipped', error: 'External push provider not integrated (in-portal deployment)' }
              : { status: 'Skipped', error: 'PUSH channel disabled in settings' }
        )
      );
    }
    if (rows.length > 0) {
      await this.prisma.notificationDelivery.createMany({ data: rows });
    }
    const delivered = rows.filter((r) => r.status === 'Delivered').length;
    return { notificationId, recipients: users.length, delivered, skipped: rows.length - delivered };
  }

  private row(
    notificationId: string,
    channel: string,
    recipient: string,
    outcome: { status: string; error?: string; sentAt?: Date }
  ): Prisma.NotificationDeliveryCreateManyInput {
    return {
      notificationId,
      channel,
      recipient,
      status: outcome.status,
      error: outcome.error ?? null,
      sentAt: outcome.sentAt ?? null,
    };
  }

  /**
   * Creates + dispatches an in-portal notification while preventing duplicate notifications
   * when an operation (such as publish or revision notification) is retried.
   */
  async createAndDispatch(params: {
    title: string;
    message: string;
    type?: NotificationType;
    targetRoles: UserRole[];
    targetStudentId?: string;
    targetFacultyIds?: string[];
    targetExamId?: string;
    targetCalendarId?: string;
    targetCourseId?: string;
    targetBranchId?: string;
    targetSemesterId?: string;
    targetBatchId?: string;
    createdBy: string;
    dedupeSeconds?: number;
  }) {
    const windowSec = params.dedupeSeconds ?? 30;
    if (windowSec > 0) {
      const recent = await this.prisma.notification.findFirst({
        where: {
          title: params.title,
          message: params.message,
          ...(params.targetExamId ? { targetExamId: params.targetExamId } : {}),
          ...(params.targetCalendarId ? { targetCalendarId: params.targetCalendarId } : {}),
          createdAt: { gte: new Date(Date.now() - windowSec * 1000) },
        },
      });
      if (recent) return { notification: recent, deduplicated: true };
    }
    const created = await this.prisma.notification.create({
      data: {
        title: params.title,
        message: params.message,
        type: params.type ?? NotificationType.GENERAL,
        targetRoles: params.targetRoles,
        targetStudentId: params.targetStudentId,
        targetFacultyIds: params.targetFacultyIds ?? [],
        targetExamId: params.targetExamId,
        targetCalendarId: params.targetCalendarId,
        targetCourseId: params.targetCourseId,
        targetBranchId: params.targetBranchId,
        targetSemesterId: params.targetSemesterId,
        targetBatchId: params.targetBatchId,
        createdBy: params.createdBy,
      },
    });
    const delivery = await this.dispatch(created.id);
    return { notification: created, delivery, deduplicated: false };
  }

  /**
   * Sends a personal notification about the latest published academic calendar
   * that applies to a newly created student or faculty member.
   */
  async notifyNewUserAboutPublishedCalendar(params: {
    role: 'STUDENT' | 'FACULTY';
    studentId?: string;
    facultyId?: string;
    displayName: string;
  }): Promise<{ notificationId: string } | null> {
    const calendars = await this.prisma.academicCalendar.findMany({
      where: { status: 'PUBLISHED' },
      include: { academicYear: true, applicabilities: true },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    });
    if (calendars.length === 0) return null;

    let match: (typeof calendars)[number] | undefined;
    if (params.role === UserRole.STUDENT && params.studentId) {
      const student = await this.prisma.student.findUnique({
        where: { id: params.studentId },
        select: { courseId: true, branchId: true, semesterId: true, departmentId: true },
      });
      if (!student) return null;
      match = calendars.find((cal) => {
        if (cal.branchId && cal.branchId !== student.branchId) return false;
        if (cal.semesterId && cal.semesterId !== student.semesterId) return false;
        if (cal.applicabilities.length > 0) {
          return cal.applicabilities.some(
            (app) =>
              app.courseId === student.courseId &&
              (!app.departmentId || app.departmentId === student.departmentId)
          );
        }
        return !cal.courseId || cal.courseId === student.courseId;
      });
    } else if (params.role === UserRole.FACULTY && params.facultyId) {
      const faculty = await this.prisma.faculty.findUnique({
        where: { id: params.facultyId },
        select: {
          departmentId: true,
          allocations: { where: { status: 'Active' }, select: { branchId: true, semesterId: true } },
        },
      });
      if (!faculty) return null;
      const branches = await this.prisma.branch.findMany({
        select: { id: true, courseId: true, departmentId: true },
      });
      const courseIds = new Set(
        branches.filter((b) => b.departmentId === faculty.departmentId).map((b) => b.courseId)
      );
      const allocBranchIds = new Set(faculty.allocations.map((a) => a.branchId));
      for (const a of faculty.allocations) {
        const br = branches.find((b) => b.id === a.branchId);
        if (br) courseIds.add(br.courseId);
      }
      const allocSemesterIds = new Set(faculty.allocations.map((a) => a.semesterId));
      match = calendars.find((cal) => {
        if (cal.branchId && !allocBranchIds.has(cal.branchId)) {
          const br = branches.find((b) => b.id === cal.branchId);
          if (!br || br.departmentId !== faculty.departmentId) return false;
        }
        if (cal.semesterId && !allocSemesterIds.has(cal.semesterId)) {
          if (faculty.allocations.length > 0) return false;
        }
        if (cal.applicabilities.length > 0) {
          return cal.applicabilities.some(
            (app) =>
              courseIds.has(app.courseId) &&
              (!app.departmentId || app.departmentId === faculty.departmentId)
          );
        }
        return !cal.courseId || courseIds.has(cal.courseId);
      });
    }
    if (!match) return null;

    const publishedDate = (match.publishedAt ?? match.createdAt).toISOString().slice(0, 10);
    const ayLabel = match.academicYear?.label ? `Academic Year ${match.academicYear.label}` : match.name;
    const { notification } = await this.createAndDispatch({
      title: `Academic Calendar Published: ${match.name}`,
      message: `Welcome ${params.displayName}. Academic Calendar for ${ayLabel} (${match.name}) was published on ${publishedDate} (${match.startDate} to ${match.endDate}). Click to review the official academic schedule.`,
      type: NotificationType.GENERAL,
      targetRoles: [params.role],
      targetStudentId: params.role === UserRole.STUDENT ? params.studentId : undefined,
      targetFacultyIds: params.role === UserRole.FACULTY && params.facultyId ? [params.facultyId] : [],
      targetCalendarId: match.id,
      targetCourseId: match.courseId ?? undefined,
      targetBranchId: match.branchId ?? undefined,
      targetSemesterId: match.semesterId ?? undefined,
      createdBy: 'System',
      dedupeSeconds: 0,
    });
    return { notificationId: notification.id };
  }

  // Mirrors myNotifications recipient scoping: role list + student & faculty scope narrowing.
  private async resolveRecipients(notification: DispatchableNotification) {
    const users = await this.prisma.user.findMany({
      where: {
        role: { in: notification.targetRoles },
        active: true,
        ...(notification.targetStudentId ? { student: { id: notification.targetStudentId } } : {}),
      },
      include: {
        student: { select: { mobile: true, courseId: true, branchId: true, semesterId: true, batchId: true } },
        faculty: {
          select: {
            id: true,
            departmentId: true,
            allocations: { where: { status: 'Active' }, select: { semesterId: true, branchId: true } },
          },
        },
      },
    });
    const targetBranch = notification.targetBranchId
      ? await this.prisma.branch.findUnique({ where: { id: notification.targetBranchId }, select: { departmentId: true } })
      : null;
    const calCourseIds = new Set<string>();
    if (notification.targetCalendarId && (this.prisma as any).academicCalendarApplicability) {
      const apps = await this.prisma.academicCalendarApplicability.findMany({
        where: { academicCalendarId: notification.targetCalendarId },
        select: { courseId: true },
      });
      apps.forEach((a) => calCourseIds.add(a.courseId));
    }
    const allBranches =
      calCourseIds.size > 0
        ? await this.prisma.branch.findMany({ select: { id: true, courseId: true, departmentId: true } })
        : [];

    return users.filter((u) => {
      if (u.role === UserRole.STUDENT) {
        const s = u.student;
        if (!s) return false;
        const matchesCalendarCourse = calCourseIds.size === 0 || calCourseIds.has(s.courseId);
        return (
          matchesCalendarCourse &&
          (!notification.targetCourseId || s.courseId === notification.targetCourseId) &&
          (!notification.targetBranchId || s.branchId === notification.targetBranchId) &&
          (!notification.targetSemesterId || s.semesterId === notification.targetSemesterId) &&
          (!notification.targetBatchId || s.batchId === notification.targetBatchId)
        );
      }
      if (u.role === UserRole.FACULTY) {
        const f = u.faculty;
        if (!f) return notification.targetFacultyIds.length === 0;
        if (notification.targetFacultyIds.length > 0 && !notification.targetFacultyIds.includes(f.id)) {
          return false;
        }
        if (calCourseIds.size > 0) {
          const allocMatchesCourse =
            f.allocations.length > 0 &&
            f.allocations.some((a) => {
              const br = allBranches.find((b) => b.id === a.branchId);
              return br ? calCourseIds.has(br.courseId) : false;
            });
          const deptMatchesCourse = allBranches.some((b) => calCourseIds.has(b.courseId) && b.departmentId === f.departmentId);
          if (!allocMatchesCourse && !deptMatchesCourse) return false;
        }
        if (notification.targetSemesterId || notification.targetBranchId) {
          if (f.allocations.length > 0) {
            return f.allocations.some(
              (a) =>
                (!notification.targetSemesterId || a.semesterId === notification.targetSemesterId) &&
                (!notification.targetBranchId || a.branchId === notification.targetBranchId)
            );
          }
          if (targetBranch && f.departmentId !== targetBranch.departmentId) return false;
        }
      }
      return true;
    });
  }
}

@ApiTags('Notifications & Circulars')
@ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: NotificationDispatchService,
    private readonly audit: AuditService,
  ) {}

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.FACULTY)
  @Post('circulars')
  async createCircular(@CurrentUser() user: AuthUser, @Body() dto: CreateCircularDto) {
    const cleanTitle = dto.title.trim();
    const cleanMessage = dto.message.trim();
    if (!cleanTitle || !cleanMessage) {
      throw new BadRequestException('Circular title and message cannot be blank.');
    }
    const created = await this.prisma.notification.create({
      data: {
        title: cleanTitle,
        message: cleanMessage,
        type: dto.type ?? NotificationType.GENERAL,
        targetRoles: dto.targetRoles,
        targetStudentId: dto.targetStudentId,
        targetFacultyIds: dto.targetFacultyIds ?? [],
        targetExamId: dto.targetExamId,
        targetCalendarId: dto.targetCalendarId,
        targetCourseId: dto.targetCourseId,
        targetBranchId: dto.targetBranchId,
        targetSemesterId: dto.targetSemesterId,
        targetBatchId: dto.targetBatchId,
        createdBy: user.name,
      },
    });
    const delivery = await this.dispatcher.dispatch(created.id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_CIRCULAR',
      module: 'Notifications',
      entityId: created.id,
      details: `Published circular "${created.title}" to roles [${created.targetRoles.join(', ')}]`,
    });
    return { ...created, delivery };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('notifications/:id/dispatch')
  async dispatchNotification(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const result = await this.dispatcher.dispatch(id);
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'DISPATCH_NOTIFICATION',
      module: 'Notifications',
      entityId: id,
      details: `Dispatched multi-channel notification ${id}`,
    });
    return result;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
  @Get('notifications/deliveries/batch')
  async batchNotificationDeliveries(@Query('ids') idsParam?: string) {
    const ids = (idsParam ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
    if (ids.length === 0) return [];
    return this.prisma.notificationDelivery.findMany({
      where: { notificationId: { in: ids } },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
  @Get('notifications/:id/deliveries')
  async notificationDeliveries(@Param('id') id: string) {
    const [rows, byChannel] = await Promise.all([
      this.prisma.notificationDelivery.findMany({ where: { notificationId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.notificationDelivery.groupBy({
        by: ['channel', 'status'],
        where: { notificationId: id },
        _count: { _all: true },
      }),
    ]);
    return {
      notificationId: id,
      summary: byChannel.map((g) => ({ channel: g.channel, status: g.status, count: g._count._all })),
      deliveries: rows,
    };
  }

  @Get('circulars')
  getCirculars(@CurrentUser() user: AuthUser) {
    return this.myNotifications(user);
  }

  @Get('notifications/me')
  async myNotifications(@CurrentUser() user: AuthUser) {
    // Scope targeting narrows STUDENT recipients by course/branch/semester/batch.
    // Staff roles keep visibility so exam-cell/admin can manage scoped circulars.
    const [stuProfile, facProfile, branches] = await Promise.all([
      user.role === UserRole.STUDENT && user.studentId
        ? this.prisma.student.findUnique({
            where: { id: user.studentId },
            select: { courseId: true, branchId: true, semesterId: true, batchId: true },
          })
        : Promise.resolve(null),
      user.role === UserRole.FACULTY && user.facultyId
        ? this.prisma.faculty.findUnique({
            where: { id: user.facultyId },
            relationLoadStrategy: 'join',
            select: {
              id: true,
              departmentId: true,
              allocations: { where: { status: 'Active' }, select: { semesterId: true, branchId: true } },
            },
          })
        : Promise.resolve(null),
      user.role === UserRole.FACULTY || user.role === UserRole.STUDENT
        ? getOrLoadSharedCache('notifications:branches', 180_000, () =>
            this.prisma.branch.findMany({ select: { id: true, courseId: true, departmentId: true } }),
          )
        : Promise.resolve([]),
    ]);

    let scopeWhere: Prisma.NotificationWhereInput = {};
    if (stuProfile) {
      scopeWhere = {
        AND: [
          { OR: [{ targetCourseId: null }, { targetCourseId: stuProfile.courseId }] },
          { OR: [{ targetBranchId: null }, { targetBranchId: stuProfile.branchId }] },
          { OR: [{ targetSemesterId: null }, { targetSemesterId: stuProfile.semesterId }] },
          { OR: [{ targetBatchId: null }, { targetBatchId: stuProfile.batchId }] },
        ],
      };
    }

    const items = await this.prisma.notification.findMany({
      where: {
        ...(user.role === UserRole.SUPER_ADMIN
          ? { OR: [{ targetRoles: { has: user.role } }, { createdBy: user.name }] }
          : { targetRoles: { has: user.role } }),
        ...(user.role === UserRole.STUDENT && user.studentId
          ? { OR: [{ targetStudentId: null }, { targetStudentId: user.studentId }] }
          : {}),
        ...scopeWhere,
      },
      relationLoadStrategy: 'join',
      include: { readStates: { where: { userId: user.id } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const calendarIds = Array.from(new Set(items.map((n) => n.targetCalendarId).filter(Boolean) as string[]));
    const calAppsMap = new Map<string, Set<string>>();
    if (calendarIds.length > 0 && (this.prisma as any).academicCalendarApplicability) {
      const apps = await this.prisma.academicCalendarApplicability.findMany({
        where: { academicCalendarId: { in: calendarIds } },
        select: { academicCalendarId: true, courseId: true },
      });
      for (const app of apps) {
        const set = calAppsMap.get(app.academicCalendarId) ?? new Set<string>();
        set.add(app.courseId);
        calAppsMap.set(app.academicCalendarId, set);
      }
    }
    const scoped = items.filter((n) => {
      const calCourses = n.targetCalendarId ? calAppsMap.get(n.targetCalendarId) : undefined;
      if (user.role === UserRole.STUDENT && stuProfile && calCourses && calCourses.size > 0) {
        if (!calCourses.has(stuProfile.courseId)) return false;
      }
      if (user.role !== UserRole.FACULTY || !facProfile) return true;
      if (calCourses && calCourses.size > 0) {
        const allocOk =
          facProfile.allocations.length > 0 &&
          facProfile.allocations.some((a) => {
            const br = branches.find((b) => b.id === a.branchId);
            return br ? calCourses.has(br.courseId) : false;
          });
        const deptOk = branches.some((b) => calCourses.has(b.courseId) && b.departmentId === facProfile.departmentId);
        if (!allocOk && !deptOk) return false;
      }
      if (n.targetFacultyIds.length > 0 && !n.targetFacultyIds.includes(facProfile.id)) return false;
      if (n.targetSemesterId || n.targetBranchId) {
        if (facProfile.allocations.length > 0) {
          return facProfile.allocations.some(
            (a) =>
              (!n.targetSemesterId || a.semesterId === n.targetSemesterId) &&
              (!n.targetBranchId || a.branchId === n.targetBranchId)
          );
        }
        if (n.targetBranchId) {
          const deptId = branches.find((b) => b.id === n.targetBranchId)?.departmentId;
          if (deptId && facProfile.departmentId !== deptId) return false;
        }
      }
      return true;
    });
    return scoped.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.type,
      createdBy: n.createdBy,
      createdAt: n.createdAt,
      targetRoles: n.targetRoles,
      targetStudentId: n.targetStudentId,
      targetFacultyIds: n.targetFacultyIds,
      targetExamId: n.targetExamId,
      targetCalendarId: n.targetCalendarId,
      targetCourseId: n.targetCourseId,
      targetBranchId: n.targetBranchId,
      targetSemesterId: n.targetSemesterId,
      targetBatchId: n.targetBatchId,
      read: n.readStates.length > 0,
    }));
  }

  @Post('notifications/:id/read')
  markRead(@CurrentUser() user: AuthUser, @Param('id') notificationId: string) {
    return this.prisma.notificationReadState.upsert({
      where: { notificationId_userId: { notificationId, userId: user.id } },
      update: { readAt: new Date() },
      create: { notificationId, userId: user.id },
    });
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationDispatchService],
  exports: [NotificationDispatchService],
})
export class NotificationsModule {}
