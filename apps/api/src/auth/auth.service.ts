import { Inject, Injectable } from '@nestjs/common';
import { SessionKind } from '@prisma/client';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppConfig } from '../config';
import { AppError, E } from '../common/errors';
import {
  generateOtp, generateTotpSecret, hmac, normalizeEmail, randomToken, safeEqual, sha256, verifyTotp,
} from '../common/crypto';
import { MailService } from '../common/mail.service';
import { RateLimitService } from '../common/rate-limit.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';

export type Space = 'client' | 'pro' | 'admin';

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_SEC = 60;

const invalidCode = () => new AppError(400, 'CODE_INVALIDE', 'Code invalide ou expiré.');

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

  /** Demande d'un OTP. Reponse neutre : ne revele jamais l'existence d'un compte. */
  async requestOtp(rawEmail: string, ip: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const eb = this.emailBucketId(email);
    const ib = this.ipBucketId(ip);
    // Delai minimal de 60 s avant renvoi (par e-mail).
    const last = await this.prisma.otpChallenge.findFirst({ where: { normalizedEmail: email }, orderBy: { createdAt: 'desc' } });
    if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_SEC * 1000) {
      throw E.rateLimited(OTP_RESEND_SEC - Math.floor((Date.now() - last.createdAt.getTime()) / 1000));
    }
    await this.limits.hit(`otp-req:email:${eb}`, 5, 3600); // 5 demandes / heure / e-mail
    await this.limits.hit(`otp-req:ip:${ib}`, 20, 3600); // 20 demandes / heure / origine

    const code = generateOtp();
    await this.prisma.$transaction([
      // Invalide les anciens codes.
      this.prisma.otpChallenge.updateMany({
        where: { normalizedEmail: email, consumedAt: null, invalidatedAt: null }, data: { invalidatedAt: new Date() },
      }),
      this.prisma.otpChallenge.create({
        data: {
          normalizedEmail: email, codeHash: hmac(this.cfg.appSecret, `otp:${email}:${code}`),
          expiresAt: new Date(Date.now() + OTP_TTL_MS), ipHash: ib,
        },
      }),
    ]);
    await this.mail.send({
      to: email,
      subject: 'Votre code de connexion',
      text: `Votre code de vérification : ${code}\nIl est valable 10 minutes et ne peut être utilisé qu’une seule fois.\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
    });
  }

  /** Verifie l'OTP (5 essais, 10 min, usage unique) puis ouvre une session pour l'espace demande. */
  async verifyOtp(rawEmail: string, code: string, space: Space, firstName: string | undefined, ip: string, userAgent?: string) {
    const email = normalizeEmail(rawEmail);
    await this.limits.hit(`otp-verify:ip:${this.ipBucketId(ip)}`, 30, 600);
    await this.limits.hit(`otp-verify:email:${this.emailBucketId(email)}`, 20, 3600);

    // DEV UNIQUEMENT (DEV_AUTH_BYPASS=true et NODE_ENV=development) : 123456 tient lieu d OTP.
    if (!(this.cfg.devAuthBypass && code === '123456')) {
      const ch = await this.prisma.otpChallenge.findFirst({
        where: { normalizedEmail: email, consumedAt: null, invalidatedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (!ch) throw invalidCode();
      // Incrementation atomique des essais : au-dela de 5, le code est inutilisable.
      const inc = await this.prisma.otpChallenge.updateMany({
        where: { id: ch.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } },
      });
      if (inc.count !== 1) throw invalidCode();
      if (!safeEqual(ch.codeHash, hmac(this.cfg.appSecret, `otp:${email}:${code}`))) throw invalidCode();
      // Usage unique, y compris sous concurrence.
      const used = await this.prisma.otpChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (used.count !== 1) throw invalidCode();
    }

    let user = await this.prisma.user.findUnique({ where: { normalizedEmail: email } });
    if (user && user.status !== 'ACTIVE') throw E.forbidden('Ce compte est fermé.');

    if (space === 'client') {
      if (!user) {
        user = await this.prisma.user.upsert({
          where: { normalizedEmail: email }, update: {},
          create: { email: rawEmail.trim(), normalizedEmail: email, firstName: firstName?.trim() || null, emailVerifiedAt: new Date() },
        });
      } else if (!user.emailVerifiedAt || (!user.firstName && firstName)) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date(), firstName: user.firstName ?? (firstName?.trim() || null) },
        });
      }
      return this.openSession(user.id, 'CLIENT', undefined, userAgent);
    }

    if (space === 'pro') {
      if (!user) {
        user = await this.prisma.user.upsert({
          where: { normalizedEmail: email }, update: {},
          create: { email: rawEmail.trim(), normalizedEmail: email, emailVerifiedAt: new Date() },
        });
      }
      // Seule une invitation active (nominative) confere un role professionnel.
      const invites = await this.prisma.invitation.findMany({ where: { normalizedEmail: email, status: 'PENDING' } });
      for (const inv of invites) {
        await this.prisma.$transaction(async (tx) => {
          const claimed = await tx.invitation.updateMany({ where: { id: inv.id, status: 'PENDING' }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
          if (claimed.count !== 1) return;
          await tx.membership.upsert({
            where: { merchantId_userId: { merchantId: inv.merchantId, userId: user!.id } },
            update: { role: inv.role, status: 'ACTIVE', revokedAt: null, revokedBy: null },
            create: { merchantId: inv.merchantId, userId: user!.id, role: inv.role },
          });
          await this.audit.log({ actorUserId: user!.id, merchantId: inv.merchantId, action: 'invitation.accepted', targetType: 'invitation', targetId: inv.id }, tx);
        });
      }
      const memberships = await this.prisma.membership.findMany({ where: { userId: user.id, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      if (!memberships.length) throw new AppError(403, 'PAS_ACCES_PRO', 'Aucun accès professionnel actif pour cette adresse.');
      return this.openSession(user.id, 'PRO', memberships[0].merchantId, userAgent);
    }

    // admin
    if (!user || !user.isPlatformAdmin) throw new AppError(403, 'PAS_ACCES_ADMIN', 'Accès administrateur refusé.');
    const s = await this.openSession(user.id, 'ADMIN', undefined, userAgent);
    return { ...s, mfa: { enrolled: this.cfg.devAuthBypass || !!user.totpConfirmedAt } };
  }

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

  // ---------- MFA super admin (TOTP) ----------
  private key() { return Buffer.from(sha256(`totp-key:${this.cfg.appSecret}`), 'hex'); }
  private enc(plain: string): string {
    const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', this.key(), iv);
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64')).join('.');
  }
  private dec(s: string): string {
    const [iv, tag, ct] = s.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = createDecipheriv('aes-256-gcm', this.key(), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  }

  async mfaEnroll(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (u.totpConfirmedAt) throw E.forbidden('MFA déjà configuré.');
    const secret = generateTotpSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: this.enc(secret) } });
    return { secret, otpauthUrl: `otpauth://totp/ArtVision:${encodeURIComponent(u.email)}?secret=${secret}&issuer=ArtVision` };
  }

  async mfaVerify(userId: string, sessionId: string, code: string) {
    await this.limits.hit(`mfa:${userId}`, 5, 600);
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const devOk = this.cfg.devAuthBypass && code === '123456';
    if (!devOk && (!u.totpSecret || !verifyTotp(this.dec(u.totpSecret), code))) throw new AppError(400, 'MFA_INVALIDE', 'Code MFA invalide.');
    if (!u.totpConfirmedAt) await this.prisma.user.update({ where: { id: userId }, data: { totpConfirmedAt: new Date() } });
    await this.prisma.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: new Date() } });
    await this.audit.log({ actorUserId: userId, action: 'admin.mfa_verified' });
  }

  /** Pour les tests : lit le secret TOTP en clair. */
  async _totpSecretForTests(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return u.totpSecret ? this.dec(u.totpSecret) : null;
  }
}
