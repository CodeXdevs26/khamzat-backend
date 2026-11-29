-- CreateEnum
CREATE TYPE "WordStatus" AS ENUM ('TO_LEARN', 'KNOWN', 'DELETED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationModelType" ADD VALUE 'Vocabulary';
ALTER TYPE "NotificationModelType" ADD VALUE 'Course';
ALTER TYPE "NotificationModelType" ADD VALUE 'Subscription';

-- CreateTable
CREATE TABLE "words" (
    "id" TEXT NOT NULL,
    "targetLanguageId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "normalizedText" TEXT NOT NULL,
    "translation" TEXT NOT NULL,
    "audio" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "words_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "level_words" (
    "levelId" TEXT NOT NULL,
    "wordId" TEXT NOT NULL,
    "lessonId" TEXT,
    "index" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "level_words_pkey" PRIMARY KEY ("levelId","wordId")
);

-- CreateTable
CREATE TABLE "user_words" (
    "id" TEXT NOT NULL,
    "authId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "wordId" TEXT NOT NULL,
    "status" "WordStatus" NOT NULL DEFAULT 'TO_LEARN',
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_words_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_level_unlocks" (
    "authId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_level_unlocks_pkey" PRIMARY KEY ("authId","courseId","levelId")
);

-- CreateTable
CREATE TABLE "user_lesson_unlocks" (
    "authId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_lesson_unlocks_pkey" PRIMARY KEY ("authId","courseId","lessonId")
);

-- CreateIndex
CREATE UNIQUE INDEX "words_targetLanguageId_normalizedText_key" ON "words"("targetLanguageId", "normalizedText");

-- CreateIndex
CREATE INDEX "level_words_wordId_idx" ON "level_words"("wordId");

-- CreateIndex
CREATE INDEX "user_words_authId_courseId_status_idx" ON "user_words"("authId", "courseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "user_words_authId_courseId_wordId_key" ON "user_words"("authId", "courseId", "wordId");

-- AddForeignKey
ALTER TABLE "words" ADD CONSTRAINT "words_targetLanguageId_fkey" FOREIGN KEY ("targetLanguageId") REFERENCES "languages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "level_words" ADD CONSTRAINT "level_words_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "Level"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "level_words" ADD CONSTRAINT "level_words_wordId_fkey" FOREIGN KEY ("wordId") REFERENCES "words"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "level_words" ADD CONSTRAINT "level_words_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_words" ADD CONSTRAINT "user_words_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_words" ADD CONSTRAINT "user_words_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_words" ADD CONSTRAINT "user_words_wordId_fkey" FOREIGN KEY ("wordId") REFERENCES "words"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_level_unlocks" ADD CONSTRAINT "user_level_unlocks_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_level_unlocks" ADD CONSTRAINT "user_level_unlocks_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_level_unlocks" ADD CONSTRAINT "user_level_unlocks_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "Level"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_lesson_unlocks" ADD CONSTRAINT "user_lesson_unlocks_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_lesson_unlocks" ADD CONSTRAINT "user_lesson_unlocks_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_lesson_unlocks" ADD CONSTRAINT "user_lesson_unlocks_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Seed: texts of the vocabulary-unlocked push (idempotent)
INSERT INTO "ui_strings" ("id", "key", "english", "description", "group", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'push.vocabularyUnlocked.title', '{count} new words in your vocabulary', 'Push title when words are unlocked. Placeholder: {count}', 'push', now(), now()),
  (gen_random_uuid()::text, 'push.vocabularyUnlocked.body', 'Open Vocabulary to start learning them.', 'Push body when words are unlocked', 'push', now(), now())
ON CONFLICT ("key") DO NOTHING;
