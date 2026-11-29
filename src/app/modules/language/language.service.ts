import { Prisma } from "@prisma/client";
import ApiError from "../../classes/ApiError";
import { TFile } from "../../interface/file.interface";
import { deleteFromS3, uploadToS3 } from "../../utils/awss3";
import prisma from "../../utils/prisma";
import { CreateLanguageZod, UpdateLanguageZod } from "./language.validation";

const getAllLanguages = async (filters: {
  isTarget?: boolean;
  isBase?: boolean;
}) => {
  const where: Prisma.LanguageWhereInput = {};
  if (filters.isTarget !== undefined) where.isTarget = filters.isTarget;
  if (filters.isBase !== undefined) where.isBase = filters.isBase;

  return prisma.language.findMany({
    where,
    orderBy: [{ createdAt: "asc" }],
  });
};

// Language codes are stored lower-cased so "CE" and "ce" are the same language.
const normalizeCode = (code: string) => code.trim().toLowerCase();

const createLanguage = async (payload: CreateLanguageZod, file?: TFile) => {
  const icon = file ? await uploadToS3(file) : "";
  try {
    return await prisma.language.create({
      data: { ...payload, code: normalizeCode(payload.code), icon },
    });
  } catch (error) {
    if (icon) await deleteFromS3(icon);
    throw error;
  }
};

const updateLanguage = async (
  id: string,
  payload: UpdateLanguageZod,
  file?: TFile
) => {
  const language = await prisma.language.findUnique({ where: { id } });
  if (!language) throw new ApiError(404, "Language not found!");

  const icon = file ? await uploadToS3(file) : undefined;
  let result;
  try {
    result = await prisma.language.update({
      where: { id },
      data: {
        ...payload,
        ...(payload.code ? { code: normalizeCode(payload.code) } : {}),
        ...(icon ? { icon } : {}),
      },
    });
  } catch (error) {
    if (icon) await deleteFromS3(icon);
    throw error;
  }

  if (icon && language.icon) await deleteFromS3(language.icon);
  return result;
};

const deleteLanguage = async (id: string) => {
  const language = await prisma.language.findUnique({ where: { id } });
  if (!language) throw new ApiError(404, "Language not found!");

  const [courses, levels] = await Promise.all([
    prisma.course.count({
      where: { OR: [{ targetLanguageId: id }, { baseLanguageId: id }] },
    }),
    prisma.level.count({ where: { targetLanguageId: id } }),
  ]);
  if (courses > 0 || levels > 0) {
    throw new ApiError(
      409,
      "Language is used by courses or levels and cannot be deleted!"
    );
  }

  const result = await prisma.language.delete({ where: { id } });
  if (result.icon) await deleteFromS3(result.icon);
  return result;
};

export const languageServices = {
  getAllLanguages,
  createLanguage,
  updateLanguage,
  deleteLanguage,
};
