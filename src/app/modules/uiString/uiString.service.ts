import { Prisma, TranslationEntity } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import prisma from "../../utils/prisma";
import { purgeTranslations } from "../../utils/translatable";
import {
  BulkUiStringsZod,
  CreateUiStringZod,
  UiStringQuery,
  UpdateUiStringZod,
} from "./uiString.validation";

const getUiStrings = async (query: UiStringQuery) => {
  const where: Prisma.UiStringWhereInput = {
    ...(query.group ? { group: query.group } : {}),
    ...(query.search
      ? {
          OR: [
            { key: { contains: query.search, mode: "insensitive" } },
            { english: { contains: query.search, mode: "insensitive" } },
            { description: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const { page, limit } = query;

  const [items, total] = await Promise.all([
    prisma.uiString.findMany({
      where,
      orderBy: [{ group: "asc" }, { key: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.uiString.count({ where }),
  ]);

  return { meta: { page, limit, total }, items };
};

const createUiString = (payload: CreateUiStringZod) =>
  prisma.uiString.create({ data: payload });

const bulkUpsert = async (payload: BulkUiStringsZod) => {
  // the last entry wins when a key is repeated
  const byKey = new Map(payload.items.map(item => [item.key, item]));
  const existing = await prisma.uiString.findMany({
    where: { key: { in: [...byKey.keys()] } },
    select: { key: true },
  });
  const existingKeys = new Set(existing.map(e => e.key));

  await prisma.$transaction(
    [...byKey.values()].map(item =>
      prisma.uiString.upsert({
        where: { key: item.key },
        create: item,
        update: {
          english: item.english,
          ...(item.description !== undefined
            ? { description: item.description }
            : {}),
          ...(item.group !== undefined ? { group: item.group } : {}),
        },
      })
    )
  );

  return {
    created: byKey.size - existingKeys.size,
    updated: existingKeys.size,
  };
};

const updateUiString = async (id: string, payload: UpdateUiStringZod) => {
  const existing = await prisma.uiString.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "UI string not found!");
  return prisma.uiString.update({ where: { id }, data: payload });
};

const deleteUiString = async (id: string) => {
  const existing = await prisma.uiString.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "UI string not found!");

  return prisma.$transaction(async tx => {
    await purgeTranslations(tx, TranslationEntity.UI_STRING, [id]);
    return tx.uiString.delete({ where: { id } });
  });
};

export const uiStringServices = {
  getUiStrings,
  createUiString,
  bulkUpsert,
  updateUiString,
  deleteUiString,
};
