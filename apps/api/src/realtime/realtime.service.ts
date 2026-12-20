import { Inject, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { AppConfig } from '../config';
import { requestSpace, resolveSpaceSession } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma.service';
import { Rooms } from './outbox.service';

interface SockData { sessionId: string; userId: string; kind: string; merchantId?: string }

const parseCookies = (h?: string) => Object.fromEntries((h ?? '').split(';').map((c) => { const i = c.indexOf('='); return i < 0 ? ['', ''] : [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1).trim())]; }));
const STALE_MS = 5 * 60_000;

/**
 * Moteur temps reel Socket.IO (architecture hybride : les ecritures restent des appels REST transactionnels).
 *  - authentification par le cookie de session HttpOnly existant (aucun jeton dans l'URL) ;
 *  - les salles sont decidees UNIQUEMENT par le serveur d'apres la session (le client ne peut s'abonner a rien d'autre) ;
 *  - les evenements viennent de l'outbox transactionnelle, publies apres commit (jamais pour une transaction annulee) ;
 *  - un socket dont la session est fermee ou dont le role est revoque est deconnecte (revalidation periodique + a la demande).
 * Mise a l'echelle horizontale : voir docs/REALTIME.md (adaptateur Redis requis pour plusieurs instances d'API).
 */
@Injectable()
export class RealtimeService implements OnApplicationShutdown {
  private log = new Logger('Realtime');
  private io?: Server;
  private timers: NodeJS.Timeout[] = [];
  private flushing = false;
  private again = false;

  constructor(
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuthService) private auth: AuthService,
  ) {}

  attach(server: HttpServer) {
    if (this.io) return;
    const io = new Server(server, {
      path: '/socket.io', addTrailingSlash: false, serveClient: false, transports: ['websocket', 'polling'],
      cors: { origin: this.cfg.allowedOrigins, credentials: true },
      maxHttpBufferSize: 1e4, // aucun message entrant utile : 10 Ko max
    });
    this.io = io;

    io.use(async (socket, next) => {
      try {
        const origin = socket.handshake.headers.origin;
        if (origin && !this.cfg.allowedOrigins.includes(origin)) return next(new Error('ORIGINE_REFUSEE'));
        // Espace annonce par l'interface (?space=client|pro|admin) : cookie correspondant.
        const session = await resolveSpaceSession(this.auth, parseCookies(socket.handshake.headers.cookie), requestSpace('any', socket.handshake.query?.space));
        if (!session) return next(new Error('NON_AUTHENTIFIE'));
        const data: SockData = { sessionId: session.id, userId: session.userId, kind: session.kind };
        if (session.kind === 'PRO' && session.activeMerchantId) {
          const m = await this.prisma.membership.findUnique({ where: { merchantId_userId: { merchantId: session.activeMerchantId, userId: session.userId } } });
          if (!m || m.status !== 'ACTIVE') return next(new Error('ACCES_REVOQUE'));
          data.merchantId = m.merchantId;
        } else if (session.kind === 'ADMIN') {
          if (!session.user.isPlatformAdmin) return next(new Error('ACCES_REFUSE'));
        } else if (session.kind !== 'CLIENT') return next(new Error('ACCES_REFUSE'));
        socket.data = data;
        next();
      } catch { next(new Error('ERREUR')); }
    });

    io.on('connection', (socket: Socket) => {
      const d = socket.data as SockData;
      const rooms = d.kind === 'CLIENT' ? [Rooms.user(d.userId)] : d.kind === 'PRO' ? [Rooms.merchant(d.merchantId!)] : [Rooms.admin];
      socket.join(rooms);
      // Le client resynchronise son etat par REST apres « ready » (reconnexion comprise) : aucun evenement manque n'est rejoue.
      socket.emit('ready', { kind: d.kind });
    });

    this.timers.push(setInterval(() => void this.flush(), 2000), setInterval(() => void this.revalidate(), 10_000), setInterval(() => void this.purge(), 3600_000));
    this.timers.forEach((t) => t.unref());
  }

  /** Declenche une publication apres un commit (non bloquant). */
  kick() { if (this.io) setImmediate(() => void this.flush()); }

  async flush(): Promise<void> {
    if (!this.io) return;
    if (this.flushing) { this.again = true; return; }
    this.flushing = true;
    try {
      do { this.again = false; let n = 0; do { n = await this.flushBatch(); } while (n >= 100); } while (this.again);
    } catch (e) { this.log.warn(`publication differee : ${e instanceof Error ? e.message : 'erreur'}`); } finally { this.flushing = false; }
  }

  private flushBatch(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      // SKIP LOCKED : plusieurs instances peuvent publier sans doublon ni blocage.
      const rows = await tx.$queryRaw<{ id: bigint; room: string; event: string; payload: unknown; created_at: Date }[]>`
        SELECT id, room, event, payload, created_at FROM realtime_outbox WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`;
      for (const r of rows) {
        if (Date.now() - r.created_at.getTime() > STALE_MS) continue; // evenement perime : les clients se resynchronisent par REST
        this.io!.to(r.room).emit(r.event, { ...(r.payload as object), eventId: r.id.toString(), at: r.created_at.toISOString() });
      }
      if (rows.length) await tx.$executeRaw`UPDATE realtime_outbox SET published_at = now() WHERE id = ANY(${rows.map((r) => r.id)}::bigint[])`;
      return rows.length;
    });
  }

  /** Deconnecte les sockets dont la session est fermee/expiree ou dont le role pro est revoque. */
  async revalidate(): Promise<void> {
    if (!this.io) return;
    const sockets = [...this.io.sockets.sockets.values()];
    if (!sockets.length) return;
    const ids = [...new Set(sockets.map((s) => (s.data as SockData).sessionId))];
    const sessions = await this.prisma.session.findMany({ where: { id: { in: ids } }, include: { user: true } });
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const pairs = sockets.filter((s) => (s.data as SockData).merchantId).map((s) => ({ merchantId: (s.data as SockData).merchantId!, userId: (s.data as SockData).userId }));
    const memberships = pairs.length ? await this.prisma.membership.findMany({ where: { OR: pairs }, select: { merchantId: true, userId: true, status: true } }) : [];
    const active = new Set(memberships.filter((m) => m.status === 'ACTIVE').map((m) => `${m.merchantId}:${m.userId}`));
    for (const s of sockets) {
      const d = s.data as SockData;
      const sess = byId.get(d.sessionId);
      const ok = sess && !sess.revokedAt && sess.expiresAt > new Date() && sess.user.status === 'ACTIVE' && (!d.merchantId || active.has(`${d.merchantId}:${d.userId}`));
      if (!ok) s.disconnect(true);
    }
  }

  /** Coupe immediatement tous les sockets d'un utilisateur (revocation d'acces, fermeture de sessions). */
  disconnectUser(userId: string) {
    if (!this.io) return;
    for (const s of this.io.sockets.sockets.values()) if ((s.data as SockData).userId === userId) s.disconnect(true);
  }

  private async purge() {
    await this.prisma.$executeRaw`DELETE FROM realtime_outbox WHERE published_at IS NOT NULL AND published_at < now() - interval '1 day'`.catch(() => undefined);
  }

  async onApplicationShutdown() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    await new Promise<void>((res) => (this.io ? this.io.close(() => res()) : res()));
    this.io = undefined;
  }
}
