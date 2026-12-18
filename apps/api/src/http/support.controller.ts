import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AppConfig } from '../config';
import { OutboxService, Rooms } from '../realtime/outbox.service';
import { RealtimeService } from '../realtime/realtime.service';
import { sniffImage } from './admin.controller';

const MAX_FILE = 2 * 1024 * 1024;
const attachments = z.array(z.object({ filename: z.string().trim().min(1).max(120), data: z.string().max(Math.ceil(MAX_FILE * 1.4)) })).max(3).default([]);
/** Pieces jointes : PNG, JPEG, WebP ou PDF, verifiees par signature (jamais d'executable, de HTML ni de SVG). */
function decode(files: { filename: string; data: string }[]) {
  return files.map((f) => {
    const buf = Buffer.from(f.data, 'base64');
    if (!buf.length || buf.length > MAX_FILE) throw new AppError(413, 'PIECE_JOINTE_TROP_GROSSE', 'Pièce jointe trop volumineuse (2 Mo maximum).');
    const img = sniffImage(buf);
    const pdf = buf.subarray(0, 5).toString() === '%PDF-';
    if (!img && !pdf) throw new AppError(415, 'PIECE_JOINTE_FORMAT', 'Format refusé : PNG, JPEG, WebP ou PDF uniquement.');
    return { filename: f.filename.replace(/[^\w.\- ]+/g, '_'), mime: pdf ? 'application/pdf' : img!.mime, size: buf.length, data: new Uint8Array(buf) };
  });
}
const view = (t: { id: string; number: number; subject: string; status: string; priority: string; createdAt: Date; updatedAt: Date }) =>
  ({ id: t.id, number: t.number, subject: t.subject, status: t.status, priority: t.priority, createdAt: t.createdAt, updatedAt: t.updatedAt });

@Controller('v1')
export class SupportController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(OutboxService) private outbox: OutboxService,
    @Inject(RealtimeService) private realtime: RealtimeService,
  ) {}

  private async thread(ticketId: string) {
    const msgs = await this.prisma.supportMessage.findMany({ where: { ticketId }, orderBy: { createdAt: 'asc' }, include: { attachments: { select: { id: true, filename: true, mime: true, size: true } } } });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(msgs.map((m) => m.authorId))] } }, select: { id: true, firstName: true, email: true } });
    const u = new Map(users.map((x) => [x.id, x.firstName ?? x.email]));
    return msgs.map((m) => ({ id: m.id, body: m.body, fromSupport: m.fromSupport, author: m.fromSupport ? 'Support Carte & Cadeaux' : u.get(m.authorId) ?? '—', createdAt: m.createdAt, attachments: m.attachments }));
  }

  /** Destinataires des alertes support : adresse de contact parametree, sinon les Super Admins. */
  private async supportRecipients() {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'contact.email' } });
    if (typeof s?.value === 'string' && s.value.includes('@')) return [s.value];
    return (await this.prisma.user.findMany({ where: { isPlatformAdmin: true, status: 'ACTIVE' }, select: { email: true } })).map((x) => x.email);
  }

  // ------------------------------------------------------------------------------- commercant (gerant ou salarie)
  @Get('pro/support/tickets')
  @Access('pro')
  async mine(@CurrentCtx() ctx: Ctx) {
    const rows = await this.prisma.supportTicket.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { updatedAt: 'desc' }, take: 100 });
    return rows.map(view);
  }

  @Post('pro/support/tickets')
  @Access('pro')
  @HttpCode(201)
  async open(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ subject: z.string().trim().min(3).max(140), body: z.string().trim().min(5).max(8000), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'), attachments }), body);
    const files = decode(b.attachments);
    const t = await this.prisma.$transaction(async (tx) => {
      const t = await tx.supportTicket.create({ data: { merchantId: ctx.merchantId!, createdById: ctx.user.id, subject: b.subject, priority: b.priority } });
      await tx.supportMessage.create({ data: { ticketId: t.id, authorId: ctx.user.id, body: b.body, attachments: { create: files } } });
      await this.outbox.enqueue(tx, { room: Rooms.admin, event: 'support.ticket', payload: { ticketId: t.id, number: t.number, merchantId: ctx.merchantId!, subject: t.subject, priority: t.priority } });
      return t;
    });
    this.realtime.kick();
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'support.ticket_opened', targetType: 'ticket', targetId: t.id, metadata: { priority: b.priority } });
    for (const to of await this.supportRecipients()) {
      await this.mail.deliver(to, { subject: `[Support #${t.number}] ${b.subject}`, eyebrow: `Ticket ${b.priority === 'URGENT' ? 'URGENT' : ''}`.trim(), title: `Nouvelle demande de ${ctx.merchant!.name}`, paragraphs: [b.subject, `Priorité : ${b.priority}`], cta: { label: 'Ouvrir le ticket', url: `${this.cfg.publicBaseUrl}/admin/support/${t.id}` } });
    }
    return view(t);
  }

  @Get('pro/support/tickets/:id')
  @Access('pro')
  async mineOne(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!t) throw new AppError(404, 'TICKET_INCONNU', 'Demande introuvable.');
    return { ...view(t), messages: await this.thread(id) };
  }

  @Post('pro/support/tickets/:id/messages')
  @Access('pro')
  @HttpCode(201)
  async reply(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ body: z.string().trim().min(1).max(8000), attachments }), body);
    const t = await this.prisma.supportTicket.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!t) throw new AppError(404, 'TICKET_INCONNU', 'Demande introuvable.');
    const files = decode(b.attachments);
    await this.prisma.$transaction(async (tx) => {
      await tx.supportMessage.create({ data: { ticketId: id, authorId: ctx.user.id, body: b.body, attachments: { create: files } } });
      await tx.supportTicket.update({ where: { id }, data: { status: t.status === 'RESOLVED' ? 'OPEN' : t.status } });
      await this.outbox.enqueue(tx, { room: Rooms.admin, event: 'support.message', payload: { ticketId: id, number: t.number } });
    });
    this.realtime.kick();
    return { ok: true };
  }

  // ------------------------------------------------------------------------------- Super Admin
  @Get('admin/support/tickets')
  @Access('admin')
  async all(@Query() q: Record<string, string | undefined>) {
    const where: Prisma.SupportTicketWhereInput = {
      ...(q.status ? { status: q.status as never } : {}), ...(q.priority ? { priority: q.priority as never } : {}),
      ...(q.q ? { OR: [{ subject: { contains: q.q.slice(0, 80), mode: 'insensitive' } }, { merchant: { name: { contains: q.q.slice(0, 80), mode: 'insensitive' } } }, ...(/^\d+$/.test(q.q) ? [{ number: Number(q.q) }] : [])] } : {}),
    };
    const rows = await this.prisma.supportTicket.findMany({ where, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }], take: 300, include: { merchant: { select: { id: true, name: true } }, _count: { select: { messages: true } } } });
    return rows.map((t) => ({ ...view(t), merchant: t.merchant, messages: t._count.messages }));
  }

  @Get('admin/support/tickets/:id')
  @Access('admin')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { merchant: { select: { id: true, name: true, slug: true } } } });
    if (!t) throw new AppError(404, 'TICKET_INCONNU', 'Demande introuvable.');
    return { ...view(t), merchant: t.merchant, messages: await this.thread(id) };
  }

  @Post('admin/support/tickets/:id/messages')
  @Access('admin')
  @HttpCode(201)
  async adminReply(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ body: z.string().trim().min(1).max(8000), attachments, status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional() }), body);
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new AppError(404, 'TICKET_INCONNU', 'Demande introuvable.');
    const files = decode(b.attachments);
    await this.prisma.$transaction(async (tx) => {
      await tx.supportMessage.create({ data: { ticketId: id, authorId: ctx.user.id, fromSupport: true, body: b.body, attachments: { create: files } } });
      await tx.supportTicket.update({ where: { id }, data: { status: b.status ?? (t.status === 'OPEN' ? 'IN_PROGRESS' : t.status) } });
      await this.outbox.enqueue(tx, { room: Rooms.merchant(t.merchantId), event: 'support.reply', payload: { ticketId: id, number: t.number } });
    });
    this.realtime.kick();
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: t.merchantId, action: 'support.replied', targetType: 'ticket', targetId: id });
    const author = await this.prisma.user.findUnique({ where: { id: t.createdById }, select: { email: true } });
    const mail = author ? await this.mail.deliver(author.email, { subject: `[Support #${t.number}] Nouvelle réponse`, eyebrow: 'Support', title: 'Le support vous a répondu', paragraphs: [`Une réponse a été apportée à votre demande « ${t.subject} ».`], cta: { label: 'Voir la réponse', url: `${this.cfg.publicBaseUrl}/pro/support/${t.id}` } }) : null;
    return { ok: true, notified: !!mail?.sent };
  }

  @Post('admin/support/tickets/:id/status')
  @Access('admin')
  @HttpCode(200)
  async setStatus(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional() }), body);
    const t = await this.prisma.supportTicket.update({ where: { id }, data: b });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: t.merchantId, action: 'support.status_changed', targetType: 'ticket', targetId: id, metadata: b });
    return view(t);
  }

  /** Telechargement d'une piece jointe : admin, ou membre du commerce du ticket. Toujours en piece jointe (jamais interpretee). */
  @Get('support/attachments/:id')
  @Access('any')
  async attachment(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const a = await this.prisma.supportAttachment.findUnique({ where: { id }, include: { message: { select: { ticket: { select: { merchantId: true } } } } } });
    if (!a) throw new AppError(404, 'FICHIER_INCONNU', 'Fichier introuvable.');
    const admin = ctx.session.kind === 'ADMIN' && ctx.user.isPlatformAdmin;
    const member = ctx.session.kind === 'PRO' && !!(await this.prisma.membership.findFirst({ where: { merchantId: a.message.ticket.merchantId, userId: ctx.user.id, status: 'ACTIVE' } }));
    if (!admin && !member) throw new AppError(404, 'FICHIER_INCONNU', 'Fichier introuvable.');
    res.set({ 'Content-Type': a.mime, 'Content-Disposition': `attachment; filename="${a.filename.replace(/"/g, '')}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store' }).send(Buffer.from(a.data));
  }
}
