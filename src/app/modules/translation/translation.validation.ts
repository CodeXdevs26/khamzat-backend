import { z } from "zod";

export const courseTranslationsQueryZod = z.object({
  status: z.enum(["missing", "translated", "all"]).default("all"),
  entityType: z.enum(["CHAPTER", "QUESTION", "WORD", "UI_STRING"]).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export const exportQueryZod = z.object({
  status: z.enum(["all", "missing"]).default("all"),
});

export const saveCourseTranslationsZod = z.object({
  items: z
    .array(
      z.object({
        key: z.string().min(1, "Key is required"),
        value: z.string(),
      })
    )
    .min(1, "At least one item is required")
    .max(500, "At most 500 items per request"),
});

export const entityTypeParamZod = z.enum([
  "CHAPTER",
  "QUESTION",
  "WORD",
  "UI_STRING",
]);

export const saveEntityTranslationsZod = z.object({
  translations: z
    .array(
      z.object({
        languageCode: z.string().min(1),
        field: z.string().min(1),
        value: z.string(),
      })
    )
    .min(1, "At least one translation is required")
    .max(500, "At most 500 translations per request"),
});

export type CourseTranslationsQuery = z.infer<
  typeof courseTranslationsQueryZod
>;
export type SaveCourseTranslationsZod = z.infer<
  typeof saveCourseTranslationsZod
>;
export type SaveEntityTranslationsZod = z.infer<
  typeof saveEntityTranslationsZod
>;
