import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(params: {
    actorId?: string;
    actorName: string;
    role: string;
    action: string;
    module: string;
    entityId?: string;
    details: string;
    oldValue?: string;
    newValue?: string;
    ipAddress?: string;
  }, writer: AuditWriter = this.prisma) {
    return writer.auditLog.create({
      data: {
        actorId: params.actorId,
        actorName: params.actorName,
        role: params.role,
        action: params.action,
        module: params.module,
        entityId: params.entityId,
        details: params.details,
        oldValue: params.oldValue,
        newValue: params.newValue,
        ipAddress: params.ipAddress,
      },
    });
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
