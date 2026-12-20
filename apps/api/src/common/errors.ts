import { HttpException, HttpStatus } from '@nestjs/common';

/** Erreur metier : code stable (machine) + message francais (affichable). */
export class AppError extends HttpException {
  constructor(status: number, public readonly code: string, message: string, extra?: Record<string, unknown>) {
    super({ code, message, ...extra }, status);
  }
}
export const E = {
  unauthenticated: () => new AppError(401, 'SESSION_EXPIREE', 'Votre session a expiré. Reconnectez-vous pour continuer.'),
  forbidden: (m = 'Accès refusé.') => new AppError(403, 'ACCES_REFUSE', m),
  csrf: () => new AppError(403, 'CSRF_INVALIDE', 'Requête refusée (protection CSRF).'),
  cardUnknown: () => new AppError(404, 'CARTE_INCONNUE', 'Carte inconnue.'),
  otherMerchant: () => new AppError(409, 'AUTRE_COMMERCE', 'Cette carte appartient à un autre commerce.'),
  rewardNotFound: () => new AppError(404, 'CADEAU_INCONNU', 'Cadeau introuvable.'),
  rewardUsed: (st: string) => new AppError(409, st === 'CANCELLED' ? 'CADEAU_ANNULE' : 'CADEAU_DEJA_UTILISE',
    st === 'CANCELLED' ? 'Ce cadeau a été annulé.' : 'Ce cadeau a déjà été utilisé.'),
  merchantNotActive: (st: string) => new AppError(403, 'COMMERCE_NON_ACTIF', 'Le service de ce commerce n’autorise pas cette opération.', { merchantStatus: st }),
  idemConflict: () => new AppError(409, 'CLE_IDEMPOTENCE_CONFLIT', 'Cette clé d’opération a déjà été utilisée pour une autre demande.'),
  idemRequired: () => new AppError(400, 'CLE_IDEMPOTENCE_REQUISE', 'En-tête Idempotency-Key requis (8 à 128 caractères).'),
  rateLimited: (retryAfterSec: number) => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TROP_DE_DEMANDES', 'Trop de demandes. Réessayez plus tard.', { retryAfterSec }),
  invalid: (m = 'Données invalides.') => new AppError(400, 'DONNEES_INVALIDES', m),
};
