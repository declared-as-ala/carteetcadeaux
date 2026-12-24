import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/errors';
import { MailContent, renderMail } from '../common/mail-templates';
import { PrismaService } from '../prisma.service';

export type Lang = 'fr' | 'en' | 'ar';
export const LANGS: Lang[] = ['fr', 'en', 'ar'];
export type TemplateKey = 'WELCOME' | 'TRIAL_REMINDER' | 'PAID_REMINDER' | 'QUOTE_NOTICE' | 'INACTIVITY' | 'M_MISSED' | 'M_ONE_LEFT' | 'M_REWARD' | 'M_NEWS' | 'M_OFFER' | 'M_FREE';

/**
 * Modeles d'e-mails automatiques. Le contenu (objet + texte) est modifiable ; les liens fonctionnels (bouton, lien de
 * desinscription), le pied de message et l'expediteur sont ajoutes par le systeme et ne sont JAMAIS editables.
 * Les messages de SERVICE (bienvenue, rappel d'essai, devis) se distinguent des messages PROMOTIONNELS (relance d'inactivite).
 */
/** Variables des messages de commerce : toutes reelles (jamais d'echeance ni de rendez-vous invente). */
const MSG_VARS = { firstName: 'Prénom du client (facultatif)', merchantName: 'Nom du commerce', remaining: 'Passages restants avant le cadeau', reward: 'Cadeau du programme', endDate: 'Date de fin réelle de l’offre (à renseigner dans le message)' };
const MSG_SAMPLE = { firstName: 'Lina', merchantName: 'Café club', remaining: 'un passage', reward: 'Un expresso offert', endDate: '31 janvier' };
export const TEMPLATE_DEFS: Record<TemplateKey, { label: string; kind: 'service' | 'promotional'; vars: Record<string, string>; sample: Record<string, string>; merchantEditable: boolean }> = {
  WELCOME: { label: 'Bienvenue (inscription d’un commerce)', kind: 'service', merchantEditable: false,
    vars: { firstName: 'Prénom du gérant', merchantName: 'Nom du commerce', trialDays: 'Durée de l’essai (jours)' }, sample: { firstName: 'Nora', merchantName: 'Café du Port', trialDays: '3' } },
  TRIAL_REMINDER: { label: 'Rappel de fin d’essai', kind: 'service', merchantEditable: false,
    vars: { merchantName: 'Nom du commerce', endDate: 'Date et heure de fin', whatsapp: 'Numéro WhatsApp de l’équipe' }, sample: { merchantName: 'Café du Port', endDate: '26 décembre 2026 à 10:00', whatsapp: '+216 53 506 014' } },
  PAID_REMINDER: { label: 'Rappel de fin de période payée', kind: 'service', merchantEditable: false,
    vars: { merchantName: 'Nom du commerce', endDate: 'Date et heure de fin', whatsapp: 'Numéro WhatsApp de l’équipe' }, sample: { merchantName: 'Café du Port', endDate: '26 mars 2027 à 10:00', whatsapp: '+216 53 506 014' } },
  QUOTE_NOTICE: { label: 'Notification de devis d’impression', kind: 'service', merchantEditable: false,
    vars: { merchantName: 'Nom du commerce', reference: 'Référence de la demande', amount: 'Montant du devis' }, sample: { merchantName: 'Café du Port', reference: 'IMP-2026-0042', amount: '120 €' } },
  M_MISSED: { label: 'On ne vous a pas vu depuis un moment', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  M_ONE_LEFT: { label: 'Encore un passage', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  M_REWARD: { label: 'Cadeau disponible', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  M_NEWS: { label: 'Nouveauté', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  M_OFFER: { label: 'Offre spéciale', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  M_FREE: { label: 'Message libre', kind: 'promotional', merchantEditable: true, vars: MSG_VARS, sample: MSG_SAMPLE },
  INACTIVITY: { label: 'Relance des clients inactifs', kind: 'promotional', merchantEditable: true,
    vars: { firstName: 'Prénom du client', merchantName: 'Nom du commerce', daysInactive: 'Jours depuis le dernier achat', rewardLabel: 'Cadeau du programme' }, sample: { firstName: 'Lina', merchantName: 'Café du Port', daysInactive: '34', rewardLabel: 'Un café offert' } },
};

type Def = { subject: string; body: string };
const DEFAULTS: Partial<Record<TemplateKey, Record<Lang, Def>>> = {
  WELCOME: {
    fr: { subject: 'Bienvenue sur Carte & Cadeaux', body: 'Bienvenue {{firstName}} !\n\nVotre espace {{merchantName}} est créé. Votre essai gratuit de {{trialDays}} jours démarrera à l’ouverture de votre programme.\n\nConfirmez votre adresse e-mail pour pouvoir activer votre programme de fidélité.' },
    en: { subject: 'Welcome to Carte & Cadeaux', body: 'Welcome {{firstName}}!\n\nYour {{merchantName}} space has been created. Your {{trialDays}}-day free trial starts when your programme opens.\n\nPlease confirm your email address so you can activate your loyalty programme.' },
    ar: { subject: 'مرحبًا بك في Carte & Cadeaux', body: 'مرحبًا {{firstName}}!\n\nتم إنشاء فضاء {{merchantName}}. تبدأ فترتك التجريبية المجانية ({{trialDays}} أيام) عند فتح برنامجك.\n\nيرجى تأكيد بريدك الإلكتروني لتتمكن من تفعيل برنامج الوفاء.' },
  },
  TRIAL_REMINDER: {
    fr: { subject: 'Votre essai gratuit se termine bientôt', body: 'L’essai gratuit de {{merchantName}} se termine le {{endDate}}. Aucun paiement n’est demandé pour le démarrer.\n\nPour continuer ensuite, contactez-nous sur WhatsApp au {{whatsapp}} : nous vous indiquerons la marche à suivre selon votre pays. Aucun paiement ne s’effectue sur le site et il n’y a aucun prélèvement automatique.\n\nVos cartes, clients et cadeaux sont conservés dans tous les cas.' },
    en: { subject: 'Your free trial ends soon', body: 'The free trial of {{merchantName}} ends on {{endDate}}. No payment is requested to start it.\n\nTo continue afterwards, contact us on WhatsApp at {{whatsapp}}: we will tell you how to proceed according to your country. No payment is made on the website and there is no automatic charge.\n\nYour cards, customers and rewards are kept in all cases.' },
    ar: { subject: 'فترتك التجريبية المجانية على وشك الانتهاء', body: 'تنتهي الفترة التجريبية المجانية لـ {{merchantName}} في {{endDate}}. لا يُطلب أي دفع لبدئها.\n\nللمتابعة بعد ذلك، تواصل معنا عبر واتساب على الرقم {{whatsapp}} وسنرشدك إلى الخطوات حسب بلدك. لا يتم أي دفع على الموقع ولا يوجد اقتطاع تلقائي.\n\nيتم الاحتفاظ ببطاقاتك وعملائك وهداياك في جميع الحالات.' },
  },
  PAID_REMINDER: {
    fr: { subject: 'Votre abonnement arrive à échéance', body: 'L’abonnement de {{merchantName}} arrive à échéance le {{endDate}}.\n\nPour le renouveler, contactez-nous sur WhatsApp au {{whatsapp}} : nous vous indiquerons la marche à suivre selon votre pays. Le renouvellement s’ajoute à la fin de vos droits actuels. Aucun paiement ne s’effectue sur le site et il n’y a aucun prélèvement automatique.\n\nVos cartes, clients et cadeaux sont conservés dans tous les cas.' },
    en: { subject: 'Your subscription is about to end', body: 'The subscription of {{merchantName}} ends on {{endDate}}.\n\nTo renew it, contact us on WhatsApp at {{whatsapp}}: we will tell you how to proceed according to your country. The renewal is added after your current access. No payment is made on the website and there is no automatic charge.\n\nYour cards, customers and rewards are kept in all cases.' },
    ar: { subject: 'اشتراكك على وشك الانتهاء', body: 'ينتهي اشتراك {{merchantName}} في {{endDate}}.\n\nلتجديده، تواصل معنا عبر واتساب على الرقم {{whatsapp}} وسنرشدك إلى الخطوات حسب بلدك. يُضاف التجديد بعد نهاية اشتراكك الحالي. لا يتم أي دفع على الموقع ولا يوجد اقتطاع تلقائي.\n\nيتم الاحتفاظ ببطاقاتك وعملائك وهداياك في جميع الحالات.' },
  },
  QUOTE_NOTICE: {
    fr: { subject: 'Votre devis d’impression est disponible', body: 'Le devis de votre demande {{reference}} pour {{merchantName}} est disponible ({{amount}}, livraison comprise).\n\nVous pouvez l’accepter ou le refuser depuis votre espace. Aucune impression ne démarre avant votre accord et la validation du bon à tirer.' },
    en: { subject: 'Your print quote is available', body: 'The quote for your request {{reference}} for {{merchantName}} is available ({{amount}}, delivery included).\n\nYou can accept or decline it from your space. No printing starts before your approval and the proof validation.' },
    ar: { subject: 'عرض سعر الطباعة متاح', body: 'عرض السعر الخاص بطلبك {{reference}} لـ {{merchantName}} متاح ({{amount}} مع التوصيل).\n\nيمكنك قبوله أو رفضه من فضائك. لا تبدأ أي طباعة قبل موافقتك وقبل المصادقة على نموذج الطباعة.' },
  },
  INACTIVITY: {
    fr: { subject: '{{merchantName}} vous attend', body: 'Bonjour {{firstName}},\n\nCela fait {{daysInactive}} jours que nous ne vous avons pas vu chez {{merchantName}}. Votre carte de fidélité vous attend : {{rewardLabel}} se rapproche à chaque passage.\n\nÀ très bientôt !' },
    en: { subject: '{{merchantName}} misses you', body: 'Hello {{firstName}},\n\nIt has been {{daysInactive}} days since we last saw you at {{merchantName}}. Your loyalty card is waiting: {{rewardLabel}} gets closer with every visit.\n\nSee you soon!' },
    ar: { subject: '{{merchantName}} يفتقدك', body: 'مرحبًا {{firstName}}،\n\nمرّت {{daysInactive}} يومًا منذ آخر زيارة لك إلى {{merchantName}}. بطاقة الوفاء بانتظارك: تقترب منك {{rewardLabel}} مع كل زيارة.\n\nإلى لقاء قريب!' },
  },
};

const MSG_DEFAULTS: Record<string, Record<Lang, Def>> = {
  M_MISSED: {
    fr: { subject: 'On ne vous a pas vu depuis un moment', body: 'Bonjour {{firstName}},\n\nCela fait un moment que nous ne vous avons pas vu chez {{merchantName}}. Votre carte de fidélité vous attend : il ne vous reste que {{remaining}} pour recevoir votre cadeau ({{reward}}).\n\nÀ bientôt !' },
    en: { subject: 'We haven’t seen you for a while', body: 'Hello {{firstName}},\n\nIt has been a while since we saw you at {{merchantName}}. Your loyalty card is waiting: only {{remaining}} left to get your reward ({{reward}}).\n\nSee you soon!' },
    ar: { subject: 'لم نرك منذ مدة', body: 'مرحبًا {{firstName}}،\n\nمرّت مدة منذ آخر زيارة لك إلى {{merchantName}}. بطاقة الوفاء بانتظارك: لم يبقَ لك سوى {{remaining}} لتحصل على هديتك ({{reward}}).\n\nإلى لقاء قريب!' },
  },
  M_ONE_LEFT: {
    fr: { subject: 'Encore un passage !', body: 'Bonjour {{firstName}},\n\nIl ne vous reste que {{remaining}} chez {{merchantName}} pour recevoir votre cadeau ({{reward}}).' },
    en: { subject: 'Almost there!', body: 'Hello {{firstName}},\n\nOnly {{remaining}} left at {{merchantName}} to get your reward ({{reward}}).' },
    ar: { subject: 'بقيت زيارة واحدة!', body: 'مرحبًا {{firstName}}،\n\nلم يبقَ لك سوى {{remaining}} لدى {{merchantName}} لتحصل على هديتك ({{reward}}).' },
  },
  M_REWARD: {
    fr: { subject: 'Votre cadeau est disponible', body: 'Bonjour {{firstName}},\n\nVotre cadeau ({{reward}}) vous attend chez {{merchantName}}. Présentez votre carte lors de votre prochaine visite.' },
    en: { subject: 'Your reward is available', body: 'Hello {{firstName}},\n\nYour reward ({{reward}}) is waiting at {{merchantName}}. Show your card on your next visit.' },
    ar: { subject: 'هديتك متاحة', body: 'مرحبًا {{firstName}}،\n\nهديتك ({{reward}}) بانتظارك لدى {{merchantName}}. اعرض بطاقتك في زيارتك القادمة.' },
  },
  M_NEWS: {
    fr: { subject: 'Du nouveau chez {{merchantName}}', body: 'Bonjour {{firstName}},\n\n[Décrivez votre nouveauté ici.]' },
    en: { subject: 'News from {{merchantName}}', body: 'Hello {{firstName}},\n\n[Describe your news here.]' },
    ar: { subject: 'جديد لدى {{merchantName}}', body: 'مرحبًا {{firstName}}،\n\n[صف الجديد هنا.]' },
  },
  M_OFFER: {
    fr: { subject: 'Une offre spéciale chez {{merchantName}}', body: 'Bonjour {{firstName}},\n\n[Décrivez votre offre spéciale et ses conditions ici.]' },
    en: { subject: 'A special offer at {{merchantName}}', body: 'Hello {{firstName}},\n\n[Describe your special offer and its conditions here.]' },
    ar: { subject: 'عرض خاص لدى {{merchantName}}', body: 'مرحبًا {{firstName}}،\n\n[صف عرضك الخاص وشروطه هنا.]' },
  },
  M_FREE: {
    fr: { subject: 'Un message de {{merchantName}}', body: 'Bonjour {{firstName}},\n\n[Rédigez votre message ici.]' },
    en: { subject: 'A message from {{merchantName}}', body: 'Hello {{firstName}},\n\n[Write your message here.]' },
    ar: { subject: 'رسالة من {{merchantName}}', body: 'مرحبًا {{firstName}}،\n\n[اكتب رسالتك هنا.]' },
  },
};
const VAR_RE = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;
const used = (t: string) => [...t.matchAll(VAR_RE)].map((m) => m[1]);
const esc = (s: unknown) => String(s ?? '');
export const fill = (t: string, vars: Record<string, string | number | undefined | null>) => t.replace(VAR_RE, (_, k) => esc(vars[k]));

@Injectable()
export class TemplatesService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  defaults(key: TemplateKey, lang: Lang): Def { const t = (DEFAULTS as Record<string, Record<Lang, Def>>)[key] ?? MSG_DEFAULTS[key]; return t[lang] ?? t.fr; }
  isKey(k: string): k is TemplateKey { return k in TEMPLATE_DEFS; }
  isLang(l: string): l is Lang { return (LANGS as string[]).includes(l); }

  /**
   * Controle d'un contenu : variables autorisees uniquement, aucun lien ni balise (les liens fonctionnels sont ajoutes par le
   * systeme), longueurs bornees. Renvoie la liste des problemes bloquants.
   */
  check(key: TemplateKey, subject: string, body: string): string[] {
    const errors: string[] = [];
    const allowed = Object.keys(TEMPLATE_DEFS[key].vars);
    for (const v of new Set([...used(subject), ...used(body)])) if (!allowed.includes(v)) errors.push(`Variable inconnue : {{${v}}}. Variables permises : ${allowed.map((a) => `{{${a}}}`).join(', ')}.`);
    if (!subject.trim() || subject.length > 140) errors.push('L’objet est obligatoire (140 caractères maximum).');
    if (!body.trim() || body.length > 4000) errors.push('Le texte est obligatoire (4 000 caractères maximum).');
    if (/<[a-z!/][^>]*>/i.test(`${subject}${body}`)) errors.push('Les balises HTML ne sont pas autorisées.');
    if (key.startsWith('M_') && /\[[^\]]*\]/.test(`${subject}${body}`)) errors.push('Il reste un passage entre crochets à compléter : remplacez-le par votre texte avant d’enregistrer.');
    if (/(https?:\/\/|www\.)/i.test(body)) errors.push('Les liens ne sont pas autorisés dans le texte : le bouton et le lien de désinscription sont ajoutés automatiquement.');
    return errors;
  }
  /** Variables utilisees dans le texte mais absentes des donnees fournies. */
  missingVars(subject: string, body: string, vars: Record<string, unknown>) {
    return [...new Set([...used(subject), ...used(body)])].filter((v) => vars[v] === undefined || vars[v] === null || vars[v] === '');
  }

  /** Modele publie (commerce, puis plateforme), sinon texte par defaut. */
  async resolve(key: TemplateKey, lang: string | null | undefined, scope = 'platform'): Promise<Def & { source: 'merchant' | 'platform' | 'default' }> {
    const l: Lang = this.isLang(lang ?? '') ? (lang as Lang) : 'fr';
    const scopes = scope === 'platform' ? ['platform'] : [scope, 'platform'];
    for (const sc of scopes) {
      const t = await this.prisma.emailTemplate.findUnique({ where: { scope_key_lang: { scope: sc, key, lang: l } } });
      if (t?.subject && t.body) return { subject: t.subject, body: t.body, source: sc === 'platform' ? 'platform' : 'merchant' };
    }
    return { ...this.defaults(key, l), source: 'default' };
  }

  /** Contenu pret a rendre (titre = objet rempli ; paragraphes = texte rempli). */
  async content(key: TemplateKey, lang: string | null | undefined, vars: Record<string, string | number | undefined | null>, scope = 'platform'): Promise<Pick<MailContent, 'subject' | 'title' | 'paragraphs' | 'lang'>> {
    const t = await this.resolve(key, lang, scope);
    const subject = fill(t.subject, vars);
    return { lang: this.isLang(lang ?? '') ? (lang as Lang) : 'fr', subject, title: subject, paragraphs: fill(t.body, vars).split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean) };
  }

  /** Apercu HTML (donnees fictives) du brouillon ou du modele publie, pret pour un cadre mobile ou ordinateur. */
  preview(key: TemplateKey, subject: string, body: string, baseUrl: string, brandColor?: string, lang: Lang = 'fr') {
    const vars = TEMPLATE_DEFS[key].sample;
    const m = renderMail({
      subject: fill(subject, vars), eyebrow: TEMPLATE_DEFS[key].kind === 'promotional' ? vars.merchantName : undefined, title: fill(subject, vars),
      paragraphs: fill(body, vars).split(/\n+/).filter(Boolean), brandColor, lang,
      cta: { label: 'Voir ma carte', url: `${baseUrl}/mes-cartes` },
      footnote: TEMPLATE_DEFS[key].kind === 'promotional' ? `Vous recevez ce message car vous avez accepté les offres de ${vars.merchantName}. Se désinscrire : ${baseUrl}/desinscription` : 'Message de service.',
    }, baseUrl);
    return { subject: m.subject, html: m.html, text: m.text };
  }

  // ------------------------------------------------------------------------------------------------ edition
  async list(scope: string, keys?: TemplateKey[]) {
    const rows = await this.prisma.emailTemplate.findMany({ where: { scope } });
    const out = [];
    for (const key of (keys ?? (Object.keys(TEMPLATE_DEFS) as TemplateKey[]))) {
      for (const lang of LANGS) {
        const r = rows.find((x) => x.key === key && x.lang === lang);
        const d = this.defaults(key, lang);
        out.push({
          key, lang, label: TEMPLATE_DEFS[key].label, kind: TEMPLATE_DEFS[key].kind, vars: TEMPLATE_DEFS[key].vars,
          default: d, published: r?.subject && r.body ? { subject: r.subject, body: r.body, at: r.publishedAt } : null,
          draft: r?.draftSubject != null ? { subject: r.draftSubject, body: r.draftBody ?? '' } : null,
          status: r?.draftSubject != null ? 'DRAFT' : r?.subject ? 'PUBLISHED' : 'DEFAULT',
        });
      }
    }
    return out;
  }
  async saveDraft(scope: string, key: TemplateKey, lang: Lang, subject: string, body: string) {
    const errors = this.check(key, subject, body);
    if (errors.length) throw new AppError(400, 'MODELE_INVALIDE', errors.join(' '), { errors });
    await this.prisma.emailTemplate.upsert({ where: { scope_key_lang: { scope, key, lang } }, create: { scope, key, lang, draftSubject: subject, draftBody: body }, update: { draftSubject: subject, draftBody: body } });
    return { ok: true };
  }
  async publish(scope: string, key: TemplateKey, lang: Lang) {
    const t = await this.prisma.emailTemplate.findUnique({ where: { scope_key_lang: { scope, key, lang } } });
    if (t?.draftSubject == null) throw new AppError(409, 'AUCUN_BROUILLON', 'Aucun brouillon à publier.');
    const errors = this.check(key, t.draftSubject, t.draftBody ?? '');
    if (errors.length) throw new AppError(400, 'MODELE_INVALIDE', errors.join(' '), { errors });
    await this.prisma.emailTemplate.update({ where: { id: t.id }, data: { subject: t.draftSubject, body: t.draftBody, draftSubject: null, draftBody: null, publishedAt: new Date() } });
    return { ok: true };
  }
  /** Restauration du modele par defaut (supprime la version publiee ET le brouillon). */
  async restore(scope: string, key: TemplateKey, lang: Lang) {
    await this.prisma.emailTemplate.deleteMany({ where: { scope, key, lang } });
    return { ok: true };
  }
}
