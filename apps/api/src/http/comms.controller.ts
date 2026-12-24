import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AppConfig } from '../config';
import { LANGS, Lang, TEMPLATE_DEFS, TemplateKey, TemplatesService, fill } from '../marketing/templates.service';
import { InactivityService } from '../marketing/inactivity.service';

const tplBody = z.object({ subject: z.string().max(400), body: z.string().max(8000) });

/**
 * Modeles d'e-mails automatiques (Super Admin : modeles de la plateforme ; gerant : sa propre relance d'inactivite)
 * et relance automatique des clients inactifs. Les liens fonctionnels et l'expediteur ne sont jamais modifiables.
 */
@Controller('v1')
export class CommsController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject(InactivityService) private inactivity: InactivityService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  private key(k: string): TemplateKey { if (!this.tpl.isKey(k)) throw new AppError(404, 'MODELE_INCONNU', 'Modèle inconnu.'); return k; }
  private lang(l: string): Lang { if (!this.tpl.isLang(l)) throw new AppError(404, 'LANGUE_INCONNUE', 'Langue inconnue.'); return l; }

  private async preview(scope: string, key: TemplateKey, lang: Lang, body: unknown, brand?: string) {
    const b = parse(tplBody.partial(), body);
    const cur = (await this.tpl.list(scope, [key])).find((x) => x.lang === lang)!;
    const subject = b.subject ?? cur.draft?.subject ?? cur.published?.subject ?? cur.default.subject;
    const text = b.body ?? cur.draft?.body ?? cur.published?.body ?? cur.default.body;
    return { ...this.tpl.preview(key, subject, text, this.cfg.publicBaseUrl, brand, lang), errors: this.tpl.check(key, subject, text), unknownOrMissing: this.tpl.missingVars(subject, text, TEMPLATE_DEFS[key].sample), dir: lang === 'ar' ? 'rtl' : 'ltr' };
  }

  /** Envoi de test EXPLICITE vers une boite autorisee (jamais vers des clients). */
  private async sendTest(scope: string, key: TemplateKey, lang: Lang, to: string, allowed: string[], actor: string) {
    if (!allowed.map((a) => a.toLowerCase()).includes(to.toLowerCase())) throw new AppError(403, 'DESTINATAIRE_NON_AUTORISE', 'Le test ne peut être envoyé qu’à une boîte de test autorisée.');
    const cur = (await this.tpl.list(scope, [key])).find((x) => x.lang === lang)!;
    const subject = cur.draft?.subject ?? cur.published?.subject ?? cur.default.subject;
    const text = cur.draft?.body ?? cur.published?.body ?? cur.default.body;
    const errors = this.tpl.check(key, subject, text);
    if (errors.length) throw new AppError(400, 'MODELE_INVALIDE', errors.join(' '));
    const vars = TEMPLATE_DEFS[key].sample;
    const r = await this.mail.deliver(to, { lang, subject: `[TEST] ${fill(subject, vars)}`, eyebrow: 'Test', title: fill(subject, vars), paragraphs: fill(text, vars).split(/\n+/).filter(Boolean),
      cta: { label: 'Voir ma carte', url: `${this.cfg.publicBaseUrl}/mes-cartes` }, footnote: 'Message de test : aucune donnée réelle, aucun client destinataire.' });
    await this.audit.log({ actorUserId: actor, action: 'email_template.test_sent', metadata: { scope: scope === 'platform' ? 'platform' : 'merchant', key, lang, sent: r.sent } });
    return { sent: r.sent, simulated: r.transport === 'dev' };
  }

  // ================================================================================== Super Admin : modeles de la plateforme
  @Get('admin/email-templates') @Access('admin')
  adminList() { return this.tpl.list('platform'); }

  @Put('admin/email-templates/:key/:lang') @Access('admin')
  async adminSave(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string, @Body() body: unknown) {
    const b = parse(tplBody, body);
    const r = await this.tpl.saveDraft('platform', this.key(k), this.lang(l), b.subject, b.body);
    await this.audit.log({ actorUserId: ctx.user.id, action: 'email_template.draft_saved', metadata: { key: k, lang: l } });
    return r;
  }
  @Post('admin/email-templates/:key/:lang/publish') @Access('admin') @HttpCode(200)
  async adminPublish(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string) {
    const r = await this.tpl.publish('platform', this.key(k), this.lang(l));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'email_template.published', metadata: { key: k, lang: l } });
    return r;
  }
  @Post('admin/email-templates/:key/:lang/restore') @Access('admin') @HttpCode(200)
  async adminRestore(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string) {
    const r = await this.tpl.restore('platform', this.key(k), this.lang(l));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'email_template.restored', metadata: { key: k, lang: l } });
    return r;
  }
  @Post('admin/email-templates/:key/:lang/preview') @Access('admin') @HttpCode(200)
  adminPreview(@Param('key') k: string, @Param('lang') l: string, @Body() body: unknown) { return this.preview('platform', this.key(k), this.lang(l), body); }

  @Post('admin/email-templates/:key/:lang/test') @Access('admin') @HttpCode(200)
  async adminTest(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string, @Body() body: unknown) {
    const { to } = parse(z.object({ to: z.string().email().max(254) }), body);
    const s = await this.prisma.platformSetting.findMany({ where: { key: { in: ['mail.testRecipients', 'contact.email'] } } });
    const allowed = [ctx.user.email, ...s.flatMap((x) => (typeof x.value === 'string' ? x.value.split(/[,;\s]+/) : []))].filter(Boolean);
    return this.sendTest('platform', this.key(k), this.lang(l), to, allowed, ctx.user.id);
  }

  // ================================================================================== Gerant : relance des clients inactifs
  private async settings(merchantId: string) {
    return (await this.prisma.inactivityReminder.findUnique({ where: { merchantId } })) ?? { enabled: false, paused: false, includeExisting: false, enabledAt: null, days: 30 };
  }

  @Get('manager/inactivity') @Access('manager')
  async state(@CurrentCtx() ctx: Ctx) {
    const [s, audience, history, templates] = await Promise.all([
      this.settings(ctx.merchantId!), this.inactivity.audience(ctx.merchantId!), this.inactivity.history(ctx.merchantId!), this.tpl.list(ctx.merchantId!, ['INACTIVITY']),
    ]);
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, select: { status: true } });
    return {
      enabled: s.enabled, paused: s.paused, includeExisting: s.includeExisting, enabledAt: s.enabledAt, merchantActive: m.status === 'ACTIVE',
      days: s.days ?? 30, audience, history, templates, vars: TEMPLATE_DEFS.INACTIVITY.vars,
      note: 'La relance est envoyée une seule fois par période d’inactivité, uniquement aux clients ayant accepté vos offres et ayant une adresse e-mail vérifiée. Un lien de désinscription est inclus.',
    };
  }

  @Put('manager/inactivity') @Access('manager')
  async update(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean().optional(), paused: z.boolean().optional(), includeExisting: z.boolean().optional(), days: z.number().int().min(7).max(365).optional() }), body);
    const cur = await this.prisma.inactivityReminder.findUnique({ where: { merchantId: ctx.merchantId! } });
    const turningOn = b.enabled === true && !cur?.enabled;
    const data = { ...b, ...(turningOn ? { enabledAt: new Date(), paused: false } : {}) };
    await this.prisma.inactivityReminder.upsert({ where: { merchantId: ctx.merchantId! }, create: { merchantId: ctx.merchantId!, ...data }, update: data });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'inactivity_reminder.updated', metadata: b });
    return this.settings(ctx.merchantId!);
  }

  @Put('manager/inactivity/template/:lang') @Access('manager')
  async mSave(@CurrentCtx() ctx: Ctx, @Param('lang') l: string, @Body() body: unknown) {
    const b = parse(tplBody, body);
    return this.tpl.saveDraft(ctx.merchantId!, 'INACTIVITY', this.lang(l), b.subject, b.body);
  }
  @Post('manager/inactivity/template/:lang/publish') @Access('manager') @HttpCode(200)
  async mPublish(@CurrentCtx() ctx: Ctx, @Param('lang') l: string) {
    const r = await this.tpl.publish(ctx.merchantId!, 'INACTIVITY', this.lang(l));
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'email_template.published', metadata: { key: 'INACTIVITY', lang: l } });
    return r;
  }
  @Post('manager/inactivity/template/:lang/restore') @Access('manager') @HttpCode(200)
  mRestore(@CurrentCtx() ctx: Ctx, @Param('lang') l: string) { return this.tpl.restore(ctx.merchantId!, 'INACTIVITY', this.lang(l)); }

  @Post('manager/inactivity/template/:lang/preview') @Access('manager') @HttpCode(200)
  mPreview(@CurrentCtx() ctx: Ctx, @Param('lang') l: string, @Body() body: unknown) { return this.preview(ctx.merchantId!, 'INACTIVITY', this.lang(l), body, ctx.merchant!.primaryColor); }

  @Post('manager/inactivity/template/:lang/test') @Access('manager') @HttpCode(200)
  mTest(@CurrentCtx() ctx: Ctx, @Param('lang') l: string) { return this.sendTest(ctx.merchantId!, 'INACTIVITY', this.lang(l), ctx.user.email, [ctx.user.email], ctx.user.id); }

  // ================================================================================== Gerant : modeles de messages (campagnes)
  private mkey(k: string): TemplateKey {
    if (!this.tpl.isKey(k) || !TEMPLATE_DEFS[k].merchantEditable) throw new AppError(404, 'MODELE_INCONNU', 'Modèle inconnu.');
    return k;
  }
  @Get('manager/message-templates') @Access('manager')
  messageTemplates(@CurrentCtx() ctx: Ctx) { return this.tpl.list(ctx.merchantId!, ['M_MISSED', 'M_ONE_LEFT', 'M_REWARD', 'M_NEWS', 'M_OFFER', 'M_FREE']); }
  @Put('manager/message-templates/:key/:lang') @Access('manager')
  mtSave(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string, @Body() body: unknown) { const b = parse(tplBody, body); return this.tpl.saveDraft(ctx.merchantId!, this.mkey(k), this.lang(l), b.subject, b.body); }
  @Post('manager/message-templates/:key/:lang/publish') @Access('manager') @HttpCode(200)
  async mtPublish(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string) { const r = await this.tpl.publish(ctx.merchantId!, this.mkey(k), this.lang(l)); await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'email_template.published', metadata: { key: k, lang: l } }); return r; }
  @Post('manager/message-templates/:key/:lang/restore') @Access('manager') @HttpCode(200)
  mtRestore(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string) { return this.tpl.restore(ctx.merchantId!, this.mkey(k), this.lang(l)); }
  @Post('manager/message-templates/:key/:lang/preview') @Access('manager') @HttpCode(200)
  mtPreview(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string, @Body() body: unknown) { return this.preview(ctx.merchantId!, this.mkey(k), this.lang(l), body, ctx.merchant!.primaryColor); }
  @Post('manager/message-templates/:key/:lang/test') @Access('manager') @HttpCode(200)
  mtTest(@CurrentCtx() ctx: Ctx, @Param('key') k: string, @Param('lang') l: string) { return this.sendTest(ctx.merchantId!, this.mkey(k), this.lang(l), ctx.user.email, [ctx.user.email], ctx.user.id); }

  /** Langues disponibles (utile pour l'interface). */
  static readonly LANGS = LANGS;
}
