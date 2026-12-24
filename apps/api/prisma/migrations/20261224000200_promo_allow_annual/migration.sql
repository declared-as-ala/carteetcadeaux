-- V6 : un code promotionnel ne s applique a la formule annuelle (deux mois deja offerts) que si cela est explicitement autorise.
ALTER TABLE "promo_codes" ADD COLUMN "allow_annual" BOOLEAN NOT NULL DEFAULT false;
