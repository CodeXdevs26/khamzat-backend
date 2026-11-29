import { z } from "zod";

const text = z.string().trim().min(1, "Text is required");

export const createWordZod = z
  .object({
    targetLanguageId: z.string().uuid("Invalid target language ID"),
    text,
    translation: z.string().trim().min(1, "Translation is required"),
    levelIds: z
      .array(z.string().uuid("Invalid level ID"))
      .min(1, "Select at least one tower"),
    lessonId: z.string().uuid("Invalid lesson ID").optional(),
  })
  .strict();

export const updateWordZod = z
  .object({
    text: text.optional(),
    translation: z.string().trim().min(1, "Translation is required").optional(),
    levelIds: z
      .array(z.string().uuid("Invalid level ID"))
      .min(1, "Select at least one tower")
      .optional(),
    // null removes the lesson link
    lessonId: z.string().uuid("Invalid lesson ID").nullable().optional(),
  })
  .strict();

export const wordListQueryZod = z.object({
  targetLanguageId: z.string().uuid().optional(),
  levelId: z.string().uuid().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20),
});

export const wordExportQueryZod = z.object({
  targetLanguageId: z.string().uuid().optional(),
  levelId: z.string().uuid().optional(),
});

export const wordImportBodyZod = z.object({
  targetLanguageId: z.string().uuid("targetLanguageId is required"),
});

export type CreateWordZod = z.infer<typeof createWordZod>;
export type UpdateWordZod = z.infer<typeof updateWordZod>;
export type WordListQuery = z.infer<typeof wordListQueryZod>;
export type WordExportQuery = z.infer<typeof wordExportQueryZod>;
