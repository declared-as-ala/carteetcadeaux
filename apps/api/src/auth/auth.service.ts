import { Inject, Injectable } from '@nestjs/common';
import { SessionKind } from '@prisma/client';
import { AppConfig } from '../config';
import { AppError } from '../common/errors';
import { hmac, normalizeEmail, randomToken, sha256 } from '../common/crypto';
import { MailService } from '../common/mail.service';
import { RateLimitService } from '../common/rate-limit.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { PRIVILEGED_MIN_LEN, hashPassword, passwordSchema, verifyPassword } from './password';
import { SendResult } from '../common/mail.service';

export type Space = 'client' | 'pro' | 'admin';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

const badCredentials = () => new AppError(401, 'IDENTIFIANTS_INVALIDES', 'E-mail ou mot de passe incorrect.');
const badToken = () => new AppError(400, 'LIEN_INVALIDE', 'Ce lien est invalide ou a expiré. Demandez-en un nouveau.');

@Injectable()
export class AuthService {
  constructor(
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(MailService) private mail: MailService,
    @Inject(RateLimitService) private limits: RateLimitService,
    @Inject(AuditService) private audit: AuditService,
  ) {}

  private ipBucketId(ip: string) { return hmac(this.cfg.appSecret, `ip:${ip}`).slice(0, 24); }
  private emailBucketId(e: string) { return hmac(this.cfg.appSecret, `em:${e}`).slice(0, 24); }

  /** Valide la politique de mot de passe (12 caracteres minimum pour les comptes a privileges). */
  checkPolicy(password: string, privileged: boolean, email?: string) {
    const r = passwordSchema(privileged ? PRIVILEGED_MIN_LEN : 10).safeParse(password);
    if (!r.success) throw new AppError(400, 'MOT_DE_PASSE_FAIBLE', r.error.issues[0].message);
    if (email && password.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length >= 4) {
      throw new AppError(400, 'MOT_DE_PASSE_FAIBLE', 'Le mot de passe ne doit pas contenir votre identifiant e-mail.');
    }
  }

  // ---------------------------------------------------------------- inscription client
  async register(rawEmail: string, password: string, firstName: string | undefined, ip: string, userAgent?: string) {
    const email = normalizeEmail(rawEmail);
    await this.limits.hit(`register:ip:${this.ipBucketId(ip)}`, 10, 3600);
    this.checkPolicy(password, false, email);
    const exists = await this.prisma.user.findUnique({ where: { normalizedEmail: email } });
    if (exists) throw new AppError(409, 'COMPTE_EXISTANT', 'Un compte existe déjà avec cette adresse. Connectez-vous, ou utilisez « Mot de passe oublié ».');
    const user = await this.prisma.user.create({
      data: { email: rawEmail.trim(), normalizedEmail: email, firstName: firstName?.trim() || null, passwordHash: await hashPassword(password), passwordSetAt: new Date() },
    });
    await this.audit.log({ actorUserId: user.id, action: 'auth.registered' });
    return this.openSession(user.id, 'CLIENT', undefined, userAgent);
  }

  // ---------------------------------------------------------------- connexion
  async login(rawEmail: string, password: string, space: Space, ip: string, userAgent?: string) {
    const email = normalizeEmail(rawEmail);
    await this.limits.hit(`login:ip:${this.ipBucketId(ip)}`, 40, 600);       // 40 essais / 10 min / origine
    await this.limits.hit(`login:email:${this.emailBucketId(email)}`, 12, 900); // 12 essais / 15 min / e-mail (existant ou non)

    const user = await this.prisma.user.findUnique({ where: { normalizedEmail: email } });
    const locked = !!user?.lockedUntil && user.lockedUntil > new Date();
    // Verification a temps constant, y compris compte inconnu, sans mot de passe ou verrouille.
    const ok = await verifyPassword(user && !locked ? user.passwordHash : null, password);

    if (!user || !ok || user.status !== 'ACTIVE') {
      if (user && !locked) {
        const fails = user.failedLoginCount + 1;
        await this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: fails, ...(fails >= MAX_FAILED_LOGINS ? { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000), failedLoginCount: 0 } : {}) },
        });
        await this.audit.log({ actorUserId: user.id, action: fails >= MAX_FAILED_LOGINS ? 'auth.account_locked' : 'auth.login_failed', metadata: { space } });
        if (fails >= MAX_FAILED_LOGINS) await this.securityAlert(user.email, 'Votre compte a été temporairement verrouillé', [
          `Plusieurs tentatives de connexion échouées ont été détectées. Par précaution, votre compte est verrouillé pendant ${LOCK_MINUTES} minutes.`,
          'Si vous n’êtes pas à l’origine de ces tentatives, réinitialisez votre mot de passe dès que possible.',
        ]);
        // Compte migre sans mot de passe : envoie discretement un lien de definition (reponse inchangee).
        if (!user.passwordHash) await this.sendPasswordLink(user.id, user.email, 'SETUP', ip).catch(() => undefined);
      } else if (!user) {
        await this.audit.log({ action: 'auth.login_failed', metadata: { space, unknownAccount: true, ipHash: this.ipBucketId(ip) } });
      }
      throw badCredentials();
    }

    // Authentification reussie : remise a zero du compteur, puis controle d'acces a l'espace demande.
    if (user.failedLoginCount || user.lockedUntil) await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });

    if (space === 'admin') {
      if (!user.isPlatformAdmin) { await this.audit.log({ actorUserId: user.id, action: 'auth.admin_denied' }); throw new AppError(403, 'PAS_ACCES_ADMIN', 'Accès administrateur refusé.'); }
      const s = await this.openSession(user.id, 'ADMIN', undefined, userAgent);
      await this.audit.log({ actorUserId: user.id, action: 'auth.admin_login' });
      return { ...s, mustChangePassword: user.mustChangePassword };
    }
    if (space === 'pro') {
      // Une invitation en attente n'est acceptee ici que si l'e-mail a deja ete verifie (lien recu) ; sinon via le lien d'invitation.
      if (user.emailVerifiedAt) await this.acceptInvitations(user.id, email);
      const memberships = await this.prisma.membership.findMany({ where: { userId: user.id, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      if (!memberships.length) throw new AppError(403, 'PAS_ACCES_PRO', 'Aucun accès professionnel actif pour cette adresse.');
      const s = await this.openSession(user.id, 'PRO', memberships[0].merchantId, userAgent);
      await this.audit.log({ actorUserId: user.id, merchantId: memberships[0].merchantId, action: 'auth.pro_login' });
      return { ...s, mustChangePassword: user.mustChangePassword };
    }
    const s = await this.openSession(user.id, 'CLIENT', undefined, userAgent);
    return { ...s, mustChangePassword: user.mustChangePassword };
  }

  private async acceptInvitations(userId: string, email: string) {
    const invites = await this.prisma.invitation.findMany({ where: { normalizedEmail: email, status: 'PENDING' } });
    for (const inv of invites) {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.invitation.updateMany({ where: { id: inv.id, status: 'PENDING' }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
        if (claimed.count !== 1) return;
        await tx.membership.upsert({
          where: { merchantId_userId: { merchantId: inv.merchantId, userId } },
          update: { role: inv.role, status: 'ACTIVE', revokedAt: null, revokedBy: null },
          create: { merchantId: inv.merchantId, userId, role: inv.role },
        });
        await this.audit.log({ actorUserId: userId, merchantId: inv.merchantId, action: 'invitation.accepted', targetType: 'invitation', targetId: inv.id }, tx);
      });
    }
  }

  // ---------------------------------------------------------------- liens a usage unique (reinitialisation / definition)
  /** Cree un lien a usage unique ; seul le hash SHA-256 est stocke. Le jeton n'est ni journalise ni renvoye par l'API. */
  async sendPasswordLink(userId: string, to: string, purpose: 'RESET' | 'SETUP', _ip?: string, context?: { merchantName?: string; role?: string }): Promise<SendResult> {
    const token = randomToken(32);
    const ttl = this.cfg.passwordTokenTtlMin[purpose];
    await this.prisma.$transaction([
      this.prisma.passwordToken.updateMany({ where: { userId, usedAt: null, purpose: { in: ['RESET', 'SETUP'] } }, data: { usedAt: new Date() } }), // un seul lien valide a la fois
      this.prisma.passwordToken.create({ data: { userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttl * 60_000) } }),
    ]);
    const url = `${this.cfg.publicBaseUrl}/reinitialiser?token=${token}${purpose === 'SETUP' ? '&setup=1' : ''}`;
    const validity = ttl >= 1440 ? `${Math.round(ttl / 1440)} jours` : ttl >= 60 ? `${Math.round(ttl / 60)} heures` : `${ttl} minutes`;
    const role = context?.role === 'MANAGER' ? 'gérant' : 'salarié';
    return this.mail.deliver(to, purpose === 'RESET' ? {
      subject: 'Réinitialisation de votre mot de passe', eyebrow: 'Sécurité', title: 'Choisissez un nouveau mot de passe',
      paragraphs: ['Vous avez demandé à réinitialiser votre mot de passe Carte & Cadeaux.', `Ce lien est valable ${validity} et ne peut être utilisé qu’une seule fois.`, 'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe actuel reste valable.'],
      cta: { label: 'Réinitialiser mon mot de passe', url },
    } : context?.merchantName ? {
      subject: `Invitation : ${context.merchantName}`, eyebrow: 'Invitation', title: `Rejoignez ${context.merchantName}`,
      paragraphs: [`Vous avez été invité(e) à rejoindre ${context.merchantName} en tant que ${role} sur Carte & Cadeaux.`, `Définissez votre mot de passe pour accéder à votre espace professionnel. Ce lien est valable ${validity} et ne peut être utilisé qu’une seule fois.`],
      cta: { label: 'Définir mon mot de passe', url },
    } : {
      subject: 'Définissez votre mot de passe', eyebrow: 'Bienvenue', title: 'Bienvenue sur Carte & Cadeaux',
      paragraphs: [`Définissez votre mot de passe pour accéder à votre compte. Ce lien est valable ${validity} et ne peut être utilisé qu’une seule fois.`],
      cta: { label: 'Définir mon mot de passe', url },
    });
  }

  /** Alerte de securite (verrouillage, changement de mot de passe). Ne bloque jamais le flux appelant. */
  async securityAlert(to: string, title: string, paragraphs: string[]) {
    await this.mail.deliver(to, { subject: `Sécurité : ${title}`, eyebrow: 'Alerte de sécurité', title, paragraphs, footnote: 'Message de service : il ne peut pas être désactivé.' }).catch(() => undefined);
  }

  /** « Mot de passe oublie » : reponse toujours neutre. */
  async forgotPassword(rawEmail: string, ip: string) {
    const email = normalizeEmail(rawEmail);
    await this.limits.hit(`forgot:email:${this.emailBucketId(email)}`, 5, 3600);
    await this.limits.hit(`forgot:ip:${this.ipBucketId(ip)}`, 20, 3600);
    const user = await this.prisma.user.findUnique({ where: { normalizedEmail: email } });
    if (!user || user.status !== 'ACTIVE') return;
    const sent = await this.sendPasswordLink(user.id, user.email, user.passwordHash ? 'RESET' : 'SETUP', ip);
    await this.audit.log({ actorUserId: user.id, action: 'auth.password_reset_requested', metadata: { delivered: sent.sent } });
  }

  /** Utilise un lien (reinitialisation ou definition) : jeton a usage unique, atomique, ferme toutes les sessions. */
  async consumePasswordLink(token: string, newPassword: string, ip: string) {
    await this.limits.hit(`reset:ip:${this.ipBucketId(ip)}`, 20, 3600);
    const tokenHash = sha256(token);
    const row = await this.prisma.passwordToken.findUnique({ where: { tokenHash }, include: { user: true } });
    // Seuls les liens RESET et SETUP permettent de definir un mot de passe (jamais un lien de verification d'e-mail).
    if (!row || !['RESET', 'SETUP'].includes(row.purpose) || row.usedAt || row.expiresAt <= new Date() || row.user.status !== 'ACTIVE') throw badToken();
    this.checkPolicy(newPassword, row.user.isPlatformAdmin, row.user.normalizedEmail);
    const passwordHash = await hashPassword(newPassword);
    const claimed = await this.prisma.passwordToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw badToken(); // usage concurrent : un seul gagnant
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: row.userId },
        data: { passwordHash, passwordSetAt: new Date(), failedLoginCount: 0, lockedUntil: null, mustChangePassword: false, emailVerifiedAt: row.user.emailVerifiedAt ?? new Date() },
      }),
      this.prisma.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.passwordToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: new Date() } }),
    ]);
    // Le lien prouve la possession de l'e-mail : les invitations en attente peuvent etre acceptees.
    if (row.purpose === 'SETUP') await this.acceptInvitations(row.userId, row.user.normalizedEmail);
    await this.audit.log({ actorUserId: row.userId, action: row.purpose === 'RESET' ? 'auth.password_reset' : 'auth.password_set' });
  }

  /** Changement depuis une session : mot de passe actuel exige ; les autres sessions sont fermees. */
  async changePassword(userId: string, sessionId: string, current: string, next: string) {
    await this.limits.hit(`chpw:user:${userId}`, 10, 900);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, current))) throw new AppError(400, 'MOT_DE_PASSE_ACTUEL_INCORRECT', 'Le mot de passe actuel est incorrect.');
    this.checkPolicy(next, user.isPlatformAdmin, user.normalizedEmail);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), passwordSetAt: new Date(), mustChangePassword: false } }),
      this.prisma.session.updateMany({ where: { userId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ actorUserId: userId, action: 'auth.password_changed' });
    await this.securityAlert(user.email, 'Votre mot de passe a été modifié', ['Le mot de passe de votre compte Carte & Cadeaux vient d’être modifié. Vos autres appareils ont été déconnectés.', 'Si vous n’êtes pas à l’origine de ce changement, utilisez immédiatement « Mot de passe oublié » et contactez le support.']);
  }

  /** Invitation : cree le compte « coquille » si besoin et envoie le lien (ou un simple rappel de connexion). */
  async notifyInvitation(rawEmail: string, merchantName: string, role: string): Promise<SendResult> {
    const email = normalizeEmail(rawEmail);
    let user = await this.prisma.user.findUnique({ where: { normalizedEmail: email } });
    if (!user) user = await this.prisma.user.create({ data: { email: rawEmail.trim(), normalizedEmail: email } });
    if (!user.passwordHash || !user.emailVerifiedAt) {
      return this.sendPasswordLink(user.id, user.email, 'SETUP', undefined, { merchantName, role });
    }
    return this.mail.deliver(user.email, {
      subject: `Invitation : ${merchantName}`, eyebrow: 'Invitation', title: `Rejoignez ${merchantName}`,
      paragraphs: [`Vous avez été invité(e) à rejoindre ${merchantName} (${role === 'MANAGER' ? 'gérant' : 'salarié'}) sur Carte & Cadeaux.`, 'Connectez-vous avec votre mot de passe habituel.'],
      cta: { label: 'Accéder à l’espace pro', url: `${this.cfg.publicBaseUrl}/pro/connexion` },
    });
  }

  // ---------------------------------------------------------------- sessions
  async openSession(userId: string, kind: SessionKind, activeMerchantId?: string, userAgent?: string) {
    const token = randomToken(32);
    const csrf = randomToken(24);
    const ttlH = this.cfg.sessionTtlHours[kind];
    const session = await this.prisma.session.create({
      data: {
        tokenHash: sha256(token), csrfToken: csrf, userId, kind, activeMerchantId: activeMerchantId ?? null,
        expiresAt: new Date(Date.now() + ttlH * 3600_000), userAgent: userAgent?.slice(0, 200),
      },
    });
    return { token, csrfToken: csrf, kind, sessionId: session.id, expiresAt: session.expiresAt, activeMerchantId: activeMerchantId ?? null };
  }

  async resolve(token: string | undefined) {
    if (!token) return null;
    const s = await this.prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!s || s.revokedAt || s.expiresAt <= new Date() || s.user.status !== 'ACTIVE') return null;
    if (Date.now() - s.lastSeenAt.getTime() > 60_000) {
      await this.prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    }
    return s;
  }

  async logout(sessionId: string) {
    await this.prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
  }

  /** Pour les tests : definit directement un mot de passe (sans passer par un lien). */
  async _setPasswordForTests(userId: string, password: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(password), passwordSetAt: new Date(), emailVerifiedAt: new Date() } });
  }
}
