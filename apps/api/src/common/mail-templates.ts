/**
 * Modeles d'e-mails HTML aux couleurs de Carte & Cadeaux (charte : vert sapin #0B5743, orange #E45906, creme #FAF5E9).
 * Mise en page en tableaux + styles en ligne (compatibilite Gmail / Outlook / Apple Mail). Toujours accompagnes d'une
 * version texte. Toute valeur dynamique est echappee.
 */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface MailContent {
  subject: string;
  /** Petit libelle au-dessus du titre (ex. « Sécurité »). */
  eyebrow?: string;
  title: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
  /** Lignes « libelle : valeur » mises en evidence (recapitulatif). */
  facts?: [string, string][];
  /** Mention en bas de message (ex. lien de desinscription pour le marketing). */
  footnote?: string;
  /** Couleur principale (marketing d'un commerce) ; par defaut la charte Carte & Cadeaux. */
  brandColor?: string;
  /** Langue du message (l'arabe s'affiche de droite a gauche). */
  lang?: 'fr' | 'en' | 'ar';
}

export function renderMail(c: MailContent, baseUrl: string): { subject: string; text: string; html: string } {
  const brand = /^#[0-9a-fA-F]{6}$/.test(c.brandColor ?? '') ? c.brandColor! : '#0B5743';
  const font = "font-family:'Noto Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = `<!doctype html><html lang="${c.lang ?? 'fr'}"${c.lang === 'ar' ? ' dir="rtl"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#FAF5E9;${font}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF5E9;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
  <tr><td style="padding:0 4px 16px"><a href="${esc(baseUrl)}" style="text-decoration:none"><img src="${esc(baseUrl)}/logo.png" width="150" alt="Carte &amp; Cadeaux" style="display:block;border:0;height:auto"></a></td></tr>
  <tr><td style="background:#FFFFFF;border-radius:18px;overflow:hidden;box-shadow:0 1px 3px rgba(7,63,49,.08)">
    <div style="height:6px;background:${brand}"></div>
    <div style="padding:28px 28px 8px">
      ${c.eyebrow ? `<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#E45906">${esc(c.eyebrow)}</p>` : ''}
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:${brand};font-weight:800">${esc(c.title)}</h1>
      ${c.paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#16302A">${esc(p)}</p>`).join('')}
      ${c.facts?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 14px;background:#FAF5E9;border-radius:12px">${c.facts.map(([k, v]) => `<tr><td style="padding:8px 14px;font-size:13px;color:#4F625B">${esc(k)}</td><td style="padding:8px 14px;font-size:14px;font-weight:700;color:#16302A;text-align:right">${esc(v)}</td></tr>`).join('')}</table>` : ''}
      ${c.cta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 22px"><tr><td style="border-radius:12px;background:${brand}"><a href="${esc(c.cta.url)}" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none">${esc(c.cta.label)}</a></td></tr></table>
      <p style="margin:0 0 18px;font-size:12px;line-height:1.5;color:#7C8B85">Si le bouton ne fonctionne pas, copiez ce lien : <br><span style="word-break:break-all;color:#4F625B">${esc(c.cta.url)}</span></p>` : ''}
    </div>
  </td></tr>
  <tr><td style="padding:16px 8px;font-size:12px;line-height:1.6;color:#7C8B85;text-align:center">
    ${c.footnote ? `${esc(c.footnote)}<br>` : ''}Carte &amp; Cadeaux · la carte de fidélité digitale des commerces de proximité<br>
    <a href="${esc(baseUrl)}" style="color:#4F625B">${esc(baseUrl.replace(/^https?:\/\//, ''))}</a>
  </td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    c.title, '',
    ...c.paragraphs, '',
    ...(c.facts ?? []).map(([k, v]) => `${k} : ${v}`),
    ...(c.cta ? ['', `${c.cta.label} : ${c.cta.url}`] : []),
    ...(c.footnote ? ['', c.footnote] : []),
    '', '— Carte & Cadeaux', baseUrl,
  ].join('\n');
  return { subject: c.subject, text, html };
}
