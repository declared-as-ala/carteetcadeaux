import { Inject, Injectable, Logger } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as nodemailer from 'nodemailer';
import { AppConfig } from '../config';
import { MailContent, renderMail } from './mail-templates';

export interface Mail { to: string; subject: string; text: string; html?: string }
export interface SendResult { sent: boolean; transport: 'smtp' | 'dev'; error?: string }

/**
 * Adaptateur e-mail : SMTP en production (parametres UNIQUEMENT via variables d'environnement, jamais dans le code),
 * capture locale en developpement (aucun message reel envoye).
 * - `send` leve une erreur si l'envoi SMTP echoue (comportement historique, utilise par les flux critiques) ;
 * - `deliver` ne leve jamais et renvoie { sent } : l'interface n'affiche JAMAIS une fausse confirmation d'envoi.
 * Le contenu (qui peut contenir un lien a usage unique) n'est jamais ecrit dans les logs applicatifs.
 */
@Injectable()
export class MailService {
  readonly captured: Mail[] = [];
  private smtp?: nodemailer.Transporter;
  private log = new Logger('mail');
  constructor(@Inject('CONFIG') private cfg: AppConfig) {
    if (cfg.mailTransport === 'smtp') {
      const secure = cfg.smtp.secure ?? cfg.smtp.port === 465;
      this.smtp = nodemailer.createTransport({
        host: cfg.smtp.host, port: cfg.smtp.port, secure, requireTLS: !secure,
        auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
        connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
      });
    }
  }

  /** Etat de la configuration (sans aucun secret) pour la page « Paramètres techniques ». */
  status() {
    return {
      transport: this.cfg.mailTransport, configured: this.cfg.mailTransport === 'smtp' && !!this.cfg.smtp.host,
      host: this.cfg.smtp.host ?? null, port: this.cfg.smtp.port, from: this.cfg.mailFrom,
      realDelivery: !!this.smtp,
    };
  }
  async verify(): Promise<boolean> {
    if (!this.smtp) return false;
    try { await this.smtp.verify(); return true; } catch { return false; }
  }

  async send(mail: Mail): Promise<void> {
    if (this.smtp) {
      await this.smtp.sendMail({ from: this.cfg.mailFrom, ...mail });
      return;
    }
    this.captured.push(mail);
    if (this.captured.length > 200) this.captured.shift();
    if (this.cfg.nodeEnv === 'development') {
      const dir = join(process.cwd(), '.dev-mails');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${Date.now()}.json`), JSON.stringify(mail, null, 2));
    }
  }

  /** Envoi d'un modele de marque. Ne leve jamais : { sent:false } si l'envoi reel a echoue ou si aucun SMTP n'est configure. */
  async deliver(to: string, content: MailContent): Promise<SendResult> {
    const m = renderMail(content, this.cfg.publicBaseUrl);
    try {
      await this.send({ to, subject: m.subject, text: m.text, html: m.html });
      return { sent: !!this.smtp, transport: this.smtp ? 'smtp' : 'dev' };
    } catch (e) {
      const code = (e as { code?: string })?.code ?? 'ERREUR';
      this.log.warn(`envoi echoue (${code})`); // jamais le destinataire ni le contenu
      return { sent: false, transport: 'smtp', error: code };
    }
  }

  lastTo(to: string): Mail | undefined {
    return [...this.captured].reverse().find((m) => m.to === to);
  }
}
