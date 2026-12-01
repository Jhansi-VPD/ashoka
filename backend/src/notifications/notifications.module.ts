import { Body, Controller, Get, Module, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationType, UserRole } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

class CreateCircularDto {
  @IsString() title!: string;
  @IsString() message!: string;
  @IsOptional() @IsEnum(NotificationType) type?: NotificationType;
  @IsArray() targetRoles!: UserRole[];
  @IsOptional() @IsString() targetStudentId?: string;
}

@ApiTags('Notifications & Circulars')
@ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.FACULTY)
  @Post('circulars')
  createCircular(@CurrentUser() user: AuthUser, @Body() dto: CreateCircularDto) {
    return this.prisma.notification.create({
      data: {
        title: dto.title,
        message: dto.message,
        type: dto.type ?? NotificationType.GENERAL,
        targetRoles: dto.targetRoles,
        targetStudentId: dto.targetStudentId,
        createdBy: user.name,
      },
    });
  }

  @Get('circulars')
  getCirculars(@CurrentUser() user: AuthUser) {
    return this.myNotifications(user);
  }

  @Get('notifications/me')
  async myNotifications(@CurrentUser() user: AuthUser) {
    const items = await this.prisma.notification.findMany({
      where: {
        targetRoles: { has: user.role },
        ...(user.role === UserRole.STUDENT && user.studentId
          ? { OR: [{ targetStudentId: null }, { targetStudentId: user.studentId }] }
          : {}),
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

@Module({ controllers: [NotificationsController] })
export class NotificationsModule {}
