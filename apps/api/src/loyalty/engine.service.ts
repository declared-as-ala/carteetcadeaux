import { Inject, Injectable } from '@nestjs/common';
import { OperationType, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError, E } from '../common/errors';
import { sha256 } from '../common/crypto';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { OutboxService, Rooms } from '../realtime/outbox.service';
import { RealtimeService } from '../realtime/realtime.service';

type Tx = Prisma.TransactionClient;
export interface Actor { userId: string; merchantId: string }

export interface OpResult {
  operationId: string;
  type: OperationType;
  cardId: string;
  seq: number;
  stampsBefore: number;
  stampsAfter: number;
  threshold: number;
  rewardsAvailable: number;
  rewardCreated: boolean;
  rewardId: string | null;
  createdAt: string;
  replayed?: boolean;
}

interface LockedCard { id: string; merchant_id: string; stamp_count: number; op_seq: number; program_id: string; status: string }

/**
 * Moteur de fidelite. Toutes les ecritures :
 *  - derivent merchant_id de la session serveur (jamais du client) ;
 *  - verrouillent la carte (SELECT ... FOR UPDATE) avant de lire/ecrire le compteur ;
 *  - persistent operation + solde + recompense + reponse idempotente dans UNE transaction.
 */
@Injectable()
export class EngineService {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(OutboxService) private outbox: OutboxService,
    @Inject(RealtimeService) private realtime: RealtimeService,
  ) {}

  /**
   * Evenements temps reel de l'operation, ecrits dans LA MEME transaction (outbox) : annulation => aucun evenement.
   * Ils ne contiennent ni e-mail ni jeton. Un rejeu idempotent (replayed) n'en produit pas.
   */
  private async enqueueEvents(tx: Tx, r: OpResult) {
    const card = await tx.loyaltyCard.findUniqueOrThrow({
      where: { id: r.cardId },
      select: { userId: true, merchantId: true, user: { select: { firstName: true } }, merchant: { select: { name: true } }, program: { select: { rewardLabel: true } } },
    });
    const kind = r.type === 'PURCHASE' ? 'PURCHASE' : r.type === 'REWARD_REDEMPTION' ? 'REDEMPTION' : 'REVERSAL';
    await this.outbox.enqueue(
      tx,
      { room: Rooms.user(card.userId), event: 'card.updated', payload: {
        cardId: r.cardId, merchantId: card.merchantId, merchantName: card.merchant.name, kind, stampCount: r.stampsAfter, threshold: r.threshold,
        rewardsAvailable: r.rewardsAvailable, rewardCreated: r.rewardCreated, rewardLabel: card.program.rewardLabel, opSeq: r.seq } },
      { room: Rooms.merchant(card.merchantId), event: 'ops.created', payload: {
        operationId: r.operationId, cardId: r.cardId, cardRef: r.cardId.slice(-4), clientLabel: card.user.firstName ?? `Carte …${r.cardId.slice(-4)}`,
        type: r.type, kind, stampsAfter: r.stampsAfter, threshold: r.threshold, rewardsAvailable: r.rewardsAvailable, rewardCreated: r.rewardCreated, opSeq: r.seq } },
    );
  }

  private async assertMerchantActive(tx: Tx, merchantId: string) {
    // FOR SHARE : une suspension concurrente est serialisee avec l'ecriture.
    const rows = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM merchants WHERE id = ${merchantId}::uuid FOR SHARE`;
    if (!rows.length) throw E.cardUnknown();
    if (rows[0].status !== 'ACTIVE') throw E.merchantNotActive(rows[0].status);
  }

  private async lockCard(tx: Tx, cardId: string, merchantId: string): Promise<LockedCard> {
    const rows = await tx.$queryRaw<LockedCard[]>`
      SELECT id, merchant_id, stamp_count, op_seq, program_id, status::text AS status
      FROM loyalty_cards WHERE id = ${cardId}::uuid AND merchant_id = ${merchantId}::uuid FOR UPDATE`;
    if (!rows.length) throw E.cardUnknown(); // inconnue OU d'un autre commerce : aucune fuite
    return rows[0];
  }

  private async replayOrConflict(tx: Tx | PrismaService, merchantId: string, key: string, scope: string, hash: string): Promise<OpResult | null> {
    const ex = await tx.idempotencyRequest.findUnique({ where: { merchantId_key_actionScope: { merchantId, key, actionScope: scope } } });
    if (!ex) return null;
    if (ex.requestHash !== hash) throw E.idemConflict();
    return { ...(ex.responseJson as unknown as OpResult), replayed: true };
  }

  private async run(a: Actor, key: string, scope: string, hash: string, body: (tx: Tx) => Promise<OpResult>): Promise<OpResult> {
    try {
      const res = await this.prisma.$transaction(async (tx) => {
        const out = await body(tx);
        if (!out.replayed) await this.enqueueEvents(tx, out);
        return out;
      }, { maxWait: 5000, timeout: 15000 });
      if (!res.replayed) this.realtime.kick(); // publication APRES commit
      return res;
    } catch (e) {
      // Deux requetes de meme cle sur des cartes differentes : la perdante viole l'unicite -> relecture.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const r = await this.replayOrConflict(this.prisma, a.merchantId, key, scope, hash);
        if (r) return r;
        throw E.idemConflict();
      }
      throw e;
    }
  }

  /**
   * Detection (apres commit, sans jamais bloquer ni modifier l'operation) des volumes inhabituels :
   *  - plus de 3 achats sur la meme carte en 10 minutes ;
   *  - plus de 60 achats valides par le meme salarie en 10 minutes.
   * Une alerte `alert.*` est ecrite au journal d'audit (au plus une par fenetre) et signalee au Super Admin en temps reel.
   */
  private async detectAnomalies(a: Actor, cardId: string) {
    const since = new Date(Date.now() - 10 * 60_000);
    const [perCard, perStaff] = await Promise.all([
      this.prisma.loyaltyOperation.count({ where: { cardId, type: 'PURCHASE', createdAt: { gte: since } } }),
      this.prisma.loyaltyOperation.count({ where: { merchantId: a.merchantId, actorUserId: a.userId, type: 'PURCHASE', createdAt: { gte: since } } }),
    ]);
    const window = Math.floor(Date.now() / 600_000);
    const raise = async (kind: string, target: string, metadata: Record<string, unknown>) => {
      const exists = await this.prisma.auditLog.findFirst({ where: { action: kind, targetId: target, createdAt: { gte: since } }, select: { id: true } });
      if (exists) return;
      await this.prisma.$transaction(async (tx) => {
        await this.audit.log({ actorUserId: a.userId, merchantId: a.merchantId, action: kind, targetType: kind === 'alert.card_velocity' ? 'card' : 'user', targetId: target, metadata: { ...metadata, window } }, tx);
        await this.outbox.enqueue(tx, { room: Rooms.admin, event: 'security.alert', payload: { kind, merchantId: a.merchantId, ...metadata } });
      });
      this.realtime.kick();
    };
    if (perCard > 3) await raise('alert.card_velocity', cardId, { purchases10min: perCard });
    if (perStaff > 60) await raise('alert.staff_volume', a.userId, { purchases10min: perStaff });
  }

  // --------------------------------------------------------------- ACHAT
  /**
   * `opts.expectedStamps` : solde affiche au commercant (service depuis la liste). S'il a change entre l'affichage et la confirmation,
   * rien n'est credite : l'etat actuel est renvoye pour reconfirmation. Un rejeu de la MEME operation renvoie toujours son resultat.
   */
  async addPurchase(a: Actor, cardId: string, key: string, opts: { expectedStamps?: number; source?: string } = {}): Promise<OpResult> {
    const r = await this.addPurchaseInner(a, cardId, key, opts.expectedStamps);
    if (!r.replayed) {
      this.detectAnomalies(a, cardId).catch(() => undefined);
      this.audit.log({ actorUserId: a.userId, merchantId: a.merchantId, action: 'purchase.confirmed', targetType: 'card', targetId: cardId, metadata: { source: opts.source ?? 'camera', operationId: r.operationId, stampsAfter: r.stampsAfter, rewardCreated: r.rewardCreated } }).catch(() => undefined);
    }
    return r;
  }

  private async addPurchaseInner(a: Actor, cardId: string, key: string, expectedStamps?: number): Promise<OpResult> {
    const hash = sha256(`PURCHASE|${cardId}`);
    return this.run(a, key, 'PURCHASE', hash, async (tx) => {
      const card = await this.lockCard(tx, cardId, a.merchantId);
      const replay = await this.replayOrConflict(tx, a.merchantId, key, 'PURCHASE', hash);
      if (replay) return replay;
      await this.assertMerchantActive(tx, a.merchantId);
      if (card.status !== 'ACTIVE') throw E.cardUnknown();

      const program = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: card.program_id } });
      const availBefore = await tx.reward.count({ where: { cardId, status: 'AVAILABLE' } });
      if (expectedStamps !== undefined && expectedStamps !== card.stamp_count) {
        throw new AppError(409, 'SOLDE_MODIFIE', 'Le solde de cette carte a changé depuis l’affichage : vérifiez la situation actuelle avant de confirmer.', { current: { stampCount: card.stamp_count, threshold: program.threshold, rewardsAvailable: availBefore } });
      }
      const before = card.stamp_count;
      let after = before + 1;
      const opId = randomUUID();
      const seq = card.op_seq + 1;
      let rewardId: string | null = null;
      if (after >= program.threshold) { after = 0; rewardId = randomUUID(); }

      const op = await tx.loyaltyOperation.create({ data: {
        id: opId, merchantId: a.merchantId, cardId, actorUserId: a.userId, type: 'PURCHASE', seq,
        stampsBefore: before, stampsAfter: after, rewardsAvailBefore: availBefore,
        rewardsAvailAfter: availBefore + (rewardId ? 1 : 0), rewardId, idempotencyKey: key,
      } });
      if (rewardId) await tx.reward.create({ data: { id: rewardId, merchantId: a.merchantId, cardId, sourceOperationId: opId } });
      await tx.loyaltyCard.update({ where: { id: cardId }, data: { stampCount: after, opSeq: seq } });

      const res = this.result(op, program.threshold, !!rewardId);
      await tx.idempotencyRequest.create({ data: { merchantId: a.merchantId, actionScope: 'PURCHASE', key, requestHash: hash, actorUserId: a.userId, responseJson: res as unknown as Prisma.InputJsonValue } });
      return res;
    });
  }

  // --------------------------------------------------------------- CADEAU
  async redeemReward(a: Actor, rewardId: string, key: string): Promise<OpResult> {
    const hash = sha256(`REDEEM|${rewardId}`);
    // Lecture non verrouillee pour retrouver la carte (filtre merchant_id : cross-tenant => introuvable).
    const pre = await this.prisma.reward.findFirst({ where: { id: rewardId, merchantId: a.merchantId }, select: { cardId: true } });
    if (!pre) {
      // Une cle deja consommee pour ce meme cadeau reste rejouable.
      const r = await this.replayOrConflict(this.prisma, a.merchantId, key, 'REDEEM', hash);
      if (r) return r;
      throw E.rewardNotFound();
    }
    return this.run(a, key, 'REDEEM', hash, async (tx) => {
      const card = await this.lockCard(tx, pre.cardId, a.merchantId);
      const replay = await this.replayOrConflict(tx, a.merchantId, key, 'REDEEM', hash);
      if (replay) return replay;
      await this.assertMerchantActive(tx, a.merchantId);
      const reward = await tx.reward.findFirst({ where: { id: rewardId, merchantId: a.merchantId, cardId: card.id } });
      if (!reward) throw E.rewardNotFound();
      if (reward.status !== 'AVAILABLE') throw E.rewardUsed(reward.status);

      const program = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: card.program_id } });
      const availBefore = await tx.reward.count({ where: { cardId: card.id, status: 'AVAILABLE' } });
      const seq = card.op_seq + 1;
      const opId = randomUUID();
      const op = await tx.loyaltyOperation.create({ data: {
        id: opId, merchantId: a.merchantId, cardId: card.id, actorUserId: a.userId, type: 'REWARD_REDEMPTION', seq,
        stampsBefore: card.stamp_count, stampsAfter: card.stamp_count, // aucun tampon ajoute ni retire
        rewardsAvailBefore: availBefore, rewardsAvailAfter: availBefore - 1, rewardId, idempotencyKey: key,
      } });
      // Transition atomique conditionnelle AVAILABLE -> REDEEMED.
      const upd = await tx.reward.updateMany({ where: { id: rewardId, status: 'AVAILABLE' }, data: {
        status: 'REDEEMED', redeemedAt: new Date(), redeemedByUserId: a.userId, redeemOperationId: opId } });
      if (upd.count !== 1) throw E.rewardUsed('REDEEMED');
      await tx.loyaltyCard.update({ where: { id: card.id }, data: { opSeq: seq } });

      const res = this.result(op, program.threshold, false);
      await tx.idempotencyRequest.create({ data: { merchantId: a.merchantId, actionScope: 'REDEEM', key, requestHash: hash, actorUserId: a.userId, responseJson: res as unknown as Prisma.InputJsonValue } });
      return res;
    });
  }

  // --------------------------------------------------------------- CORRECTION (gerant)
  async reverseLastPurchase(a: Actor, operationId: string, reason: string, key: string): Promise<OpResult> {
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) throw E.invalid('Un motif est obligatoire.');
    const hash = sha256(`REVERSE|${operationId}|${cleanReason}`);
    const pre = await this.prisma.loyaltyOperation.findFirst({ where: { id: operationId, merchantId: a.merchantId }, select: { cardId: true } });
    if (!pre) {
      const r = await this.replayOrConflict(this.prisma, a.merchantId, key, 'REVERSE', hash);
      if (r) return r;
      throw new AppError(404, 'OPERATION_INCONNUE', 'Opération introuvable.');
    }
    return this.run(a, key, 'REVERSE', hash, async (tx) => {
      const card = await this.lockCard(tx, pre.cardId, a.merchantId);
      const replay = await this.replayOrConflict(tx, a.merchantId, key, 'REVERSE', hash);
      if (replay) return replay;
      await this.assertMerchantActive(tx, a.merchantId);

      const op = await tx.loyaltyOperation.findFirstOrThrow({ where: { id: operationId, merchantId: a.merchantId, cardId: card.id } });
      if (op.type !== 'PURCHASE') throw new AppError(409, 'CORRECTION_INTERDITE', 'Seul un achat peut être annulé par le gérant.');
      // Aucune operation ulterieure sur la carte (la derniere operation doit etre cet achat).
      if (op.seq !== card.op_seq) throw new AppError(409, 'CORRECTION_NON_DERNIERE', 'Une opération plus récente existe : correction réservée au support documenté.', { support: true });
      const already = await tx.loyaltyOperation.findFirst({ where: { reversesOperationId: op.id } });
      if (already) throw new AppError(409, 'DEJA_ANNULE', 'Cet achat est déjà annulé.');

      let cancelledReward = false;
      if (op.rewardId) {
        const rw = await tx.reward.findUniqueOrThrow({ where: { id: op.rewardId } });
        if (rw.status !== 'AVAILABLE') throw new AppError(409, 'CORRECTION_CADEAU_UTILISE', 'Le cadeau créé par cet achat a été utilisé : correction réservée au support documenté.', { support: true });
        const c = await tx.reward.updateMany({ where: { id: rw.id, status: 'AVAILABLE' }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
        if (c.count !== 1) throw new AppError(409, 'CORRECTION_CADEAU_UTILISE', 'Le cadeau a été utilisé.', { support: true });
        cancelledReward = true;
      }
      const program = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: card.program_id } });
      const availBefore = await tx.reward.count({ where: { cardId: card.id, status: 'AVAILABLE' } }) + (cancelledReward ? 1 : 0);
      const restored = op.stampsBefore;
      const seq = card.op_seq + 1;
      const rev = await tx.loyaltyOperation.create({ data: {
        id: randomUUID(), merchantId: a.merchantId, cardId: card.id, actorUserId: a.userId, type: 'PURCHASE_REVERSAL', seq,
        stampsBefore: card.stamp_count, stampsAfter: restored, rewardsAvailBefore: availBefore,
        rewardsAvailAfter: availBefore - (cancelledReward ? 1 : 0), rewardId: op.rewardId,
        reversesOperationId: op.id, reason: cleanReason, idempotencyKey: key,
      } });
      await tx.loyaltyCard.update({ where: { id: card.id }, data: { stampCount: restored, opSeq: seq } });
      await this.audit.log({ actorUserId: a.userId, merchantId: a.merchantId, action: 'operation.reversed', targetType: 'operation', targetId: op.id, metadata: { cardId: card.id, reversalId: rev.id } }, tx);

      const res = this.result(rev, program.threshold, false);
      await tx.idempotencyRequest.create({ data: { merchantId: a.merchantId, actionScope: 'REVERSE', key, requestHash: hash, actorUserId: a.userId, responseJson: res as unknown as Prisma.InputJsonValue } });
      return res;
    });
  }

  // --------------------------------------------------------------- STATUT D'UNE CLE
  /** Permet a l'interface de verifier le resultat d'une action incertaine avant de proposer de recommencer. */
  async actionStatus(merchantId: string, key: string): Promise<{ status: 'CONFIRMED' | 'UNKNOWN'; result?: OpResult; scope?: string }> {
    const rows = await this.prisma.idempotencyRequest.findMany({ where: { merchantId, key } });
    if (!rows.length) return { status: 'UNKNOWN' };
    return { status: 'CONFIRMED', scope: rows[0].actionScope, result: { ...(rows[0].responseJson as unknown as OpResult), replayed: true } };
  }

  private result(op: { id: string; type: OperationType; cardId: string; seq: number; stampsBefore: number; stampsAfter: number; rewardsAvailAfter: number; rewardId: string | null; createdAt: Date },
                 threshold: number, rewardCreated: boolean): OpResult {
    return {
      operationId: op.id, type: op.type, cardId: op.cardId, seq: op.seq, stampsBefore: op.stampsBefore, stampsAfter: op.stampsAfter,
      threshold, rewardsAvailable: op.rewardsAvailAfter, rewardCreated, rewardId: op.rewardId, createdAt: op.createdAt.toISOString(),
    };
  }
}
