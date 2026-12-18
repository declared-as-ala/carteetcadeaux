import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Merchant, MemberRole, Session, User } from '@prisma/client';
import { AppConfig } from '../config';
import { AppError, E } from '../common/errors';
import { safeEqual } from '../common/crypto';
import { PrismaService } from '../prisma.service';
import { AuthService } from './auth.service';

export const COOKIE_NAME = 'av_session';

/**
 * client       : session CLIENT
 * pro          : session PRO + membership ACTIVE (STAFF ou MANAGER) dans le commerce actif
 * manager      : idem, MANAGER uniquement
 * admin        : session ADMIN + compte super admin (pas de MFA : risque residuel documente, docs/SECURITY_AUTH.md)
 */
export type AccessLevel = 'any' | 'client' | 'pro' | 'manager' | 'admin';
export const Access = (level: AccessLevel) => SetMetadata('access', level);

export interface Ctx {
  user: User;
  session: Session;
  merchantId?: string;
  merchant?: Merchant;
  role?: MemberRole;
}
export const CurrentCtx = createParamDecorator((_d, ec: ExecutionContext): Ctx => ec.switchToHttp().getRequest().ctx);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(AuthService) private auth: AuthService,
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  async canActivate(ec: ExecutionContext): Promise<boolean> {
    const level = this.reflector.get<AccessLevel | undefined>('access', ec.getHandler());
    if (!level) return true; // route publique
    const req = ec.switchToHttp().getRequest();
    const session = await this.auth.resolve(req.cookies?.[COOKIE_NAME]);
    if (!session) throw E.unauthenticated();

    // CSRF : toute ecriture authentifiee exige le jeton lie a la session.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const h = req.headers['x-csrf-token'];
      if (typeof h !== 'string' || !safeEqual(h, session.csrfToken)) throw E.csrf();
    }

    const ctx: Ctx = { user: session.user, session };
    // Mot de passe temporaire (cree par l'administration) : seules les routes « any » (profil, changement de mot de
    // passe, deconnexion) restent accessibles tant qu'il n'a pas ete remplace. Controle cote serveur, pas seulement UI.
    if (session.user.mustChangePassword && level !== 'any') {
      throw new AppError(403, 'CHANGEMENT_MOT_DE_PASSE_REQUIS', 'Vous devez d’abord remplacer votre mot de passe temporaire.');
    }
    if (level === 'any') {
      // session valide, quel que soit l espace
    } else if (level === 'client') {
      if (session.kind !== 'CLIENT') throw E.forbidden();
    } else if (level === 'pro' || level === 'manager') {
      if (session.kind !== 'PRO' || !session.activeMerchantId) throw E.forbidden();
      // Droits recalcules A CHAQUE requete : une revocation est effective immediatement.
      const m = await this.prisma.membership.findUnique({
        where: { merchantId_userId: { merchantId: session.activeMerchantId, userId: session.userId } },
        include: { merchant: true },
      });
      if (!m || m.status !== 'ACTIVE') throw E.forbidden('Votre accès professionnel a été révoqué.');
      if (level === 'manager' && m.role !== 'MANAGER') throw E.forbidden('Réservé au gérant.');
      ctx.merchantId = m.merchantId; ctx.merchant = m.merchant; ctx.role = m.role;
    } else {
      if (session.kind !== 'ADMIN' || !session.user.isPlatformAdmin) throw E.forbidden();
    }
    req.ctx = ctx;
    return true;
  }
}
