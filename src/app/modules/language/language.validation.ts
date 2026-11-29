import { z } from "zod";

const codeZod = z
  .string()
  .trim()
  .regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/, "Invalid language code")
  .transform(value => value.toLowerCase());

const boolZod = z.preprocess(
  value => (value === "true" ? true : value === "false" ? false : value),
  z.boolean()
);

export const createLanguageZod = z.object({
  code: codeZod,
  nameEnglish: z.string().trim().min(1, "English name is required"),
  nativeName: z.string().trim().min(1, "Native name is required"),
  direction: z.enum(["LTR", "RTL"]).default("LTR"),
  isTarget: boolZod.default(false),
  isBase: boolZod.default(false),
});

export const updateLanguageZod = z.object({
  code: codeZod.optional(),
  nameEnglish: z.string().trim().min(1).optional(),
  nativeName: z.string().trim().min(1).optional(),
  direction: z.enum(["LTR", "RTL"]).optional(),
  isTarget: boolZod.optional(),
  isBase: boolZod.optional(),
});

export type CreateLanguageZod = z.infer<typeof createLanguageZod> & {
  icon?: string;
};
export type UpdateLanguageZod = z.infer<typeof updateLanguageZod> & {
  icon?: string;
};
