import { TranslationEntity } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import prisma from "../../utils/prisma";

const matchesEtag = (header: string | undefined, etag: string) =>
  !!header &&
  header
    .split(",")
    .map(tag => tag.trim().replace(/^W\//, ""))
    .some(tag => tag === etag || tag === "*");

const getBundle = async (languageCode: string, ifNoneMatch?: string) => {
  const language = await prisma.language.findUnique({
    where: { code: languageCode.toLowerCase() },
    select: { id: true, code: true, direction: true },
  });
  if (!language) throw new ApiError(404, "Language not found!");

  // English is the source text: it has no translation rows of its own
  const translationWhere = {
    languageId: language.id,
    entityType: TranslationEntity.UI_STRING,
  };
  const useTranslations = language.code !== "en";

  const [stringStats, translationStats] = await Promise.all([
    prisma.uiString.aggregate({
      _max: { updatedAt: true },
      _count: { _all: true },
    }),
    useTranslations
      ? prisma.translation.aggregate({
          where: translationWhere,
          _max: { updatedAt: true },
          _count: { _all: true },
        })
      : null,
  ]);

  const latest = Math.max(
    stringStats._max.updatedAt?.getTime() ?? 0,
    translationStats?._max.updatedAt?.getTime() ?? 0
  );
  const count = stringStats._count._all + (translationStats?._count._all ?? 0);
  const etag = `"v-${latest}-${count}"`;

  if (matchesEtag(ifNoneMatch, etag))
    return { etag, notModified: true as const };

  const [uiStrings, translations] = await Promise.all([
    prisma.uiString.findMany({
      select: { id: true, key: true, english: true },
    }),
    useTranslations
      ? prisma.translation.findMany({
          where: translationWhere,
          select: { entityId: true, value: true },
        })
      : [],
  ]);
  const valueById = new Map(
    translations.filter(t => t.value.trim()).map(t => [t.entityId, t.value])
  );

  return {
    etag,
    notModified: false as const,
    data: {
      languageCode: language.code,
      direction: language.direction,
      version: new Date(latest).toISOString(),
      strings: Object.fromEntries(
        uiStrings.map(s => [s.key, valueById.get(s.id) ?? s.english])
      ),
    },
  };
};

export const i18nServices = { getBundle };
