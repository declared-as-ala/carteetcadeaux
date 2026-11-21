import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const hmac = (secret: string, s: string) => createHmac('sha256', secret).update(s).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

// Alphabet sans caracteres ambigus (0/O, 1/I/L). 10 car. ~ 50 bits d'entropie.
const BACKUP_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function generateBackupCode(len = 10): string {
  let s = '';
  for (let i = 0; i < len; i++) s += BACKUP_ALPHABET[randomInt(0, BACKUP_ALPHABET.length)];
  return s;
}
export const normalizeBackupCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
