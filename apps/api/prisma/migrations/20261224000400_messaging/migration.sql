-- V6 : canal « E-mail » seul (en plus de « Messagerie » et « E-mail + messagerie »), delai d'inactivite configurable par commerce.
ALTER TYPE "Channel" ADD VALUE IF NOT EXISTS 'EMAIL_ONLY';
ALTER TABLE "inactivity_reminders" ADD COLUMN "days" INTEGER NOT NULL DEFAULT 30;
