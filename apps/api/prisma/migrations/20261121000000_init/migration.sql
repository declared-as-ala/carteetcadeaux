-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "MerchantStatus" AS ENUM ('PREPARATION', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('NONE', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('STAFF', 'MANAGER');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('CLIENT', 'PRO', 'ADMIN');

-- CreateEnum
CREATE TYPE "CardStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "OperationType" AS ENUM ('PURCHASE', 'REWARD_REDEMPTION', 'PURCHASE_REVERSAL');

-- CreateEnum
CREATE TYPE "RewardStatus" AS ENUM ('AVAILABLE', 'REDEEMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "normalized_email" TEXT NOT NULL,
    "first_name" TEXT,
    "email_verified_at" TIMESTAMP(3),
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_platform_admin" BOOLEAN NOT NULL DEFAULT false,
    "totp_secret" TEXT,
    "totp_confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL,
    "normalized_email" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed_at" TIMESTAMP(3),
    "invalidated_at" TIMESTAMP(3),
    "ip_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_events" (
    "id" BIGSERIAL NOT NULL,
    "bucket" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_limit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "csrf_token" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "SessionKind" NOT NULL,
    "active_merchant_id" UUID,
    "mfa_verified_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchants" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logo_url" TEXT,
    "primary_color" TEXT NOT NULL DEFAULT '#0F4C3A',
    "accent_color" TEXT NOT NULL DEFAULT '#B87333',
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Paris',
    "status" "MerchantStatus" NOT NULL DEFAULT 'PREPARATION',
    "subscription_status" "SubscriptionStatus" NOT NULL DEFAULT 'NONE',
    "offer_text" TEXT NOT NULL,
    "terms_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "merchants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_programs" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "threshold" INTEGER NOT NULL DEFAULT 10,
    "reward_label" TEXT NOT NULL,
    "eligibility_text" TEXT NOT NULL,
    "rules_version" INTEGER NOT NULL DEFAULT 1,
    "activated_at" TIMESTAMP(3),

    CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_memberships" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "MemberRole" NOT NULL,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" UUID,

    CONSTRAINT "merchant_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "normalized_email" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invited_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_cards" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "qr_token" TEXT NOT NULL,
    "backup_code" TEXT NOT NULL,
    "stamp_count" INTEGER NOT NULL DEFAULT 0,
    "op_seq" INTEGER NOT NULL DEFAULT 0,
    "status" "CardStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_operations" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "type" "OperationType" NOT NULL,
    "seq" INTEGER NOT NULL,
    "stamps_before" INTEGER NOT NULL,
    "stamps_after" INTEGER NOT NULL,
    "rewards_avail_before" INTEGER NOT NULL,
    "rewards_avail_after" INTEGER NOT NULL,
    "reward_id" UUID,
    "reverses_operation_id" UUID,
    "reason" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rewards" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "source_operation_id" UUID NOT NULL,
    "status" "RewardStatus" NOT NULL DEFAULT 'AVAILABLE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemed_at" TIMESTAMP(3),
    "redeemed_by_user_id" UUID,
    "redeem_operation_id" UUID,
    "cancelled_at" TIMESTAMP(3),

    CONSTRAINT "rewards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_requests" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "action_scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "response_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "merchant_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_normalized_email_key" ON "users"("normalized_email");

-- CreateIndex
CREATE INDEX "otp_challenges_normalized_email_created_at_idx" ON "otp_challenges"("normalized_email", "created_at");

-- CreateIndex
CREATE INDEX "rate_limit_events_bucket_created_at_idx" ON "rate_limit_events"("bucket", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_active_merchant_id_idx" ON "sessions"("active_merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "merchants_slug_key" ON "merchants"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_programs_merchant_id_key" ON "loyalty_programs"("merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_programs_id_merchant_id_key" ON "loyalty_programs"("id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_memberships_merchant_id_user_id_key" ON "merchant_memberships"("merchant_id", "user_id");

-- CreateIndex
CREATE INDEX "invitations_normalized_email_status_idx" ON "invitations"("normalized_email", "status");

-- CreateIndex
CREATE INDEX "invitations_merchant_id_idx" ON "invitations"("merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_cards_qr_token_key" ON "loyalty_cards"("qr_token");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_cards_user_id_merchant_id_key" ON "loyalty_cards"("user_id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_cards_id_merchant_id_key" ON "loyalty_cards"("id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_cards_merchant_id_backup_code_key" ON "loyalty_cards"("merchant_id", "backup_code");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_operations_reverses_operation_id_key" ON "loyalty_operations"("reverses_operation_id");

-- CreateIndex
CREATE INDEX "loyalty_operations_merchant_id_created_at_idx" ON "loyalty_operations"("merchant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_operations_id_merchant_id_key" ON "loyalty_operations"("id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_operations_card_id_seq_key" ON "loyalty_operations"("card_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_operations_merchant_id_idempotency_key_type_key" ON "loyalty_operations"("merchant_id", "idempotency_key", "type");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_source_operation_id_key" ON "rewards"("source_operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_redeem_operation_id_key" ON "rewards"("redeem_operation_id");

-- CreateIndex
CREATE INDEX "rewards_card_id_status_idx" ON "rewards"("card_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_id_merchant_id_key" ON "rewards"("id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_source_operation_id_merchant_id_key" ON "rewards"("source_operation_id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_requests_merchant_id_key_action_scope_key" ON "idempotency_requests"("merchant_id", "key", "action_scope");

-- CreateIndex
CREATE INDEX "audit_logs_merchant_id_created_at_idx" ON "audit_logs"("merchant_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_memberships" ADD CONSTRAINT "merchant_memberships_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_memberships" ADD CONSTRAINT "merchant_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_program_id_merchant_id_fkey" FOREIGN KEY ("program_id", "merchant_id") REFERENCES "loyalty_programs"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_operations" ADD CONSTRAINT "loyalty_operations_card_id_merchant_id_fkey" FOREIGN KEY ("card_id", "merchant_id") REFERENCES "loyalty_cards"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_card_id_merchant_id_fkey" FOREIGN KEY ("card_id", "merchant_id") REFERENCES "loyalty_cards"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_source_operation_id_merchant_id_fkey" FOREIGN KEY ("source_operation_id", "merchant_id") REFERENCES "loyalty_operations"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

