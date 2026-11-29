import { z } from "zod";

export const updateAppSettingsSchema = z
  .object({
    paywallEnabled: z.boolean(),
    freeLevelCount: z.number().int().min(0),
    freeAccessCountries: z.array(z.string().regex(/^[A-Z]{2}$/)),
    vocabUnlockTrigger: z.enum(["TOWER", "LESSON"]),
    trialReminderDaysBefore: z.number().int().min(1).max(6),
  })
  .partial()
  .strict();

export type TAppSettings = Required<z.infer<typeof updateAppSettingsSchema>>;
export type TUpdateAppSettings = z.infer<typeof updateAppSettingsSchema>;
