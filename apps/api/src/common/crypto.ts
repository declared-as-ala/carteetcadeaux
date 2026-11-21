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

/** Code OTP a 6 chiffres, source CSPRNG. */
export const generateOtp = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

// Alphabet sans caracteres ambigus (0/O, 1/I/L). 10 car. ~ 50 bits d'entropie.
const BACKUP_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function generateBackupCode(len = 10): string {
  let s = '';
  for (let i = 0; i < len; i++) s += BACKUP_ALPHABET[randomInt(0, BACKUP_ALPHABET.length)];
  return s;
}
export const normalizeBackupCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---- TOTP (RFC 6238, SHA-1, 6 chiffres, pas de 30 s) pour le MFA du super admin ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export const generateTotpSecret = () => base32Encode(randomBytes(20));
export function totpCode(secret: string, atMs = Date.now()): string {
  const counter = Math.floor(atMs / 30000);
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
export function verifyTotp(secret: string, code: string, atMs = Date.now()): boolean {
  for (const w of [-1, 0, 1]) if (safeEqual(totpCode(secret, atMs + w * 30000), code)) return true;
  return false;
}
