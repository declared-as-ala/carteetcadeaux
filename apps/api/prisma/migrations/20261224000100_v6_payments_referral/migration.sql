-- V6 : migration ADDITIVE (aucune donnee existante modifiee, hors remplissage de period_months pour les offres annuelles existantes).
-- Retour arriere : DROP TABLE payment_intents, referral_credits, referrals, subscription_reminders ; DROP COLUMN des colonnes ajoutees.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'D17';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'MONEY_ORDER';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'BANK_DEPOSIT';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'PAYPAL';

ALTER TABLE "plans" ADD COLUMN "period_months" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "subscriptions" ADD COLUMN "period_months" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "paid_periods" INTEGER NOT NULL DEFAULT 0;
UPDATE "plans" SET "period_months" = 12 WHERE "interval" = 'YEARLY';
UPDATE "subscriptions" SET "period_months" = 12 WHERE "interval" = 'YEARLY';
-- Periodes deja payees d'un contrat existant : nombre de paiements enregistres (information, aucun effet sur les droits).
UPDATE "subscriptions" s SET "paid_periods" = (SELECT count(*) FROM "payments" p WHERE p."subscription_id" = s."id");

ALTER TABLE "merchants" ADD COLUMN "referral_code" TEXT, ADD COLUMN "poster_colors" JSONB;
CREATE UNIQUE INDEX "merchants_referral_code_key" ON "merchants"("referral_code");

CREATE TABLE "payment_intents" (
  "id" UUID NOT NULL, "reference" TEXT NOT NULL, "subscription_id" UUID NOT NULL, "merchant_id" UUID NOT NULL, "plan_id" UUID,
  "method" "PaymentMethod" NOT NULL, "amount_cents" INTEGER NOT NULL, "currency" "Currency" NOT NULL, "period_months" INTEGER NOT NULL, "period_no" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "declared_paid_at" TIMESTAMP(3), "operation_ref" TEXT,
  "proof_name" TEXT, "proof_mime" TEXT, "proof_data" BYTEA, "proof_uploaded_at" TIMESTAMP(3), "proof_purge_at" TIMESTAMP(3),
  "rejection_reason" TEXT, "decided_by_id" UUID, "decided_at" TIMESTAMP(3), "received_amount_cents" INTEGER, "anomaly" TEXT, "payment_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "payment_intents_reference_key" ON "payment_intents"("reference");
CREATE UNIQUE INDEX "payment_intents_payment_id_key" ON "payment_intents"("payment_id");
CREATE INDEX "payment_intents_merchant_id_created_at_idx" ON "payment_intents"("merchant_id", "created_at");
CREATE INDEX "payment_intents_status_idx" ON "payment_intents"("status");
-- Une seule validation effective par echeance, meme avec deux modes de paiement ou deux validations simultanees.
CREATE UNIQUE INDEX "payment_intents_one_confirmed" ON "payment_intents"("subscription_id", "period_no") WHERE "status" = 'CONFIRMED';
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "referrals" (
  "id" UUID NOT NULL, "referrer_merchant_id" UUID NOT NULL, "referee_merchant_id" UUID NOT NULL, "code" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "reward_payment_id" UUID, "flag_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "rewarded_at" TIMESTAMP(3),
  CONSTRAINT "referrals_pkey" PRIMARY KEY ("id"), CONSTRAINT "referrals_not_self" CHECK ("referrer_merchant_id" <> "referee_merchant_id"));
CREATE UNIQUE INDEX "referrals_referee_merchant_id_key" ON "referrals"("referee_merchant_id");
CREATE UNIQUE INDEX "referrals_reward_payment_id_key" ON "referrals"("reward_payment_id");
CREATE INDEX "referrals_referrer_merchant_id_idx" ON "referrals"("referrer_merchant_id");

CREATE TABLE "referral_credits" (
  "id" UUID NOT NULL, "referral_id" UUID NOT NULL, "referrer_merchant_id" UUID NOT NULL, "months" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "applied_at" TIMESTAMP(3), "applied_until" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "referral_credits_pkey" PRIMARY KEY ("id"));
-- Contrainte d'unicite : un seul credit par filleul, meme lors de confirmations simultanees.
CREATE UNIQUE INDEX "referral_credits_referral_id_key" ON "referral_credits"("referral_id");
CREATE INDEX "referral_credits_referrer_merchant_id_status_idx" ON "referral_credits"("referrer_merchant_id", "status");
ALTER TABLE "referral_credits" ADD CONSTRAINT "referral_credits_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "subscription_reminders" (
  "id" UUID NOT NULL, "subscription_id" UUID NOT NULL, "kind" TEXT NOT NULL, "offset_days" INTEGER NOT NULL, "due_key" TEXT NOT NULL, "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENT', "error" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "subscription_reminders_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "subscription_reminders_dedupe_key" ON "subscription_reminders"("subscription_id", "kind", "offset_days", "due_key", "channel");
