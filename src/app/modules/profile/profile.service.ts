import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import { deleteFromS3, uploadToS3 } from "../../utils/awss3";
import { NotificationModelType } from "@prisma/client";
import prisma from "../../utils/prisma";
import { sendNotification } from "../../utils/sendNotification";
import { t } from "../../utils/uiText";
import { getSettings } from "../appSetting/appSetting.service";
import { getSubscriptionSummary } from "../subscription/subscription.service";
import { vocabularyServices } from "../vocabulary/vocabulary.service";
import { TCourseContext } from "../../interface/global.interface";
import { TUpdateProfile } from "./profile.validation";

const findFirstChapterByLevelId = async (levelId: string) => {
  const chapter = await prisma.chapter.findFirst({
    where: { levelId },
    orderBy: { index: "asc" },
  });

  if (!chapter) throw new ApiError(404, "Next chapter not found!");
  return chapter;
};

const findFirstLessonByChapterId = async (chapterId: string) => {
  const lesson = await prisma.lesson.findFirst({
    where: { chapterId },
    orderBy: [{ index: "asc" }, { lessonType: "asc" }],
  });

  if (!lesson) throw new ApiError(404, "Next lesson not found!");
  return lesson;
};

const findFirstQuestionByLessonId = async (
  lessonId: string,
  chapterId: string
) => {
  const question = await prisma.question.findFirst({
    where: { lessonId, chapterId },
    orderBy: [{ index: "asc" }, { createdAt: "asc" }],
  });

  if (!question) throw new ApiError(404, "Next question not found!");
  return question;
};

type TProgressPointers = {
  activeLevelId: string | null;
  activeChapterId: string | null;
  activeLessonId: string | null;
};

const getUserCourseId = (course: TCourseContext) => {
  if (!course.userCourseId)
    throw new ApiError(403, "Not enrolled in this course", "", "NOT_ENROLLED");
  return course.userCourseId;
};

// Progress responses keep the legacy UserProfile shape (profile fields plus the
// four pointers of the active course) so older app versions keep working.
const toProgressResponse = async (
  userCourse: {
    authId: string;
    courseId: string;
    activeLevelId: string | null;
    activeChapterId: string | null;
    activeLessonId: string | null;
    activeQuestionId: string | null;
  },
  unlockedWords = 0
) => {
  const profile = await prisma.userProfile.findUnique({
    where: { authId: userCourse.authId },
  });
  return {
    ...profile,
    courseId: userCourse.courseId,
    activeLevelId: userCourse.activeLevelId,
    activeChapterId: userCourse.activeChapterId,
    activeLessonId: userCourse.activeLessonId,
    activeQuestionId: userCourse.activeQuestionId,
    unlockedWords,
  };
};

const getProgressPointers = async (
  userCourseId: string
): Promise<TProgressPointers> => {
  const userCourse = await prisma.userCourse.findUnique({
    where: { id: userCourseId },
    select: {
      activeLevelId: true,
      activeChapterId: true,
      activeLessonId: true,
    },
  });
  return {
    activeLevelId: userCourse?.activeLevelId ?? null,
    activeChapterId: userCourse?.activeChapterId ?? null,
    activeLessonId: userCourse?.activeLessonId ?? null,
  };
};

// Content of another target language is invisible to this course.
const assertInCourse = (
  course: TCourseContext,
  targetLanguageId: string,
  message: string
) => {
  if (targetLanguageId !== course.targetLanguageId)
    throw new ApiError(404, message);
};

// Level unlocked wins over chapter completed, so one advance sends one push.
const notifyProgressChange = async (
  userId: string,
  baseLanguageId: string,
  before: TProgressPointers,
  after: TProgressPointers
) => {
  if (after.activeLevelId && after.activeLevelId !== before.activeLevelId) {
    const level = await prisma.level.findUnique({
      where: { id: after.activeLevelId },
      select: { id: true, name: true, index: true },
    });
    if (!level) return;
    void sendNotification({
      receiverId: userId,
      message: await t(baseLanguageId, "push.levelUnlocked.title", {
        index: level.index,
      }),
      description: await t(baseLanguageId, "push.levelUnlocked.body", {
        name: level.name,
      }),
      modelType: NotificationModelType.Level,
      referenceId: level.id,
    });
    return;
  }

  if (
    after.activeChapterId &&
    after.activeChapterId !== before.activeChapterId
  ) {
    const chapter = await prisma.chapter.findUnique({
      where: { id: after.activeChapterId },
      select: { id: true, name: true, index: true },
    });
    if (!chapter) return;
    void sendNotification({
      receiverId: userId,
      message: await t(baseLanguageId, "push.chapterCompleted.title"),
      description: await t(baseLanguageId, "push.chapterCompleted.body", {
        index: chapter.index,
        name: chapter.name,
      }),
      modelType: NotificationModelType.Chapter,
      referenceId: chapter.id,
    });
  }
};

// Lessons ordered by (tower, chapter, lesson) position.
const lessonPosition = (lesson: {
  index: number;
  chapter: { index: number; level: { index: number } };
}) => [lesson.chapter.level.index, lesson.chapter.index, lesson.index];

const comparePosition = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] as number) - (b[i] as number);
    if (diff !== 0) return diff;
  }
  return 0;
};

// D13: a forward move completes the towers (or lessons) it passes. Unlocks
// their words once, sends one push, and returns how many words were added.
// Never throws: a failed unlock must not fail the progress call.
const unlockVocabulary = async (
  userId: string,
  course: TCourseContext,
  before: TProgressPointers,
  after: TProgressPointers
) => {
  try {
    const { vocabUnlockTrigger } = await getSettings();
    let count = 0;

    if (vocabUnlockTrigger === "TOWER") {
      if (
        !before.activeLevelId ||
        !after.activeLevelId ||
        before.activeLevelId === after.activeLevelId
      )
        return 0;
      const [oldLevel, newLevel] = await Promise.all([
        prisma.level.findUnique({ where: { id: before.activeLevelId } }),
        prisma.level.findUnique({ where: { id: after.activeLevelId } }),
      ]);
      if (
        !oldLevel ||
        !newLevel ||
        oldLevel.targetLanguageId !== newLevel.targetLanguageId ||
        newLevel.index <= oldLevel.index
      )
        return 0;
      const passed = await prisma.level.findMany({
        where: {
          targetLanguageId: newLevel.targetLanguageId,
          index: { gte: oldLevel.index, lt: newLevel.index },
        },
        select: { id: true },
      });
      count = await vocabularyServices.unlockForLevels(
        userId,
        course.id,
        passed.map(l => l.id)
      );
    } else {
      if (
        !before.activeLessonId ||
        !after.activeLessonId ||
        before.activeLessonId === after.activeLessonId
      )
        return 0;
      const include = {
        chapter: {
          select: { index: true, level: { select: { index: true } } },
        },
      };
      const [oldLesson, newLesson] = await Promise.all([
        prisma.lesson.findUnique({
          where: { id: before.activeLessonId },
          include,
        }),
        prisma.lesson.findUnique({
          where: { id: after.activeLessonId },
          include,
        }),
      ]);
      if (!oldLesson || !newLesson) return 0;
      const from = lessonPosition(oldLesson);
      const to = lessonPosition(newLesson);
      if (comparePosition(to, from) <= 0) return 0;

      const lessons = await prisma.lesson.findMany({
        where: {
          chapter: { level: { targetLanguageId: course.targetLanguageId } },
        },
        include,
      });
      const passed = lessons.filter(
        l =>
          comparePosition(lessonPosition(l), from) >= 0 &&
          comparePosition(lessonPosition(l), to) < 0
      );
      count = await vocabularyServices.unlockForLessons(
        userId,
        course.id,
        passed.map(l => l.id)
      );
    }

    if (count > 0) {
      void (async () =>
        sendNotification({
          receiverId: userId,
          message: await t(
            course.baseLanguageId,
            "push.vocabularyUnlocked.title",
            { count }
          ),
          description: await t(
            course.baseLanguageId,
            "push.vocabularyUnlocked.body"
          ),
          modelType: NotificationModelType.Vocabulary,
          referenceId: course.id,
          courseId: course.id,
        }))().catch(() => undefined);
    }
    return count;
  } catch (error) {
    console.error(
      "Vocabulary unlock failed:",
      error instanceof Error ? error.message : error
    );
    return 0;
  }
};

const getProfile = async (userId: string) => {
  const [profile, userProfile] = await Promise.all([
    prisma.profile.findUnique({
      where: { authId: userId },
      include: {
        auth: {
          select: {
            email: true,
            status: true,
            role: true,
          },
        },
      },
    }),
    prisma.userProfile.findUnique({
      where: { authId: userId },
      select: {
        activeCourse: {
          include: { targetLanguage: true, baseLanguage: true },
        },
      },
    }),
  ]);

  if (!profile) throw new ApiError(404, "Profile not found!");

  // additive: the learner's active course (null for admins and new accounts)
  return {
    ...profile,
    activeCourse: userProfile?.activeCourse ?? null,
    subscription: await getSubscriptionSummary(userId),
  };
};

const updateProfile = async (
  userId: string,
  payload: TUpdateProfile,
  file?: TFile
) => {
  const profile = await prisma.profile.findUnique({
    where: { authId: userId },
  });

  if (!profile) throw new ApiError(404, "Profile not found!");

  if (file) {
    payload.image = await uploadToS3(file);
  }

  const result = await prisma.profile.update({
    where: { authId: userId },
    data: payload,
  });

  if (result && file) {
    await deleteFromS3(profile.image);
  }

  return result;
};

const updateActiveLevel = async (userId: string, course: TCourseContext) => {
  const userCourseId = getUserCourseId(course);
  const userCourse = await prisma.userCourse.findUnique({
    where: { id: userCourseId },
    select: { activeLevelId: true },
  });

  if (!userCourse?.activeLevelId) {
    throw new ApiError(404, "No active level found for this user!");
  }

  const currentLevel = await prisma.level.findFirstOrThrow({
    where: {
      id: userCourse.activeLevelId,
      targetLanguageId: course.targetLanguageId,
    },
  });
  const nextLevel = await prisma.level.findFirstOrThrow({
    where: {
      targetLanguageId: course.targetLanguageId,
      index: currentLevel.index + 1,
    },
  });
  const before = await getProgressPointers(userCourseId);
  const result = await prisma.userCourse.update({
    where: { id: userCourseId },
    data: { activeLevelId: nextLevel.id },
  });
  void notifyProgressChange(
    userId,
    course.baseLanguageId,
    before,
    result
  ).catch(() => undefined);
  const unlockedWords = await unlockVocabulary(userId, course, before, result);
  return toProgressResponse(result, unlockedWords);
};

const updateActiveChapter = async (
  userId: string,
  course: TCourseContext,
  chapterId: string
) => {
  const userCourseId = getUserCourseId(course);
  const currentChapter = await prisma.chapter.findUniqueOrThrow({
    where: { id: chapterId },
    include: {
      level: {
        select: {
          id: true,
          index: true,
          targetLanguageId: true,
        },
      },
    },
  });
  assertInCourse(
    course,
    currentChapter.level.targetLanguageId,
    "Chapter not found!"
  );

  let nextChapter = await prisma.chapter.findFirst({
    where: {
      levelId: currentChapter.levelId,
      index: { gt: currentChapter.index },
    },
    orderBy: { index: "asc" },
  });

  let nextLevelId = currentChapter.levelId;

  if (!nextChapter) {
    const nextLevel = await prisma.level.findFirst({
      where: {
        targetLanguageId: course.targetLanguageId,
        index: { gt: currentChapter.level.index },
      },
      orderBy: { index: "asc" },
    });

    if (!nextLevel) throw new ApiError(404, "Next chapter not found!");

    nextLevelId = nextLevel.id;
    nextChapter = await findFirstChapterByLevelId(nextLevel.id);
  }

  const before = await getProgressPointers(userCourseId);
  const result = await prisma.userCourse.update({
    where: { id: userCourseId },
    data: {
      activeLevelId: nextLevelId,
      activeChapterId: nextChapter.id,
    },
  });
  void notifyProgressChange(
    userId,
    course.baseLanguageId,
    before,
    result
  ).catch(() => undefined);
  const unlockedWords = await unlockVocabulary(userId, course, before, result);
  return toProgressResponse(result, unlockedWords);
};

const updateActiveLesson = async (
  userId: string,
  course: TCourseContext,
  lessonId: string
) => {
  const userCourseId = getUserCourseId(course);
  const currentLesson = await prisma.lesson.findUniqueOrThrow({
    where: { id: lessonId },
    include: {
      chapter: {
        include: {
          level: {
            select: {
              id: true,
              index: true,
              targetLanguageId: true,
            },
          },
        },
      },
    },
  });
  assertInCourse(
    course,
    currentLesson.chapter.level.targetLanguageId,
    "Lesson not found!"
  );

  let nextLesson = await prisma.lesson.findFirst({
    where: {
      chapterId: currentLesson.chapterId,
      index: { gt: currentLesson.index },
    },
    orderBy: [{ index: "asc" }, { lessonType: "asc" }],
  });

  let nextChapterId = currentLesson.chapterId;
  let nextLevelId = currentLesson.chapter.levelId;

  if (!nextLesson) {
    let nextChapter = await prisma.chapter.findFirst({
      where: {
        levelId: currentLesson.chapter.levelId,
        index: { gt: currentLesson.chapter.index },
      },
      orderBy: { index: "asc" },
    });

    if (!nextChapter) {
      const nextLevel = await prisma.level.findFirst({
        where: {
          targetLanguageId: course.targetLanguageId,
          index: { gt: currentLesson.chapter.level.index },
        },
        orderBy: { index: "asc" },
      });

      if (!nextLevel) throw new ApiError(404, "Next lesson not found!");

      nextLevelId = nextLevel.id;
      nextChapter = await findFirstChapterByLevelId(nextLevel.id);
    }

    nextChapterId = nextChapter.id;
    nextLevelId = nextChapter.levelId;
    nextLesson = await findFirstLessonByChapterId(nextChapter.id);
  }

  const before = await getProgressPointers(userCourseId);
  const result = await prisma.userCourse.update({
    where: { id: userCourseId },
    data: {
      activeLevelId: nextLevelId,
      activeChapterId: nextChapterId,
      activeLessonId: nextLesson.id,
    },
  });
  void notifyProgressChange(
    userId,
    course.baseLanguageId,
    before,
    result
  ).catch(() => undefined);
  const unlockedWords = await unlockVocabulary(userId, course, before, result);
  return toProgressResponse(result, unlockedWords);
};

const updateActiveQuestion = async (
  userId: string,
  course: TCourseContext,
  questionId: string
) => {
  const userCourseId = getUserCourseId(course);
  const currentQuestion = await prisma.question.findUniqueOrThrow({
    where: { id: questionId },
    include: {
      lesson: {
        include: {
          chapter: {
            include: {
              level: {
                select: {
                  id: true,
                  index: true,
                  targetLanguageId: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!currentQuestion.lessonId) {
    throw new ApiError(
      404,
      "Current question is not associated with a lesson!"
    );
  }
  if (currentQuestion.lesson) {
    assertInCourse(
      course,
      currentQuestion.lesson.chapter.level.targetLanguageId,
      "Question not found!"
    );
  }

  const questions = await prisma.question.findMany({
    where: {
      chapterId: currentQuestion.chapterId,
      lessonId: currentQuestion.lessonId,
    },
    orderBy: [{ index: "asc" }, { createdAt: "asc" }],
  });

  const currentQuestionIndex = questions.findIndex(
    question => question.id === questionId
  );
  let nextQuestion = questions[currentQuestionIndex + 1];
  let nextLessonId = currentQuestion.lessonId;
  let nextChapterId = currentQuestion.chapterId;
  let nextLevelId = currentQuestion.lesson?.chapter.levelId;

  if (!nextQuestion) {
    let nextLesson = await prisma.lesson.findFirst({
      where: {
        chapterId: currentQuestion.chapterId,
        index: { gt: currentQuestion.lesson?.index },
      },
      orderBy: [{ index: "asc" }, { lessonType: "asc" }],
    });

    let nextChapter = currentQuestion.lesson?.chapter ?? null;

    if (!nextLesson) {
      nextChapter = await prisma.chapter.findFirst({
        where: {
          levelId: currentQuestion.lesson?.chapter.levelId,
          index: { gt: currentQuestion.lesson?.chapter.index },
        },
        orderBy: { index: "asc" },
        include: {
          level: {
            select: {
              id: true,
              index: true,
              targetLanguageId: true,
            },
          },
        },
      });

      if (!nextChapter) {
        const nextLevel = await prisma.level.findFirst({
          where: {
            targetLanguageId: course.targetLanguageId,
            index: { gt: currentQuestion.lesson?.chapter.level.index },
          },
          orderBy: { index: "asc" },
        });

        if (!nextLevel) throw new ApiError(404, "Next question not found!");

        nextLevelId = nextLevel.id;
        nextChapter = await prisma.chapter.findFirst({
          where: { levelId: nextLevel.id },
          orderBy: { index: "asc" },
          include: {
            level: {
              select: {
                id: true,
                index: true,
                targetLanguageId: true,
              },
            },
          },
        });

        if (!nextChapter) throw new ApiError(404, "Next question not found!");
      } else {
        nextLevelId = nextChapter.levelId;
      }

      nextLesson = await findFirstLessonByChapterId(nextChapter.id);
    }

    nextLessonId = nextLesson.id;
    nextChapterId = nextLesson.chapterId;
    nextQuestion = await findFirstQuestionByLessonId(
      nextLesson.id,
      nextLesson.chapterId
    );
  }

  const before = await getProgressPointers(userCourseId);
  const result = await prisma.userCourse.update({
    where: { id: userCourseId },
    data: {
      activeLevelId: nextLevelId,
      activeChapterId: nextChapterId,
      activeLessonId: nextLessonId,
      activeQuestionId: nextQuestion.id,
    },
  });
  void notifyProgressChange(
    userId,
    course.baseLanguageId,
    before,
    result
  ).catch(() => undefined);
  const unlockedWords = await unlockVocabulary(userId, course, before, result);
  return toProgressResponse(result, unlockedWords);
};

const resetLevel = async (course: TCourseContext) => {
  const userCourseId = getUserCourseId(course);
  const firstLevel = await prisma.level.findFirst({
    where: { targetLanguageId: course.targetLanguageId },
    orderBy: { index: "asc" },
  });
  if (!firstLevel) throw new ApiError(404, "No level found!");

  const firstChapter = await prisma.chapter.findFirst({
    where: { levelId: firstLevel.id },
    orderBy: { index: "asc" },
  });
  if (!firstChapter) throw new ApiError(404, "No chapter found!");

  const firstLesson = await prisma.lesson.findFirst({
    where: { chapterId: firstChapter.id },
    orderBy: [{ index: "asc" }, { lessonType: "asc" }],
  });
  if (!firstLesson) throw new ApiError(404, "No lesson found!");

  const firstQuestion = await prisma.question.findFirst({
    where: {
      chapterId: firstChapter.id,
      lessonId: firstLesson.id,
    },
    orderBy: [{ index: "asc" }, { createdAt: "asc" }],
  });
  if (!firstQuestion) throw new ApiError(404, "No question found!");

  const result = await prisma.userCourse.update({
    where: { id: userCourseId },
    data: {
      activeLevelId: firstLevel.id,
      activeChapterId: firstChapter.id,
      activeLessonId: firstLesson.id,
      activeQuestionId: firstQuestion.id,
    },
  });

  return toProgressResponse(result);
};

export const profileServices = {
  getProfile,
  updateProfile,
  updateActiveLevel,
  updateActiveChapter,
  updateActiveLesson,
  updateActiveQuestion,
  resetLevel,
};
