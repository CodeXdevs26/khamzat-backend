import { Prisma, TranslationEntity, WordStatus } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import { TCourseContext } from "../../interface/global.interface";
import prisma from "../../utils/prisma";
import {
  decideSyncChange,
  nextWordState,
  TWordAction,
} from "../../utils/wordStatus";
import { SyncZod, VocabularyListQuery } from "./vocabulary.validation";

const maxPosition = async (
  tx: Prisma.TransactionClient,
  authId: string,
  courseId: string
) => {
  const agg = await tx.userWord.aggregate({
    where: { authId, courseId },
    _max: { position: true },
  });
  return agg._max.position ?? 0;
};

// Adds the given words to the learner Box 1, never touching existing rows
// (known, deleted or already to-learn). Returns the number inserted.
const insertWords = async (
  tx: Prisma.TransactionClient,
  authId: string,
  courseId: string,
  wordIds: string[]
) => {
  if (wordIds.length === 0) return 0;
  const start = await maxPosition(tx, authId, courseId);
  const result = await tx.userWord.createMany({
    data: wordIds.map((wordId, i) => ({
      authId,
      courseId,
      wordId,
      status: WordStatus.TO_LEARN,
      position: start + i + 1,
    })),
    skipDuplicates: true,
  });
  return result.count;
};

// Unlocks the word lists of the given towers, once per tower and user.
const unlockForLevels = async (
  authId: string,
  courseId: string,
  levelIds: string[]
) => {
  if (levelIds.length === 0) return 0;
  return prisma.$transaction(async tx => {
    const existing = await tx.userLevelUnlock.findMany({
      where: { authId, courseId, levelId: { in: levelIds } },
      select: { levelId: true },
    });
    const done = new Set(existing.map(e => e.levelId));
    const fresh = [...new Set(levelIds)].filter(id => !done.has(id));
    if (fresh.length === 0) return 0;

    const inserted = await tx.userLevelUnlock.createMany({
      data: fresh.map(levelId => ({ authId, courseId, levelId })),
      skipDuplicates: true,
    });
    if (inserted.count === 0) return 0;

    const links = await tx.levelWord.findMany({
      where: { levelId: { in: fresh } },
      orderBy: [{ level: { index: "asc" } }, { index: "asc" }],
      select: { wordId: true },
    });
    const wordIds = [...new Set(links.map(l => l.wordId))];
    return insertWords(tx, authId, courseId, wordIds);
  });
};

// Same for vocabUnlockTrigger = LESSON (words linked to the lesson).
const unlockForLessons = async (
  authId: string,
  courseId: string,
  lessonIds: string[]
) => {
  if (lessonIds.length === 0) return 0;
  return prisma.$transaction(async tx => {
    const existing = await tx.userLessonUnlock.findMany({
      where: { authId, courseId, lessonId: { in: lessonIds } },
      select: { lessonId: true },
    });
    const done = new Set(existing.map(e => e.lessonId));
    const fresh = [...new Set(lessonIds)].filter(id => !done.has(id));
    if (fresh.length === 0) return 0;

    const inserted = await tx.userLessonUnlock.createMany({
      data: fresh.map(lessonId => ({ authId, courseId, lessonId })),
      skipDuplicates: true,
    });
    if (inserted.count === 0) return 0;

    const links = await tx.levelWord.findMany({
      where: { lessonId: { in: fresh } },
      orderBy: [{ level: { index: "asc" } }, { index: "asc" }],
      select: { wordId: true },
    });
    const wordIds = [...new Set(links.map(l => l.wordId))];
    return insertWords(tx, authId, courseId, wordIds);
  });
};

const getSummary = async (authId: string, course: TCourseContext) => {
  const groups = await prisma.userWord.groupBy({
    by: ["status"],
    where: { authId, courseId: course.id },
    _count: { _all: true },
  });
  const count = (status: WordStatus) =>
    groups.find(g => g.status === status)?._count._all ?? 0;
  return {
    toLearn: count(WordStatus.TO_LEARN),
    known: count(WordStatus.KNOWN),
  };
};

// Base-language translations of words (English base: none, English is used).
const loadLocalized = async (course: TCourseContext, wordIds: string[]) => {
  if (course.baseLanguageCode === "en" || wordIds.length === 0)
    return new Map<string, string>();
  const rows = await prisma.translation.findMany({
    where: {
      languageId: course.baseLanguageId,
      entityType: TranslationEntity.WORD,
      field: "translation",
      entityId: { in: wordIds },
    },
    select: { entityId: true, value: true },
  });
  return new Map(
    rows.filter(r => r.value.trim() !== "").map(r => [r.entityId, r.value])
  );
};

type TUserWordWithWord = Prisma.UserWordGetPayload<{
  include: { word: true };
}>;

const toItems = async (course: TCourseContext, rows: TUserWordWithWord[]) => {
  const localized = await loadLocalized(
    course,
    rows.map(r => r.wordId)
  );
  return rows.map(r => {
    const translated = localized.get(r.wordId);
    return {
      id: r.wordId,
      text: r.word.text,
      translation: translated ?? r.word.translation,
      translationIsFallback: course.baseLanguageCode !== "en" && !translated,
      audio: r.word.audio,
      status: r.status,
      position: r.position,
    };
  });
};

// Search matches the word text, the English translation and, for a
// non-English base language, the localised translation.
const getWords = async (
  authId: string,
  course: TCourseContext,
  query: VocabularyListQuery
) => {
  const { box, search, page, limit } = query;
  const status = box as WordStatus;

  let searchFilter: Prisma.UserWordWhereInput = {};
  if (search) {
    const localizedMatches =
      course.baseLanguageCode === "en"
        ? []
        : await prisma.translation.findMany({
            where: {
              languageId: course.baseLanguageId,
              entityType: TranslationEntity.WORD,
              field: "translation",
              value: { contains: search, mode: "insensitive" },
            },
            select: { entityId: true },
          });
    searchFilter = {
      word: {
        OR: [
          { text: { contains: search, mode: "insensitive" } },
          { translation: { contains: search, mode: "insensitive" } },
          ...(localizedMatches.length > 0
            ? [{ id: { in: localizedMatches.map(m => m.entityId) } }]
            : []),
        ],
      },
    };
  }

  const where: Prisma.UserWordWhereInput = {
    authId,
    courseId: course.id,
    status,
    ...searchFilter,
  };

  const [total, rows] = await Promise.all([
    prisma.userWord.count({ where }),
    prisma.userWord.findMany({
      where,
      include: { word: true },
      orderBy:
        status === WordStatus.TO_LEARN
          ? [{ position: "asc" }, { id: "asc" }]
          : [{ updatedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return { meta: { page, limit, total }, items: await toItems(course, rows) };
};

const updateWord = async (
  authId: string,
  course: TCourseContext,
  wordId: string,
  action: TWordAction
) =>
  prisma.$transaction(async tx => {
    const row = await tx.userWord.findUnique({
      where: {
        authId_courseId_wordId: { authId, courseId: course.id, wordId },
      },
    });
    if (!row)
      throw new ApiError(
        404,
        "This word is not in your vocabulary",
        "",
        "WORD_NOT_UNLOCKED"
      );

    const next = nextWordState(row.status, action);
    if (!next)
      throw new ApiError(409, "This word was deleted", "", "WORD_DELETED");

    const position = next.moveToEnd
      ? (await maxPosition(tx, authId, course.id)) + 1
      : row.position;
    const updated = await tx.userWord.update({
      where: { id: row.id },
      data: { status: next.status, position },
    });
    return { id: wordId, status: updated.status, position: updated.position };
  });

const sync = async (
  authId: string,
  course: TCourseContext,
  changes: SyncZod["changes"]
) => {
  // the last change per word wins when it is repeated
  const byWord = new Map(changes.map(c => [c.wordId, c]));

  await prisma.$transaction(async tx => {
    const rows = await tx.userWord.findMany({
      where: {
        authId,
        courseId: course.id,
        wordId: { in: [...byWord.keys()] },
      },
    });
    let position = await maxPosition(tx, authId, course.id);

    for (const row of rows) {
      const change = byWord.get(row.wordId);
      if (!change) continue;
      const decision = decideSyncChange(row, {
        status: change.status,
        clientUpdatedAt: change.clientUpdatedAt,
      });
      if (!decision.apply) continue;
      if (decision.moveToEnd) position += 1;
      await tx.userWord.update({
        where: { id: row.id },
        data: {
          status: decision.status,
          ...(decision.moveToEnd ? { position } : {}),
        },
      });
    }
  });

  const rows = await prisma.userWord.findMany({
    where: {
      authId,
      courseId: course.id,
      wordId: { in: [...byWord.keys()] },
    },
    include: { word: true },
  });
  return { items: await toItems(course, rows) };
};

export const vocabularyServices = {
  unlockForLevels,
  unlockForLessons,
  getSummary,
  getWords,
  updateWord,
  sync,
};
