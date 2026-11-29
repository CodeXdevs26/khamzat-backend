import { z } from "zod";

const keyZod = z
  .string()
  .trim()
  .min(1, "Key is required")
  .regex(
    /^[A-Za-z0-9_.-]+$/,
    "Key may only contain letters, digits, underscore, dot and dash"
  );

const uiStringBody = {
  english: z.string().trim().min(1, "English text is required"),
  description: z.string().trim().nullish(),
  group: z.string().trim().nullish(),
};

export const createUiStringZod = z.object({ key: keyZod, ...uiStringBody });

export const bulkUiStringsZod = z.object({
  items: z
    .array(createUiStringZod)
    .min(1, "At least one item is required")
    .max(2000, "At most 2000 items per request"),
});

export const updateUiStringZod = z.object({
  key: keyZod.optional(),
  english: uiStringBody.english.optional(),
  description: uiStringBody.description,
  group: uiStringBody.group,
});

export const uiStringQueryZod = z.object({
  search: z.string().trim().optional(),
  group: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export type CreateUiStringZod = z.infer<typeof createUiStringZod>;
export type BulkUiStringsZod = z.infer<typeof bulkUiStringsZod>;
export type UpdateUiStringZod = z.infer<typeof updateUiStringZod>;
export type UiStringQuery = z.infer<typeof uiStringQueryZod>;
