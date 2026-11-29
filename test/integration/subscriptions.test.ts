import { randomBytes } from "crypto";
import request from "supertest";
import { NotificationModelType, UserRole } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app/app";
import prisma from "../../src/app/utils/prisma";
import { runTrialReminder } from "../../src/app/jobs/trialReminder";
import {
  bearer,
  cleanup,
  COURSE,
  createContent,
  createUser,
  DEFAULT_SETTINGS,
  LANGUAGE,
  TLevelContent,
  TTestUser,
} from "./helpers";

const API = "/api/v1";
const WEBHOOK = `${API}/subscriptions/webhooks/revenuecat`;
const SECRET = "Bearer test-secret";
const DAY_MS = 24 * 60 * 60 * 1000;

const uid = () => randomBytes(4).toString("hex");

describe("subscriptions, webhook, paywall and trial reminder", () => {
  let admin: TTestUser;
  let learner: TTestUser;
  let content: TLevelContent[];
  const t0 = Date.now();

  const sendEvent = (
    event: Record<string, unknown>,
    authorization: string | null = SECRET
  ) => {
    const req = request(app).post(WEBHOOK);
    if (authorization !== null) req.set("Authorization", authorization);
    return req.send({ api_version: "1.0", event });
  };

  const baseEvent = (
    type: string,
    at: number,
    extra: Record<string, unknown> = {}
  ) => ({
    id: `evt-${uid()}`,
    type,
    app_user_id: learner.id,
    product_id: "dendalar_monthly",
    store: "APP_STORE",
    environment: "SANDBOX",
    country_code: "US",
    event_timestamp_ms: at,
    purchased_at_ms: t0,
    ...extra,
  });

  const mySubscription = () =>
    request(app)
      .get(`${API}/subscriptions/me`)
      .set("Authorization", bearer(learner));

  const setPaywall = (patch: Record<string, unknown>) =>
    request(app)
      .patch(`${API}/app-settings`)
      .set("Authorization", bearer(admin))
      .send(patch);

  beforeAll(async () => {
    admin = await createUser({ role: UserRole.ADMIN });
    learner = await createUser();
    content = await createContent(LANGUAGE.ce);
    const enrol = await request(app)
      .post(`${API}/me/courses`)
      .set("Authorization", bearer(learner))
      .send({ courseId: COURSE.chechenEnglish });
    expect(enrol.status).toBe(201);
  });

  afterAll(async () => {
    await setPaywall(DEFAULT_SETTINGS);
    await cleanup();
  });

  describe("webhook authentication", () => {
    it("rejects a missing Authorization header with 401", async () => {
      const res = await sendEvent(baseEvent("INITIAL_PURCHASE", t0), null);
      expect(res.status).toBe(401);
    });

    it("rejects a wrong secret with 401 and stores nothing", async () => {
      const event = baseEvent("INITIAL_PURCHASE", t0);
      const res = await sendEvent(event, "Bearer wrong-secret");
      expect(res.status).toBe(401);
      const stored = await prisma.subscriptionEvent.count({
        where: { externalEventId: event.id },
      });
      expect(stored).toBe(0);
    });
  });

  describe("event to state mapping", () => {
    const trialEnd = t0 + 7 * DAY_MS;
    let purchase: Record<string, unknown>;

    it("INITIAL_PURCHASE in a trial gives status TRIAL with access", async () => {
      purchase = baseEvent("INITIAL_PURCHASE", t0, {
        period_type: "TRIAL",
        expiration_at_ms: trialEnd,
      });
      const res = await sendEvent(purchase);
      expect(res.status).toBe(200);
      expect(res.body.data.duplicate).toBe(false);

      const me = await mySubscription();
      expect(me.body.data.status).toBe("TRIAL");
      expect(me.body.data.hasAccess).toBe(true);
    });

    it("replaying the same event id is a duplicate and changes nothing", async () => {
      const res = await sendEvent(purchase);
      expect(res.status).toBe(200);
      expect(res.body.data.duplicate).toBe(true);

      const events = await prisma.subscriptionEvent.count({
        where: { externalEventId: purchase.id },
      });
      expect(events).toBe(1);
      const me = await mySubscription();
      expect(me.body.data.status).toBe("TRIAL");
    });

    it("CANCELLATION gives CANCELLED and keeps access until expiry", async () => {
      const res = await sendEvent(
        baseEvent("CANCELLATION", t0 + 1000, {
          expiration_at_ms: trialEnd,
          cancel_reason: "UNSUBSCRIBE",
        })
      );
      expect(res.status).toBe(200);

      const me = await mySubscription();
      expect(me.body.data.status).toBe("CANCELLED");
      expect(me.body.data.willRenew).toBe(false);
      expect(me.body.data.hasAccess).toBe(true);
    });

    it("an older event than the stored state is ignored", async () => {
      await sendEvent(
        baseEvent("RENEWAL", t0 + 500, { expiration_at_ms: trialEnd })
      );
      const me = await mySubscription();
      expect(me.body.data.status).toBe("CANCELLED");
    });

    it("EXPIRATION gives EXPIRED", async () => {
      const res = await sendEvent(
        baseEvent("EXPIRATION", t0 + 2000, { expiration_at_ms: t0 + 1500 })
      );
      expect(res.status).toBe(200);

      const me = await mySubscription();
      expect(me.body.data.status).toBe("EXPIRED");
      expect(me.body.data.willRenew).toBe(false);
    });
  });

  describe("paywall gate", () => {
    let lessonOne: string;
    let lessonTwo: string;
    beforeAll(() => {
      lessonOne = content[0]!.sentenceLessonId;
      lessonTwo = content[1]!.sentenceLessonId;
    });

    it("with the paywall on and no access, premium levels are flagged and their lessons are 402", async () => {
      const on = await setPaywall({ paywallEnabled: true, freeLevelCount: 0 });
      expect(on.status).toBe(200);

      const levels = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      expect(levels.status).toBe(200);
      const flagged = levels.body.data.filter(
        (l: { isPremiumLocked: boolean }) => l.isPremiumLocked
      );
      expect(flagged.length).toBe(content.length);

      const locked = await request(app)
        .get(`${API}/questions/lesson/${lessonOne}`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      expect(locked.status).toBe(402);
      expect(locked.body.code).toBe("SUBSCRIPTION_REQUIRED");
    });

    it("progress and vocabulary are never gated", async () => {
      const summary = await request(app)
        .get(`${API}/vocabulary/summary`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      expect(summary.status).toBe(200);

      const pointer = await request(app)
        .patch(`${API}/profile/active-question`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish)
        .send({ questionId: content[0]!.sentenceQuestionIds[0] });
      expect(pointer.status).toBe(200);
    });

    it("admins are not gated", async () => {
      const res = await request(app)
        .get(`${API}/questions/lesson/${lessonOne}`)
        .set("Authorization", bearer(admin));
      expect(res.status).toBe(200);
    });

    it("a free tower (freeLevelCount covers tower 1) opens its lesson, tower 2 stays locked", async () => {
      const on = await setPaywall({ freeLevelCount: 1 });
      expect(on.status).toBe(200);

      const free = await request(app)
        .get(`${API}/questions/lesson/${lessonOne}`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      expect(free.status).toBe(200);

      const premium = await request(app)
        .get(`${API}/questions/lesson/${lessonTwo}`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      expect(premium.status).toBe(402);

      const levels = await request(app)
        .get(`${API}/levels`)
        .set("Authorization", bearer(learner))
        .set("X-Course-Id", COURSE.chechenEnglish);
      const byIndex = Object.fromEntries(
        levels.body.data.map(
          (l: { index: number; isPremiumLocked: boolean }) => [
            l.index,
            l.isPremiumLocked,
          ]
        )
      );
      expect(byIndex[1]).toBe(false);
      expect(byIndex[2]).toBe(true);
    });

    it("POST /subscriptions/sync without an API key is 503 REVENUECAT_NOT_CONFIGURED", async () => {
      const res = await request(app)
        .post(`${API}/subscriptions/sync`)
        .set("Authorization", bearer(learner));
      expect(res.status).toBe(503);
      expect(res.body.code).toBe("REVENUECAT_NOT_CONFIGURED");
    });
  });

  describe("trial reminder job", () => {
    it("sends exactly one reminder per trial, however often it runs", async () => {
      const reminded = await createUser();
      await prisma.subscription.create({
        data: {
          authId: reminded.id,
          status: "TRIAL",
          plan: "MONTHLY",
          store: "APP_STORE",
          willRenew: true,
          trialStartedAt: new Date(Date.now() - 6 * DAY_MS),
          trialEndsAt: new Date(Date.now() + DAY_MS),
          expiresAt: new Date(Date.now() + DAY_MS),
        },
      });

      await runTrialReminder();
      await runTrialReminder();

      const count = await prisma.notification.count({
        where: {
          receiverId: reminded.id,
          modelType: NotificationModelType.Subscription,
        },
      });
      expect(count).toBe(1);
    });
  });
});
