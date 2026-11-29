import { Prisma, QuestionType, TranslationEntity } from "@prisma/client";
import { TCourseContext } from "../interface/global.interface";
import prisma from "./prisma";
import { formatKey } from "./translationKey";

type TEntity = { id: string } & Record<string, unknown>;

export type TTranslatableField = {
  entityType: TranslationEntity;
  // name of the translated field (also the key inside `localized`)
  field: string;
  // the English source text of the entity
  source: (entity: TEntity) => string | null | undefined;
  // required fields always count; optional ones only when the source is filled
  required: boolean;
  appliesTo?: (entity: TEntity) => boolean;
};

const isDialogueQuestion = (entity: TEntity) =>
  entity.type === QuestionType.DIALOGUE;

const isSentenceQuestion = (entity: TEntity) =>
  entity.type === QuestionType.SENTENCE;

// The registry. Adding a translatable field is one entry here (plus the
// column in the entity's loader below when it is not loaded yet).
export const TRANSLATABLE_FIELDS: TTranslatableField[] = [
  {
    entityType: TranslationEntity.CHAPTER,
    field: "name",
    source: e => e.name as string,
    required: true,
  },
  {
    entityType: TranslationEntity.CHAPTER,
    field: "note",
    source: e => e.note as string | null,
    required: false,
  },
  {
    entityType: TranslationEntity.QUESTION,
    field: "sentence",
    source: e => e.sentenceInEnglish as string | null,
    required: true,
    appliesTo: isSentenceQuestion,
  },
  {
    entityType: TranslationEntity.QUESTION,
    field: "hint",
    source: e => e.hint as string | null,
    required: true,
    appliesTo: isSentenceQuestion,
  },
  {
    entityType: TranslationEntity.QUESTION,
    field: "lineTranslation",
    source: e => e.lineTranslation as string | null,
    required: true,
    appliesTo: isDialogueQuestion,
  },
  {
    entityType: TranslationEntity.WORD,
    field: "translation",
    source: e => e.translation as string,
    required: true,
  },
  {
    entityType: TranslationEntity.UI_STRING,
    field: "value",
    source: e => e.english as string,
    required: true,
  },
];

export const fieldsOf = (entityType: TranslationEntity) =>
  TRANSLATABLE_FIELDS.filter(f => f.entityType === entityType);

const isFilled = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

export const itemAppliesTo = (def: TTranslatableField, entity: TEntity) => {
  if (def.appliesTo && !def.appliesTo(entity)) return false;
  return def.required || isFilled(def.source(entity));
};

type TLoadedEntity = {
  entity: TEntity;
  // the id used in the public key (the UI key for UI strings)
  keyId: string;
  context: string;
};

type TLoader = (targetLanguageId: string) => Promise<TLoadedEntity[]>;

// One loader per entity type: all entities of a target language.
const loaders: Partial<Record<TranslationEntity, TLoader>> = {
  CHAPTER: async targetLanguageId => {
    const chapters = await prisma.chapter.findMany({
      where: { level: { targetLanguageId } },
      orderBy: [{ level: { index: "asc" } }, { index: "asc" }],
      select: {
        id: true,
        name: true,
        note: true,
        index: true,
        level: { select: { name: true } },
      },
    });
    return chapters.map(c => ({
      entity: c,
      keyId: c.id,
      context: `${c.level.name} › Chapter ${c.index}: ${c.name}`,
    }));
  },
  QUESTION: async targetLanguageId => {
    const questions = await prisma.question.findMany({
      where: { chapter: { level: { targetLanguageId } } },
      orderBy: [
        { chapter: { level: { index: "asc" } } },
        { chapter: { index: "asc" } },
        { lesson: { index: "asc" } },
        { index: "asc" },
      ],
      select: {
        id: true,
        type: true,
        index: true,
        sentenceInEnglish: true,
        hint: true,
        lineTranslation: true,
        speakerName: true,
        chapter: {
          select: { index: true, level: { select: { name: true } } },
        },
        lesson: { select: { index: true } },
      },
    });
    return questions.map(q => ({
      entity: q,
      keyId: q.id,
      context:
        `${q.chapter.level.name} › Chapter ${q.chapter.index} › Lesson ${q.lesson?.index ?? "-"} › Q${q.index}` +
        (q.type === QuestionType.DIALOGUE
          ? `${q.speakerName ? ` · ${q.speakerName}` : ""} (do not fill the gap)`
          : ""),
    }));
  },
  WORD: async targetLanguageId => {
    const words = await prisma.word.findMany({
      where: { targetLanguageId },
      orderBy: { normalizedText: "asc" },
      select: {
        id: true,
        text: true,
        translation: true,
        levelWords: {
          orderBy: { level: { index: "asc" } },
          select: { level: { select: { name: true } } },
        },
      },
    });
    return words.map(w => ({
      entity: w,
      keyId: w.id,
      context: `Word "${w.text}"${
        w.levelWords.length > 0
          ? ` › ${w.levelWords.map(l => l.level.name).join(", ")}`
          : ""
      }`,
    }));
  },
  UI_STRING: async () => {
    const strings = await prisma.uiString.findMany({
      orderBy: [{ group: "asc" }, { key: "asc" }],
    });
    return strings.map(s => ({
      entity: s,
      keyId: s.key,
      context: [s.group, s.description].filter(Boolean).join(" › "),
    }));
  },
};

export type TTranslationItem = {
  key: string;
  entityType: TranslationEntity;
  // id stored in Translation.entityId (UiString.id for UI strings)
  entityId: string;
  field: string;
  english: string;
  required: boolean;
  context: string;
};

// Every translatable item of a course's target language (plus the UI strings).
export const collectItems = async (
  targetLanguageId: string
): Promise<TTranslationItem[]> => {
  const types = Object.values(TranslationEntity);
  const loaded = await Promise.all(
    types.map(type => loaders[type]?.(targetLanguageId) ?? [])
  );

  const items: TTranslationItem[] = [];
  types.forEach((entityType, i) => {
    const defs = fieldsOf(entityType);
    for (const { entity, keyId, context } of loaded[i] ?? []) {
      for (const def of defs) {
        if (!itemAppliesTo(def, entity)) continue;
        items.push({
          key: formatKey(entityType, keyId, def.field),
          entityType,
          entityId: entity.id,
          field: def.field,
          english: def.source(entity) ?? "",
          required: def.required,
          context,
        });
      }
    }
  });
  return items;
};

// `<TYPE>:<entityId>:<field>` of the stored row (not the public key).
export const storageKey = (
  entityType: TranslationEntity,
  entityId: string,
  field: string
) => formatKey(entityType, entityId, field);

// All stored translations of a base language, by storage key.
export const loadTranslationMap = async (languageId: string) => {
  const rows = await prisma.translation.findMany({
    where: { languageId },
    select: { entityType: true, entityId: true, field: true, value: true },
  });
  return new Map(
    rows.map(r => [storageKey(r.entityType, r.entityId, r.field), r.value])
  );
};

export type TLocalized = { [field: string]: string | string[] | null } & {
  missing: string[];
};

// Adds `localized: { <field>: text|null, missing: [] }` to each entity: the
// base-language translation, else the English source. Uses at most one query
// per call (none for an English base).
export const attachLocalized = async <E extends { id: string }>(
  entityType: TranslationEntity,
  entities: E[],
  course: Pick<TCourseContext, "baseLanguageId" | "baseLanguageCode">
): Promise<(E & { localized: TLocalized })[]> => {
  const defs = fieldsOf(entityType);
  const isEnglish = course.baseLanguageCode === "en";

  const translations = new Map<string, string>();
  if (!isEnglish && entities.length > 0 && defs.length > 0) {
    const rows = await prisma.translation.findMany({
      where: {
        languageId: course.baseLanguageId,
        entityType,
        entityId: { in: entities.map(e => e.id) },
        field: { in: defs.map(d => d.field) },
      },
      select: { entityId: true, field: true, value: true },
    });
    for (const r of rows)
      translations.set(storageKey(entityType, r.entityId, r.field), r.value);
  }

  return entities.map(entity => {
    const localized: TLocalized = { missing: [] };
    for (const def of defs) {
      const subject = entity as unknown as TEntity;
      if (def.appliesTo && !def.appliesTo(subject)) continue;
      const english = def.source(subject);
      const englishValue = isFilled(english) ? english : null;

      if (isEnglish) {
        localized[def.field] = englishValue;
        if (!englishValue && def.required) localized.missing.push(def.field);
        continue;
      }

      const translated = translations.get(
        storageKey(entityType, entity.id, def.field)
      );
      if (isFilled(translated)) {
        localized[def.field] = translated;
      } else {
        localized[def.field] = englishValue;
        if (englishValue || def.required) localized.missing.push(def.field);
      }
    }
    return { ...entity, localized };
  });
};

const CHUNK = 5000;

// Deletes the stored translations of removed entities (call it inside the
// same transaction as the delete).
export const purgeTranslations = async (
  client: Pick<Prisma.TransactionClient, "translation">,
  entityType: TranslationEntity,
  entityIds: string[]
) => {
  for (let i = 0; i < entityIds.length; i += CHUNK) {
    await client.translation.deleteMany({
      where: { entityType, entityId: { in: entityIds.slice(i, i + CHUNK) } },
    });
  }
};
