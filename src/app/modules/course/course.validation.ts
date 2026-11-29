import { z } from "zod";

export const createCourseZod = z.object({
  targetLanguageId: z.string().uuid("Invalid target language ID"),
  baseLanguageId: z.string().uuid("Invalid base language ID"),
  title: z.string().trim().min(1, "Title is required"),
  sortIndex: z.coerce.number().int().min(0).optional(),
});

export const updateCourseZod = z.object({
  title: z.string().trim().min(1).optional(),
  sortIndex: z.coerce.number().int().min(0).optional(),
});

export const updateCourseStatusZod = z.object({
  status: z.enum(["DRAFT", "PUBLISHED"]),
});

export type CreateCourseZod = z.infer<typeof createCourseZod>;
export type UpdateCourseZod = z.infer<typeof updateCourseZod>;
