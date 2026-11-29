-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'CANCELLED', 'GRACE_PERIOD', 'BILLING_ISSUE', 'EXPIRED', 'REFUNDED', 'PAUSED');

-- CreateEnum
CREATE TYPE "SubscriptionPlan" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionStore" AS ENUM ('APP_STORE', 'PLAY_STORE', 'PROMOTIONAL', 'OTHER');

-- CreateEnum
CREATE TYPE "SubscriptionEnv" AS ENUM ('SANDBOX', 'PRODUCTION');

-- AlterTable
ALTER TABLE "auth" ADD COLUMN     "trialUsedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "authId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "plan" "SubscriptionPlan",
    "store" "SubscriptionStore",
    "productId" TEXT,
    "entitlement" TEXT NOT NULL DEFAULT 'premium',
    "originalTransactionId" TEXT,
    "periodStartsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "trialStartedAt" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "willRenew" BOOLEAN NOT NULL DEFAULT false,
    "storeCountry" TEXT,
    "environment" "SubscriptionEnv" NOT NULL DEFAULT 'PRODUCTION',
    "trialReminderSentAt" TIMESTAMP(3),
    "lastEventAt" TIMESTAMP(3),
    "managementUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "authId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "eventAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_authId_key" ON "subscriptions"("authId");

-- CreateIndex
CREATE INDEX "subscriptions_status_idx" ON "subscriptions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_events_externalEventId_key" ON "subscription_events"("externalEventId");

-- CreateIndex
CREATE INDEX "subscription_events_authId_idx" ON "subscription_events"("authId");

-- CreateIndex
CREATE INDEX "subscription_events_type_eventAt_idx" ON "subscription_events"("type", "eventAt");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed: texts of the subscription and trial-reminder pushes (idempotent)
INSERT INTO "ui_strings" ("id", "key", "english", "description", "group", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'push.trialEnding.title', 'Your free trial ends in {days} days', 'Push title before the trial ends. Placeholder: {days}', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.trialEnding.body', 'Your subscription starts on {date} unless you cancel.', 'Push body before the trial ends. Placeholder: {date}', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.billingIssue.title', 'Payment problem', 'Push title when a renewal payment fails', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.billingIssue.body', 'There is a problem with your payment. Update it in your store settings.', 'Push body when a renewal payment fails', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.expired.title', 'Subscription ended', 'Push title when a subscription expires', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.expired.body', 'Your subscription has ended. Renew to keep learning every tower.', 'Push body when a subscription expires', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.refunded.title', 'Subscription refunded', 'Push title when a subscription is refunded', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.subscription.refunded.body', 'Your purchase was refunded and premium access has ended.', 'Push body when a subscription is refunded', 'push', now(), now())
ON CONFLICT ("key") DO NOTHING;
