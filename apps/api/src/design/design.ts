import * as QRCode from 'qrcode';
import { z } from 'zod';
import { xml } from '../http/admin.controller';

/**
 * Design d'une carte de fidelite : purement graphique. Il ne contient AUCUNE donnee de solde et sa modification ne
 * touche jamais aux cartes, tampons ou cadeaux. Le seuil reste porte par le programme (verrouille apres activation).
 */
export const STAMP_ICONS = ['coffee', 'utensils', 'croissant', 'cake', 'pizza', 'sandwich', 'scissors', 'sparkles', 'dumbbell', 'shirt', 'washing', 'shopping-bag', 'gift', 'star', 'heart', 'check'] as const;
export const FONTS = ['noto-sans', 'poppins', 'montserrat', 'nunito', 'playfair', 'lora'] as const;
export const SHAPES = ['circle', 'rounded', 'square', 'hexagon', 'star'] as const;
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const designSchema = z.object({
  version: z.literal(1).default(1),
  displayName: z.string().trim().max(60).nullable().default(null),
  title: z.string().trim().max(60).default('Carte de fidélité'),
  description: z.string().trim().max(200).nullable().default(null),
  rewardText: z.string().trim().max(80).nullable().default(null),
  conditions: z.string().trim().max(600).nullable().default(null),
  colors: z.object({ primary: hex, secondary: hex, text: hex, stampEmpty: hex, stampFilled: hex }),
  background: z.object({ type: z.enum(['color', 'gradient', 'image']), color: hex, assetId: z.string().uuid().nullable().default(null) }),
  font: z.enum(FONTS).default('noto-sans'),
  stampShape: z.enum(SHAPES).default('circle'),
  stampIcon: z.union([z.enum(STAMP_ICONS), z.literal('custom')]).default('star'),
  stampAssetId: z.string().uuid().nullable().default(null),
  rewardIcon: z.enum(STAMP_ICONS).default('gift'),
});
export type CardDesign = z.infer<typeof designSchema>;

export function defaultDesign(m: { primaryColor: string; accentColor: string }): CardDesign {
  return designSchema.parse({
    colors: { primary: m.primaryColor, secondary: m.accentColor, text: '#FFFFFF', stampEmpty: '#FFFFFF', stampFilled: m.accentColor },
    background: { type: 'gradient', color: m.primaryColor, assetId: null },
  });
}
/** Design effectivement affiche : publie, sinon par defaut (derive des couleurs du commerce). */
export const effectiveDesign = (m: { primaryColor: string; accentColor: string; cardDesign: unknown }): CardDesign => {
  const r = designSchema.safeParse(m.cardDesign);
  return r.success ? r.data : defaultDesign(m);
};

/** Contraste WCAG entre deux couleurs (pour avertir si le texte est illisible). */
export function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ------------------------------------------------------------------------------------------- supports imprimables
/** Formats (mm ou px) : affiches A4/A5/A6, chevalet de comptoir, visuel carre Instagram, story verticale. */
export const FORMATS = {
  a4: { w: 2100, h: 2970, unit: 'mm', mw: 210, mh: 297, label: 'Affiche A4' },
  a5: { w: 1480, h: 2100, unit: 'mm', mw: 148, mh: 210, label: 'Affiche A5' },
  a6: { w: 1050, h: 1480, unit: 'mm', mw: 105, mh: 148, label: 'Affiche A6' },
  counter: { w: 1000, h: 1400, unit: 'mm', mw: 100, mh: 140, label: 'Support de comptoir' },
  square: { w: 1080, h: 1080, unit: 'px', mw: 1080, mh: 1080, label: 'Visuel carré (Instagram)' },
  story: { w: 1080, h: 1920, unit: 'px', mw: 1080, mh: 1920, label: 'Story verticale' },
} as const;
export type Format = keyof typeof FORMATS;
/** Format sur mesure (dimensions saisies par le commerce) : proportions respectees, bornees pour que le QR reste entier. */
export interface CustomFormat { w: number; h: number; unit: 'mm'; mw: number; mh: number; label: string }

const FONT_FAMILY: Record<string, string> = {
  'noto-sans': "'Noto Sans', Arial, sans-serif", poppins: "Poppins, 'Noto Sans', Arial, sans-serif", montserrat: "Montserrat, Arial, sans-serif",
  nunito: "Nunito, Arial, sans-serif", playfair: "'Playfair Display', Georgia, serif", lora: "Lora, Georgia, serif",
};

/** Coupe un texte en lignes (approximation par nombre de caracteres) pour le SVG. */
function wrap(text: string, max: number, lines = 3) {
  const words = text.split(/\s+/); const out: string[] = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
    if (out.length === lines) break;
  }
  if (cur && out.length < lines) out.push(cur);
  return out;
}

/**
 * Support imprimable/partageable en SVG vectoriel avec un VRAI QR code (URL stable du commerce), zone de silence de 4
 * modules, correction d'erreur Q, QR toujours noir sur fond blanc (contraste maximal, independant des couleurs choisies).
 */
export async function renderSupport(format: Format | CustomFormat, o: { url: string; name: string; offer: string; reward: string; threshold: number; design: CardDesign; logo?: { mime: string; b64: string } | null; title?: string; subtitle?: string }) {
  const f = typeof format === 'string' ? FORMATS[format] : format;
  const { w, h } = f;
  const d = o.design;
  const qr = await QRCode.toString(o.url, { type: 'svg', errorCorrectionLevel: 'Q', margin: 4, color: { dark: '#000000', light: '#FFFFFF' } });
  const qrB64 = Buffer.from(qr).toString('base64');
  const font = FONT_FAMILY[d.font] ?? FONT_FAMILY['noto-sans'];
  const s = Math.min(w, h) / 1000; // echelle
  const qrSize = Math.round(Math.min(w * 0.62, h * 0.42));
  const qrX = Math.round((w - qrSize) / 2);
  const qrY = Math.round(h * (format === 'story' ? 0.38 : format === 'square' ? 0.3 : 0.34));
  const title = xml((o.title || d.displayName || o.name).slice(0, 40));
  const offerLines = wrap(o.subtitle || d.description || o.offer, format === 'square' ? 34 : 30, 2).map(xml);
  const reward = xml(`${o.threshold} passages = ${(d.rewardText || o.reward).slice(0, 60)}`);
  const bg = d.background.type === 'gradient'
    ? `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${d.colors.primary}"/><stop offset="1" stop-color="${d.background.color}" stop-opacity=".82"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#bg)"/>`
    : `<rect width="${w}" height="${h}" fill="${d.background.color}"/>`;
  const logo = o.logo ? `<image x="${w / 2 - 70 * s}" y="${h * 0.05}" width="${140 * s}" height="${140 * s}" href="data:${o.logo.mime};base64,${o.logo.b64}" preserveAspectRatio="xMidYMid meet"/>` : '';
  const ty = h * 0.05 + (o.logo ? 200 * s : 60 * s);
  const size = f.unit === 'mm' ? `width="${f.mw}mm" height="${f.mh}mm"` : `width="${w}" height="${h}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${w} ${h}" font-family="${xml(font)}">
  ${bg}
  <rect x="${24 * s}" y="${24 * s}" width="${w - 48 * s}" height="${h - 48 * s}" rx="${36 * s}" fill="none" stroke="${d.colors.secondary}" stroke-width="${6 * s}"/>
  ${logo}
  <text x="${w / 2}" y="${ty + 70 * s}" text-anchor="middle" font-size="${96 * s}" font-weight="800" fill="${d.colors.text}">${title}</text>
  <text x="${w / 2}" y="${ty + 150 * s}" text-anchor="middle" font-size="${44 * s}" font-weight="700" fill="${d.colors.secondary}" letter-spacing="${4 * s}">${xml(d.title.toUpperCase().slice(0, 40))}</text>
  <rect x="${qrX - 24 * s}" y="${qrY - 24 * s}" width="${qrSize + 48 * s}" height="${qrSize + 48 * s}" rx="${28 * s}" fill="#FFFFFF"/>
  <image x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}" href="data:image/svg+xml;base64,${qrB64}"/>
  <text x="${w / 2}" y="${qrY + qrSize + 110 * s}" text-anchor="middle" font-size="${58 * s}" font-weight="800" fill="${d.colors.text}">Scannez pour créer votre carte</text>
  ${offerLines.map((l, i) => `<text x="${w / 2}" y="${qrY + qrSize + (190 + i * 60) * s}" text-anchor="middle" font-size="${44 * s}" fill="${d.colors.text}" opacity=".92">${l}</text>`).join('\n  ')}
  <text x="${w / 2}" y="${qrY + qrSize + (190 + offerLines.length * 60 + 40) * s}" text-anchor="middle" font-size="${40 * s}" font-weight="700" fill="${d.colors.secondary}">${reward}</text>
  <text x="${w / 2}" y="${h - 60 * s}" text-anchor="middle" font-size="${28 * s}" fill="${d.colors.text}" opacity=".75">Carte &amp; Cadeaux · sans application à télécharger</text>
</svg>`;
}
