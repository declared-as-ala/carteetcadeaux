import { Inject, Injectable } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as nodemailer from 'nodemailer';
import { AppConfig } from '../config';

export interface Mail { to: string; subject: string; text: string }

/**
 * Adaptateur e-mail : SMTP en production, capture locale en developpement (aucun message reel envoye).
 * Le contenu (contenant un lien a usage unique) n'est JAMAIS ecrit dans les logs applicatifs.
 */
@Injectable()
export class MailService {
  readonly captured: Mail[] = [];
  private smtp?: nodemailer.Transporter;
  constructor(@Inject('CONFIG') private cfg: AppConfig) {
    if (cfg.mailTransport === 'smtp') {
      this.smtp = nodemailer.createTransport({
        host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465,
        auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
      });
    }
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
  lastTo(to: string): Mail | undefined {
    return [...this.captured].reverse().find((m) => m.to === to);
  }
}
