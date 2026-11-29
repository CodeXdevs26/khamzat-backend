import { NotificationModelType, SubscriptionStatus } from "@prisma/client";
import { getSettings } from "../modules/appSetting/appSetting.service";
import prisma from "../utils/prisma";
import { sendNotification } from "../utils/sendNotification";
import { t } from "../utils/uiText";

const DAY_MS = 24 * 60 * 60 * 1000;
// fixed key so only one instance runs the job at a time
const ADVISORY_LOCK_KEY = 7_204_001n;

type TTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// Trials that end within the reminder window and were not reminded yet.
export const selectDueTrialReminders = (
  tx: TTx,
  now: Date,
  daysBefore: number
) =>
  tx.subscription.findMany({
    where: {
      status: SubscriptionStatus.TRIAL,
      willRenew: true,
      trialReminderSentAt: null,
      trialEndsAt: {
        gt: now,
        lte: new Date(now.getTime() + daysBefore * DAY_MS),
      },
    },
    include: {
      auth: {
        select: {
          userProfile: {
            select: { activeCourse: { select: { baseLanguageId: true } } },
          },
        },
      },
    },
  });

// Sends the "trial ends soon" push once per trial. Returns how many were sent.
export const runTrialReminder = async (now: Date = new Date()) =>
  prisma.$transaction(
    async tx => {
      const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${ADVISORY_LOCK_KEY}::bigint) AS locked`;
      if (!lock?.locked) return 0;

      const { trialReminderDaysBefore } = await getSettings();
      const due = await selectDueTrialReminders(
        tx,
        now,
        trialReminderDaysBefore
      );

      for (const subscription of due) {
        const endsAt = subscription.trialEndsAt as Date;
        const languageId =
          subscription.auth.userProfile?.activeCourse?.baseLanguageId;
        const days = Math.max(
          1,
          Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS)
        );
        await sendNotification({
          receiverId: subscription.authId,
          message:
            days === 1
              ? await t(languageId, "push.trialEnding.titleTomorrow")
              : await t(languageId, "push.trialEnding.title", { days }),
          description: await t(languageId, "push.trialEnding.body", {
            date: endsAt.toISOString().slice(0, 10),
          }),
          modelType: NotificationModelType.Subscription,
          referenceId: subscription.authId,
        });
        await tx.subscription.update({
          where: { id: subscription.id },
          data: { trialReminderSentAt: now },
        });
      }
      return due.length;
    },
    { timeout: 60_000 }
  );
