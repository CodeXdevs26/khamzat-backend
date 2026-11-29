-- CreateEnum
CREATE TYPE "TranslationEntity" AS ENUM ('CHAPTER', 'QUESTION', 'WORD', 'UI_STRING');

-- CreateTable
CREATE TABLE "translations" (
    "id" TEXT NOT NULL,
    "languageId" TEXT NOT NULL,
    "entityType" "TranslationEntity" NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ui_strings" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "english" TEXT NOT NULL,
    "description" TEXT,
    "group" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ui_strings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "translations_entityType_entityId_idx" ON "translations"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "translations_languageId_entityType_entityId_field_key" ON "translations"("languageId", "entityType", "entityId", "field");

-- CreateIndex
CREATE UNIQUE INDEX "ui_strings_key_key" ON "ui_strings"("key");

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "languages"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Seed: texts of the localised push notifications (idempotent)
INSERT INTO "ui_strings" ("id", "key", "english", "description", "group", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'push.levelUnlocked.title', 'Level {index} unlocked!', 'Push title when a level is unlocked. Placeholder: {index}', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.levelUnlocked.body', '{name} is now open.', 'Push body when a level is unlocked. Placeholder: {name}', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.chapterCompleted.title', 'Chapter completed!', 'Push title when a chapter is completed', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.chapterCompleted.body', 'Chapter {index}: {name} is unlocked.', 'Push body when a chapter is completed. Placeholders: {index}, {name}', 'push', now(), now())
ON CONFLICT ("key") DO NOTHING;
