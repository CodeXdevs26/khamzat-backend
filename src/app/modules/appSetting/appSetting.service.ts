import prisma from "../../utils/prisma";
import { TAppSettings, TUpdateAppSettings } from "./appSetting.validation";

const CACHE_TTL_MS = 60_000;

export const DEFAULT_APP_SETTINGS: TAppSettings = {
  paywallEnabled: false,
  freeLevelCount: 0,
  freeAccessCountries: [],
  vocabUnlockTrigger: "TOWER",
  trialReminderDaysBefore: 2,
};

let cache: { value: TAppSettings; expiresAt: number } | null = null;

export const getSettings = async (): Promise<TAppSettings> => {
  if (cache && cache.expiresAt > Date.now()) return cache.value;

  const rows = await prisma.appSetting.findMany();
  const stored = Object.fromEntries(rows.map(row => [row.key, row.value]));
  const value = { ...DEFAULT_APP_SETTINGS } as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_APP_SETTINGS)) {
    if (key in stored) value[key] = stored[key];
  }

  const settings = value as TAppSettings;
  cache = { value: settings, expiresAt: Date.now() + CACHE_TTL_MS };
  return settings;
};

const updateSettings = async (payload: TUpdateAppSettings) => {
  // Country codes are stored upper-cased and de-duplicated.
  const normalized: TUpdateAppSettings = payload.freeAccessCountries
    ? {
        ...payload,
        freeAccessCountries: [
          ...new Set(payload.freeAccessCountries.map(c => c.trim().toUpperCase())),
        ],
      }
    : payload;

  const entries = Object.entries(normalized).filter(
    ([, value]) => value !== undefined
  );

  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.appSetting.upsert({
        where: { key },
        create: { key, value: value as never },
        update: { value: value as never },
      })
    )
  );

  cache = null;
  return getSettings();
};

const getPublicSettings = async () => {
  const { paywallEnabled, freeLevelCount, vocabUnlockTrigger } =
    await getSettings();
  return { paywallEnabled, freeLevelCount, vocabUnlockTrigger };
};

export const AppSettingService = {
  getSettings,
  updateSettings,
  getPublicSettings,
};
