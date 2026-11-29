-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- Default settings
INSERT INTO "app_settings" ("key", "value", "updatedAt") VALUES
  ('paywallEnabled', 'false'::jsonb, CURRENT_TIMESTAMP),
  ('freeLevelCount', '0'::jsonb, CURRENT_TIMESTAMP),
  ('freeAccessCountries', '[]'::jsonb, CURRENT_TIMESTAMP),
  ('vocabUnlockTrigger', '"TOWER"'::jsonb, CURRENT_TIMESTAMP),
  ('trialReminderDaysBefore', '2'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
