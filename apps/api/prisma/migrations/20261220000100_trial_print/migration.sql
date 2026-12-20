-- CreateEnum
CREATE TYPE "PrintStatus" AS ENUM ('RECEIVED', 'QUOTED', 'QUOTE_ACCEPTED', 'PROOF_PENDING', 'PROOF_APPROVED', 'IN_PRODUCTION', 'SHIPPED', 'DELIVERED', 'REFUSED', 'CANCELLED');

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "trial_days" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "print_orders" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "merchant_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "product" TEXT NOT NULL,
    "format" TEXT,
    "quantity" INTEGER NOT NULL,
    "options" JSONB NOT NULL DEFAULT '{}',
    "shipping_country" TEXT NOT NULL,
    "contact" JSONB NOT NULL,
    "notes" TEXT,
    "visual_svg" TEXT NOT NULL,
    "status" "PrintStatus" NOT NULL DEFAULT 'RECEIVED',
    "quote_amount_cents" INTEGER,
    "quote_shipping_cents" INTEGER,
    "quote_currency" "Currency",
    "quote_note" TEXT,
    "quoted_at" TIMESTAMP(3),
    "quote_decided_at" TIMESTAMP(3),
    "tracking_ref" TEXT,
    "notified_at" TIMESTAMP(3),
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_proofs" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "note" TEXT,
    "decision" TEXT,
    "comment" TEXT,
    "decided_at" TIMESTAMP(3),
    "decided_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_events" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "from_support" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "print_orders_reference_key" ON "print_orders"("reference");

-- CreateIndex
CREATE INDEX "print_orders_merchant_id_created_at_idx" ON "print_orders"("merchant_id", "created_at");

-- CreateIndex
CREATE INDEX "print_orders_status_updated_at_idx" ON "print_orders"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "print_orders_merchant_id_idempotency_key_key" ON "print_orders"("merchant_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "print_proofs_order_id_version_key" ON "print_proofs"("order_id", "version");

-- CreateIndex
CREATE INDEX "print_events_order_id_created_at_idx" ON "print_events"("order_id", "created_at");

-- AddForeignKey
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_proofs" ADD CONSTRAINT "print_proofs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "print_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_events" ADD CONSTRAINT "print_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "print_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

