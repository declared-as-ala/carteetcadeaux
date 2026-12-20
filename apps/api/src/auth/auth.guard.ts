import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Merchant, MemberRole, Session, User } from '@prisma/client';
import { AppConfig } from '../config';
import { AppError, E } from '../common/errors';
import { safeEqual } from '../common/crypto';
import { PrismaService } from '../prisma.service';
import { AuthService } from './auth.service';

/** Ancien cookie unique (encore accepte pour les sessions ouvertes avant la separation des espaces). */
export const COOKIE_NAME = 'av_session';
/**
 * Un cookie PAR ESPACE : un client, un gerant et un administrateur peuvent etre connectes dans le meme navigateur sans
 * que la connexion de l'un remplace la session (et donc le jeton CSRF) de l'autre.
 */
export const SPACE_COOKIE = { CLIENT: 'av_session_client', PRO: 'av_session_pro', ADMIN: 'av_session_admin' } as const;
export type SpaceKind = keyof typeof SPACE_COOKIE;
const HEADER_SPACE: Record<string, SpaceKind> = { client: 'CLIENT', pro: 'PRO', admin: 'ADMIN' };
/** Espace vise par la requete : impose par la route, sinon annonce par l'interface (en-tete X-Space). */
export function requestSpace(level: AccessLevel, header: unknown): SpaceKind | null {
  if (level === 'client') return 'CLIENT';
  if (level === 'pro' || level === 'manager') return 'PRO';
  if (level === 'admin') return 'ADMIN';
  return typeof header === 'string' ? HEADER_SPACE[header.toLowerCase()] ?? null : null;
}
/** Session de l'espace demande (cookie dedie, sinon ancien cookie s'il porte une session de ce meme espace). */
export async function resolveSpaceSession(auth: AuthService, cookies: Record<string, string | undefined>, space: SpaceKind | null) {
  if (space) {
    const s = await auth.resolve(cookies[SPACE_COOKIE[space]]);
    if (s && s.kind === space) return s;
    const legacy = await auth.resolve(cookies[COOKIE_NAME]);
    return legacy && legacy.kind === space ? legacy : null;
  }
  for (const name of [...Object.values(SPACE_COOKIE), COOKIE_NAME]) { const x = await auth.resolve(cookies[name]); if (x) return x; }
  return null;
}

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
    const session = await resolveSpaceSession(this.auth, req.cookies ?? {}, requestSpace(level, req.headers['x-space']));
    if (!session) {
      // Connecte dans un AUTRE espace (ex. client sur une route pro) : acces refuse, pas « session expiree ».
      const other = await resolveSpaceSession(this.auth, req.cookies ?? {}, null);
      throw other ? E.forbidden() : E.unauthenticated();
    }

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
