import crypto from "crypto";
import axios from "axios";
import {
  NotificationModelType,
  Prisma,
  Subscription,
  SubscriptionStatus,
} from "@prisma/client";
import ApiError from "../../classes/ApiError";
import config from "../../config";
import { calculatePagination } from "../../utils/paginationCalculation";
import prisma from "../../utils/prisma";
import {
  fetchSubscriber,
  isRevenueCatConfigured,
  subscriberToState,
} from "../../utils/revenuecat";
import { sendNotification } from "../../utils/sendNotification";
import {
  applyEvent,
  expireState,
  TRevenueCatEvent,
  TSubscriptionPush,
  TSubscriptionState,
} from "../../utils/subscriptionState";
import { t } from "../../utils/uiText";
import { ACCESS_STATUSES, computeHasAccess } from "../../utils/entitlement";
import { getSettings } from "../appSetting/appSetting.service";
import { TListSubscriptionsQuery } from "./subscription.validation";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const stateOf = (row: Subscription | null): TSubscriptionState | null =>
  row
    ? {
        status: row.status,
        plan: row.plan,
        store: row.store,
        productId: row.productId,
        originalTransactionId: row.originalTransactionId,
        periodStartsAt: row.periodStartsAt,
        expiresAt: row.expiresAt,
        trialStartedAt: row.trialStartedAt,
        trialEndsAt: row.trialEndsAt,
        willRenew: row.willRenew,
        storeCountry: row.storeCountry,
        environment: row.environment,
        lastEventAt: row.lastEventAt,
      }
    : null;

// The access summary shared by GET /subscriptions/me and GET /profile.
export const getSubscriptionSummary = async (authId: string) => {
  const [subscription, auth, settings] = await Promise.all([
    prisma.subscription.findUnique({ where: { authId } }),
    prisma.auth.findUnique({
      where: { id: authId },
      select: { trialUsedAt: true },
    }),
    getSettings(),
  ]);

  return {
    status: subscription?.status ?? null,
    plan: subscription?.plan ?? null,
    store: subscription?.store ?? null,
    expiresAt: subscription?.expiresAt ?? null,
    trialEndsAt: subscription?.trialEndsAt ?? null,
    willRenew: subscription?.willRenew ?? false,
    hasAccess: computeHasAccess(subscription, settings),
    trialEligible: !auth?.trialUsedAt,
    paywallEnabled: settings.paywallEnabled,
    managementUrl: subscription?.managementUrl ?? null,
  };
};

const refreshFromRevenueCat = async (authId: string) => {
  let subscriber;
  try {
    subscriber = await fetchSubscriber(authId);
  } catch (error: unknown) {
    // an unknown app user means nothing was ever purchased
    if (axios.isAxiosError(error) && error.response?.status === 404) return;
    throw new ApiError(
      502,
      "Could not reach the subscription provider",
      "",
      "REVENUECAT_UNAVAILABLE"
    );
  }

  const state = subscriberToState(subscriber);
  if (!state) return;

  const { managementUrl, sawTrial, ...fields } = state;
  await prisma.$transaction([
    prisma.subscription.upsert({
      where: { authId },
      create: { authId, ...fields, managementUrl },
      update: { ...fields, managementUrl },
    }),
    ...(sawTrial
      ? [
          prisma.auth.updateMany({
            where: { id: authId, trialUsedAt: null },
            data: { trialUsedAt: new Date() },
          }),
        ]
      : []),
  ]);
};

const getMyStatus = (authId: string) => getSubscriptionSummary(authId);

const sync = async (authId: string) => {
  if (!isRevenueCatConfigured())
    throw new ApiError(
      503,
      "Subscription provider is not configured",
      "",
      "REVENUECAT_NOT_CONFIGURED"
    );
  await refreshFromRevenueCat(authId);
  return getSubscriptionSummary(authId);
};

// ---------- webhook ----------

export const verifyWebhookSecret = (header: string | undefined) => {
  const secret = config.revenuecat.webhookSecret;
  if (!secret || !header) throw new ApiError(401, "Unauthorized");

  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header);
  if (
    expected.length !== received.length ||
    !crypto.timingSafeEqual(expected, received)
  )
    throw new ApiError(401, "Unauthorized");
};

const existingAuthIds = async (candidates: (string | undefined)[]) => {
  const ids = [
    ...new Set(candidates.filter((c): c is string => !!c && UUID_RE.test(c))),
  ];
  if (!ids.length) return [];
  const found = await prisma.auth.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });
  const set = new Set(found.map(a => a.id));
  return ids.filter(id => set.has(id));
};

const resolveAuthId = async (event: TRevenueCatEvent) => {
  const [first] = await existingAuthIds(
    event.type === "TRANSFER"
      ? [...(event.transferred_to ?? [])]
      : [
          event.app_user_id,
          event.original_app_user_id,
          ...(event.aliases ?? []),
        ]
  );
  return first ?? null;
};

const sendSubscriptionPush = async (
  authId: string,
  kind: TSubscriptionPush
) => {
  const profile = await prisma.userProfile.findUnique({
    where: { authId },
    select: { activeCourse: { select: { baseLanguageId: true } } },
  });
  const languageId = profile?.activeCourse?.baseLanguageId;
  await sendNotification({
    receiverId: authId,
    message: await t(languageId, `push.subscription.${kind}.title`),
    description: await t(languageId, `push.subscription.${kind}.body`),
    modelType: NotificationModelType.Subscription,
    referenceId: authId,
  });
};

const applyToUser = async (
  authId: string,
  eventRowId: string,
  event: TRevenueCatEvent
) => {
  const result = await prisma.$transaction(async tx => {
    const current = stateOf(
      await tx.subscription.findUnique({ where: { authId } })
    );
    const outcome = applyEvent(current, event);

    if (outcome.next) {
      await tx.subscription.upsert({
        where: { authId },
        create: { authId, ...outcome.next },
        update: outcome.next,
      });
    }
    if (outcome.markTrialUsed) {
      await tx.auth.updateMany({
        where: { id: authId, trialUsedAt: null },
        data: { trialUsedAt: new Date() },
      });
    }
    await tx.subscriptionEvent.update({
      where: { id: eventRowId },
      data: { processedAt: new Date() },
    });
    return outcome;
  });

  if (result.push) await sendSubscriptionPush(authId, result.push);
  return result;
};

const handleWebhook = async (body: { event: Record<string, unknown> }) => {
  const event = body.event as unknown as TRevenueCatEvent;
  const authId = await resolveAuthId(event);

  let row;
  try {
    row = await prisma.subscriptionEvent.create({
      data: {
        externalEventId: event.id,
        authId,
        type: event.type,
        payload: body as Prisma.InputJsonValue,
        eventAt:
          typeof event.event_timestamp_ms === "number"
            ? new Date(event.event_timestamp_ms)
            : null,
      },
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === "P2002")
      return { duplicate: true };
    throw error;
  }

  if (!authId) return { duplicate: false, matched: false };

  try {
    if (event.type === "TRANSFER") {
      const fromIds = await existingAuthIds(event.transferred_from ?? []);
      const now = new Date();
      for (const fromId of fromIds) {
        const current = stateOf(
          await prisma.subscription.findUnique({ where: { authId: fromId } })
        );
        if (current && fromId !== authId)
          await prisma.subscription.update({
            where: { authId: fromId },
            data: expireState(current, now),
          });
      }
      if (isRevenueCatConfigured()) {
        try {
          await refreshFromRevenueCat(authId);
        } catch (error: unknown) {
          console.error(
            "RevenueCat refresh after TRANSFER failed:",
            error instanceof Error ? error.message : error
          );
        }
      }
      await prisma.subscriptionEvent.update({
        where: { id: row.id },
        data: { processedAt: new Date() },
      });
    } else {
      await applyToUser(authId, row.id, event);
    }
  } catch (error: unknown) {
    // let RevenueCat retry: remove the row so the retry is not a duplicate
    await prisma.subscriptionEvent
      .delete({ where: { id: row.id } })
      .catch(() => undefined);
    throw error;
  }

  return { duplicate: false, matched: true };
};

// ---------- admin ----------

const list = async (query: TListSubscriptionsQuery) => {
  const { page, take, skip } = calculatePagination({
    page: query.page || 1,
    limit: query.limit || 10,
  });

  const where: Prisma.SubscriptionWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.plan ? { plan: query.plan } : {}),
    ...(query.store ? { store: query.store } : {}),
    ...(query.search
      ? {
          auth: {
            OR: [
              { email: { contains: query.search, mode: "insensitive" } },
              {
                profile: {
                  name: { contains: query.search, mode: "insensitive" },
                },
              },
            ],
          },
        }
      : {}),
  };

  const [subscriptions, total] = await Promise.all([
    prisma.subscription.findMany({
      where,
      skip,
      take,
      orderBy: { updatedAt: "desc" },
      include: {
        auth: {
          select: { email: true, profile: { select: { name: true } } },
        },
      },
    }),
    prisma.subscription.count({ where }),
  ]);

  return { meta: { page, limit: take, total }, subscriptions };
};

const stats = async () => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const live = { expiresAt: { gt: now } };

  const [
    trials,
    activeMonthly,
    activeYearly,
    billingIssues,
    expired,
    refunded,
    cancellations,
    countries,
  ] = await Promise.all([
    prisma.subscription.count({
      where: { status: SubscriptionStatus.TRIAL, ...live },
    }),
    prisma.subscription.count({
      where: {
        status: { in: ACCESS_STATUSES.filter(s => s !== "TRIAL") },
        plan: "MONTHLY",
        ...live,
      },
    }),
    prisma.subscription.count({
      where: {
        status: { in: ACCESS_STATUSES.filter(s => s !== "TRIAL") },
        plan: "YEARLY",
        ...live,
      },
    }),
    prisma.subscription.count({
      where: {
        status: {
          in: [
            SubscriptionStatus.BILLING_ISSUE,
            SubscriptionStatus.GRACE_PERIOD,
          ],
        },
      },
    }),
    prisma.subscription.count({
      where: { status: SubscriptionStatus.EXPIRED },
    }),
    prisma.subscription.count({
      where: { status: SubscriptionStatus.REFUNDED },
    }),
    prisma.subscriptionEvent.findMany({
      where: {
        type: "CANCELLATION",
        authId: { not: null },
        OR: [
          { eventAt: { gte: monthStart } },
          { eventAt: null, createdAt: { gte: monthStart } },
        ],
      },
      select: { authId: true, payload: true },
    }),
    prisma.subscription.groupBy({
      by: ["storeCountry"],
      where: {
        status: { in: ACCESS_STATUSES },
        ...live,
        storeCountry: { not: null },
      },
      _count: { _all: true },
    }),
  ]);

  const cancelledUsers = new Set(
    cancellations
      .filter(row => {
        const event = (row.payload as { event?: { cancel_reason?: string } })
          ?.event;
        return event?.cancel_reason !== "CUSTOMER_SUPPORT";
      })
      .map(row => row.authId)
  );

  return {
    trials,
    activeMonthly,
    activeYearly,
    cancelledThisMonth: cancelledUsers.size,
    billingIssues,
    expired,
    refunded,
    byCountry: countries
      .map(c => ({ country: c.storeCountry as string, count: c._count._all }))
      .sort((a, b) => b.count - a.count),
  };
};

export const subscriptionServices = {
  getMyStatus,
  sync,
  handleWebhook,
  list,
  stats,
};
