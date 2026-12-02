import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationType, Prisma, UserRole } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { getNotificationChannels } from '../common/settings.util';
import { PrismaService } from '../prisma/prisma.service';

class CreateCircularDto {
  @IsString() title!: string;
  @IsString() message!: string;
  @IsOptional() @IsEnum(NotificationType) type?: NotificationType;
  @IsArray() targetRoles!: UserRole[];
  @IsOptional() @IsString() targetStudentId?: string;
  @IsOptional() @IsUUID() targetCourseId?: string;
  @IsOptional() @IsUUID() targetBranchId?: string;
  @IsOptional() @IsUUID() targetSemesterId?: string;
  @IsOptional() @IsUUID() targetBatchId?: string;
}

interface DispatchableNotification {
  id: string;
  targetRoles: UserRole[];
  targetStudentId: string | null;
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

  // Mirrors myNotifications recipient scoping: role list + student scope narrowing.
  private async resolveRecipients(notification: DispatchableNotification) {
    const users = await this.prisma.user.findMany({
      where: {
        role: { in: notification.targetRoles },
        active: true,
        ...(notification.targetStudentId ? { student: { id: notification.targetStudentId } } : {}),
      },
      include: {
        student: { select: { mobile: true, courseId: true, branchId: true, semesterId: true, batchId: true } },
      },
    });
    return users.filter((u) => {
      if (u.role !== UserRole.STUDENT) return true;
      const s = u.student;
      if (!s) return false;
      return (
        (!notification.targetCourseId || s.courseId === notification.targetCourseId) &&
        (!notification.targetBranchId || s.branchId === notification.targetBranchId) &&
        (!notification.targetSemesterId || s.semesterId === notification.targetSemesterId) &&
        (!notification.targetBatchId || s.batchId === notification.targetBatchId)
      );
    });
  }
}

@ApiTags('Notifications & Circulars')
@ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: NotificationDispatchService
  ) {}

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.FACULTY)
  @Post('circulars')
  async createCircular(@CurrentUser() user: AuthUser, @Body() dto: CreateCircularDto) {
    const created = await this.prisma.notification.create({
      data: {
        title: dto.title,
        message: dto.message,
        type: dto.type ?? NotificationType.GENERAL,
        targetRoles: dto.targetRoles,
        targetStudentId: dto.targetStudentId,
        targetCourseId: dto.targetCourseId,
        targetBranchId: dto.targetBranchId,
        targetSemesterId: dto.targetSemesterId,
        targetBatchId: dto.targetBatchId,
        createdBy: user.name,
      },
    });
    const delivery = await this.dispatcher.dispatch(created.id);
    return { ...created, delivery };
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Post('notifications/:id/dispatch')
  dispatchNotification(@Param('id') id: string) {
    return this.dispatcher.dispatch(id);
  }

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS)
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
    let scopeWhere: Prisma.NotificationWhereInput = {};
    if (user.role === UserRole.STUDENT && user.studentId) {
      const stu = await this.prisma.student.findUnique({
        where: { id: user.studentId },
        select: { courseId: true, branchId: true, semesterId: true, batchId: true },
      });
      if (stu) {
        scopeWhere = {
          AND: [
            { OR: [{ targetCourseId: null }, { targetCourseId: stu.courseId }] },
            { OR: [{ targetBranchId: null }, { targetBranchId: stu.branchId }] },
            { OR: [{ targetSemesterId: null }, { targetSemesterId: stu.semesterId }] },
            { OR: [{ targetBatchId: null }, { targetBatchId: stu.batchId }] },
          ],
        };
      }
    }
    const items = await this.prisma.notification.findMany({
      where: {
        targetRoles: { has: user.role },
        ...(user.role === UserRole.STUDENT && user.studentId
          ? { OR: [{ targetStudentId: null }, { targetStudentId: user.studentId }] }
          : {}),
        ...scopeWhere,
      },
      include: { readStates: { where: { userId: user.id } } },
      orderBy: { createdAt: 'desc' },
    });
    return items.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.type,
      createdBy: n.createdBy,
      createdAt: n.createdAt,
      targetRoles: n.targetRoles,
      targetStudentId: n.targetStudentId,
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
