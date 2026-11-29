import { Prisma, TranslationEntity } from "@prisma/client";
import { attachLocalized, purgeTranslations } from "../../utils/translatable";
import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import { TAuthUser, TCourseContext } from "../../interface/global.interface";
import {
  calculatePagination,
  TPaginationOptions,
} from "../../utils/paginationCalculation";
import prisma from "../../utils/prisma";
import { assertLevelAccess, hasAccess } from "../../utils/entitlement";
import { getSettings } from "../appSetting/appSetting.service";
import { deleteFromS3, MAX_IMAGE_SIZE, uploadToS3 } from "../../utils/awss3";
import { CreateQuestionZod, UpdateQuestionZod } from "./question.validation";

type TQuestionFiles = { audio?: TFile; speakerAvatar?: TFile };

const assertAvatarSize = (files: TQuestionFiles) => {
  if (files.speakerAvatar && files.speakerAvatar.size > MAX_IMAGE_SIZE)
    throw new ApiError(400, "The speaker avatar must be 5MB or smaller");
};

// Normalises a string for whole-word matching: lower-cased, punctuation turned
// into spaces (keeping letters/numbers of any script, e.g. Chechen), collapsed
// and padded so a lookup can use space boundaries instead of substring.
const normalizeForMatch = (value: string) =>
  ` ${value
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

// Does `phrase` appear in `text` as whole word(s)? "cat" matches "cat" but not
// "category"; a multi-word phrase must appear contiguously.
const phraseInText = (text: string, phrase: string) => {
  const needle = normalizeForMatch(phrase).trim();
  if (!needle) return false;
  return normalizeForMatch(text).includes(` ${needle} `);
};

// A dialogue gap-fill is only answerable if the missing word is actually in the
// full sentence, and the line translation must not give the answer away.
const assertDialogueWord = (
  fullSentence?: string | null,
  missingWord?: string | null,
  lineTranslation?: string | null
) => {
  if (!fullSentence || !missingWord) return;
  if (!phraseInText(fullSentence, missingWord))
    throw new ApiError(
      400,
      "The missing word must appear in the full sentence"
    );
  if (lineTranslation && phraseInText(lineTranslation, missingWord))
    throw new ApiError(
      400,
      "The line translation must not contain the missing word"
    );
};

// Uploads the question's files; on a later failure `cleanup` removes them.
const uploadQuestionFiles = async (files: TQuestionFiles) => {
  const uploaded: { audio?: string; speakerAvatar?: string } = {};
  try {
    if (files.audio) uploaded.audio = await uploadToS3(files.audio);
    if (files.speakerAvatar)
      uploaded.speakerAvatar = await uploadToS3(files.speakerAvatar);
  } catch (error) {
    await cleanupFiles(uploaded);
    throw error;
  }
  return uploaded;
};

const cleanupFiles = async (urls: {
  audio?: string;
  speakerAvatar?: string;
}) => {
  await Promise.all(
    [urls.audio, urls.speakerAvatar]
      .filter((url): url is string => !!url)
      .map(url => deleteFromS3(url))
  );
};

const createQuestion = async (
  payload: CreateQuestionZod,
  files: TQuestionFiles = {}
) => {
  assertAvatarSize(files);
  const chapter = await prisma.chapter.findUnique({
    where: { id: payload.chapterId },
  });
  if (!chapter) throw new ApiError(404, "Chapter not found!");

  const lesson = await prisma.lesson.findUnique({
    where: { id: payload.lessonId },
  });
  if (!lesson) throw new ApiError(404, "Lesson not found!");

  if (
    lesson.lessonType === "SENTENCE" &&
    (!payload.sentenceInEnglish ||
      !payload.sentenceInLearningLanguage ||
      !payload.hint)
  ) {
    throw new ApiError(
      400,
      "For sentence type, sentenceInEnglish, sentenceInLearningLanguage, and hint are required"
    );
  }

  if (
    lesson.lessonType === "DIALOGUE" &&
    (!payload.fullSentence || !payload.missingWord)
  ) {
    throw new ApiError(
      400,
      "For dialogue type, fullSentence and missingWord are required"
    );
  }

  if (lesson.lessonType === "DIALOGUE")
    assertDialogueWord(
      payload.fullSentence,
      payload.missingWord,
      payload.lineTranslation
    );

  const existingWithSameIndex = await prisma.question.findFirst({
    where: {
      chapterId: payload.chapterId,
      lessonId: payload.lessonId,
      index: payload.index,
      type: lesson.lessonType,
    },
  });
  if (existingWithSameIndex)
    throw new ApiError(
      400,
      "Question with same index and type already exists!"
    );

  const uploaded = await uploadQuestionFiles(files);
  try {
    return await prisma.question.create({
      data: { ...payload, ...uploaded, type: lesson.lessonType },
    });
  } catch (error) {
    await cleanupFiles(uploaded);
    throw error;
  }
};

const getAllQuestions = async (
  options: TPaginationOptions,
  filters?: { lessonId?: string; targetLanguageId?: string },
  authUser?: TAuthUser
) => {
  // paywall: learners only read questions of levels they may open
  let premiumFilter: Prisma.QuestionWhereInput = {};
  if (authUser?.role === "USER") {
    if (filters?.lessonId) {
      const lesson = await prisma.lesson.findUnique({
        where: { id: filters.lessonId },
        select: {
          chapter: {
            select: { level: { select: { index: true, isFree: true } } },
          },
        },
      });
      if (lesson) await assertLevelAccess(authUser.id, lesson.chapter.level);
    } else {
      const settings = await getSettings();
      if (settings.paywallEnabled && !(await hasAccess(authUser.id))) {
        premiumFilter = {
          chapter: {
            level: {
              OR: [
                { isFree: true },
                { index: { lte: settings.freeLevelCount } },
              ],
            },
          },
        };
      }
    }
  }

  const { page, take, skip, sortBy, orderBy } = calculatePagination({
    page: options.page || 1,
    limit: options.limit || 7,
    sortBy: options.sortBy,
    orderBy: options.orderBy,
  });

  const where: Prisma.QuestionWhereInput = {
    AND: [premiumFilter],
    ...(filters?.lessonId ? { lessonId: filters.lessonId } : {}),
    ...(filters?.targetLanguageId
      ? { chapter: { level: { targetLanguageId: filters.targetLanguageId } } }
      : {}),
  };

  const questions = await prisma.question.findMany({
    where,
    skip,
    take,
    orderBy: sortBy && orderBy ? { [sortBy]: orderBy } : { index: "asc" },
    include: {
      chapter: { select: { id: true, name: true, index: true } },
      lesson: { select: { id: true, index: true, lessonType: true } },
    },
  });

  const total = await prisma.question.count({ where });

  return {
    meta: {
      page,
      limit: take,
      total,
    },
    questions,
  };
};

const getQuestionsByLesson = async (
  lessonId: string,
  authUser: TAuthUser,
  options: TPaginationOptions,
  course?: TCourseContext
) => {
  const isUser = authUser.role === "USER";
  if (isUser && !course)
    throw new ApiError(404, "Course not found", "", "COURSE_NOT_FOUND");
  const targetLanguageId = isUser
    ? (course as TCourseContext).targetLanguageId
    : undefined;

  const lesson = await prisma.lesson.findFirst({
    where: {
      id: lessonId,
      ...(targetLanguageId ? { chapter: { level: { targetLanguageId } } } : {}),
    },
    include: {
      chapter: {
        select: {
          id: true,
          index: true,
          levelId: true,
          level: { select: { index: true, id: true, isFree: true } },
        },
      },
    },
  });
  if (!lesson) throw new ApiError(404, "Lesson not found!");
  if (isUser) await assertLevelAccess(authUser.id, lesson.chapter.level);

  const { page, take, skip, sortBy, orderBy } = calculatePagination({
    page: options.page || 1,
    limit: options.limit || 7,
    sortBy: options.sortBy,
    orderBy: options.orderBy,
  });

  const questions = await prisma.question.findMany({
    where: {
      lessonId,
    },
    skip,
    take,
    orderBy:
      sortBy && orderBy
        ? { [sortBy]: orderBy }
        : [{ index: "asc" }, { createdAt: "asc" }],
    include: {
      lesson: { select: { id: true, index: true, lessonType: true } },
    },
  });

  const total = await prisma.question.count({
    where: { lessonId },
  });

  if (authUser.role !== "USER") {
    return {
      meta: {
        page,
        limit: take,
        total,
      },
      questions,
    };
  }

  const userCourse = await prisma.userCourse.findUnique({
    where: { id: (course as TCourseContext).userCourseId as string },
    select: {
      activeLevelId: true,
      activeChapterId: true,
      activeLessonId: true,
      activeQuestionId: true,
    },
  });

  const [
    activeLevel,
    activeChapter,
    activeLesson,
    activeQuestion,
    firstLevel,
    firstChapterOfFirstLevel,
    firstLessonOfFirstChapter,
    orderedLessonQuestions,
  ] = await Promise.all([
    userCourse?.activeLevelId
      ? prisma.level.findUnique({
          where: { id: userCourse.activeLevelId },
          select: { id: true, index: true },
        })
      : Promise.resolve(null),
    userCourse?.activeChapterId
      ? prisma.chapter.findUnique({
          where: { id: userCourse.activeChapterId },
          select: { id: true, index: true, levelId: true },
        })
      : Promise.resolve(null),
    userCourse?.activeLessonId
      ? prisma.lesson.findUnique({
          where: { id: userCourse.activeLessonId },
          select: { id: true, index: true, chapterId: true },
        })
      : Promise.resolve(null),
    userCourse?.activeQuestionId
      ? prisma.question.findUnique({
          where: { id: userCourse.activeQuestionId },
          select: { id: true, index: true, lessonId: true, chapterId: true },
        })
      : Promise.resolve(null),
    prisma.level.findFirst({
      where: { targetLanguageId },
      orderBy: { index: "asc" },
      select: { id: true },
    }),
    prisma.chapter.findFirst({
      where: { level: { targetLanguageId } },
      orderBy: [{ level: { index: "asc" } }, { index: "asc" }],
      select: { id: true, levelId: true },
    }),
    prisma.lesson.findFirst({
      where: { chapter: { level: { targetLanguageId } } },
      orderBy: [
        { chapter: { level: { index: "asc" } } },
        { chapter: { index: "asc" } },
        { index: "asc" },
      ],
      select: { id: true, chapterId: true },
    }),
    prisma.question.findMany({
      where: { lessonId },
      orderBy: [{ index: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    }),
  ]);

  const activeQuestionPosition = orderedLessonQuestions.findIndex(
    question => question.id === activeQuestion?.id
  );
  const questionPositionMap = new Map(
    orderedLessonQuestions.map((question, index) => [question.id, index])
  );

  const localizedQuestions = await attachLocalized(
    TranslationEntity.QUESTION,
    questions,
    course as TCourseContext
  );

  const result = localizedQuestions.map((question, index) => {
    let isCompleted = false;
    const questionPosition = questionPositionMap.get(question.id) ?? -1;

    if (activeQuestion && activeQuestion.lessonId === lesson.id) {
      if (
        activeQuestionPosition >= 0 &&
        questionPosition >= 0 &&
        questionPosition < activeQuestionPosition
      ) {
        isCompleted = true;
      }
    } else if (!activeLevel) {
      if (
        firstLevel?.id === lesson.chapter.level.id &&
        firstChapterOfFirstLevel?.id === lesson.chapter.id &&
        firstLessonOfFirstChapter?.id === lesson.id &&
        index === 0
      ) {
        isCompleted = false;
      }
    } else if (lesson.chapter.level.index < activeLevel.index) {
      isCompleted = true;
    } else if (activeChapter && lesson.chapter.index < activeChapter.index) {
      isCompleted = true;
    } else if (activeLesson && lesson.index < activeLesson.index) {
      isCompleted = true;
    }

    return { ...question, isCompleted };
  });

  return {
    meta: {
      page,
      limit: take,
      total,
    },
    questions: result,
  };
};

const updateQuestion = async (
  questionId: string,
  payload: UpdateQuestionZod,
  files: TQuestionFiles = {}
) => {
  assertAvatarSize(files);
  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });
  if (!question) throw new ApiError(404, "Question not found!");

  let targetType = question.type;

  if (payload.lessonId) {
    const lesson = await prisma.lesson.findUnique({
      where: { id: payload.lessonId },
    });
    if (!lesson) throw new ApiError(404, "Lesson not found!");
    targetType = lesson.lessonType;
  }

  if (payload.chapterId || payload.lessonId || payload.index) {
    const targetChapterId = payload.chapterId || question.chapterId;
    const targetLessonId = payload.lessonId || question.lessonId;
    const targetIndex = payload.index || question.index;

    const existingWithSameIndex = await prisma.question.findFirst({
      where: {
        chapterId: targetChapterId,
        lessonId: targetLessonId,
        index: targetIndex,
        type: targetType,
        id: { not: questionId },
      },
    });
    if (existingWithSameIndex)
      throw new ApiError(
        400,
        "Question with same index and type already exists!"
      );
  }

  if (payload.chapterId) {
    const chapter = await prisma.chapter.findUnique({
      where: { id: payload.chapterId },
    });
    if (!chapter) throw new ApiError(404, "Chapter not found!");
  }

  if (
    targetType === "SENTENCE" &&
    ((payload.sentenceInEnglish !== undefined && !payload.sentenceInEnglish) ||
      (payload.sentenceInLearningLanguage !== undefined &&
        !payload.sentenceInLearningLanguage) ||
      (payload.hint !== undefined && !payload.hint))
  ) {
    throw new ApiError(
      400,
      "For sentence type, sentenceInEnglish, sentenceInLearningLanguage, and hint cannot be empty"
    );
  }

  if (
    targetType === "DIALOGUE" &&
    ((payload.fullSentence !== undefined && !payload.fullSentence) ||
      (payload.missingWord !== undefined && !payload.missingWord))
  ) {
    throw new ApiError(
      400,
      "For dialogue type, fullSentence and missingWord cannot be empty"
    );
  }

  if (targetType === "DIALOGUE") {
    const effectiveFullSentence =
      payload.fullSentence !== undefined
        ? payload.fullSentence
        : question.fullSentence;
    const effectiveMissingWord =
      payload.missingWord !== undefined
        ? payload.missingWord
        : question.missingWord;
    const effectiveLineTranslation =
      payload.lineTranslation !== undefined
        ? payload.lineTranslation
        : question.lineTranslation;
    assertDialogueWord(
      effectiveFullSentence,
      effectiveMissingWord,
      effectiveLineTranslation
    );
  }

  const uploaded = await uploadQuestionFiles(files);
  let result;
  try {
    result = await prisma.question.update({
      where: { id: questionId },
      data: { ...payload, ...uploaded, type: targetType },
    });
  } catch (error) {
    await cleanupFiles(uploaded);
    throw error;
  }

  // the replaced files are no longer referenced
  await cleanupFiles({
    audio: uploaded.audio ? (question.audio ?? undefined) : undefined,
    speakerAvatar: uploaded.speakerAvatar
      ? (question.speakerAvatar ?? undefined)
      : undefined,
  });
  return result;
};

const deleteQuestion = async (questionId: string) => {
  const result = await prisma.$transaction(async tx => {
    await purgeTranslations(tx, TranslationEntity.QUESTION, [questionId]);
    return tx.question.delete({ where: { id: questionId } });
  });
  await cleanupFiles({
    audio: result.audio ?? undefined,
    speakerAvatar: result.speakerAvatar ?? undefined,
  });
  return result;
};

export const questionServices = {
  createQuestion,
  getAllQuestions,
  getQuestionsByLesson,
  updateQuestion,
  deleteQuestion,
};
