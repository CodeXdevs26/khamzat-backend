import { Prisma, TranslationEntity } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import config from "../../config";
import { TFile } from "../../interface/file.interface";
import { deleteFromS3, uploadToS3 } from "../../utils/awss3";
import { normalizeText } from "../../utils/normalizeText";
import prisma from "../../utils/prisma";
import { purgeTranslations } from "../../utils/translatable";
import { CsvFormatError } from "../../utils/translationCsv";
import { buildWordCsv, parseWordCsv } from "../../utils/wordCsv";
import {
  CreateWordZod,
  UpdateWordZod,
  WordExportQuery,
  WordListQuery,
} from "./word.validation";

const wordInclude = {
  levelWords: {
    orderBy: { level: { index: "asc" } },
    select: {
      lessonId: true,
      level: { select: { id: true, name: true, index: true } },
    },
  },
} satisfies Prisma.WordInclude;

type TWordWithLevels = Prisma.WordGetPayload<{ include: typeof wordInclude }>;

// Files this API uploaded live under the bucket's base URL; an imported
// `audio_url` may point anywhere and is never deleted from S3.
const deleteOwnFile = async (url: string | null | undefined) => {
  const base = config.aws.s3BaseUrl as string | undefined;
  if (url && base && url.startsWith(base)) await deleteFromS3(url);
};

// Non-English base languages of the courses teaching the given languages.
const findBaseLanguages = (targetLanguageIds: string[]) =>
  prisma.language.findMany({
    where: {
      code: { not: "en" },
      baseCourses: { some: { targetLanguageId: { in: targetLanguageIds } } },
    },
    select: {
      id: true,
      code: true,
      baseCourses: {
        where: { targetLanguageId: { in: targetLanguageIds } },
        select: { targetLanguageId: true },
      },
    },
    orderBy: { code: "asc" },
  });

const toWordDto = (
  word: TWordWithLevels,
  missingLanguages: string[] | undefined
) => {
  const { levelWords, ...rest } = word;
  return {
    ...rest,
    levels: levelWords.map(l => l.level),
    lessonIds: [
      ...new Set(
        levelWords.map(l => l.lessonId).filter((id): id is string => !!id)
      ),
    ],
    ...(missingLanguages ? { missingLanguages } : {}),
  };
};

// Codes of the base languages that have no translation of each word.
const withMissingLanguages = async (words: TWordWithLevels[]) => {
  if (words.length === 0) return [];
  const targetIds = [...new Set(words.map(w => w.targetLanguageId))];
  const [languages, rows] = await Promise.all([
    findBaseLanguages(targetIds),
    prisma.translation.findMany({
      where: {
        entityType: TranslationEntity.WORD,
        field: "translation",
        entityId: { in: words.map(w => w.id) },
        value: { not: "" },
      },
      select: { entityId: true, languageId: true },
    }),
  ]);
  const translated = new Set(rows.map(r => `${r.entityId}:${r.languageId}`));

  return words.map(word =>
    toWordDto(
      word,
      languages
        .filter(l =>
          l.baseCourses.some(c => c.targetLanguageId === word.targetLanguageId)
        )
        .filter(l => !translated.has(`${word.id}:${l.id}`))
        .map(l => l.code)
    )
  );
};

const getWords = async (query: WordListQuery) => {
  const { page, limit, search } = query;
  const where: Prisma.WordWhereInput = {
    ...(query.targetLanguageId
      ? { targetLanguageId: query.targetLanguageId }
      : {}),
    ...(query.levelId
      ? { levelWords: { some: { levelId: query.levelId } } }
      : {}),
    ...(search
      ? {
          OR: [
            { text: { contains: search, mode: "insensitive" } },
            { normalizedText: { contains: normalizeText(search) } },
            { translation: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, words] = await Promise.all([
    prisma.word.count({ where }),
    prisma.word.findMany({
      where,
      include: wordInclude,
      orderBy: [{ normalizedText: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    meta: { page, limit, total },
    items: await withMissingLanguages(words),
  };
};

const getWordDto = async (id: string) => {
  const word = await prisma.word.findUniqueOrThrow({
    where: { id },
    include: wordInclude,
  });
  return (await withMissingLanguages([word]))[0];
};

// The levels must exist and belong to the target language; the lesson must
// belong to one of them. Returns the level id the lesson lives in.
const validateLinks = async (
  targetLanguageId: string,
  levelIds: string[],
  lessonId?: string | null
) => {
  const unique = [...new Set(levelIds)];
  const levels = await prisma.level.findMany({
    where: { id: { in: unique }, targetLanguageId },
    select: { id: true },
  });
  if (levels.length !== unique.length)
    throw new ApiError(
      400,
      "Every tower must exist and belong to the word's target language",
      "",
      "INVALID_LEVELS"
    );

  if (!lessonId) return { levelIds: unique, lessonLevelId: null };
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { chapter: { select: { levelId: true } } },
  });
  if (!lesson || !unique.includes(lesson.chapter.levelId))
    throw new ApiError(
      400,
      "The lesson must belong to one of the selected towers",
      "",
      "INVALID_LESSON"
    );
  return { levelIds: unique, lessonLevelId: lesson.chapter.levelId };
};

const assertNoDuplicate = async (
  targetLanguageId: string,
  normalizedText: string,
  exceptId?: string
) => {
  const existing = await prisma.word.findUnique({
    where: {
      targetLanguageId_normalizedText: { targetLanguageId, normalizedText },
    },
    select: { id: true, text: true },
  });
  if (existing && existing.id !== exceptId)
    throw new ApiError(
      409,
      `The word "${existing.text}" already exists for this language`,
      "",
      "WORD_EXISTS"
    );
};

const nextLinkIndexes = async (
  tx: Prisma.TransactionClient,
  levelIds: string[]
) => {
  const groups = await tx.levelWord.groupBy({
    by: ["levelId"],
    where: { levelId: { in: levelIds } },
    _max: { index: true },
  });
  return new Map(groups.map(g => [g.levelId, (g._max.index ?? 0) + 1]));
};

const createWord = async (payload: CreateWordZod, file?: TFile) => {
  const language = await prisma.language.findUnique({
    where: { id: payload.targetLanguageId },
  });
  if (!language) throw new ApiError(404, "Target language not found!");
  if (!language.isTarget)
    throw new ApiError(400, "Language cannot be used as a target language!");

  const { levelIds, lessonLevelId } = await validateLinks(
    payload.targetLanguageId,
    payload.levelIds,
    payload.lessonId
  );
  const normalizedText = normalizeText(payload.text);
  await assertNoDuplicate(payload.targetLanguageId, normalizedText);

  const audio = file ? await uploadToS3(file) : undefined;
  try {
    const word = await prisma.$transaction(async tx => {
      const indexes = await nextLinkIndexes(tx, levelIds);
      return tx.word.create({
        data: {
          targetLanguageId: payload.targetLanguageId,
          text: payload.text,
          normalizedText,
          translation: payload.translation,
          ...(audio ? { audio } : {}),
          levelWords: {
            create: levelIds.map(levelId => ({
              levelId,
              index: indexes.get(levelId) ?? 1,
              lessonId: levelId === lessonLevelId ? payload.lessonId : null,
            })),
          },
        },
      });
    });
    return await getWordDto(word.id);
  } catch (error) {
    await deleteOwnFile(audio);
    throw error;
  }
};

const updateWord = async (id: string, payload: UpdateWordZod, file?: TFile) => {
  const word = await prisma.word.findUnique({
    where: { id },
    include: { levelWords: true },
  });
  if (!word) throw new ApiError(404, "Word not found!");

  const data: Prisma.WordUpdateInput = {};
  if (payload.text !== undefined) {
    const normalizedText = normalizeText(payload.text);
    await assertNoDuplicate(word.targetLanguageId, normalizedText, id);
    data.text = payload.text;
    data.normalizedText = normalizedText;
  }
  if (payload.translation !== undefined) data.translation = payload.translation;

  const currentLevelIds = word.levelWords.map(l => l.levelId);
  const lessonChange = payload.lessonId !== undefined;
  const { levelIds, lessonLevelId } = await validateLinks(
    word.targetLanguageId,
    payload.levelIds ?? currentLevelIds,
    payload.lessonId
  );

  const audio = file ? await uploadToS3(file) : undefined;
  if (audio) data.audio = audio;

  try {
    await prisma.$transaction(async tx => {
      await tx.word.update({ where: { id }, data });

      if (payload.levelIds) {
        // removed towers drop their link (and the lesson tied to it)
        await tx.levelWord.deleteMany({
          where: { wordId: id, levelId: { notIn: levelIds } },
        });
        const existing = new Set(currentLevelIds);
        const added = levelIds.filter(levelId => !existing.has(levelId));
        const indexes = await nextLinkIndexes(tx, added);
        await tx.levelWord.createMany({
          data: added.map(levelId => ({
            levelId,
            wordId: id,
            index: indexes.get(levelId) ?? 1,
          })),
        });
      }

      if (lessonChange) {
        await tx.levelWord.updateMany({
          where: { wordId: id },
          data: { lessonId: null },
        });
        if (payload.lessonId && lessonLevelId)
          await tx.levelWord.update({
            where: { levelId_wordId: { levelId: lessonLevelId, wordId: id } },
            data: { lessonId: payload.lessonId },
          });
      }
    });
  } catch (error) {
    await deleteOwnFile(audio);
    throw error;
  }

  if (audio) await deleteOwnFile(word.audio);
  return getWordDto(id);
};

const deleteWord = async (id: string) => {
  const word = await prisma.word.findUnique({ where: { id } });
  if (!word) throw new ApiError(404, "Word not found!");

  await prisma.$transaction(async tx => {
    await purgeTranslations(tx, TranslationEntity.WORD, [id]);
    // LevelWord and UserWord rows cascade: learners lose the word from boxes
    await tx.word.delete({ where: { id } });
  });
  await deleteOwnFile(word.audio);
  return { id };
};

export type TWordImportResult = {
  created: number;
  updated: number;
  linked: number;
  translations: number;
  errors: { row: number; message: string }[];
  // `translation_<code>` columns that match no base language (ignored)
  ignoredLanguageCodes: string[];
};

const importWords = async (
  targetLanguageId: string,
  file: TFile | undefined,
  userId: string
): Promise<TWordImportResult> => {
  if (!file) throw new ApiError(400, "CSV file is required");

  const language = await prisma.language.findUnique({
    where: { id: targetLanguageId },
  });
  if (!language?.isTarget)
    throw new ApiError(404, "Target language not found!");

  let parsed: ReturnType<typeof parseWordCsv>;
  try {
    parsed = parseWordCsv(file.buffer);
  } catch (error) {
    if (error instanceof CsvFormatError)
      throw new ApiError(400, error.message, "", "INVALID_CSV");
    throw error;
  }

  const [levels, lessons, baseLanguages] = await Promise.all([
    prisma.level.findMany({
      where: { targetLanguageId },
      select: { id: true, index: true },
    }),
    prisma.lesson.findMany({
      where: { chapter: { level: { targetLanguageId } } },
      select: {
        id: true,
        index: true,
        chapter: { select: { index: true, levelId: true } },
      },
    }),
    prisma.language.findMany({
      where: { isBase: true, code: { not: "en" } },
      select: { id: true, code: true },
    }),
  ]);
  const levelByIndex = new Map(levels.map(l => [l.index, l.id]));
  const lessonByKey = new Map(
    lessons.map(l => [
      `${l.chapter.levelId}:${l.chapter.index}:${l.index}`,
      l.id,
    ])
  );
  const languageByCode = new Map(baseLanguages.map(l => [l.code, l.id]));

  const result: TWordImportResult = {
    created: 0,
    updated: 0,
    linked: 0,
    translations: 0,
    errors: [...parsed.errors],
    ignoredLanguageCodes: [],
  };
  const ignored = new Set<string>();
  const orderInLevel = new Map<string, number>();

  for (const row of parsed.rows) {
    const levelId = levelByIndex.get(row.levelIndex);
    if (!levelId) {
      result.errors.push({
        row: row.row,
        message: `No tower with index ${row.levelIndex}`,
      });
      continue;
    }
    let lessonId: string | null = null;
    if (row.chapterIndex !== null && row.lessonIndex !== null) {
      lessonId =
        lessonByKey.get(`${levelId}:${row.chapterIndex}:${row.lessonIndex}`) ??
        null;
      if (!lessonId) {
        result.errors.push({
          row: row.row,
          message: `No lesson ${row.lessonIndex} in chapter ${row.chapterIndex} of tower ${row.levelIndex}`,
        });
        continue;
      }
    }

    const normalizedText = normalizeText(row.word);
    const index = (orderInLevel.get(levelId) ?? 0) + 1;

    try {
      const counts = await prisma.$transaction(async tx => {
        let created = 0;
        let updated = 0;
        let linked = 0;
        let translations = 0;

        let word = await tx.word.findUnique({
          where: {
            targetLanguageId_normalizedText: {
              targetLanguageId,
              normalizedText,
            },
          },
        });

        if (!word) {
          if (!row.translationEn)
            throw new ApiError(
              400,
              "translation_en is required for a new word"
            );
          word = await tx.word.create({
            data: {
              targetLanguageId,
              text: row.word,
              normalizedText,
              translation: row.translationEn,
              audio: row.audioUrl || null,
            },
          });
          created = 1;
        } else {
          const changes: Prisma.WordUpdateInput = {};
          if (row.translationEn && row.translationEn !== word.translation)
            changes.translation = row.translationEn;
          if (row.audioUrl && row.audioUrl !== word.audio)
            changes.audio = row.audioUrl;
          if (Object.keys(changes).length > 0) {
            await tx.word.update({ where: { id: word.id }, data: changes });
            updated = 1;
          }
        }

        const link = await tx.levelWord.findUnique({
          where: { levelId_wordId: { levelId, wordId: word.id } },
        });
        const nextLessonId = lessonId ?? link?.lessonId ?? null;
        if (!link) {
          await tx.levelWord.create({
            data: { levelId, wordId: word.id, index, lessonId: nextLessonId },
          });
          linked = 1;
        } else if (link.index !== index || link.lessonId !== nextLessonId) {
          await tx.levelWord.update({
            where: { levelId_wordId: { levelId, wordId: word.id } },
            data: { index, lessonId: nextLessonId },
          });
          linked = 1;
        }

        for (const [code, value] of Object.entries(row.translations)) {
          const languageId = languageByCode.get(code);
          if (!languageId) {
            ignored.add(code);
            continue;
          }
          const unique = {
            languageId,
            entityType: TranslationEntity.WORD,
            entityId: word.id,
            field: "translation",
          };
          await tx.translation.upsert({
            where: { languageId_entityType_entityId_field: unique },
            create: { ...unique, value, updatedById: userId },
            update: { value, updatedById: userId },
          });
          translations += 1;
        }

        return { created, updated, linked, translations };
      });

      orderInLevel.set(levelId, index);
      result.created += counts.created;
      result.updated += counts.updated;
      result.linked += counts.linked;
      result.translations += counts.translations;
    } catch (error) {
      result.errors.push({
        row: row.row,
        message: error instanceof Error ? error.message : "Row failed",
      });
    }
  }

  result.ignoredLanguageCodes = [...ignored].sort();
  result.errors.sort((a, b) => a.row - b.row);
  return result;
};

const exportWords = async (query: WordExportQuery) => {
  let targetLanguageId = query.targetLanguageId;
  if (!targetLanguageId && query.levelId) {
    const level = await prisma.level.findUnique({
      where: { id: query.levelId },
      select: { targetLanguageId: true },
    });
    targetLanguageId = level?.targetLanguageId;
  }
  if (!targetLanguageId)
    throw new ApiError(400, "targetLanguageId or levelId is required");

  const [language, baseLanguages, links] = await Promise.all([
    prisma.language.findUnique({
      where: { id: targetLanguageId },
      select: { code: true },
    }),
    findBaseLanguages([targetLanguageId]),
    prisma.levelWord.findMany({
      where: {
        level: { targetLanguageId },
        ...(query.levelId ? { levelId: query.levelId } : {}),
      },
      orderBy: [{ level: { index: "asc" } }, { index: "asc" }],
      select: {
        word: true,
        level: { select: { index: true } },
        lesson: {
          select: { index: true, chapter: { select: { index: true } } },
        },
      },
    }),
  ]);
  if (!language) throw new ApiError(404, "Target language not found!");

  const rows = await prisma.translation.findMany({
    where: {
      entityType: TranslationEntity.WORD,
      field: "translation",
      languageId: { in: baseLanguages.map(l => l.id) },
      entityId: { in: [...new Set(links.map(l => l.word.id))] },
    },
    select: { entityId: true, languageId: true, value: true },
  });
  const codeById = new Map(baseLanguages.map(l => [l.id, l.code]));
  const byWord = new Map<string, Record<string, string>>();
  for (const r of rows) {
    const map = byWord.get(r.entityId) ?? {};
    map[codeById.get(r.languageId) as string] = r.value;
    byWord.set(r.entityId, map);
  }

  const content = buildWordCsv(
    links.map(l => ({
      word: l.word.text,
      translationEn: l.word.translation,
      translations: byWord.get(l.word.id) ?? {},
      levelIndex: l.level.index,
      chapterIndex: l.lesson?.chapter.index ?? null,
      lessonIndex: l.lesson?.index ?? null,
      audioUrl: l.word.audio ?? "",
    })),
    baseLanguages.map(l => l.code)
  );
  return { filename: `words-${language.code}.csv`, content };
};

export const wordServices = {
  getWords,
  createWord,
  updateWord,
  deleteWord,
  importWords,
  exportWords,
};
