import { updateAppSettingsSchema } from "../modules/appSetting/appSetting.validation";
import { bearer, errors, jsonBody, Obj, ok } from "./helpers";

const admin = "Role: **ADMIN**.";

const settingsSchema: Obj = {
  type: "object",
  properties: {
    paywallEnabled: { type: "boolean" },
    freeLevelCount: { type: "integer", minimum: 0 },
    freeAccessCountries: { type: "array", items: { type: "string" } },
    vocabUnlockTrigger: { type: "string", enum: ["TOWER", "LESSON"] },
    trialReminderDaysBefore: { type: "integer", minimum: 1, maximum: 6 },
  },
};

const publicSettingsSchema: Obj = {
  type: "object",
  properties: {
    paywallEnabled: { type: "boolean" },
    freeLevelCount: { type: "integer", minimum: 0 },
    vocabUnlockTrigger: { type: "string", enum: ["TOWER", "LESSON"] },
  },
};

export const appSettingPaths: Obj = {
  "/app-settings": {
    get: {
      tags: ["AppSetting"],
      summary: "Get all app settings",
      security: bearer,
      description: `${admin} Stored values merged over the built-in defaults.`,
      responses: {
        ...ok("App settings", settingsSchema),
        ...errors("401", "403"),
      },
    },
    patch: {
      tags: ["AppSetting"],
      summary: "Update app settings",
      security: bearer,
      description: `${admin} Partial update: only the sent keys are saved. Unknown keys are rejected. Returns the full settings object.`,
      requestBody: jsonBody(updateAppSettingsSchema, {
        paywallEnabled: true,
        freeLevelCount: 2,
        freeAccessCountries: ["RU"],
        vocabUnlockTrigger: "LESSON",
        trialReminderDaysBefore: 2,
      }),
      responses: {
        ...ok("App settings saved", settingsSchema),
        ...errors("400", "401", "403"),
      },
    },
  },
  "/app-settings/public": {
    get: {
      tags: ["AppSetting"],
      summary: "Get the settings the mobile app needs",
      description: "Public.",
      responses: { ...ok("Public app settings", publicSettingsSchema) },
    },
  },
};
