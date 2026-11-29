import {
  SubscriptionEnv,
  SubscriptionPlan,
  SubscriptionStatus,
  SubscriptionStore,
} from "@prisma/client";

// The part of a Subscription row that RevenueCat events and syncs change.
export type TSubscriptionState = {
  status: SubscriptionStatus;
  plan: SubscriptionPlan | null;
  store: SubscriptionStore | null;
  productId: string | null;
  originalTransactionId: string | null;
  periodStartsAt: Date | null;
  expiresAt: Date | null;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  willRenew: boolean;
  storeCountry: string | null;
  environment: SubscriptionEnv;
  lastEventAt: Date | null;
};

// Subset of the RevenueCat webhook event that the mapping reads.
export type TRevenueCatEvent = {
  id: string;
  type: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  period_type?: string;
  purchased_at_ms?: number;
  expiration_at_ms?: number | null;
  event_timestamp_ms?: number;
  store?: string;
  environment?: string;
  country_code?: string;
  cancel_reason?: string;
  grace_period_expiration_at_ms?: number | null;
  original_transaction_id?: string;
  transferred_from?: string[];
  transferred_to?: string[];
};

export type TSubscriptionPush = "billingIssue" | "expired" | "refunded";

export type TEventResult = {
  // true when the event is older than the stored state and was ignored
  skipped: boolean;
  // null when the event does not change any state (store only)
  next: TSubscriptionState | null;
  push: TSubscriptionPush | null;
  markTrialUsed: boolean;
};

export const planFromProductId = (
  productId: string | null | undefined,
  fallback: SubscriptionPlan | null = null
): SubscriptionPlan | null => {
  const id = (productId ?? "").toLowerCase();
  if (id.includes("year") || id.includes("annual"))
    return SubscriptionPlan.YEARLY;
  if (id.includes("month")) return SubscriptionPlan.MONTHLY;
  return fallback;
};

export const storeFromRevenueCat = (
  store: string | null | undefined
): SubscriptionStore | null => {
  if (!store) return null;
  switch (store.toUpperCase()) {
    case "APP_STORE":
    case "MAC_APP_STORE":
      return SubscriptionStore.APP_STORE;
    case "PLAY_STORE":
      return SubscriptionStore.PLAY_STORE;
    case "PROMOTIONAL":
      return SubscriptionStore.PROMOTIONAL;
    default:
      return SubscriptionStore.OTHER;
  }
};

export const emptyState = (): TSubscriptionState => ({
  status: SubscriptionStatus.EXPIRED,
  plan: null,
  store: null,
  productId: null,
  originalTransactionId: null,
  periodStartsAt: null,
  expiresAt: null,
  trialStartedAt: null,
  trialEndsAt: null,
  willRenew: false,
  storeCountry: null,
  environment: SubscriptionEnv.PRODUCTION,
  lastEventAt: null,
});

const toDate = (ms: number | null | undefined) =>
  typeof ms === "number" ? new Date(ms) : null;

// Marks a subscription as ended (the losing side of a TRANSFER).
export const expireState = (
  current: TSubscriptionState,
  at: Date
): TSubscriptionState => ({
  ...current,
  status: SubscriptionStatus.EXPIRED,
  willRenew: false,
  expiresAt:
    current.expiresAt && current.expiresAt < at ? current.expiresAt : at,
  lastEventAt: at,
});

// Pure mapping: a RevenueCat event applied to the current state.
export const applyEvent = (
  current: TSubscriptionState | null,
  event: TRevenueCatEvent,
  now: Date = new Date()
): TEventResult => {
  const none: TEventResult = {
    skipped: false,
    next: null,
    push: null,
    markTrialUsed: false,
  };

  const eventAt = toDate(event.event_timestamp_ms);
  if (
    eventAt &&
    current?.lastEventAt &&
    eventAt.getTime() < current.lastEventAt.getTime()
  ) {
    return { ...none, skipped: true };
  }

  const handled = [
    "INITIAL_PURCHASE",
    "RENEWAL",
    "UNCANCELLATION",
    "PRODUCT_CHANGE",
    "CANCELLATION",
    "BILLING_ISSUE",
    "SUBSCRIPTION_PAUSED",
    "EXPIRATION",
  ];
  if (!handled.includes(event.type)) return none;
  // a product change cannot create a subscription out of nothing
  if (event.type === "PRODUCT_CHANGE" && !current) return none;

  const expiresAt = toDate(event.expiration_at_ms);
  const isTrial = event.period_type?.toUpperCase() === "TRIAL";
  const base = current ?? emptyState();

  const next: TSubscriptionState = {
    ...base,
    productId: event.product_id ?? base.productId,
    plan: planFromProductId(event.product_id, base.plan),
    store: storeFromRevenueCat(event.store) ?? base.store,
    environment: event.environment
      ? event.environment.toUpperCase() === "SANDBOX"
        ? SubscriptionEnv.SANDBOX
        : SubscriptionEnv.PRODUCTION
      : base.environment,
    expiresAt: expiresAt ?? base.expiresAt,
    periodStartsAt: toDate(event.purchased_at_ms) ?? base.periodStartsAt,
    storeCountry: event.country_code?.toUpperCase() ?? base.storeCountry,
    originalTransactionId:
      event.original_transaction_id ?? base.originalTransactionId,
    lastEventAt: eventAt ?? base.lastEventAt,
  };
  let push: TSubscriptionPush | null = null;

  switch (event.type) {
    case "INITIAL_PURCHASE":
      next.status = isTrial
        ? SubscriptionStatus.TRIAL
        : SubscriptionStatus.ACTIVE;
      next.willRenew = true;
      if (isTrial) {
        next.trialStartedAt = toDate(event.purchased_at_ms);
        next.trialEndsAt = expiresAt;
      }
      break;
    case "RENEWAL":
      next.status = SubscriptionStatus.ACTIVE;
      next.willRenew = true;
      break;
    case "UNCANCELLATION":
      next.status =
        isTrial && (!expiresAt || expiresAt > now)
          ? SubscriptionStatus.TRIAL
          : SubscriptionStatus.ACTIVE;
      next.willRenew = true;
      break;
    case "PRODUCT_CHANGE":
      // only the product, plan and period fields above change
      break;
    case "CANCELLATION":
      if (event.cancel_reason === "CUSTOMER_SUPPORT") {
        next.status = SubscriptionStatus.REFUNDED;
        next.expiresAt = now;
        push = "refunded";
      } else {
        next.status = SubscriptionStatus.CANCELLED;
      }
      next.willRenew = false;
      break;
    case "BILLING_ISSUE": {
      const grace = toDate(event.grace_period_expiration_at_ms);
      const inGrace =
        (!!grace && grace > now) || (!!expiresAt && expiresAt > now);
      next.status = inGrace
        ? SubscriptionStatus.GRACE_PERIOD
        : SubscriptionStatus.BILLING_ISSUE;
      if (grace) next.expiresAt = grace;
      push = "billingIssue";
      break;
    }
    case "SUBSCRIPTION_PAUSED":
      next.status = SubscriptionStatus.PAUSED;
      break;
    case "EXPIRATION":
      next.status = SubscriptionStatus.EXPIRED;
      next.willRenew = false;
      push = "expired";
      break;
  }

  return {
    skipped: false,
    next,
    push,
    markTrialUsed: isTrial || next.status === SubscriptionStatus.TRIAL,
  };
};
