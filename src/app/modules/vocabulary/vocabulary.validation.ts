import { z } from "zod";

export const vocabularyListQueryZod = z.object({
  box: z.enum(["TO_LEARN", "KNOWN"]),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const wordActionZod = z.object({
  action: z.enum(["KNOW", "DONT_KNOW", "DELETE"]),
});

export const syncZod = z.object({
  changes: z
    .array(
      z.object({
        wordId: z.string().uuid(),
        status: z.enum(["TO_LEARN", "KNOWN", "DELETED"]),
        clientUpdatedAt: z.coerce.date(),
      })
    )
    .min(1, "At least one change is required")
    .max(500, "At most 500 changes per request"),
});

export type VocabularyListQuery = z.infer<typeof vocabularyListQueryZod>;
export type WordActionZod = z.infer<typeof wordActionZod>;
export type SyncZod = z.infer<typeof syncZod>;
