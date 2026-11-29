import z from "zod";

const boolZod = z.preprocess(
  value => (value === "true" ? true : value === "false" ? false : value),
  z.boolean()
);

export const createLevelZod = z.object({
  name: z.string().min(1, "Name is required"),
  index: z.coerce.number().int().min(1, "Index is required"),
  targetLanguageId: z.string().uuid("Invalid target language ID"),
  isFree: boolZod.optional(),
});

// targetLanguageId cannot be changed after creation, so it is rejected here
export const updateLevelZod = z
  .object({
    name: z.string().optional(),
    index: z.coerce.number().optional(),
    isFree: boolZod.optional(),
  })
  .strict();

export type CreateLevelZod = z.infer<typeof createLevelZod> & { image: string };
export type UpdateLevelZod = z.infer<typeof updateLevelZod> & {
  image?: string;
};
