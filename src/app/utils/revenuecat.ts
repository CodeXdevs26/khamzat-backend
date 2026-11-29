import axios from "axios";
import {
  SubscriptionEnv,
  SubscriptionPlan,
  SubscriptionStatus,
  SubscriptionStore,
} from "@prisma/client";
import config from "../config";
import { planFromProductId, storeFromRevenueCat } from "./subscriptionState";

const API_BASE = "https://api.revenuecat.com/v1";

type TRcEntitlement = {
  expires_date?: string | null;
  product_identifier?: string;
  purchase_date?: string | null;
};

type TRcSubscription = {
  expires_date?: string | null;
  purchase_date?: string | null;
  period_type?: string;
  store?: string;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
  refunded_at?: string | null;
  grace_period_expires_date?: string | null;
  is_sandbox?: boolean;
};

export type TRcSubscriber = {
  entitlements?: Record<string, TRcEntitlement>;
  subscriptions?: Record<string, TRcSubscription>;
  management_url?: string | null;
};

// State derived from a subscriber. `storeCountry` is not part of it (the REST
// API does not return it), so the stored value is kept.
export type TSubscriberState = {
  status: SubscriptionStatus;
  plan: SubscriptionPlan | null;
  store: SubscriptionStore | null;
  productId: string | null;
  periodStartsAt: Date | null;
  expiresAt: Date | null;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  willRenew: boolean;
  environment: SubscriptionEnv;
  managementUrl: string | null;
  sawTrial: boolean;
};

export const isRevenueCatConfigured = () => !!config.revenuecat.apiKey;

export const fetchSubscriber = async (
  appUserId: string
): Promise<TRcSubscriber> => {
  const response = await axios.get<{ subscriber: TRcSubscriber }>(
    `${API_BASE}/subscribers/${encodeURIComponent(appUserId)}`,
    {
      headers: { Authorization: `Bearer ${config.revenuecat.apiKey}` },
      timeout: 10_000,
    }
  );
  return response.data.subscriber;
};

const toDate = (value: string | null | undefined) =>
  value ? new Date(value) : null;

export const subscriberToState = (
  subscriber: TRcSubscriber,
  entitlementId = "premium",
  now: Date = new Date()
): TSubscriberState | null => {
  const subscriptions = subscriber.subscriptions ?? {};
  const entitlement = subscriber.entitlements?.[entitlementId];

  let productId = entitlement?.product_identifier ?? null;
  if (!productId || !subscriptions[productId]) {
    // no usable entitlement: fall back to the latest subscription
    const latest = Object.entries(subscriptions).sort(
      ([, a], [, b]) =>
        (toDate(b.expires_date)?.getTime() ?? Infinity) -
        (toDate(a.expires_date)?.getTime() ?? Infinity)
    )[0];
    productId = latest?.[0] ?? null;
  }
  if (!productId) return null;

  const sub = subscriptions[productId];
  if (!sub) return null;

  const expiresAt = toDate(sub.expires_date ?? entitlement?.expires_date);
  const grace = toDate(sub.grace_period_expires_date);
  const graceActive = !!grace && grace > now;
  const isTrial = sub.period_type?.toLowerCase() === "trial";

  let status: SubscriptionStatus;
  if (sub.refunded_at) status = SubscriptionStatus.REFUNDED;
  else if (expiresAt && expiresAt < now && !graceActive)
    status = SubscriptionStatus.EXPIRED;
  else if (sub.billing_issues_detected_at && graceActive)
    status = SubscriptionStatus.GRACE_PERIOD;
  else if (sub.billing_issues_detected_at)
    status = SubscriptionStatus.BILLING_ISSUE;
  else if (sub.unsubscribe_detected_at) status = SubscriptionStatus.CANCELLED;
  else if (isTrial) status = SubscriptionStatus.TRIAL;
  else status = SubscriptionStatus.ACTIVE;

  const ended =
    status === SubscriptionStatus.REFUNDED ||
    status === SubscriptionStatus.EXPIRED ||
    status === SubscriptionStatus.CANCELLED;
  const purchasedAt = toDate(sub.purchase_date);

  return {
    status,
    plan: planFromProductId(productId),
    store: storeFromRevenueCat(sub.store),
    productId,
    periodStartsAt: purchasedAt,
    expiresAt:
      status === SubscriptionStatus.GRACE_PERIOD && grace ? grace : expiresAt,
    trialStartedAt: isTrial ? purchasedAt : null,
    trialEndsAt: isTrial ? expiresAt : null,
    willRenew: !ended,
    environment: sub.is_sandbox
      ? SubscriptionEnv.SANDBOX
      : SubscriptionEnv.PRODUCTION,
    managementUrl: subscriber.management_url ?? null,
    sawTrial: isTrial,
  };
};
