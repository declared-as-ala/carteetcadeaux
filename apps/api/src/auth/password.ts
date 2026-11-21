import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';

/**
 * Argon2id, parametres OWASP (19 MiB, 2 passes, 1 voie). Le sel est genere et encode dans la chaine PHC.
 * Algorithm.Argon2id = 2 (constante exposee par @node-rs/argon2).
 */
const OPTS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => hash(plain, OPTS);

// Hash factice pour egaliser le temps de reponse quand le compte n existe pas (anti-enumeration par chronometrie).
let dummy: Promise<string> | undefined;
export async function verifyPassword(stored: string | null | undefined, plain: string): Promise<boolean> {
  if (!stored) { await verify(await (dummy ??= hashPassword('dummy-password-for-timing')), plain).catch(() => false); return false; }
  try { return await verify(stored, plain); } catch { return false; }
}

const COMMON = new Set(['password', 'motdepasse', '123456789', '1234567890', 'azertyuiop', 'qwertyuiop', 'password123', 'motdepasse123', 'carte fidelite', 'cartefidelite', 'azerty123456', 'admin123456']);

/** Politique : >= 10 caracteres (12 pour les comptes a privileges), <= 128, pas un mot de passe courant, pas l e-mail. */
export function passwordSchema(minLen = 10) {
  return z.string().min(minLen, `Au moins ${minLen} caractères.`).max(128, '128 caractères maximum.')
    .refine((p) => !COMMON.has(p.toLowerCase().replace(/\s+/g, '')), 'Mot de passe trop courant.')
    .refine((p) => new Set(p).size >= 5, 'Mot de passe trop répétitif.');
}
export const PRIVILEGED_MIN_LEN = 12;
