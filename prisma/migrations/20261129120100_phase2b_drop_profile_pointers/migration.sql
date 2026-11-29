-- DropForeignKey
ALTER TABLE "UserProfile" DROP CONSTRAINT "UserProfile_activeChapterId_fkey";

-- DropForeignKey
ALTER TABLE "UserProfile" DROP CONSTRAINT "UserProfile_activeLessonId_fkey";

-- DropForeignKey
ALTER TABLE "UserProfile" DROP CONSTRAINT "UserProfile_activeLevelId_fkey";

-- DropForeignKey
ALTER TABLE "UserProfile" DROP CONSTRAINT "UserProfile_activeQuestionId_fkey";

-- AlterTable
ALTER TABLE "UserProfile" DROP COLUMN "activeChapterId",
DROP COLUMN "activeLessonId",
DROP COLUMN "activeLevelId",
DROP COLUMN "activeQuestionId";
