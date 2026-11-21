import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}
  /** Les metadonnees ne doivent contenir ni e-mail, ni OTP, ni secret. */
  async log(
    a: { actorUserId?: string | null; merchantId?: string | null; action: string; targetType?: string; targetId?: string; metadata?: Prisma.InputJsonValue },
    tx?: Prisma.TransactionClient,
  ) {
    await (tx ?? this.prisma).auditLog.create({
      data: {
        actorUserId: a.actorUserId ?? null, merchantId: a.merchantId ?? null, action: a.action,
        targetType: a.targetType, targetId: a.targetId, metadata: a.metadata,
      },
    });
  }
}
