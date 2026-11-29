import { TranslationEntity } from "@prisma/client";
import { purgeTranslations } from "../../utils/translatable";
import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import { TAuthUser, TCourseContext } from "../../interface/global.interface";
import { deleteFromS3, uploadToS3 } from "../../utils/awss3";
import prisma from "../../utils/prisma";
import { computeHasAccess, isLevelFree } from "../../utils/entitlement";
import { getSettings } from "../appSetting/appSetting.service";
import { CreateLevelZod, UpdateLevelZod } from "./level.validation";

const createLevel = async (payload: CreateLevelZod, file?: TFile) => {
  const language = await prisma.language.findUnique({
    where: { id: payload.targetLanguageId },
  });
  if (!language) throw new ApiError(404, "Target language not found!");
  if (!language.isTarget)
    throw new ApiError(400, "Language cannot be used as a target language!");

  const existingWithSameName = await prisma.level.findFirst({
    where: { name: payload.name, targetLanguageId: payload.targetLanguageId },
  });
  if (existingWithSameName)
    throw new ApiError(400, "Level name already exists!");

  const existingWithSameIndex = await prisma.level.findFirst({
    where: { index: payload.index, targetLanguageId: payload.targetLanguageId },
  });
  if (existingWithSameIndex)
    throw new ApiError(400, "Level index already exists!");

  payload.image = await uploadToS3(file as TFile);
  const result = await prisma.level.create({ data: payload });
  return result;
};

// Level names are CEFR-style codes ("A0"), so they are not translated.
const localizedLevel = <T extends { name: string }>(level: T) => ({
  ...level,
  localized: { name: level.name },
});

const getAllLevels = async (
  authUser: TAuthUser,
  course?: TCourseContext,
  targetLanguageId?: string
) => {
  if (authUser.role !== "USER") {
    return prisma.level.findMany({
      where: targetLanguageId ? { targetLanguageId } : undefined,
      orderBy: [{ targetLanguageId: "asc" }, { index: "asc" }],
    });
  }

  if (!course)
    throw new ApiError(404, "Course not found", "", "COURSE_NOT_FOUND");

  const levels = await prisma.level.findMany({
    where: { targetLanguageId: course.targetLanguageId },
    orderBy: { index: "asc" },
  });

  const userCourse = course.userCourseId
    ? await prisma.userCourse.findUnique({
        where: { id: course.userCourseId },
        select: { activeLevelId: true },
      })
    : null;
  const activeLevelId = userCourse?.activeLevelId ?? null;

  // paywall flags: access is computed once per request
  const [settings, subscription] = await Promise.all([
    getSettings(),
    prisma.subscription.findUnique({ where: { authId: authUser.id } }),
  ]);
  const access = computeHasAccess(subscription, settings);
  const withPaywall = <T extends { isFree: boolean; index: number }>(
    level: T
  ) => {
    const requiresSubscription =
      settings.paywallEnabled && !isLevelFree(level, settings);
    return {
      ...level,
      requiresSubscription,
      isPremiumLocked: requiresSubscription && !access,
    };
  };

  if (activeLevelId) {
    const activeLevelIndex = levels.findIndex(
      level => level.id === activeLevelId
    );
    const result = levels.map((level, index) => {
      if (index < activeLevelIndex) {
        return { ...localizedLevel(level), isCompleted: true, isLocked: false };
      }

      if (index === activeLevelIndex) {
        return {
          ...localizedLevel(level),
          isCompleted: false,
          isLocked: false,
        };
      }

      return { ...localizedLevel(level), isCompleted: false, isLocked: true };
    });
    return result.map(withPaywall);
  } else {
    const result = levels.map((level, index) => {
      if (index === 0)
        return {
          ...localizedLevel(level),
          isCompleted: false,
          isLocked: false,
        };
      return { ...localizedLevel(level), isCompleted: false, isLocked: true };
    });

    return result.map(withPaywall);
  }
};

const updateLevel = async (
  levelId: string,
  payload: UpdateLevelZod,
  file?: TFile
) => {
  const level = await prisma.level.findUnique({
    where: { id: levelId },
  });
  if (!level) throw new ApiError(404, "Level not found!");

  if (payload.name) {
    const existingWithSameName = await prisma.level.findFirst({
      where: {
        name: payload.name,
        targetLanguageId: level.targetLanguageId,
        id: { not: levelId },
      },
    });
    if (existingWithSameName)
      throw new ApiError(400, "Level name already exists!");
  }

  if (payload.index) {
    const existingWithSameIndex = await prisma.level.findFirst({
      where: {
        index: payload.index,
        targetLanguageId: level.targetLanguageId,
        id: { not: levelId },
      },
    });
    if (existingWithSameIndex)
      throw new ApiError(400, "Level index already exists!");
  }

  if (file) {
    payload.image = await uploadToS3(file);
  }

  const result = await prisma.level.update({
    where: { id: levelId },
    data: payload,
  });

  if (file && result.image) {
    await deleteFromS3(level.image);
  }

  return result;
};

const deleteLevel = async (levelId: string) => {
  // chapters and questions are removed by the cascade, so clean up their
  // translations in the same transaction
  const [chapters, questions] = await Promise.all([
    prisma.chapter.findMany({ where: { levelId }, select: { id: true } }),
    prisma.question.findMany({
      where: { chapter: { levelId } },
      select: { id: true },
    }),
  ]);
  const result = await prisma.$transaction(async tx => {
    await purgeTranslations(
      tx,
      TranslationEntity.CHAPTER,
      chapters.map(c => c.id)
    );
    await purgeTranslations(
      tx,
      TranslationEntity.QUESTION,
      questions.map(q => q.id)
    );
    return tx.level.delete({ where: { id: levelId } });
  });
  if (result.image) {
    await deleteFromS3(result.image);
  }
  return result;
};

export const levelServices = {
  createLevel,
  getAllLevels,
  updateLevel,
  deleteLevel,
};
