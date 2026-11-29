import { TranslationEntity } from "@prisma/client";

export const TRANSLATION_ENTITY_TYPES = Object.values(TranslationEntity);

export type TParsedKey = {
  entityType: TranslationEntity;
  id: string;
  field: string;
};

// `<ENTITY>:<id>:<field>`. For UI strings the id part is the UI key
// (e.g. `UI_STRING:home.continue:value`), which never contains a colon.
export const formatKey = (
  entityType: TranslationEntity,
  id: string,
  field: string
) => `${entityType}:${id}:${field}`;

export const parseKey = (key: string): TParsedKey | null => {
  const parts = key.trim().split(":");
  if (parts.length !== 3) return null;
  const [entityType, id, field] = parts as [string, string, string];
  if (!id || !field) return null;
  if (!(TRANSLATION_ENTITY_TYPES as string[]).includes(entityType)) return null;
  return { entityType: entityType as TranslationEntity, id, field };
};

export type TProgress = { translated: number; total: number; percent: number };

export const toProgress = (translated: number, total: number): TProgress => ({
  translated,
  total,
  percent: total === 0 ? 100 : Math.floor((translated / total) * 100),
});

// An English base is the source content itself, so it never needs translating
// and always counts as complete; every other base language needs a non-empty
// translation.
export const isItemTranslated = (
  baseLanguageCode: string,
  _english: string,
  translation: string | undefined
) =>
  baseLanguageCode === "en" ? true : (translation ?? "").trim() !== "";
