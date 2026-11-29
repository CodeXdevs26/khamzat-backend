-- CreateEnum
CREATE TYPE "CourseStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "TextDirection" AS ENUM ('LTR', 'RTL');

-- CreateTable
CREATE TABLE "languages" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEnglish" TEXT NOT NULL,
    "nativeName" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT '',
    "direction" "TextDirection" NOT NULL DEFAULT 'LTR',
    "isTarget" BOOLEAN NOT NULL DEFAULT false,
    "isBase" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "languages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" TEXT NOT NULL,
    "targetLanguageId" TEXT NOT NULL,
    "baseLanguageId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT '',
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "sortIndex" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_courses" (
    "id" TEXT NOT NULL,
    "authId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "activeLevelId" TEXT,
    "activeChapterId" TEXT,
    "activeLessonId" TEXT,
    "activeQuestionId" TEXT,
    "lastAccessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_courses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "languages_code_key" ON "languages"("code");

-- CreateIndex
CREATE UNIQUE INDEX "courses_targetLanguageId_baseLanguageId_key" ON "courses"("targetLanguageId", "baseLanguageId");

-- CreateIndex
CREATE UNIQUE INDEX "user_courses_authId_courseId_key" ON "user_courses"("authId", "courseId");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_targetLanguageId_fkey" FOREIGN KEY ("targetLanguageId") REFERENCES "languages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_baseLanguageId_fkey" FOREIGN KEY ("baseLanguageId") REFERENCES "languages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_authId_fkey" FOREIGN KEY ("authId") REFERENCES "auth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_activeLevelId_fkey" FOREIGN KEY ("activeLevelId") REFERENCES "Level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_activeChapterId_fkey" FOREIGN KEY ("activeChapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_activeLessonId_fkey" FOREIGN KEY ("activeLessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_activeQuestionId_fkey" FOREIGN KEY ("activeQuestionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed languages (fixed ids so every environment agrees)
INSERT INTO "languages" ("id", "code", "nameEnglish", "nativeName", "icon", "direction", "isTarget", "isBase", "updatedAt") VALUES
  ('a0000001-0000-4000-8000-000000000001', 'ce', 'Chechen', 'Нохчийн', '', 'LTR', true,  false, CURRENT_TIMESTAMP),
  ('a0000001-0000-4000-8000-000000000002', 'en', 'English', 'English', '', 'LTR', false, true,  CURRENT_TIMESTAMP),
  ('a0000001-0000-4000-8000-000000000003', 'de', 'German',  'Deutsch', '', 'LTR', false, true,  CURRENT_TIMESTAMP),
  ('a0000001-0000-4000-8000-000000000004', 'ru', 'Russian', 'Русский', '', 'LTR', false, true,  CURRENT_TIMESTAMP);

-- Seed courses
INSERT INTO "courses" ("id", "targetLanguageId", "baseLanguageId", "title", "icon", "status", "sortIndex", "publishedAt", "updatedAt") VALUES
  ('c0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000002', 'Chechen',         '', 'PUBLISHED', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('c0000001-0000-4000-8000-000000000002', 'a0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000003', 'Tschetschenisch', '', 'DRAFT',     2, NULL,              CURRENT_TIMESTAMP),
  ('c0000001-0000-4000-8000-000000000003', 'a0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000004', 'Чеченский',       '', 'DRAFT',     3, NULL,              CURRENT_TIMESTAMP);

-- Level: scope by target language (all existing content is Chechen)
ALTER TABLE "Level" ADD COLUMN "targetLanguageId" TEXT;
UPDATE "Level" SET "targetLanguageId" = 'a0000001-0000-4000-8000-000000000001';
ALTER TABLE "Level" ALTER COLUMN "targetLanguageId" SET NOT NULL;
ALTER TABLE "Level" ADD COLUMN "isFree" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Level" ADD CONSTRAINT "Level_targetLanguageId_fkey" FOREIGN KEY ("targetLanguageId") REFERENCES "languages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DropIndex (global uniques become per target language)
DROP INDEX "Level_index_key";
DROP INDEX "Level_name_index_key";
DROP INDEX "Level_name_key";

-- CreateIndex
CREATE UNIQUE INDEX "Level_targetLanguageId_index_key" ON "Level"("targetLanguageId", "index");
CREATE UNIQUE INDEX "Level_targetLanguageId_name_key" ON "Level"("targetLanguageId", "name");

-- Auth tester flag
ALTER TABLE "auth" ADD COLUMN "isTester" BOOLEAN NOT NULL DEFAULT false;

-- UserProfile active course
ALTER TABLE "UserProfile" ADD COLUMN "activeCourseId" TEXT;
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_activeCourseId_fkey" FOREIGN KEY ("activeCourseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Move every learner's progress pointers into a UserCourse for Chechen / English
INSERT INTO "user_courses" ("id", "authId", "courseId", "activeLevelId", "activeChapterId", "activeLessonId", "activeQuestionId", "lastAccessedAt", "updatedAt")
SELECT gen_random_uuid()::text, up."authId", 'c0000001-0000-4000-8000-000000000001',
       up."activeLevelId", up."activeChapterId", up."activeLessonId", up."activeQuestionId",
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "UserProfile" up;

UPDATE "UserProfile" SET "activeCourseId" = 'c0000001-0000-4000-8000-000000000001';
