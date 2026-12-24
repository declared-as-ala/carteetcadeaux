import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { E } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { csvCell } from './manager.controller';

const q = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Definitions publiees avec les chiffres (aucune estimation presentee comme une donnee reelle). */
export const DEFINITIONS: Record<string, string> = {
  totalClients: 'Nombre de cartes du commerce (un client = une carte par commerce).',
  newClients: 'Cartes créées pendant la période.',
  activeClients: 'Cartes avec au moins un passage validé (achat non annulé) pendant la période.',
  regularClients: 'Cartes avec au moins 3 passages validés pendant la période.',
  inactiveClients: 'Clients dont le dernier achat validé (non annulé) date de 30 jours ou plus, en jours du fuseau du commerce (à la date de fin). Les clients sans aucun achat sont comptés à part.',
  neverPurchased: 'Cartes créées sans aucun achat validé à ce jour.',
  purchases: 'Nombre d’achats confirmés et non annulés sur la période.',
  stamps: 'Tampons distribués = achats validés non annulés pendant la période.',
  visitDays: 'Jours de visite : couples (client, jour) distincts avec au moins un achat validé, jour calculé dans le fuseau du commerce.',
  rewardsEarned: 'Cadeaux obtenus pendant la période (hors cadeaux annulés).',
  rewardsRedeemed: 'Cadeaux utilisés pendant la période.',
  rewardsAvailable: 'Cadeaux disponibles non utilisés à ce jour.',
  avgVisits: 'Passages validés de la période ÷ clients actifs de la période.',
  returnRate: 'Taux de retour sur la période : clients ayant acheté au moins deux jours distincts ÷ clients ayant acheté au moins une fois sur la période (jours du fuseau du commerce). « Aucune donnée » sans client actif.',
  multiPurchaseClients: 'Clients avec plusieurs achats : au moins deux achats confirmés dans la période, même le même jour (ancien indicateur).',
  retentionRate: 'Part des clients actifs de la période précédente (même durée) encore actifs dans la période.',
  redemptionRate: 'Cadeaux utilisés ÷ cadeaux obtenus (depuis l’ouverture, hors annulés).',
  avgDaysToReward: 'Délai moyen (jours) entre la création d’une carte et son premier cadeau, pour les cartes ayant obtenu au moins un cadeau.',
};

/** Dernier achat VALIDE (non annule) par carte du commerce ; null = aucun achat. */
const lastPurchase = (m: string) => Prisma.sql`SELECT c.id, (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE'
  AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS last_at FROM loyalty_cards c WHERE c.merchant_id = ${m}::uuid`;

@Controller('v1/manager/insights')
export class InsightsController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(AuditService) private audit: AuditService) {}

  private bounds(ctx: Ctx, query: unknown) {
    const p = parse(q, query);
    const tz = ctx.merchant!.timezone;
    const localDay = (off = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - off * 86400_000));
    const to = p.to ?? localDay(), from = p.from ?? localDay(29);
    if (from > to) throw E.invalid('Période invalide.');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400_000) + 1;
    if (days > 731) throw E.invalid('Période trop longue (2 ans maximum).');
    const prevTo = new Date(Date.parse(from) - 86400_000).toISOString().slice(0, 10);
    const prevFrom = new Date(Date.parse(from) - days * 86400_000).toISOString().slice(0, 10);
    return { from, to, tz, days, prevFrom, prevTo, m: ctx.merchantId! };
  }

  /** Indicateurs de la periode + comparaison avec la periode precedente de meme duree. */
  @Get('summary')
  @Access('manager')
  async summary(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    const b = this.bounds(ctx, query);
    const [cur, prev] = await Promise.all([this.kpis(b.m, b.tz, b.from, b.to), this.kpis(b.m, b.tz, b.prevFrom, b.prevTo)]);
    const [g] = await this.prisma.$queryRaw<{ total: bigint; inactive: bigint; never: bigint; avail: bigint; earned_all: bigint; redeemed_all: bigint; avg_days: number | null }[]>`
      SELECT
        (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = ${b.m}::uuid) AS total,
        (SELECT count(*) FROM (${lastPurchase(b.m)}) lp WHERE lp.last_at IS NOT NULL AND ${b.to}::date - (lp.last_at AT TIME ZONE 'UTC' AT TIME ZONE ${b.tz})::date >= 30) AS inactive,
        (SELECT count(*) FROM (${lastPurchase(b.m)}) lp WHERE lp.last_at IS NULL) AS never,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${b.m}::uuid AND w.status = 'AVAILABLE') AS avail,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${b.m}::uuid AND w.status <> 'CANCELLED') AS earned_all,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${b.m}::uuid AND w.status = 'REDEEMED') AS redeemed_all,
        (SELECT avg(extract(epoch FROM (fr.first_at - c.created_at)) / 86400)::float FROM loyalty_cards c
           JOIN (SELECT card_id, min(created_at) AS first_at FROM rewards WHERE merchant_id = ${b.m}::uuid AND status <> 'CANCELLED' GROUP BY card_id) fr ON fr.card_id = c.id) AS avg_days`;
    const active = (a: number, z2: number) => `SELECT DISTINCT o.card_id FROM loyalty_operations o WHERE o.merchant_id = $1::uuid AND o.type = 'PURCHASE'
      AND o.created_at >= ($${a}::date)::timestamp AT TIME ZONE $2 AND o.created_at < (($${z2}::date) + 1)::timestamp AT TIME ZONE $2
      AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)`;
    const [ret] = await this.prisma.$queryRawUnsafe<{ retained: bigint; prev_active: bigint }[]>(
      `WITH cur AS (${active(3, 4)}), prev AS (${active(5, 6)})
       SELECT (SELECT count(*) FROM prev WHERE card_id IN (SELECT card_id FROM cur)) AS retained, (SELECT count(*) FROM prev) AS prev_active`,
      b.m, b.tz, b.from, b.to, b.prevFrom, b.prevTo);
    const pct = (a: number, d: number) => (d ? Math.round((a / d) * 1000) / 10 : null);
    return {
      from: b.from, to: b.to, previous: { from: b.prevFrom, to: b.prevTo, ...prev }, timezone: b.tz,
      totalClients: Number(g.total), totalCards: Number(g.total), inactiveClients: Number(g.inactive), neverPurchased: Number(g.never), rewardsAvailable: Number(g.avail),
      ...cur,
      avgVisits: cur.activeClients ? Math.round((cur.stamps / cur.activeClients) * 10) / 10 : null,
      returnRate: pct(cur.returningDays, cur.activeClients),
      returnRateBase: { returning: cur.returningDays, active: cur.activeClients, from: b.from, to: b.to },
      multiPurchaseRate: pct(cur.multiPurchaseClients, cur.activeClients),
      retentionRate: pct(Number(ret.retained), Number(ret.prev_active)),
      redemptionRate: pct(Number(g.redeemed_all), Number(g.earned_all)),
      avgDaysToReward: g.avg_days === null ? null : Math.round(g.avg_days * 10) / 10,
      definitions: DEFINITIONS,
    };
  }

  private async kpis(m: string, tz: string, from: string, to: string) {
    const [r] = await this.prisma.$queryRaw<{ signups: bigint; stamps: bigint; active: bigint; regular: bigint; returning: bigint; returning_days: bigint; visit_days: bigint; earned: bigint; redeemed: bigint }[]>`
      WITH ops AS (
        SELECT o.card_id, (o.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date AS d FROM loyalty_operations o WHERE o.merchant_id = ${m}::uuid AND o.type = 'PURCHASE'
          AND o.created_at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND o.created_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}
          AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)
      ), per AS (SELECT card_id, count(*) AS n, count(DISTINCT d) AS days FROM ops GROUP BY card_id)
      SELECT
        (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = ${m}::uuid AND c.created_at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND c.created_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS signups,
        (SELECT count(*) FROM ops) AS stamps,
        (SELECT count(*) FROM per) AS active,
        (SELECT count(*) FROM per WHERE n >= 3) AS regular,
        (SELECT count(*) FROM per WHERE n >= 2) AS returning,
        (SELECT count(*) FROM per WHERE days >= 2) AS returning_days,
        (SELECT coalesce(sum(days), 0) FROM per) AS visit_days,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status <> 'CANCELLED' AND w.created_at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND w.created_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS earned,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ${m}::uuid AND w.status = 'REDEEMED' AND w.redeemed_at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND w.redeemed_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}) AS redeemed`;
    return { newClients: Number(r.signups), purchases: Number(r.stamps), stamps: Number(r.stamps), visitDays: Number(r.visit_days), activeClients: Number(r.active), regularClients: Number(r.regular), multiPurchaseClients: Number(r.returning), returningDays: Number(r.returning_days), rewardsEarned: Number(r.earned), rewardsRedeemed: Number(r.redeemed) };
  }

  /** Repartitions : jour de la semaine (1 = lundi), heure locale, recurrence des visites, serie quotidienne. */
  @Get('charts')
  @Access('manager')
  async charts(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    const b = this.bounds(ctx, query);
    const range = (col: string) => `${col} >= ($2::date)::timestamp AT TIME ZONE $1 AND ${col} < (($3::date) + 1)::timestamp AT TIME ZONE $1`;
    const net = `o.merchant_id = $4::uuid AND o.type = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)`;
    const args = [b.tz, b.from, b.to, b.m] as const;
    const [weekday, hour, recurrence, daily] = await Promise.all([
      this.prisma.$queryRawUnsafe<{ k: number; n: bigint }[]>(`SELECT extract(isodow FROM o.created_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::int AS k, count(*) AS n FROM loyalty_operations o WHERE ${net} AND ${range('o.created_at')} GROUP BY 1 ORDER BY 1`, ...args),
      this.prisma.$queryRawUnsafe<{ k: number; n: bigint }[]>(`SELECT extract(hour FROM o.created_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::int AS k, count(*) AS n FROM loyalty_operations o WHERE ${net} AND ${range('o.created_at')} GROUP BY 1 ORDER BY 1`, ...args),
      this.prisma.$queryRawUnsafe<{ k: string; n: bigint }[]>(`SELECT CASE WHEN n = 1 THEN '1' WHEN n = 2 THEN '2' WHEN n <= 5 THEN '3-5' WHEN n <= 10 THEN '6-10' ELSE '11+' END AS k, count(*) AS n
         FROM (SELECT o.card_id, count(*) AS n FROM loyalty_operations o WHERE ${net} AND ${range('o.created_at')} GROUP BY o.card_id) t GROUP BY 1`, ...args),
      this.prisma.$queryRawUnsafe<{ day: string; stamps: bigint; signups: bigint; earned: bigint; redeemed: bigint }[]>(`SELECT to_char(d, 'YYYY-MM-DD') AS day,
         (SELECT count(*) FROM loyalty_operations o WHERE ${net} AND (o.created_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::date = d::date) AS stamps,
         (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = $4::uuid AND (c.created_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::date = d::date) AS signups,
         (SELECT count(*) FROM rewards w WHERE w.merchant_id = $4::uuid AND w.status <> 'CANCELLED' AND (w.created_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::date = d::date) AS earned,
         (SELECT count(*) FROM rewards w WHERE w.merchant_id = $4::uuid AND w.status = 'REDEEMED' AND (w.redeemed_at AT TIME ZONE 'UTC' AT TIME ZONE $1)::date = d::date) AS redeemed
         FROM generate_series($2::date, $3::date, interval '1 day') AS d ORDER BY d`, ...args),
    ]);
    const order = ['1', '2', '3-5', '6-10', '11+'];
    return {
      from: b.from, to: b.to,
      weekday: Array.from({ length: 7 }, (_, i) => ({ k: i + 1, n: Number(weekday.find((w) => w.k === i + 1)?.n ?? 0) })),
      hour: Array.from({ length: 24 }, (_, i) => ({ k: i, n: Number(hour.find((w) => w.k === i)?.n ?? 0) })),
      recurrence: order.map((k) => ({ k, n: Number(recurrence.find((r) => r.k === k)?.n ?? 0) })),
      daily: daily.map((d) => ({ day: d.day, stamps: Number(d.stamps), signups: Number(d.signups), rewardsEarned: Number(d.earned), rewardsRedeemed: Number(d.redeemed) })),
    };
  }

  /** Analyse des clients (prenom uniquement, jamais d'e-mail) : recherche, filtre, tri. */
  @Get('customers')
  @Access('manager')
  async customers(@CurrentCtx() ctx: Ctx, @Query() query: Record<string, string | undefined>) {
    const term = (query.q ?? '').trim().slice(0, 60);
    const filter = ['all', 'reward', 'inactive', 'never', 'regular', 'new'].includes(query.filter ?? '') ? query.filter! : 'all';
    const sort = ['visits', 'last', 'joined', 'rewards'].includes(query.sort ?? '') ? query.sort! : 'last';
    const take = Math.min(Math.max(parseInt(query.limit ?? '100', 10) || 100, 1), 500);
    const rows = await this.prisma.$queryRawUnsafe<{ id: string; first_name: string | null; stamp_count: number; status: string; created_at: Date; last_at: Date | null; last_purchase_at: Date | null; visits: bigint; earned: bigint; used: bigint; avail: bigint; consent: boolean }[]>(`
      SELECT * FROM (
        SELECT c.id, u.first_name, c.stamp_count, c.status::text AS status, c.created_at, c.marketing_consent AS consent,
          (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id) AS last_at,
          (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS last_purchase_at,
          (SELECT count(*) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS visits,
          (SELECT count(*) FROM rewards w WHERE w.card_id = c.id AND w.status <> 'CANCELLED') AS earned,
          (SELECT count(*) FROM rewards w WHERE w.card_id = c.id AND w.status = 'REDEEMED') AS used,
          (SELECT count(*) FROM rewards w WHERE w.card_id = c.id AND w.status = 'AVAILABLE') AS avail
        FROM loyalty_cards c JOIN users u ON u.id = c.user_id
        WHERE c.merchant_id = $1::uuid AND ($2 = '' OR u.first_name ILIKE '%' || $2 || '%' OR right(c.id::text, 8) ILIKE '%' || $2 || '%')
      ) t WHERE
        $3 = 'all' OR ($3 = 'reward' AND avail > 0)
        OR ($3 = 'inactive' AND last_purchase_at IS NOT NULL AND (now() AT TIME ZONE $4)::date - (last_purchase_at AT TIME ZONE 'UTC' AT TIME ZONE $4)::date >= 30)
        OR ($3 = 'never' AND last_purchase_at IS NULL)
        OR ($3 = 'regular' AND visits >= 3) OR ($3 = 'new' AND created_at > now() - interval '30 days')
      ORDER BY ${{ visits: 'visits DESC', last: 'last_at DESC NULLS LAST', joined: 'created_at DESC', rewards: 'earned DESC' }[sort]}, id LIMIT ${take}`, ctx.merchantId!, term, filter, ctx.merchant!.timezone);
    const tz = ctx.merchant!.timezone;
    const localDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const today = Date.parse(localDay(new Date()));
    return rows.map((r) => ({
      lastPurchaseAt: r.last_purchase_at, neverPurchased: !r.last_purchase_at,
      inactiveDays: r.last_purchase_at ? Math.round((today - Date.parse(localDay(r.last_purchase_at))) / 86400_000) : null,
      cardId: r.id, cardRef: r.id.slice(-8), firstName: r.first_name, stampCount: r.stamp_count, cardStatus: r.status, joinedAt: r.created_at, lastActivityAt: r.last_at,
      visits: Number(r.visits), rewardsEarned: Number(r.earned), rewardsUsed: Number(r.used), rewardsAvailable: Number(r.avail), marketingConsent: r.consent,
    }));
  }

  /** Activite par salarie : tampons, cadeaux valides, corrections, derniere activite. */
  @Get('staff')
  @Access('manager')
  async staff(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    const b = this.bounds(ctx, query);
    const rows = await this.prisma.$queryRaw<{ actor: string; stamps: bigint; redeemed: bigint; reversals: bigint; last_at: Date | null }[]>`
      SELECT o.actor_user_id AS actor,
        count(*) FILTER (WHERE o.type = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS stamps,
        count(*) FILTER (WHERE o.type = 'REWARD_REDEMPTION') AS redeemed,
        count(*) FILTER (WHERE o.type = 'PURCHASE_REVERSAL') AS reversals,
        max(o.created_at) AS last_at
      FROM loyalty_operations o WHERE o.merchant_id = ${b.m}::uuid
        AND o.created_at >= (${b.from}::date)::timestamp AT TIME ZONE ${b.tz} AND o.created_at < ((${b.to}::date) + 1)::timestamp AT TIME ZONE ${b.tz}
      GROUP BY o.actor_user_id`;
    const members = await this.prisma.membership.findMany({ where: { merchantId: b.m }, include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } });
    const lastEver = await this.prisma.loyaltyOperation.groupBy({ by: ['actorUserId'], where: { merchantId: b.m }, _max: { createdAt: true } });
    return members.map((mb) => {
      const r = rows.find((x) => x.actor === mb.userId);
      return { userId: mb.userId, name: [mb.user.firstName, mb.user.lastName].filter(Boolean).join(' ') || mb.user.email, role: mb.role, status: mb.status,
        stamps: Number(r?.stamps ?? 0), rewardsValidated: Number(r?.redeemed ?? 0), corrections: Number(r?.reversals ?? 0),
        lastActivityAt: lastEver.find((l) => l.actorUserId === mb.userId)?._max.createdAt ?? null };
    }).sort((a, z2) => z2.stamps - a.stamps);
  }

  /** Exports (CSV ou Excel 2003 XML, ouvrable par Excel / LibreOffice). Traces dans l'audit. */
  @Get('export')
  @Access('manager')
  async export(@CurrentCtx() ctx: Ctx, @Query() query: Record<string, string | undefined>, @Res() res: Response) {
    const dataset = parse(z.enum(['summary', 'customers', 'staff', 'daily']), query.dataset ?? 'summary');
    const format = parse(z.enum(['csv', 'xls']), query.format ?? 'csv');
    let head: string[] = [], rows: unknown[][] = [];
    if (dataset === 'summary') {
      const s = await this.summary(ctx, query);
      head = ['indicateur', 'valeur', 'periode_precedente', 'definition'];
      const prev = s.previous as Record<string, unknown>;
      rows = (Object.keys(DEFINITIONS) as (keyof typeof DEFINITIONS)[]).map((k) => [k, (s as Record<string, unknown>)[k] ?? '', prev[k] ?? '', DEFINITIONS[k]]);
    } else if (dataset === 'customers') {
      const c = await this.customers(ctx, { ...query, limit: '500' });
      head = ['carte', 'prenom', 'tampons', 'achats_valides', 'inscription', 'dernier_achat_valide', 'jours_inactivite', 'derniere_activite', 'cadeaux_obtenus', 'cadeaux_utilises', 'consentement_offres', 'etat'];
      rows = c.map((r) => [r.cardRef, r.firstName, r.stampCount, r.visits, r.joinedAt.toISOString().slice(0, 10), r.lastPurchaseAt?.toISOString().slice(0, 10) ?? 'aucun achat', r.inactiveDays ?? '', r.lastActivityAt?.toISOString().slice(0, 10) ?? '', r.rewardsEarned, r.rewardsUsed, r.marketingConsent ? 'oui' : 'non', r.cardStatus]);
    } else if (dataset === 'staff') {
      const st = await this.staff(ctx, query);
      head = ['salarie', 'role', 'tampons', 'cadeaux_valides', 'corrections', 'derniere_activite'];
      rows = st.map((r) => [r.name, r.role, r.stamps, r.rewardsValidated, r.corrections, r.lastActivityAt?.toISOString() ?? '']);
    } else {
      const ch = await this.charts(ctx, query);
      head = ['jour', 'achats_valides_tampons', 'inscriptions', 'cadeaux_obtenus', 'cadeaux_utilises'];
      rows = ch.daily.map((d) => [d.day, d.stamps, d.signups, d.rewardsEarned, d.rewardsRedeemed]);
    }
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'export.insights', metadata: { dataset, format, rows: rows.length } });
    const name = `${dataset}-${ctx.merchant!.slug}`;
    if (format === 'csv') {
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
        .send('﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
      return;
    }
    const x = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/^[=+\-@]/, "'$&");
    const cell = (v: unknown) => (typeof v === 'number' ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>` : `<Cell><Data ss:Type="String">${x(v)}</Data></Cell>`);
    const xmlDoc = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>
<Worksheet ss:Name="${x(dataset)}"><Table><Row>${head.map((h) => `<Cell ss:StyleID="h"><Data ss:Type="String">${x(h)}</Data></Cell>`).join('')}</Row>
${rows.map((r) => `<Row>${r.map(cell).join('')}</Row>`).join('\n')}</Table></Worksheet></Workbook>`;
    res.set({ 'Content-Type': 'application/vnd.ms-excel; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.xls"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send(xmlDoc);
  }
}
