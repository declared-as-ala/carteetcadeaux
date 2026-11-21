import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../config';
import { PrismaService } from '../prisma.service';
import { E } from './errors';

/** Limitation de debit persistee en base (pas de Redis requis, partagee entre instances). */
@Injectable()
export class RateLimitService {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject('CONFIG') private cfg: AppConfig) {}

  /** Consomme un jeton du bucket ; leve 429 si >= max sur la fenetre. */
  async hit(bucket: string, max: number, windowSec: number): Promise<void> {
    if (this.cfg.devNoRateLimit) return; // DEV UNIQUEMENT (jamais actif en production)
    const since = new Date(Date.now() - windowSec * 1000);
    const n = await this.prisma.rateLimitEvent.count({ where: { bucket, createdAt: { gte: since } } });
    if (n >= max) throw E.rateLimited(windowSec);
    await this.prisma.rateLimitEvent.create({ data: { bucket } });
  }
  async count(bucket: string, windowSec: number): Promise<number> {
    if (this.cfg.devNoRateLimit) return 0; // DEV UNIQUEMENT
    return this.prisma.rateLimitEvent.count({ where: { bucket, createdAt: { gte: new Date(Date.now() - windowSec * 1000) } } });
  }
  async record(bucket: string) { await this.prisma.rateLimitEvent.create({ data: { bucket } }); }
}
