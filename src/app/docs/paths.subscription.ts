import {
  arrayOf,
  bearer,
  errors,
  Obj,
  ok,
  paginationParams,
  queryParam,
  ref,
} from "./helpers";

const admin = "Role: **ADMIN**.";
const user = "Role: **USER**.";

const statusEnum = [
  "TRIAL",
  "ACTIVE",
  "CANCELLED",
  "GRACE_PERIOD",
  "BILLING_ISSUE",
  "EXPIRED",
  "REFUNDED",
  "PAUSED",
];

const summarySchema: Obj = {
  type: "object",
  properties: {
    status: { type: "string", nullable: true, enum: statusEnum },
    plan: { type: "string", nullable: true, enum: ["MONTHLY", "YEARLY"] },
    store: {
      type: "string",
      nullable: true,
      enum: ["APP_STORE", "PLAY_STORE", "PROMOTIONAL", "OTHER"],
    },
    expiresAt: { type: "string", format: "date-time", nullable: true },
    trialEndsAt: { type: "string", format: "date-time", nullable: true },
    willRenew: { type: "boolean" },
    hasAccess: {
      type: "boolean",
      description:
        "Paywall off, or a free store country, or status TRIAL/ACTIVE/CANCELLED/GRACE_PERIOD with `expiresAt` in the future.",
    },
    trialEligible: { type: "boolean" },
    paywallEnabled: { type: "boolean" },
    managementUrl: { type: "string", nullable: true },
  },
};

const subscriptionRow: Obj = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    authId: { type: "string", format: "uuid" },
    status: { type: "string", enum: statusEnum },
    plan: { type: "string", nullable: true },
    store: { type: "string", nullable: true },
    productId: { type: "string", nullable: true },
    expiresAt: { type: "string", format: "date-time", nullable: true },
    trialEndsAt: { type: "string", format: "date-time", nullable: true },
    willRenew: { type: "boolean" },
    storeCountry: { type: "string", nullable: true },
    environment: { type: "string", enum: ["SANDBOX", "PRODUCTION"] },
    updatedAt: { type: "string", format: "date-time" },
    auth: {
      type: "object",
      properties: {
        email: { type: "string" },
        profile: {
          type: "object",
          nullable: true,
          properties: { name: { type: "string" } },
        },
      },
    },
  },
};

export const subscriptionPaths: Obj = {
  "/subscriptions/me": {
    get: {
      tags: ["Subscription"],
      summary: "Current subscription and access state",
      security: bearer,
      description: `${user} Trust \`hasAccess\`: it also applies the paywall flag and the free-country rule. The same object is embedded in \`GET /profile\` as \`subscription\`.`,
      responses: {
        ...ok("Subscription summary", summarySchema),
        ...errors("401", "403"),
      },
    },
  },
  "/subscriptions/sync": {
    post: {
      tags: ["Subscription"],
      summary: "Pull the subscription from RevenueCat",
      security: bearer,
      description: `${user} Call after a purchase or a restore. Reads the RevenueCat subscriber (app user id = auth id) and updates the stored subscription. \`503 REVENUECAT_NOT_CONFIGURED\` when no API key is set; \`502 REVENUECAT_UNAVAILABLE\` when RevenueCat fails.`,
      responses: {
        ...ok("Subscription summary", summarySchema),
        ...errors("401", "403", "502", "503"),
      },
    },
  },
  "/subscriptions/webhooks/revenuecat": {
    post: {
      tags: ["Subscription"],
      summary: "RevenueCat webhook",
      description:
        "No user token. Header `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`. Idempotent on `event.id` (a replay returns `{ duplicate: true }`). Events older than the stored state are stored but do not change it. Handles INITIAL_PURCHASE, RENEWAL, CANCELLATION, UNCANCELLATION, BILLING_ISSUE, EXPIRATION, PRODUCT_CHANGE, SUBSCRIPTION_PAUSED and TRANSFER; other types are only stored.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["event"],
              properties: {
                api_version: { type: "string", example: "1.0" },
                event: {
                  type: "object",
                  required: ["id", "type"],
                  properties: {
                    id: { type: "string" },
                    type: { type: "string", example: "INITIAL_PURCHASE" },
                    app_user_id: { type: "string" },
                  },
                  additionalProperties: true,
                },
              },
            },
          },
        },
      },
      responses: {
        ...ok("Event accepted", {
          type: "object",
          properties: {
            duplicate: { type: "boolean" },
            matched: { type: "boolean" },
          },
        }),
        ...errors("400", "401"),
      },
    },
  },
  "/subscriptions": {
    get: {
      tags: ["Subscription"],
      summary: "List subscriptions",
      security: bearer,
      description: `${admin} Paged, newest update first. \`search\` matches the user's email or name.`,
      parameters: [
        ...paginationParams(10).slice(0, 2),
        queryParam("status", "Filter by status", {
          type: "string",
          enum: statusEnum,
        }),
        queryParam("plan", "Filter by plan", {
          type: "string",
          enum: ["MONTHLY", "YEARLY"],
        }),
        queryParam("store", "Filter by store", {
          type: "string",
          enum: ["APP_STORE", "PLAY_STORE", "PROMOTIONAL", "OTHER"],
        }),
        queryParam("search", "Email or name"),
      ],
      responses: {
        ...ok("Subscriptions", {
          type: "object",
          properties: {
            meta: ref("PaginationMeta"),
            subscriptions: arrayOf(subscriptionRow),
          },
        }),
        ...errors("400", "401", "403"),
      },
    },
  },
  "/subscriptions/stats": {
    get: {
      tags: ["Subscription"],
      summary: "Subscriber statistics",
      security: bearer,
      description: `${admin} \`trials\`: trials with access. \`activeMonthly\`/\`activeYearly\`: ACTIVE, CANCELLED or GRACE_PERIOD with a future expiry. \`cancelledThisMonth\`: distinct users with a (non-refund) cancellation this calendar month. \`billingIssues\`: BILLING_ISSUE plus GRACE_PERIOD. \`byCountry\`: subscriptions with access by store country.`,
      responses: {
        ...ok("Stats", {
          type: "object",
          properties: {
            trials: { type: "integer" },
            activeMonthly: { type: "integer" },
            activeYearly: { type: "integer" },
            cancelledThisMonth: { type: "integer" },
            billingIssues: { type: "integer" },
            expired: { type: "integer" },
            refunded: { type: "integer" },
            byCountry: arrayOf({
              type: "object",
              properties: {
                country: { type: "string" },
                count: { type: "integer" },
              },
            }),
          },
        }),
        ...errors("401", "403"),
      },
    },
  },
};
