import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

type Client = Prisma.TransactionClient | PrismaService;

/** Salles : `user:<id>` (client), `merchant:<id>` (equipe du commerce), `admin` (super admin). */
export const Rooms = {
  user: (id: string) => `user:${id}`,
  merchant: (id: string) => `merchant:${id}`,
  admin: 'admin',
} as const;

export interface RealtimeEvent { room: string; event: string; payload: Record<string, unknown> }

/**
 * File d'attente transactionnelle. A appeler avec le client de TRANSACTION de l'operation metier :
 * si la transaction est annulee, la ligne l'est aussi => aucun evenement pour une operation annulee.
 * Les payloads ne contiennent ni e-mail, ni jeton, ni secret.
 */
@Injectable()
export class OutboxService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  async enqueue(client: Client, ...events: RealtimeEvent[]): Promise<void> {
    for (const e of events) {
      await client.realtimeOutbox.create({ data: { room: e.room, event: e.event, payload: e.payload as Prisma.InputJsonValue } });
    }
  }
}
