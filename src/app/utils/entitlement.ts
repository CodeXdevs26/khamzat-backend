import { SubscriptionStatus } from "@prisma/client";
import ApiError from "../classes/ApiError";
import { getSettings } from "../modules/appSetting/appSetting.service";
import { TAppSettings } from "../modules/appSetting/appSetting.validation";
import prisma from "./prisma";

export const ACCESS_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.TRIAL,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.CANCELLED,
  SubscriptionStatus.GRACE_PERIOD,
];

type TSubscriptionAccess = {
  status: SubscriptionStatus;
  expiresAt: Date | null;
  storeCountry: string | null;
};

// Access rule: the paywall is off, or the store country is free, or there is
// a paid-up subscription. The free-country rule needs a `storeCountry`, which
// only exists after the first store event (webhook) for that user.
export const computeHasAccess = (
  subscription: TSubscriptionAccess | null,
  settings: Pick<TAppSettings, "paywallEnabled" | "freeAccessCountries">,
  now: Date = new Date()
) => {
  if (!settings.paywallEnabled) return true;
  if (!subscription) return false;

  const country = subscription.storeCountry?.toUpperCase();
  if (country && settings.freeAccessCountries.includes(country)) return true;

  return (
    ACCESS_STATUSES.includes(subscription.status) &&
    !!subscription.expiresAt &&
    subscription.expiresAt > now
  );
};

export const hasAccess = async (authId: string) => {
  const [subscription, settings] = await Promise.all([
    prisma.subscription.findUnique({ where: { authId } }),
    getSettings(),
  ]);
  return computeHasAccess(subscription, settings);
};

export const isLevelFree = (
  level: { isFree: boolean; index: number },
  settings: Pick<TAppSettings, "freeLevelCount">
) => level.isFree || level.index <= settings.freeLevelCount;

// Throws 402 when the paywall is on, the level is premium and the learner has
// no access. Only lesson and question content is gated, never progress.
export const assertLevelAccess = async (
  authId: string,
  level: { isFree: boolean; index: number }
) => {
  const settings = await getSettings();
  if (!settings.paywallEnabled || isLevelFree(level, settings)) return;
  if (await hasAccess(authId)) return;
  throw new ApiError(402, "Subscription required", "", "SUBSCRIPTION_REQUIRED");
};
