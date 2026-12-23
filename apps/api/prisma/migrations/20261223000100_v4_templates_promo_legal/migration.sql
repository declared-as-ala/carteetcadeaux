-- V4 : migration ADDITIVE uniquement (aucune colonne ni table existante n'est modifiee ou supprimee).
-- Retour arriere : DROP TABLE des 5 nouvelles tables et DROP COLUMN des 3 colonnes ajoutees (aucune donnee existante concernee).
ALTER TABLE "subscriptions" ADD COLUMN "discount_ends_at" TIMESTAMP(3), ADD COLUMN "promo_code_id" UUID;
ALTER TABLE "print_orders" ADD COLUMN "dimensions" JSONB;

CREATE TABLE "email_templates" (
  "id" UUID NOT NULL, "scope" TEXT NOT NULL, "key" TEXT NOT NULL, "lang" TEXT NOT NULL,
  "subject" TEXT, "body" TEXT, "draft_subject" TEXT, "draft_body" TEXT, "published_at" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL, CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "email_templates_scope_key_lang_key" ON "email_templates"("scope", "key", "lang");

CREATE TABLE "inactivity_reminders" (
  "id" UUID NOT NULL, "merchant_id" UUID NOT NULL, "enabled" BOOLEAN NOT NULL DEFAULT false, "paused" BOOLEAN NOT NULL DEFAULT false,
  "include_existing" BOOLEAN NOT NULL DEFAULT false, "enabled_at" TIMESTAMP(3), "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inactivity_reminders_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "inactivity_reminders_merchant_id_key" ON "inactivity_reminders"("merchant_id");

CREATE TABLE "inactivity_deliveries" (
  "id" UUID NOT NULL, "merchant_id" UUID NOT NULL, "card_id" UUID NOT NULL, "cycle_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "reason" TEXT, "attempts" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inactivity_deliveries_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "inactivity_deliveries_card_id_cycle_key_key" ON "inactivity_deliveries"("card_id", "cycle_key");
CREATE INDEX "inactivity_deliveries_merchant_id_created_at_idx" ON "inactivity_deliveries"("merchant_id", "created_at");
CREATE INDEX "inactivity_deliveries_status_updated_at_idx" ON "inactivity_deliveries"("status", "updated_at");

CREATE TABLE "promo_codes" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT false,
  "valid_from" TIMESTAMP(3), "valid_to" TIMESTAMP(3), "percent_off" INTEGER, "amount_off_cents" INTEGER, "currency" "Currency",
  "months" INTEGER NOT NULL DEFAULT 1, "plan_ids" JSONB NOT NULL DEFAULT '[]', "max_uses" INTEGER, "per_merchant_limit" INTEGER NOT NULL DEFAULT 1,
  "used_count" INTEGER NOT NULL DEFAULT 0, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "promo_codes_value_check" CHECK ((percent_off IS NOT NULL AND percent_off BETWEEN 1 AND 100 AND amount_off_cents IS NULL) OR (amount_off_cents IS NOT NULL AND amount_off_cents > 0 AND percent_off IS NULL AND currency IS NOT NULL)));
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

CREATE TABLE "promo_redemptions" (
  "id" UUID NOT NULL, "promo_id" UUID NOT NULL, "merchant_id" UUID NOT NULL, "subscription_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "promo_redemptions_subscription_id_key" ON "promo_redemptions"("subscription_id");
CREATE INDEX "promo_redemptions_promo_id_merchant_id_idx" ON "promo_redemptions"("promo_id", "merchant_id");
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "legal_documents" (
  "id" UUID NOT NULL, "doc" TEXT NOT NULL, "lang" TEXT NOT NULL, "version" INTEGER NOT NULL, "content" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT', "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "published_at" TIMESTAMP(3),
  CONSTRAINT "legal_documents_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "legal_documents_doc_lang_version_key" ON "legal_documents"("doc", "lang", "version");
CREATE INDEX "legal_documents_doc_lang_status_idx" ON "legal_documents"("doc", "lang", "status");
