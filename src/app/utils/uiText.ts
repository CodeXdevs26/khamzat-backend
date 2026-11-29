import { TranslationEntity } from "@prisma/client";
import prisma from "./prisma";

// Interface texts the backend itself needs (push notifications). They are
// seeded as UI strings and used as the last-resort fallback here.
export const BACKEND_UI_STRINGS: {
  key: string;
  english: string;
  description: string;
  group: string;
}[] = [
  {
    key: "push.levelUnlocked.title",
    english: "Level {index} unlocked!",
    description: "Push title when a level is unlocked. Placeholder: {index}",
    group: "push",
  },
  {
    key: "push.levelUnlocked.body",
    english: "{name} is now open.",
    description: "Push body when a level is unlocked. Placeholder: {name}",
    group: "push",
  },
  {
    key: "push.chapterCompleted.title",
    english: "Chapter completed!",
    description: "Push title when a chapter is completed",
    group: "push",
  },
  {
    key: "push.chapterCompleted.body",
    english: "Chapter {index}: {name} is unlocked.",
    description:
      "Push body when a chapter is completed. Placeholders: {index}, {name}",
    group: "push",
  },
  {
    key: "push.vocabularyUnlocked.title",
    english: "{count} new words in your vocabulary",
    description: "Push title when words are unlocked. Placeholder: {count}",
    group: "push",
  },
  {
    key: "push.vocabularyUnlocked.body",
    english: "Open Vocabulary to start learning them.",
    description: "Push body when words are unlocked",
    group: "push",
  },
  {
    key: "push.trialEnding.title",
    english: "Your free trial ends in {days} days",
    description: "Push title before the trial ends. Placeholder: {days}",
    group: "push",
  },
  {
    key: "push.trialEnding.titleTomorrow",
    english: "Your free trial ends tomorrow",
    description: "Push title when the trial ends within one day",
    group: "push",
  },
  {
    key: "push.trialEnding.body",
    english: "Your subscription starts on {date} unless you cancel.",
    description: "Push body before the trial ends. Placeholder: {date}",
    group: "push",
  },
  {
    key: "push.subscription.billingIssue.title",
    english: "Payment problem",
    description: "Push title when a renewal payment fails",
    group: "push",
  },
  {
    key: "push.subscription.billingIssue.body",
    english:
      "There is a problem with your payment. Update it in your store settings.",
    description: "Push body when a renewal payment fails",
    group: "push",
  },
  {
    key: "push.subscription.expired.title",
    english: "Subscription ended",
    description: "Push title when a subscription expires",
    group: "push",
  },
  {
    key: "push.subscription.expired.body",
    english: "Your subscription has ended. Renew to keep learning every tower.",
    description: "Push body when a subscription expires",
    group: "push",
  },
  {
    key: "push.subscription.refunded.title",
    english: "Subscription refunded",
    description: "Push title when a subscription is refunded",
    group: "push",
  },
  {
    key: "push.subscription.refunded.body",
    english: "Your purchase was refunded and premium access has ended.",
    description: "Push body when a subscription is refunded",
    group: "push",
  },
];

const fillParams = (
  text: string,
  params: Record<string, string | number> = {}
) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );

// Resolves a UI string in a base language: translation, then English, then
// the built-in default.
export const t = async (
  languageId: string | null | undefined,
  key: string,
  params: Record<string, string | number> = {}
) => {
  const fallback = BACKEND_UI_STRINGS.find(s => s.key === key)?.english ?? key;

  try {
    const row = await prisma.uiString.findUnique({ where: { key } });
    if (!row) return fillParams(fallback, params);

    if (languageId) {
      const translation = await prisma.translation.findUnique({
        where: {
          languageId_entityType_entityId_field: {
            languageId,
            entityType: TranslationEntity.UI_STRING,
            entityId: row.id,
            field: "value",
          },
        },
        select: { value: true },
      });
      if (translation?.value.trim())
        return fillParams(translation.value, params);
    }

    return fillParams(row.english.trim() ? row.english : fallback, params);
  } catch {
    return fillParams(fallback, params);
  }
};
