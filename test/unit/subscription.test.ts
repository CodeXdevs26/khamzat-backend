import { SubscriptionStatus as S } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { computeHasAccess, isLevelFree } from "../../src/app/utils/entitlement";
import { subscriberToState } from "../../src/app/utils/revenuecat";
import {
  applyEvent,
  emptyState,
  planFromProductId,
  TRevenueCatEvent,
  TSubscriptionState,
} from "../../src/app/utils/subscriptionState";

const NOW = new Date("2026-06-15T12:00:00Z");
const DAY = 86_400_000;
const ms = (offsetDays: number) => NOW.getTime() + offsetDays * DAY;

const event = (over: Partial<TRevenueCatEvent>): TRevenueCatEvent => ({
  id: "e1",
  type: "INITIAL_PURCHASE",
  product_id: "dendalar_premium_monthly",
  period_type: "NORMAL",
  purchased_at_ms: ms(0),
  expiration_at_ms: ms(30),
  event_timestamp_ms: ms(0),
  store: "APP_STORE",
  environment: "PRODUCTION",
  country_code: "de",
  ...over,
});

const stateWith = (over: Partial<TSubscriptionState>): TSubscriptionState => ({
  ...emptyState(),
  status: S.ACTIVE,
  expiresAt: new Date(ms(10)),
  lastEventAt: new Date(ms(-1)),
  ...over,
});

describe("applyEvent", () => {
  it("INITIAL_PURCHASE trial starts a trial", () => {
    const r = applyEvent(
      null,
      event({ period_type: "TRIAL", expiration_at_ms: ms(7) }),
      NOW
    );
    expect(r.next?.status).toBe(S.TRIAL);
    expect(r.next?.trialEndsAt).toEqual(new Date(ms(7)));
    expect(r.next?.trialStartedAt).toEqual(new Date(ms(0)));
    expect(r.next?.willRenew).toBe(true);
    expect(r.next?.plan).toBe("MONTHLY");
    expect(r.next?.storeCountry).toBe("DE");
    expect(r.markTrialUsed).toBe(true);
  });

  it("INITIAL_PURCHASE paid is ACTIVE", () => {
    const r = applyEvent(null, event({}), NOW);
    expect(r.next?.status).toBe(S.ACTIVE);
    expect(r.markTrialUsed).toBe(false);
  });

  it("RENEWAL converts a trial", () => {
    const r = applyEvent(
      stateWith({ status: S.TRIAL }),
      event({ type: "RENEWAL" }),
      NOW
    );
    expect(r.next?.status).toBe(S.ACTIVE);
    expect(r.next?.willRenew).toBe(true);
  });

  it("UNCANCELLATION restores ACTIVE or TRIAL", () => {
    const base = stateWith({ status: S.CANCELLED });
    expect(
      applyEvent(base, event({ type: "UNCANCELLATION" }), NOW).next?.status
    ).toBe(S.ACTIVE);
    expect(
      applyEvent(
        base,
        event({
          type: "UNCANCELLATION",
          period_type: "TRIAL",
          expiration_at_ms: ms(3),
        }),
        NOW
      ).next?.status
    ).toBe(S.TRIAL);
  });

  it("PRODUCT_CHANGE only updates the product", () => {
    const r = applyEvent(
      stateWith({ status: S.CANCELLED }),
      event({ type: "PRODUCT_CHANGE", product_id: "dendalar_premium_yearly" }),
      NOW
    );
    expect(r.next?.status).toBe(S.CANCELLED);
    expect(r.next?.plan).toBe("YEARLY");
    expect(
      applyEvent(null, event({ type: "PRODUCT_CHANGE" }), NOW).next
    ).toBeNull();
  });

  it("CANCELLATION keeps access, a refund ends it", () => {
    const cancel = applyEvent(
      stateWith({}),
      event({ type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE" }),
      NOW
    );
    expect(cancel.next?.status).toBe(S.CANCELLED);
    expect(cancel.next?.willRenew).toBe(false);
    expect(cancel.push).toBeNull();

    const refund = applyEvent(
      stateWith({}),
      event({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" }),
      NOW
    );
    expect(refund.next?.status).toBe(S.REFUNDED);
    expect(refund.next?.expiresAt).toEqual(NOW);
    expect(refund.push).toBe("refunded");
  });

  it("BILLING_ISSUE maps to grace or billing issue", () => {
    const grace = applyEvent(
      stateWith({}),
      event({
        type: "BILLING_ISSUE",
        grace_period_expiration_at_ms: ms(5),
        expiration_at_ms: ms(-1),
      }),
      NOW
    );
    expect(grace.next?.status).toBe(S.GRACE_PERIOD);
    expect(grace.next?.expiresAt).toEqual(new Date(ms(5)));
    expect(grace.push).toBe("billingIssue");

    const issue = applyEvent(
      stateWith({}),
      event({ type: "BILLING_ISSUE", expiration_at_ms: ms(-1) }),
      NOW
    );
    expect(issue.next?.status).toBe(S.BILLING_ISSUE);
  });

  it("SUBSCRIPTION_PAUSED and EXPIRATION", () => {
    expect(
      applyEvent(stateWith({}), event({ type: "SUBSCRIPTION_PAUSED" }), NOW)
        .next?.status
    ).toBe(S.PAUSED);
    const exp = applyEvent(
      stateWith({}),
      event({ type: "EXPIRATION", expiration_at_ms: ms(-1) }),
      NOW
    );
    expect(exp.next?.status).toBe(S.EXPIRED);
    expect(exp.next?.willRenew).toBe(false);
    expect(exp.push).toBe("expired");
  });

  it("TEST and unknown types change nothing", () => {
    expect(
      applyEvent(stateWith({}), event({ type: "TEST" }), NOW).next
    ).toBeNull();
    expect(
      applyEvent(stateWith({}), event({ type: "WHATEVER" }), NOW).next
    ).toBeNull();
  });

  it("skips events older than the stored state", () => {
    const r = applyEvent(
      stateWith({ lastEventAt: new Date(ms(2)) }),
      event({ type: "EXPIRATION", event_timestamp_ms: ms(1) }),
      NOW
    );
    expect(r.skipped).toBe(true);
    expect(r.next).toBeNull();
  });

  it("derives the plan from the product id", () => {
    expect(planFromProductId("x_annual")).toBe("YEARLY");
    expect(planFromProductId("x_month")).toBe("MONTHLY");
    expect(planFromProductId("other", "YEARLY")).toBe("YEARLY");
  });
});

const iso = (offsetDays: number) => new Date(ms(offsetDays)).toISOString();
const subscriber = (sub: Record<string, unknown>, entitlement = true) => ({
  entitlements: entitlement
    ? { premium: { product_identifier: "dendalar_premium_yearly" } }
    : {},
  subscriptions: {
    dendalar_premium_yearly: {
      expires_date: iso(30),
      purchase_date: iso(-1),
      period_type: "normal",
      store: "app_store",
      ...sub,
    },
  },
  management_url: "https://apps.apple.com/account/subscriptions",
});

describe("subscriberToState", () => {
  it("returns null without any subscription", () => {
    expect(
      subscriberToState({ entitlements: {}, subscriptions: {} }, "premium", NOW)
    ).toBeNull();
  });

  const cases: [Record<string, unknown>, S][] = [
    [{}, S.ACTIVE],
    [{ period_type: "trial" }, S.TRIAL],
    [{ unsubscribe_detected_at: iso(-1) }, S.CANCELLED],
    [{ billing_issues_detected_at: iso(-1) }, S.BILLING_ISSUE],
    [
      {
        billing_issues_detected_at: iso(-1),
        expires_date: iso(-1),
        grace_period_expires_date: iso(3),
      },
      S.GRACE_PERIOD,
    ],
    [{ expires_date: iso(-2) }, S.EXPIRED],
    [{ refunded_at: iso(-1) }, S.REFUNDED],
  ];
  it.each(cases)("derives the status for fixture %#", (fixture, status) => {
    expect(subscriberToState(subscriber(fixture), "premium", NOW)?.status).toBe(
      status
    );
  });

  it("maps plan, store, trial dates and management url", () => {
    const state = subscriberToState(
      subscriber({
        period_type: "trial",
        is_sandbox: true,
        expires_date: iso(7),
      }),
      "premium",
      NOW
    );
    expect(state?.plan).toBe("YEARLY");
    expect(state?.store).toBe("APP_STORE");
    expect(state?.environment).toBe("SANDBOX");
    expect(state?.trialEndsAt).toEqual(new Date(ms(7)));
    expect(state?.sawTrial).toBe(true);
    expect(state?.managementUrl).toContain("apple.com");
  });

  it("falls back to the latest subscription without an entitlement", () => {
    expect(
      subscriberToState(subscriber({}, false), "premium", NOW)?.status
    ).toBe(S.ACTIVE);
  });
});

describe("computeHasAccess", () => {
  const on = { paywallEnabled: true, freeAccessCountries: ["RU"] };
  const sub = (
    status: S,
    expiresInDays: number | null,
    country: string | null = null
  ) => ({
    status,
    expiresAt: expiresInDays === null ? null : new Date(ms(expiresInDays)),
    storeCountry: country,
  });

  it("is open when the paywall is off", () => {
    expect(computeHasAccess(null, { ...on, paywallEnabled: false }, NOW)).toBe(
      true
    );
  });

  it("needs a subscription when the paywall is on", () => {
    expect(computeHasAccess(null, on, NOW)).toBe(false);
  });

  const matrix: [S, number | null, boolean][] = [
    [S.TRIAL, 3, true],
    [S.ACTIVE, 3, true],
    [S.CANCELLED, 3, true],
    [S.GRACE_PERIOD, 3, true],
    [S.BILLING_ISSUE, 3, false],
    [S.EXPIRED, 3, false],
    [S.REFUNDED, 3, false],
    [S.PAUSED, 3, false],
    [S.ACTIVE, -1, false],
    [S.ACTIVE, null, false],
  ];
  it.each(matrix)("status %s expiring in %s days gives %s", (s, d, ok) => {
    expect(computeHasAccess(sub(s, d), on, NOW)).toBe(ok);
  });

  it("grants free-country users access", () => {
    expect(computeHasAccess(sub(S.EXPIRED, -5, "RU"), on, NOW)).toBe(true);
    expect(computeHasAccess(sub(S.EXPIRED, -5, "DE"), on, NOW)).toBe(false);
  });
});

describe("isLevelFree", () => {
  it("honours isFree and freeLevelCount", () => {
    expect(
      isLevelFree({ isFree: false, index: 1 }, { freeLevelCount: 0 })
    ).toBe(false);
    expect(isLevelFree({ isFree: true, index: 5 }, { freeLevelCount: 0 })).toBe(
      true
    );
    expect(
      isLevelFree({ isFree: false, index: 2 }, { freeLevelCount: 2 })
    ).toBe(true);
    expect(
      isLevelFree({ isFree: false, index: 3 }, { freeLevelCount: 2 })
    ).toBe(false);
  });
});
