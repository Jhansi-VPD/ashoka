import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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
  }) {
    return this.prisma.auditLog.create({
      data: {
        actorId: params.actorId,
        actorName: params.actorName,
        role: params.role,
        action: params.action,
        module: params.module,
        entityId: params.entityId,
        details: params.details,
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
