-- Seed: one-day variant of the trial-reminder push title (idempotent)
INSERT INTO "ui_strings" ("id", "key", "english", "description", "group", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'push.trialEnding.titleTomorrow', 'Your free trial ends tomorrow', 'Push title when the trial ends within one day', 'push', now(), now())
ON CONFLICT ("key") DO NOTHING;
