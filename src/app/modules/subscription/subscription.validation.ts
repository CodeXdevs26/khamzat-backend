import { z } from "zod";

// Minimal shape of a RevenueCat webhook; the rest of the event is kept as is.
export const revenueCatWebhookSchema = z.object({
  api_version: z.string().optional(),
  event: z.looseObject({
    id: z.string().min(1),
    type: z.string().min(1),
  }),
});

export const listSubscriptionsQuerySchema = z.object({
  status: z
    .enum([
      "TRIAL",
      "ACTIVE",
      "CANCELLED",
      "GRACE_PERIOD",
      "BILLING_ISSUE",
      "EXPIRED",
      "REFUNDED",
      "PAUSED",
    ])
    .optional(),
  plan: z.enum(["MONTHLY", "YEARLY"]).optional(),
  store: z.enum(["APP_STORE", "PLAY_STORE", "PROMOTIONAL", "OTHER"]).optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type TListSubscriptionsQuery = z.infer<
  typeof listSubscriptionsQuerySchema
>;
