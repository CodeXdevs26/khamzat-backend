import { Prisma, TranslationEntity } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import prisma from "../../utils/prisma";
import {
  collectItems,
  fieldsOf,
  itemAppliesTo,
  loadTranslationMap,
  storageKey,
  TTranslationItem,
} from "../../utils/translatable";
import {
  buildCsv,
  CsvFormatError,
  parseTranslationCsv,
} from "../../utils/translationCsv";
import {
  isItemTranslated,
  parseKey,
  toProgress,
  TProgress,
} from "../../utils/translationKey";
import {
  CourseTranslationsQuery,
  SaveCourseTranslationsZod,
  SaveEntityTranslationsZod,
} from "./translation.validation";

type TCourseInfo = {
  id: string;
  targetLanguage: { id: string; code: string };
  baseLanguage: { id: string; code: string };
};

const loadCourse = async (courseId: string): Promise<TCourseInfo> => {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      targetLanguage: { select: { id: true, code: true } },
      baseLanguage: { select: { id: true, code: true } },
    },
  });
  if (!course)
    throw new ApiError(404, "Course not found!", "", "COURSE_NOT_FOUND");
  return course;
};

const translationOf = (
  item: TTranslationItem,
  baseCode: string,
  translations: Map<string, string>
) =>
  baseCode === "en"
    ? item.english
    : (translations.get(
        storageKey(item.entityType, item.entityId, item.field)
      ) ?? "");

const progressOf = (
  items: TTranslationItem[],
  baseCode: string,
  translations: Map<string, string>
): TProgress => {
  const translated = items.filter(item =>
    isItemTranslated(
      baseCode,
      item.english,
      translations.get(storageKey(item.entityType, item.entityId, item.field))
    )
  ).length;
  return toProgress(translated, items.length);
};

// Progress of several courses; the items of a target language and the
// translations of a base language are loaded once each.
const getProgressForCourses = async (
  courses: {
    id: string;
    targetLanguageId: string;
    baseLanguageId: string;
    baseLanguage: { code: string };
  }[]
) => {
  const itemsByTarget = new Map<string, Promise<TTranslationItem[]>>();
  const translationsByBase = new Map<string, Promise<Map<string, string>>>();

  for (const course of courses) {
    if (!itemsByTarget.has(course.targetLanguageId))
      itemsByTarget.set(
        course.targetLanguageId,
        collectItems(course.targetLanguageId)
      );
    if (
      course.baseLanguage.code !== "en" &&
      !translationsByBase.has(course.baseLanguageId)
    )
      translationsByBase.set(
        course.baseLanguageId,
        loadTranslationMap(course.baseLanguageId)
      );
  }

  const result = new Map<string, TProgress>();
  for (const course of courses) {
    const items = await (itemsByTarget.get(course.targetLanguageId) as Promise<
      TTranslationItem[]
    >);
    const translations =
      (await translationsByBase.get(course.baseLanguageId)) ??
      new Map<string, string>();
    result.set(
      course.id,
      progressOf(items, course.baseLanguage.code, translations)
    );
  }
  return result;
};

// 422 COURSE_NOT_PUBLISHABLE while any item still lacks a translation.
const assertCoursePublishable = async (courseId: string) => {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      targetLanguageId: true,
      baseLanguageId: true,
      baseLanguage: { select: { code: true } },
    },
  });
  if (!course)
    throw new ApiError(404, "Course not found!", "", "COURSE_NOT_FOUND");

  const progress = (await getProgressForCourses([course])).get(
    courseId
  ) as TProgress;
  const missingCount = progress.total - progress.translated;
  if (missingCount > 0) {
    const error = new ApiError(
      422,
      `Course cannot be published: ${missingCount} item(s) still need a translation (${progress.percent}% complete).`,
      "",
      "COURSE_NOT_PUBLISHABLE"
    );
    // serialised in the response `error` object
    Object.assign(error, { missingCount });
    throw error;
  }
};

const requireNonEnglishBase = (course: TCourseInfo) => {
  if (course.baseLanguage.code === "en")
    throw new ApiError(
      400,
      "English is edited on the source content, not as a translation.",
      "",
      "ENGLISH_BASE_COURSE"
    );
};

const getCourseTranslations = async (
  courseId: string,
  query: CourseTranslationsQuery
) => {
  const course = await loadCourse(courseId);
  const baseCode = course.baseLanguage.code;
  const [items, translations] = await Promise.all([
    collectItems(course.targetLanguage.id),
    baseCode === "en"
      ? Promise.resolve(new Map<string, string>())
      : loadTranslationMap(course.baseLanguage.id),
  ]);

  const progress = progressOf(items, baseCode, translations);
  const search = query.search?.toLowerCase();

  const rows = items
    .map(item => ({
      item,
      translation: translationOf(item, baseCode, translations),
      translated: isItemTranslated(
        baseCode,
        item.english,
        translations.get(storageKey(item.entityType, item.entityId, item.field))
      ),
    }))
    .filter(row => {
      if (query.entityType && row.item.entityType !== query.entityType)
        return false;
      if (query.status === "missing" && row.translated) return false;
      if (query.status === "translated" && !row.translated) return false;
      if (search) {
        const haystack = `${row.item.english}\n${row.translation}\n${row.item.key}`;
        if (!haystack.toLowerCase().includes(search)) return false;
      }
      return true;
    });

  const { page, limit } = query;
  const pageRows = rows.slice((page - 1) * limit, page * limit);

  return {
    meta: { page, limit, total: rows.length },
    progress,
    items: pageRows.map(({ item, translation }) => ({
      key: item.key,
      entityType: item.entityType,
      entityId: item.entityId,
      field: item.field,
      english: item.english,
      translation,
      required: item.required,
      context: item.context,
    })),
  };
};

type TWrite = { languageId: string; item: TTranslationItem; value: string };

const buildWrites = (writes: TWrite[], userId: string) =>
  writes.map(({ languageId, item, value }) => {
    const unique = {
      languageId,
      entityType: item.entityType,
      entityId: item.entityId,
      field: item.field,
    };
    const trimmed = value.trim();
    if (!trimmed) return prisma.translation.deleteMany({ where: unique });
    return prisma.translation.upsert({
      where: { languageId_entityType_entityId_field: unique },
      create: { ...unique, value: trimmed, updatedById: userId },
      update: { value: trimmed, updatedById: userId },
    });
  });

const saveCourseTranslations = async (
  courseId: string,
  payload: SaveCourseTranslationsZod,
  userId: string
) => {
  const course = await loadCourse(courseId);
  requireNonEnglishBase(course);

  const items = await collectItems(course.targetLanguage.id);
  const byKey = new Map(items.map(item => [item.key, item]));

  const invalid = payload.items
    .filter(entry => !byKey.has(entry.key))
    .map(entry => entry.key);
  if (invalid.length > 0)
    throw new ApiError(
      400,
      `Unknown keys for this course: ${invalid.join(", ")}`,
      "",
      "UNKNOWN_KEYS"
    );

  // the last value wins when a key is repeated
  const latest = new Map(payload.items.map(entry => [entry.key, entry.value]));
  const writes: TWrite[] = [...latest].map(([key, value]) => ({
    languageId: course.baseLanguage.id,
    item: byKey.get(key) as TTranslationItem,
    value,
  }));

  await prisma.$transaction(buildWrites(writes, userId));

  const translations = await loadTranslationMap(course.baseLanguage.id);
  return {
    saved: writes.filter(w => w.value.trim()).length,
    deleted: writes.filter(w => !w.value.trim()).length,
    progress: progressOf(items, course.baseLanguage.code, translations),
  };
};

const exportCourseCsv = async (courseId: string, status: "all" | "missing") => {
  const course = await loadCourse(courseId);
  const baseCode = course.baseLanguage.code;
  const [items, translations] = await Promise.all([
    collectItems(course.targetLanguage.id),
    baseCode === "en"
      ? Promise.resolve(new Map<string, string>())
      : loadTranslationMap(course.baseLanguage.id),
  ]);

  const rows = items
    .filter(
      item =>
        status === "all" ||
        !isItemTranslated(
          baseCode,
          item.english,
          translations.get(
            storageKey(item.entityType, item.entityId, item.field)
          )
        )
    )
    .map(item => ({
      key: item.key,
      english: item.english,
      translation: translationOf(item, baseCode, translations),
      context: item.context,
    }));

  return {
    filename: `${course.targetLanguage.code}-${baseCode}-translations.csv`,
    content: buildCsv(rows),
  };
};

const importCourseCsv = async (
  courseId: string,
  file: TFile | undefined,
  userId: string
) => {
  if (!file) throw new ApiError(400, "CSV file is required (field: file)");
  const course = await loadCourse(courseId);
  requireNonEnglishBase(course);

  let rows;
  try {
    rows = parseTranslationCsv(file.buffer);
  } catch (error) {
    if (error instanceof CsvFormatError)
      throw new ApiError(400, error.message, "", "INVALID_CSV");
    throw error;
  }

  const items = await collectItems(course.targetLanguage.id);
  const byKey = new Map(items.map(item => [item.key, item]));

  const errors: { row: number; key: string; message: string }[] = [];
  const toWrite = new Map<string, TWrite>();
  let skipped = 0;

  for (const row of rows) {
    if (!row.key) {
      errors.push({ row: row.row, key: row.key, message: "Missing key" });
      continue;
    }
    if (!parseKey(row.key)) {
      errors.push({
        row: row.row,
        key: row.key,
        message: "Invalid key format",
      });
      continue;
    }
    const item = byKey.get(row.key);
    if (!item) {
      errors.push({
        row: row.row,
        key: row.key,
        message: "Unknown key for this course",
      });
      continue;
    }
    // an empty cell never deletes an existing translation
    if (!row.translation.trim()) {
      skipped++;
      continue;
    }
    toWrite.set(row.key, {
      languageId: course.baseLanguage.id,
      item,
      value: row.translation,
    });
  }

  if (toWrite.size > 0)
    await prisma.$transaction(buildWrites([...toWrite.values()], userId));

  return { updated: toWrite.size, skipped, errors };
};

// ---- single entity (inline editors) -----------------------------------

type TResolvedEntity = {
  entityType: TranslationEntity;
  entityId: string;
  targetLanguageId: string | null; // null: UI strings belong to no language
  fields: { field: string; english: string; required: boolean }[];
};

const resolveEntity = async (
  entityType: TranslationEntity,
  rawId: string
): Promise<TResolvedEntity> => {
  let entity: ({ id: string } & Record<string, unknown>) | null = null;
  let targetLanguageId: string | null = null;

  if (entityType === TranslationEntity.CHAPTER) {
    const chapter = await prisma.chapter.findUnique({
      where: { id: rawId },
      include: { level: { select: { targetLanguageId: true } } },
    });
    entity = chapter;
    targetLanguageId = chapter?.level.targetLanguageId ?? null;
  } else if (entityType === TranslationEntity.QUESTION) {
    const question = await prisma.question.findUnique({
      where: { id: rawId },
      include: {
        chapter: {
          select: { level: { select: { targetLanguageId: true } } },
        },
      },
    });
    entity = question;
    targetLanguageId = question?.chapter.level.targetLanguageId ?? null;
  } else if (entityType === TranslationEntity.WORD) {
    const word = await prisma.word.findUnique({ where: { id: rawId } });
    entity = word;
    targetLanguageId = word?.targetLanguageId ?? null;
  } else if (entityType === TranslationEntity.UI_STRING) {
    // the UiString id, or its key
    entity =
      (await prisma.uiString.findUnique({ where: { id: rawId } })) ??
      (await prisma.uiString.findUnique({ where: { key: rawId } }));
  }

  if (!entity) throw new ApiError(404, "Entity not found!");
  const subject = entity;

  return {
    entityType,
    entityId: subject.id,
    targetLanguageId,
    fields: fieldsOf(entityType)
      .filter(def => itemAppliesTo(def, subject))
      .map(def => ({
        field: def.field,
        english: def.source(subject) ?? "",
        required: def.required,
      })),
  };
};

// Non-English base languages of the courses that teach this entity's language.
const findBaseLanguages = (targetLanguageId: string | null) =>
  prisma.language.findMany({
    where: {
      code: { not: "en" },
      baseCourses: { some: targetLanguageId ? { targetLanguageId } : {} },
    },
    select: { id: true, code: true, nativeName: true },
    orderBy: { code: "asc" },
  });

const getEntityTranslations = async (
  entityType: TranslationEntity,
  rawId: string
) => {
  const entity = await resolveEntity(entityType, rawId);
  const baseLanguages = await findBaseLanguages(entity.targetLanguageId);

  const rows = await prisma.translation.findMany({
    where: {
      entityType,
      entityId: entity.entityId,
      languageId: { in: baseLanguages.map(l => l.id) },
    },
    select: { languageId: true, field: true, value: true },
  });
  const codeById = new Map(baseLanguages.map(l => [l.id, l.code]));

  return {
    entityType,
    entityId: entity.entityId,
    fields: entity.fields.map(f => ({
      ...f,
      translations: Object.fromEntries(
        rows
          .filter(r => r.field === f.field)
          .map(r => [codeById.get(r.languageId) as string, r.value])
      ),
    })),
    baseLanguages: baseLanguages.map(({ id, code, nativeName }) => ({
      id,
      code,
      nativeName,
    })),
  };
};

const saveEntityTranslations = async (
  entityType: TranslationEntity,
  rawId: string,
  payload: SaveEntityTranslationsZod,
  userId: string
) => {
  const entity = await resolveEntity(entityType, rawId);
  const baseLanguages = await findBaseLanguages(entity.targetLanguageId);
  const languageByCode = new Map(baseLanguages.map(l => [l.code, l]));
  const fieldNames = new Set(entity.fields.map(f => f.field));

  const invalid = payload.translations
    .filter(
      t => !languageByCode.has(t.languageCode) || !fieldNames.has(t.field)
    )
    .map(t => `${t.languageCode}:${t.field}`);
  if (invalid.length > 0)
    throw new ApiError(
      400,
      `Unknown language or field: ${invalid.join(", ")}`,
      "",
      "UNKNOWN_KEYS"
    );

  const ops = payload.translations.map(t => {
    const unique = {
      languageId: (languageByCode.get(t.languageCode) as { id: string }).id,
      entityType,
      entityId: entity.entityId,
      field: t.field,
    } satisfies Prisma.TranslationWhereInput;
    const value = t.value.trim();
    if (!value) return prisma.translation.deleteMany({ where: unique });
    return prisma.translation.upsert({
      where: { languageId_entityType_entityId_field: unique },
      create: { ...unique, value, updatedById: userId },
      update: { value, updatedById: userId },
    });
  });
  await prisma.$transaction(ops);

  return getEntityTranslations(entityType, entity.entityId);
};

export const translationServices = {
  getProgressForCourses,
  assertCoursePublishable,
  getCourseTranslations,
  saveCourseTranslations,
  exportCourseCsv,
  importCourseCsv,
  getEntityTranslations,
  saveEntityTranslations,
};
