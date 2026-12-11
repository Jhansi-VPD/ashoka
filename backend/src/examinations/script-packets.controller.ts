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
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, UserRole } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * Answer-script packet custody (Examiner Workflow Enhancement P4).
 *
 * A ScriptPacket is a physical packet of blinded answer scripts belonging to
 * one EvaluationBatch within one examination. Packet references are
 * staff-issued identifiers and encode no student information; script-level
 * barcodes remain the per-script identifier and stay blinded for examiners.
 * Lifecycle: CREATED -> DISPATCHED -> RECEIVED -> RETURNED, with FLAGGED
 * (missing/damaged, reason mandatory) reachable from any non-terminal state
 * and re-dispatch from FLAGGED by staff. Every transition writes a history
 * row in the same transaction as the status change.
 */

const PACKET_STATUSES = ['CREATED', 'DISPATCHED', 'RECEIVED', 'RETURNED', 'FLAGGED'] as const;
type PacketStatus = (typeof PACKET_STATUSES)[number];

const ALLOWED: Record<PacketStatus, PacketStatus[]> = {
  CREATED: ['DISPATCHED', 'FLAGGED'],
  DISPATCHED: ['RECEIVED', 'FLAGGED'],
  RECEIVED: ['RETURNED', 'FLAGGED'],
  FLAGGED: ['DISPATCHED'],
  RETURNED: [],
};

class CreatePacketDto {
  @IsString() packetReference!: string;
  @IsInt() @Min(1) scriptCount!: number;
  @IsOptional() @IsString() notes?: string;
}

class TransitionPacketDto {
  @IsIn([...PACKET_STATUSES]) toStatus!: PacketStatus;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() flagReason?: string;
}

const PACKET_INCLUDE = {
  batch: {
    select: {
      id: true, examId: true, subjectId: true, facultyId: true, role: true, scriptCount: true, deadline: true,
      subject: { select: { id: true, code: true, name: true } },
      faculty: { select: { id: true, name: true, facultyCode: true } },
    },
  },
  receivedByFaculty: { select: { id: true, name: true, facultyCode: true } },
  history: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.ScriptPacketInclude;

@Injectable()
@Controller()
@ApiTags('Script Packets')
@ApiBearerAuth()
export class ScriptPacketsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private async notifyFaculty(facultyId: string, title: string, message: string, examId: string, createdBy: string) {
    if (!this.dispatcher) return;
    try {
      await this.dispatcher.createAndDispatch({
        title, message, targetRoles: [UserRole.FACULTY], targetFacultyIds: [facultyId], targetExamId: examId, createdBy,
      });
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  private async notifyStaff(title: string, message: string, examId: string, createdBy: string) {
    if (!this.dispatcher) return;
    try {
      await this.dispatcher.createAndDispatch({
        title, message, targetRoles: [UserRole.EXAMINATION], targetExamId: examId, createdBy,
      });
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  private async loadBatch(batchId: string) {
    const batch = await this.prisma.evaluationBatch.findUnique({
      where: { id: batchId },
      include: { subject: { select: { id: true, code: true } } },
    });
    if (!batch) throw new NotFoundException('Evaluation batch not found');
    return batch;
  }

  private assertBatchAccess(user: AuthUser, batch: { facultyId: string }) {
    if (this.isStaff(user)) return;
    if (user.role === UserRole.FACULTY && user.facultyId && batch.facultyId === user.facultyId) return;
    throw new ForbiddenException('You do not have access to this evaluation batch');
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('evaluation/batches/:batchId/packets')
  async createPacket(@CurrentUser() user: AuthUser, @Param('batchId') batchId: string, @Body() dto: CreatePacketDto) {
    if (!dto.packetReference?.trim()) throw new BadRequestException('packetReference is required');
    const batch = await this.loadBatch(batchId);

    const existing = await this.prisma.scriptPacket.findMany({
      where: { batchId },
      select: { scriptCount: true, packetReference: true },
    });
    if (existing.some((p) => p.packetReference === dto.packetReference.trim())) {
      throw new ConflictException(`Packet reference ${dto.packetReference} already exists for this batch`);
    }
    const alreadyPacked = existing.reduce((sum, p) => sum + p.scriptCount, 0);
    if (alreadyPacked + dto.scriptCount > batch.scriptCount) {
      throw new ConflictException(
        `Packet script counts would exceed the batch total (${alreadyPacked} already packed of ${batch.scriptCount})`,
      );
    }

    try {
      const packet = await this.prisma.$transaction(async (tx) => {
        const created = await tx.scriptPacket.create({
          data: {
            examId: batch.examId,
            batchId,
            packetReference: dto.packetReference.trim(),
            scriptCount: dto.scriptCount,
            status: 'CREATED',
            notes: dto.notes ?? null,
            createdById: user.id,
            createdByName: user.name,
          },
        });
        await tx.scriptPacketHistory.create({
          data: {
            packetId: created.id, action: 'CREATED', fromStatus: null, toStatus: 'CREATED',
            actorId: user.id, actorName: user.name, actorRole: user.role, notes: dto.notes ?? null,
            metadata: { packetReference: created.packetReference, scriptCount: dto.scriptCount } as Prisma.InputJsonValue,
          },
        });
        return tx.scriptPacket.findUniqueOrThrow({ where: { id: created.id }, include: PACKET_INCLUDE });
      }, { maxWait: 10000, timeout: 30000 });

      await this.audit.log({
        actorId: user.id, actorName: user.name, role: user.role,
        action: 'CREATE_SCRIPT_PACKET', module: 'Examinations', entityId: packet.id,
        details: `Script packet ${packet.packetReference} (${dto.scriptCount} scripts) created for batch ${batchId}`,
      });
      return packet;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Packet reference ${dto.packetReference} already exists`);
      }
      throw err;
    }
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('evaluation/batches/:batchId/packets')
  async listPackets(@CurrentUser() user: AuthUser, @Param('batchId') batchId: string) {
    const batch = await this.loadBatch(batchId);
    this.assertBatchAccess(user, batch);
    return this.prisma.scriptPacket.findMany({
      where: { batchId },
      include: PACKET_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('evaluation/packets/:packetId')
  async getPacket(@CurrentUser() user: AuthUser, @Param('packetId') packetId: string) {
    const packet = await this.prisma.scriptPacket.findUnique({ where: { id: packetId }, include: PACKET_INCLUDE });
    if (!packet) throw new NotFoundException('Script packet not found');
    this.assertBatchAccess(user, packet.batch);
    return packet;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('evaluation/packets/:packetId/transition')
  async transitionPacket(@CurrentUser() user: AuthUser, @Param('packetId') packetId: string, @Body() dto: TransitionPacketDto) {
    const packet = await this.prisma.scriptPacket.findUnique({
      where: { id: packetId },
      include: { batch: { select: { id: true, examId: true, facultyId: true, subject: { select: { code: true } } } } },
    });
    if (!packet) throw new NotFoundException('Script packet not found');
    this.assertBatchAccess(user, packet.batch);

    const from = packet.status as PacketStatus;
    const to = dto.toStatus;
    if (from === to) throw new ConflictException(`Script packet is already ${to}`);
    if (!(ALLOWED[from] ?? []).includes(to)) {
      throw new ConflictException(`Invalid script packet transition ${from} -> ${to}`);
    }

    // Role gates: dispatch/return are staff custody actions; receipt is
    // confirmed by the assigned examiner (or recorded by staff); flagging a
    // missing/damaged packet may be done by staff or the assigned examiner.
    if (to === 'DISPATCHED' && from !== 'FLAGGED' && !this.isStaff(user)) {
      throw new ForbiddenException('Only Examination Cell staff may dispatch script packets');
    }
    if (to === 'DISPATCHED' && from === 'FLAGGED' && !this.isStaff(user)) {
      throw new ForbiddenException('Only Examination Cell staff may re-dispatch a flagged script packet');
    }
    if (to === 'RETURNED' && !this.isStaff(user)) {
      throw new ForbiddenException('Only Examination Cell staff may record packet return');
    }
    if (to === 'FLAGGED' && !dto.flagReason?.trim() && !dto.notes?.trim()) {
      throw new BadRequestException('A reason is required when flagging a script packet as missing or damaged');
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.ScriptPacketUpdateInput = { status: to };
      if (to === 'DISPATCHED') {
        data.dispatchedById = user.id; data.dispatchedByName = user.name; data.dispatchedAt = now; data.flagReason = null;
      }
      if (to === 'RECEIVED') {
        data.receivedByFaculty = { connect: { id: packet.batch.facultyId } };
        data.receivedAt = now;
        const examiner = await tx.faculty.findUnique({
          where: { id: packet.batch.facultyId }, select: { name: true },
        });
        data.receivedByName = examiner?.name ?? user.name;
      }
      if (to === 'RETURNED') {
        data.returnedById = user.id; data.returnedByName = user.name; data.returnedAt = now;
      }
      if (to === 'FLAGGED') {
        data.flagReason = (dto.flagReason ?? dto.notes)?.trim() ?? null;
      }
      const res = await tx.scriptPacket.updateMany({ where: { id: packetId, status: from }, data });
      if (res.count !== 1) throw new ConflictException('Script packet was modified concurrently; reload and retry');
      await tx.scriptPacketHistory.create({
        data: {
          packetId, action: 'STATUS_TRANSITION', fromStatus: from, toStatus: to,
          actorId: user.id, actorName: user.name, actorRole: user.role,
          notes: dto.notes?.trim() || dto.flagReason?.trim() || null,
          metadata: { packetReference: packet.packetReference } as Prisma.InputJsonValue,
        },
      });
      return tx.scriptPacket.findUniqueOrThrow({ where: { id: packetId }, include: PACKET_INCLUDE });
    }, { maxWait: 10000, timeout: 30000 });

    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'TRANSITION_SCRIPT_PACKET', module: 'Examinations', entityId: packetId,
      details: `Script packet ${packet.packetReference} ${from} -> ${to} (${packet.batch.subject.code})`,
    });

    const subjectCode = packet.batch.subject.code;
    if (to === 'DISPATCHED') {
      await this.notifyFaculty(
        packet.batch.facultyId,
        `Script Packet Dispatched: ${packet.packetReference}`,
        `Packet ${packet.packetReference} (${packet.scriptCount} scripts, ${subjectCode}) has been dispatched to you. Please confirm receipt.`,
        packet.examId, user.name,
      );
    } else if (to === 'RECEIVED') {
      await this.notifyStaff(
        `Script Packet Received: ${packet.packetReference}`,
        `Packet ${packet.packetReference} (${subjectCode}) receipt confirmed by the assigned examiner.`,
        packet.examId, user.name,
      );
    } else if (to === 'FLAGGED') {
      await this.notifyStaff(
        `Script Packet Flagged: ${packet.packetReference}`,
        `Packet ${packet.packetReference} (${subjectCode}) flagged: ${dto.flagReason ?? dto.notes ?? 'missing/damaged'}.`,
        packet.examId, user.name,
      );
    }
    return updated;
  }
}
