import { Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { AppError, E } from '../common/errors';
import { normalizeEmail } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../realtime/realtime.service';
import { EngineService } from '../loyalty/engine.service';
import { idemKey } from './pro.controller';

/** Neutralise l'injection de formules tableur (=, +, -, @, tab, CR) puis echappe pour CSV. */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const period = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const iso = (d: Date) => d.toISOString().slice(0, 10);

@Controller('v1/manager')
export class ManagerController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(EngineService) private engine: EngineService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject(AuthService) private auth: AuthService,
    @Inject(RealtimeService) private realtime: RealtimeService,
  ) {}

  // ------------------------------------------------ Equipe
  @Get('team')
  @Access('manager')
  async team(@CurrentCtx() ctx: Ctx) {
    const [members, invitations] = await Promise.all([
      this.prisma.membership.findMany({ where: { merchantId: ctx.merchantId! }, include: { user: { select: { email: true, firstName: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.invitation.findMany({ where: { merchantId: ctx.merchantId!, status: 'PENDING' }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      members: members.map((m) => ({ id: m.id, email: m.user.email, firstName: m.user.firstName, role: m.role, status: m.status, revokedAt: m.revokedAt, isSelf: m.userId === ctx.user.id, canServeFromList: m.role === 'MANAGER' || m.canServeFromList })),
      invitations: invitations.map((i) => ({ id: i.id, email: i.normalizedEmail, role: i.role, createdAt: i.createdAt })),
    };
  }

  @Post('invitations')
  @Access('manager')
  @HttpCode(201)
  async invite(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ email: z.string().email().max(254), role: z.enum(['STAFF', 'MANAGER']).default('STAFF') }), body);
    const email = normalizeEmail(b.email);
    const dup = await this.prisma.invitation.findFirst({ where: { merchantId: ctx.merchantId!, normalizedEmail: email, status: 'PENDING' } });
    if (dup) return { id: dup.id, alreadyPending: true };
    const inv = await this.prisma.invitation.create({ data: { merchantId: ctx.merchantId!, normalizedEmail: email, role: b.role, invitedById: ctx.user.id } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'invitation.created', targetType: 'invitation', targetId: inv.id, metadata: { role: b.role } });
    await this.auth.notifyInvitation(email, ctx.merchant!.name, b.role);
    return { id: inv.id };
  }

  @Delete('invitations/:id')
  @Access('manager')
  @HttpCode(204)
  async revokeInvitation(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.invitation.updateMany({ where: { id, merchantId: ctx.merchantId!, status: 'PENDING' }, data: { status: 'REVOKED', revokedAt: new Date() } });
    if (r.count !== 1) throw new AppError(404, 'INVITATION_INCONNUE', 'Invitation introuvable.');
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'invitation.revoked', targetType: 'invitation', targetId: id });
  }

  /** Habilitation explicite d'un salarie a servir un client depuis la liste (defaut : non). Les droits sont relus a chaque requete. */
  @Patch('members/:id/serve-from-list')
  @Access('manager')
  async serveFromList(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { allowed } = parse(z.object({ allowed: z.boolean() }), body);
    const m = await this.prisma.membership.findFirst({ where: { id, merchantId: ctx.merchantId!, role: 'STAFF' } });
    if (!m) throw new AppError(404, 'MEMBRE_INCONNU', 'Salarié introuvable.');
    await this.prisma.membership.update({ where: { id }, data: { canServeFromList: allowed } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'membership.serve_from_list', targetType: 'membership', targetId: id, metadata: { allowed } });
    return { ok: true, canServeFromList: allowed };
  }

  /** Revocation : effet immediat (droits relus a chaque requete) + fermeture de toutes les sessions pro de la personne. */
  @Delete('members/:id')
  @Access('manager')
  @HttpCode(204)
  async revokeMember(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.membership.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!m) throw new AppError(404, 'MEMBRE_INCONNU', 'Membre introuvable.');
    if (m.userId === ctx.user.id) throw E.forbidden('Vous ne pouvez pas révoquer votre propre accès.');
    await this.prisma.$transaction([
      this.prisma.membership.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date(), revokedBy: ctx.user.id } }),
      this.prisma.session.updateMany({ where: { userId: m.userId, kind: 'PRO', activeMerchantId: ctx.merchantId!, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'membership.revoked', targetType: 'membership', targetId: id });
    this.realtime.disconnectUser(m.userId); // coupe aussitot les sockets de la personne revoquee
  }

  /** Ferme les sessions perdues d'un salarie sans retirer son role. */
  @Post('members/:id/sessions/revoke')
  @Access('manager')
  @HttpCode(200)
  async revokeSessions(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.membership.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!m) throw new AppError(404, 'MEMBRE_INCONNU', 'Membre introuvable.');
    const r = await this.prisma.session.updateMany({ where: { userId: m.userId, kind: 'PRO', activeMerchantId: ctx.merchantId!, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'sessions.revoked', targetType: 'membership', targetId: id, metadata: { count: r.count } });
    this.realtime.disconnectUser(m.userId);
    return { revoked: r.count };
  }

  // ------------------------------------------------ Statistiques
  private async bounds(ctx: Ctx, q: unknown) {
    const p = parse(period, q);
    const tz = ctx.merchant!.timezone;
    // « Aujourd'hui » = jour calendaire dans le FUSEAU DU COMMERCE (et non en UTC) : sinon les operations
    // entre minuit local et minuit UTC sortent de la periode par defaut.
    const localDay = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - offsetDays * 86400_000));
    const to = p.to ?? localDay();
    const from = p.from ?? localDay(29);
    if (from > to) throw E.invalid('Période invalide.');
    return { from, to, tz };
  }

  /**
   * KPIs distincts (periode [from, to] incluse, jours dans le fuseau du commerce) :
   *  - signups            : cartes creees ;
   *  - purchasesValidated : achats valides non annules ; purchasesReversed : annulations ;
   *  - rewardsEarned      : cadeaux crees (hors annules) ; rewardsRedeemed : cadeaux utilises.
   */
  @Get('stats')
  @Access('manager')
  async stats(@CurrentCtx() ctx: Ctx, @Query() q: unknown) {
    const { from, to, tz } = await this.bounds(ctx, q);
    const m = ctx.merchantId!;
    const lo = `${from}`, hi = `${to}`;
    const [r] = await this.prisma.$queryRaw<{ signups: bigint; purchases: bigint; reversed: bigint; earned: bigint; redeemed: bigint }[]>`
      SELECT
        (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = ${m}::uuid
           AND c.created_at >= (${lo}::date)::timestamp AT TIME ZONE ${tz} AND c.created_at < ((${hi}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS signups,
        (SELECT count(*) FROM loyalty_operations o WHERE o.merchant_id = ${m}::uuid AND o.type = 'PURCHASE'
           AND o.created_at >= (${lo}::date)::timestamp AT TIME ZONE ${tz} AND o.created_at < ((${hi}::date) + 1)::timestamp AT TIME ZONE ${tz}
           AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS purchases,
        (SELECT count(*) FROM loyalty_operations o WHERE o.merchant_id = ${m}::uuid AND o.type = 'PURCHASE_REVERSAL'
           AND o.created_at >= (${lo}::date)::timestamp AT TIME ZONE ${tz} AND o.created_at < ((${hi}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS reversed,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status <> 'CANCELLED'
           AND w.created_at >= (${lo}::date)::timestamp AT TIME ZONE ${tz} AND w.created_at < ((${hi}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS earned,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status = 'REDEEMED'
           AND w.redeemed_at >= (${lo}::date)::timestamp AT TIME ZONE ${tz} AND w.redeemed_at < ((${hi}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS redeemed`;
    return {
      from, to, timezone: tz,
      signups: Number(r.signups), purchasesValidated: Number(r.purchases), purchasesReversed: Number(r.reversed),
      rewardsEarned: Number(r.earned), rewardsRedeemed: Number(r.redeemed),
    };
  }

  /** Serie quotidienne (jours dans le fuseau du commerce, periode <= 366 jours) pour le graphique du tableau de bord. */
  @Get('stats/daily')
  @Access('manager')
  async daily(@CurrentCtx() ctx: Ctx, @Query() q: unknown) {
    const { from, to, tz } = await this.bounds(ctx, q);
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) throw E.invalid('Période trop longue (366 jours maximum).');
    const m = ctx.merchantId!;
    const rows = await this.prisma.$queryRaw<{ day: string; purchases: bigint; signups: bigint; earned: bigint; redeemed: bigint }[]>`
      SELECT to_char(d, 'YYYY-MM-DD') AS day,
        (SELECT count(*) FROM loyalty_operations o WHERE o.merchant_id = ${m}::uuid AND o.type = 'PURCHASE' AND (o.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date = d::date
           AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS purchases,
        (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = ${m}::uuid AND (c.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date = d::date) AS signups,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status <> 'CANCELLED' AND (w.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date = d::date) AS earned,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status = 'REDEEMED' AND (w.redeemed_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date = d::date) AS redeemed
      FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS d
      ORDER BY d`;
    return rows.map((r) => ({ day: r.day, purchases: Number(r.purchases), signups: Number(r.signups), rewardsEarned: Number(r.earned), rewardsRedeemed: Number(r.redeemed) }));
  }

  /** Clients du SEUL commerce (prenom, solde, dernier passage) : jamais d e-mail dans cette vue. */
  @Get('customers')
  @Access('manager')
  async customers(@CurrentCtx() ctx: Ctx, @Query('q') q?: string, @Query('limit') limit?: string) {
    const take = Math.min(Math.max(parseInt(limit ?? '100', 10) || 100, 1), 200);
    const term = (q ?? '').trim().slice(0, 60);
    const rows = await this.prisma.$queryRaw<{ id: string; first_name: string | null; stamp_count: number; created_at: Date; last_at: Date | null; avail: bigint; total_purchases: bigint }[]>`
      SELECT c.id, u.first_name, c.stamp_count, c.created_at,
        (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id) AS last_at,
        (SELECT count(*) FROM rewards r WHERE r.card_id = c.id AND r.status = 'AVAILABLE') AS avail,
        (SELECT count(*) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE'
           AND NOT EXISTS (SELECT 1 FROM loyalty_operations r2 WHERE r2.reverses_operation_id = o.id)) AS total_purchases
      FROM loyalty_cards c JOIN users u ON u.id = c.user_id
      WHERE c.merchant_id = ${ctx.merchantId!}::uuid AND (${term} = '' OR u.first_name ILIKE '%' || ${term} || '%')
      ORDER BY last_at DESC NULLS LAST, c.created_at DESC LIMIT ${take}`;
    return rows.map((r) => ({
      cardRef: r.id.slice(-8), firstName: r.first_name, stampCount: r.stamp_count, rewardsAvailable: Number(r.avail),
      purchases: Number(r.total_purchases), joinedAt: r.created_at, lastActivityAt: r.last_at,
    }));
  }

  @Get('operations')
  @Access('manager')
  async operations(@CurrentCtx() ctx: Ctx, @Query('limit') limit?: string) {
    const take = Math.min(Math.max(parseInt(limit ?? '50', 10) || 50, 1), 200);
    const ops = await this.prisma.loyaltyOperation.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' }, take, include: { card: { select: { user: { select: { firstName: true } } } } } });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ops.map((o) => o.actorUserId))] } }, select: { id: true, email: true } });
    const actor = new Map(users.map((u) => [u.id, u.email]));
    // Un achat est "annulable" s'il est la derniere operation de sa carte (la verification definitive reste cote serveur).
    return ops.map((o) => ({
      id: o.id, cardId: o.cardId, at: o.createdAt, type: o.type, seq: o.seq, stampsBefore: o.stampsBefore, stampsAfter: o.stampsAfter,
      client: o.card.user.firstName, actor: actor.get(o.actorUserId), reason: o.reason,
    }));
  }

  @Post('operations/:id/reverse')
  @Access('manager')
  @HttpCode(200)
  reverse(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers('idempotency-key') key: string) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), body);
    return this.engine.reverseLastPurchase({ userId: ctx.user.id, merchantId: ctx.merchantId! }, id, reason, idemKey(key));
  }

  /** Export CSV des operations du SEUL commerce de la session, protege contre l'injection de formules. */
  @Get('export.csv')
  @Access('manager')
  async export(@CurrentCtx() ctx: Ctx, @Query() q: unknown, @Res() res: Response) {
    const { from, to, tz } = await this.bounds(ctx, q);
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT to_char(o.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz}, 'YYYY-MM-DD HH24:MI:SS') AS local_time, o.type::text AS type,
             right(o.card_id::text, 8) AS card_ref, u.first_name AS client, a.email AS actor,
             o.stamps_before, o.stamps_after, o.reason
      FROM loyalty_operations o
      JOIN loyalty_cards c ON c.id = o.card_id AND c.merchant_id = o.merchant_id
      JOIN users u ON u.id = c.user_id
      JOIN users a ON a.id = o.actor_user_id
      WHERE o.merchant_id = ${ctx.merchantId!}::uuid
        AND o.created_at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND o.created_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}
      ORDER BY o.created_at ASC`;
    const head = ['date_locale', 'type', 'carte', 'client', 'auteur', 'tampons_avant', 'tampons_apres', 'motif'];
    const lines = [head.map(csvCell).join(',')];
    for (const r of rows) lines.push([r.local_time, r.type, r.card_ref, r.client, r.actor, r.stamps_before, r.stamps_after, r.reason].map(csvCell).join(','));
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'export.operations', metadata: { from, to, rows: rows.length } });
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="operations-${from}_${to}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send('﻿' + lines.join('\r\n') + '\r\n');
  }
}
