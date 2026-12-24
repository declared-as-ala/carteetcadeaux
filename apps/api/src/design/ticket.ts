import QRCode from 'qrcode';
import { BRAND_LOGO } from './brand-logo';
import { CustomFormat, FORMATS, Format } from './design';

/** Affiche unique « Ticket fidélité » (modèle 2 approuvé). Composition vectorielle dynamique, jamais une image de fond. */
export const POSTER_DEFAULTS = { bg: '#073F35', accent: '#D3FF66' } as const;
export type PosterLang = 'fr' | 'en' | 'ar';

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const T = {
  fr: { head: 'PROGRAMME FIDÉLITÉ', l1: 'VOTRE CARTE', l2: 'DE FIDÉLITÉ', scan: ['Scannez', 'ce code.'], sub: ['Créez votre carte', 'sans télécharger', 'd’application.'], stamp: 'Un tampon' },
  en: { head: 'LOYALTY PROGRAMME', l1: 'YOUR LOYALTY', l2: 'CARD', scan: ['Scan', 'this code.'], sub: ['Create your card', 'without downloading', 'an app.'], stamp: 'One stamp' },
  ar: { head: 'برنامج الوفاء', l1: 'بطاقتك', l2: 'للوفاء', scan: ['امسح', 'هذا الرمز.'], sub: ['أنشئ بطاقتك', 'دون تحميل', 'أي تطبيق.'], stamp: 'طابع واحد' },
} as const;

export interface TicketInput {
  url: string; name: string; offer: string; threshold: number; conditionText: string;
  bg?: string | null; accent?: string | null; title?: string; subtitle?: string; lang?: PosterLang;
  logo?: { mime: string; b64: string } | null; format: Format | CustomFormat;
}

/** Analyse de la palette (avertissements affiches dans l'interface, valeurs corrigees pour le rendu). */
export function posterPalette(bgIn?: string | null, accentIn?: string | null) {
  const bg = isHex(bgIn) ? bgIn.toUpperCase() : POSTER_DEFAULTS.bg;
  const accent = isHex(accentIn) ? accentIn.toUpperCase() : POSTER_DEFAULTS.accent;
  const light = lum(bg) > 0.4; // fond clair : textes sombres
  const text = light ? '#0F1F1B' : '#FAF9EC'; // texte principal adapte au contraste du fond
  const accentRatio = ratio(accent, bg);
  const accentOk = accentRatio >= 3;
  // Ticket blanc : le texte du ticket reprend la couleur du fond si elle est assez contrastee sur blanc, sinon un vert-noir neutre.
  const ink = ratio(bg, '#FFFFFF') >= 4.5 ? bg : '#102A25';
  return { bg, accent, text, accentUsed: accentOk ? accent : text, ink, accentRatio, warnings: accentOk ? [] : ['L’accent est trop proche du fond : le titre utilise la couleur du texte pour rester lisible.'] };
}

/** Ligne de condition reelle (jamais inventee) : « Un tampon : un passage avec achat. » */
export function conditionLine(eligibilityText: string, lang: PosterLang) {
  const t = eligibilityText.trim().replace(/[.\s]+$/, '');
  if (!t) return '';
  return `${T[lang].stamp} : ${t.charAt(0).toLowerCase()}${t.slice(1)}.`;
}

/** Palette enregistree pour CE commerce (ou null = modele original). */
export const savedPalette = (v: unknown): { bg: string; accent: string } | null => {
  const o = v as { bg?: unknown; accent?: unknown } | null;
  return o && isHex(o.bg) && isHex(o.accent) ? { bg: o.bg, accent: o.accent } : null;
};

/** Affiche du commerce connecte : offre, seuil et condition REELS ; palette enregistree sauf si une palette d'apercu est fournie. */
export async function renderMerchantPoster(
  m: { slug: string; name: string; offerText: string; posterColors: unknown; program: { threshold: number; eligibilityText: string } | null },
  baseUrl: string, format: Format | CustomFormat,
  opts: { title?: string; subtitle?: string; lang?: PosterLang; bg?: string | null; accent?: string | null } = {},
) {
  const saved = savedPalette(m.posterColors);
  const lang: PosterLang = opts.lang && ['fr', 'en', 'ar'].includes(opts.lang) ? opts.lang : 'fr';
  return renderTicket({
    url: `${baseUrl}/c/${m.slug}`, name: m.name, offer: m.offerText, threshold: m.program?.threshold ?? 10, conditionText: conditionLine(m.program?.eligibilityText ?? '', lang),
    bg: isHex(opts.bg) ? opts.bg : saved?.bg, accent: isHex(opts.accent) ? opts.accent : saved?.accent, title: opts.title, subtitle: opts.subtitle, lang, format,
  });
}

const W = 924, H = 1308;
const FONT_TITLE = "'Bebas Neue','Oswald','Anton','Impact','Haettenschweiler','Arial Narrow',sans-serif";
const FONT_BODY = "'DM Sans','Noto Sans','Segoe UI',Arial,sans-serif";
const FONT_MONO = "'DM Mono','Courier New',monospace";

function gift(cx: number, cy: number, s: number, color: string, ribbon: string) {
  const u = s / 28;
  return `<g transform="translate(${cx} ${cy}) scale(${u})"><rect x="-12" y="-2" width="24" height="15" rx="2" fill="${color}"/><rect x="-14" y="-9" width="28" height="8" rx="2" fill="${color}"/><rect x="-2.5" y="-9" width="5" height="22" fill="${ribbon}"/><path d="M0 -9 C-4 -17 -13 -15 -9 -10 C-7 -8 -3 -9 0 -9 Z M0 -9 C4 -17 13 -15 9 -10 C7 -8 3 -9 0 -9 Z" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"/></g>`;
}

export async function renderTicket(o: TicketInput): Promise<{ svg: string; warnings: string[] }> {
  const lang: PosterLang = o.lang ?? 'fr';
  const t = T[lang];
  const rtl = lang === 'ar';
  const pal = posterPalette(o.bg, o.accent);
  const f = typeof o.format === 'string' ? FORMATS[o.format] : o.format;
  const mmSize = f.unit === 'mm' ? `width="${f.mw}mm" height="${f.mh}mm"` : `width="${f.w}" height="${f.h}"`;
  const qr = await QRCode.toString(o.url, { type: 'svg', errorCorrectionLevel: 'Q', margin: 4, color: { dark: '#000000', light: '#FFFFFF' } });
  const qrB64 = Buffer.from(qr).toString('base64');
  const name = esc((o.title || o.name).slice(0, 40));
  const offer = esc((o.subtitle || o.offer).slice(0, 90));
  const n = Math.max(1, Math.min(50, o.threshold));
  const start = rtl ? W - 66 : 66, end = rtl ? 66 : W - 66, anchorStart = rtl ? 'end' : 'start', anchorEnd = rtl ? 'start' : 'end';

  // Repères du seuil : une ligne jusqu'à 12 repères, puis plusieurs lignes ; pictogramme cadeau au dernier emplacement.
  const perRow = n <= 12 ? n : Math.ceil(n / Math.ceil(n / 12));
  const rows = Math.ceil(n / perRow);
  const avail = W - 2 * 66 - 76;
  const r = Math.max(13, Math.min(28, avail / perRow / 2 - 5));
  const gapY = 2 * r + 14;
  const dotsTop = 648 - r;
  const dotsBottom = dotsTop + rows * gapY;
  const dottedY = Math.max(718, dotsBottom + 30);
  const ticketTop = 518, ticketBottom = 1147;
  const dots: string[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow), col = i % perRow;
    const inRow = Math.min(perRow, n - row * perRow);
    const span = (W - 2 * 66 - 2 * 38) ;
    const step = inRow > 1 ? Math.min(2 * r + 12, span / (inRow - 1)) : 0;
    const x0 = W / 2 - (step * (inRow - 1)) / 2;
    const cx = rtl ? W - (x0 + col * step) : x0 + col * step;
    const cy = dotsTop + r + row * gapY;
    if (i === n - 1) dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${pal.ink}"/>${gift(cx, cy, r * 1.05, '#FFFFFF', pal.ink)}`);
    else dots.push(`<circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="#F9F8EC" stroke="${pal.ink}" stroke-width="2.2"/><text x="${cx}" y="${cy + r * 0.34}" text-anchor="middle" font-family="${FONT_MONO}" font-size="${Math.round(r * 0.72)}" fill="${pal.ink}">${i + 1}</text>`);
  }

  // Ticket : rectangle blanc arrondi avec deux decoupes laterales a hauteur du pointille.
  const R = 36, notch = 26;
  const tp = `M${66 + R} ${ticketTop} H${W - 66 - R} A${R} ${R} 0 0 1 ${W - 66} ${ticketTop + R} V${dottedY - notch} A${notch} ${notch} 0 0 0 ${W - 66} ${dottedY + notch} V${ticketBottom - R} A${R} ${R} 0 0 1 ${W - 66 - R} ${ticketBottom} H${66 + R} A${R} ${R} 0 0 1 66 ${ticketBottom - R} V${dottedY + notch} A${notch} ${notch} 0 0 0 66 ${dottedY - notch} V${ticketTop + R} A${R} ${R} 0 0 1 ${66 + R} ${ticketTop} Z`;

  const qrTop = dottedY + 44, qrSize = Math.max(180, Math.min(344, ticketBottom - qrTop - 24));
  const qrX = rtl ? W - 98 - qrSize : 98;
  const txtAnchor = rtl ? 'end' : 'start';
  const colX = rtl ? W - 492 + 0 : 492;
  const arrowX = rtl ? W - 560 : 560;
  const arrowDir = rtl ? -1 : 1;
  const scanY = qrTop + 84;
  const cond = esc(o.conditionText || '');
  const shortUrl = esc(o.url.replace(/^https?:\/\//, ''));
  const offerSize = offer.length > 38 ? 34 : offer.length > 26 ? 40 : 46;

  const nameSize = name.length > 24 ? 30 : name.length > 16 ? 36 : 44;
  const nameLen = Math.min(500, Math.round(name.length * nameSize * 0.56));
  const showArrow = scanY + 282 <= ticketBottom - 8;
  const titleLines = [{ y: 312, text: t.l1, fill: pal.text }, { y: 466, text: t.l2, fill: pal.accentUsed }];
  const body = `
  <rect width="${W}" height="${H}" fill="${pal.bg}"/>
  <text x="${start}" y="${rtl ? 92 : 92}" text-anchor="${anchorStart}" font-family="${FONT_BODY}" font-weight="700" font-size="${nameSize}"${nameLen < name.length * nameSize * 0.56 ? ` textLength="${nameLen}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${pal.text}">${name}</text>
  <text x="${end}" y="90" text-anchor="${anchorEnd}" font-family="${FONT_MONO}" font-size="19" letter-spacing="${rtl ? 0 : 3}" fill="${pal.accentUsed}">${esc(t.head)}</text>
  <line x1="66" y1="130" x2="${W - 66}" y2="130" stroke="${pal.accentUsed}" stroke-width="2"/>
  ${titleLines.map((l) => `<text x="${W / 2}" y="${l.y}" text-anchor="middle" ${rtl ? '' : 'textLength="792" lengthAdjust="spacingAndGlyphs"'} font-family="${rtl ? FONT_BODY : FONT_TITLE}" font-weight="${rtl ? 800 : 400}" font-size="${rtl ? 140 : 164}" fill="${l.fill}">${esc(l.text)}</text>`).join('\n  ')}
  <path d="${tp}" fill="#FFFFFF"/>
  <text x="${W / 2}" y="${ticketTop + 76}" text-anchor="middle" textLength="${Math.min(700, Math.round(offer.length * offerSize * 0.52))}" lengthAdjust="spacingAndGlyphs" font-family="${FONT_BODY}" font-weight="800" font-size="${offerSize}" fill="${pal.ink}">${offer}</text>
  ${dots.join('\n  ')}
  <line x1="${66 + notch + 14}" y1="${dottedY}" x2="${W - 66 - notch - 14}" y2="${dottedY}" stroke="${pal.ink}" stroke-width="2" stroke-dasharray="6 7" opacity=".85"/>
  <image x="${qrX}" y="${qrTop}" width="${qrSize}" height="${qrSize}" href="data:image/svg+xml;base64,${qrB64}"/>
  <text x="${colX}" y="${scanY}" text-anchor="${txtAnchor}" font-family="${FONT_BODY}" font-weight="800" font-size="66" fill="${pal.ink}">${esc(t.scan[0])}</text>
  <text x="${colX}" y="${scanY + 68}" text-anchor="${txtAnchor}" font-family="${FONT_BODY}" font-weight="800" font-size="66" fill="${pal.ink}">${esc(t.scan[1])}</text>
  ${t.sub.map((s, i) => `<text x="${colX}" y="${scanY + 138 + i * 38}" text-anchor="${txtAnchor}" font-family="${FONT_BODY}" font-size="29" fill="${pal.ink}">${esc(s)}</text>`).join('\n  ')}
  ${showArrow ? `<path d="M${arrowX + arrowDir * 68} ${scanY + 232} C${arrowX + arrowDir * 64} ${scanY + 262}, ${arrowX + arrowDir * 26} ${scanY + 276}, ${arrowX} ${scanY + 264} M${arrowX + arrowDir * 24} ${scanY + 250} L${arrowX} ${scanY + 264} L${arrowX + arrowDir * 26} ${scanY + 278}" fill="none" stroke="${pal.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
  <rect x="-4000" y="1192" width="${W + 8000}" height="4000" fill="#F9F8EC"/>
  <text x="${rtl ? W - 54 : 54}" y="1236" text-anchor="${anchorStart}" font-family="${FONT_BODY}" font-weight="700" font-size="22" fill="#102A25">${cond}</text>
  <text x="${rtl ? W - 54 : 54}" y="1268" text-anchor="${anchorStart}" font-family="${FONT_MONO}" font-size="22" fill="#102A25"  >${shortUrl}</text>
  <image x="${rtl ? 54 : W - 54 - 205}" y="1208" width="205" height="${Math.round(205 * BRAND_LOGO.h / BRAND_LOGO.w)}" href="data:image/png;base64,${BRAND_LOGO.b64}" preserveAspectRatio="xMidYMid meet"/>`;

  // Le ticket (924 x 1308) est ajuste dans le format demande (contain) ; le fond couvre tout le support.
  const scale = Math.min(f.w / W, f.h / H);
  const tx = (f.w - W * scale) / 2, ty = (f.h - H * scale) / 2;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" ${mmSize} viewBox="0 0 ${f.w} ${f.h}" text-rendering="geometricPrecision">
  <rect width="${f.w}" height="${f.h}" fill="${pal.bg}"/>
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(5)})">${body}
  </g>
</svg>`;
  return { svg, warnings: pal.warnings };
}
