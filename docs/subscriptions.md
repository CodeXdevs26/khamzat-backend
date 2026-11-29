# Subscriptions (RevenueCat)

Dendalar sells one subscription (entitlement `premium`) through the App Store and Google Play. RevenueCat is the single integration: it validates receipts, receives the store notifications and calls our webhook. The backend keeps one `Subscription` row per learner and answers `hasAccess`.

The RevenueCat **app user id is `Auth.id`**. The mobile app calls `Purchases.logIn(auth.id)` after login.

## 1. RevenueCat setup

1. Create a RevenueCat **project** (for example "Dendalar").
2. Add two apps: **iOS** (App Store, bundle id, App Store Connect API key or shared secret) and **Android** (Google Play, package name, a service-account JSON with the Play Developer API enabled).
3. Create the **entitlement** `premium`.
4. Create the store products and attach both to `premium`:
   - `dendalar_premium_monthly` (monthly, 6.00 EUR)
   - `dendalar_premium_yearly` (yearly, 60.00 EUR)

   Put both in **one subscription group** (App Store) / base plan family (Google Play) and give both a **7-day introductory free trial**. The plan is derived from the product id (contains `year` or `annual` = yearly, contains `month` = monthly), so keep those words in the ids.

5. Create the **offering** `default` with a monthly and an annual package pointing at those products.

## 2. Webhook

- RevenueCat dashboard > Integrations > Webhooks > add:
  - URL: `{API}/api/v1/subscriptions/webhooks/revenuecat`
  - Authorization header value: `Bearer <REVENUECAT_WEBHOOK_SECRET>` (the exact string the backend expects is `Bearer ` plus the env value).
- Environment: send both sandbox and production events (the row stores `environment`).
- Set `REVENUECAT_WEBHOOK_SECRET` in the backend env. Without it every webhook call returns 401.
- Behaviour: idempotent on `event.id` (a replay returns `{ duplicate: true }`); events older than the stored `lastEventAt` are stored but do not change state; events for an unknown app user are stored with no user; failures roll the event row back so RevenueCat retries.

| Event | Result |
| ----- | ------ |
| INITIAL_PURCHASE | `TRIAL` (period type TRIAL, sets `Auth.trialUsedAt`) or `ACTIVE`, `willRenew = true` |
| RENEWAL | `ACTIVE` (also the trial conversion) |
| UNCANCELLATION | `ACTIVE`, or `TRIAL` when still in a trial |
| PRODUCT_CHANGE | product and plan only |
| CANCELLATION | `CANCELLED` (access until `expiresAt`); `cancel_reason = CUSTOMER_SUPPORT` is a refund: `REFUNDED`, access ends now |
| BILLING_ISSUE | `GRACE_PERIOD` while a grace period or the paid period is still running, else `BILLING_ISSUE` |
| SUBSCRIPTION_PAUSED | `PAUSED` |
| EXPIRATION | `EXPIRED` |
| TRANSFER | the old user is expired; the new user is refreshed from the REST API when `REVENUECAT_API_KEY` is set |
| TEST and others | stored only |

Pushes (FCM, modelType `Subscription`, localised through the UI strings `push.subscription.*`): billing issue, expired, refunded. The trial reminder uses `push.trialEnding.*` (`titleTomorrow` when one day or less is left).

## 3. REST API (sync)

Create a **secret API key (v1)** in RevenueCat > Project settings > API keys and set it as `REVENUECAT_API_KEY`. `POST /subscriptions/sync` uses it to read `GET https://api.revenuecat.com/v1/subscribers/{authId}`. Without the key the endpoint returns `503 REVENUECAT_NOT_CONFIGURED`; a RevenueCat failure is `502 REVENUECAT_UNAVAILABLE`. The REST API does not return the store country, so the stored `storeCountry` is kept (it is set by webhook events).

## 4. Store consoles

- **App Store Connect**: create the subscription group and both products with the 7-day free introductory offer; set the **App Store Server Notifications** (production and sandbox URLs) to the RevenueCat URL shown in the iOS app settings; upload the App Store Connect API key to RevenueCat.
- **Google Play Console**: create the subscription with monthly and yearly base plans and the free-trial offer; enable **Real-time developer notifications** pointing at the RevenueCat Pub/Sub topic; give the RevenueCat service account access.

## 5. Access rule

`hasAccess` (`utils/entitlement.ts`) is true when any of these holds:

1. `paywallEnabled` is false (the default, so nothing is locked until the flag is turned on).
2. The subscription's `storeCountry` is in `freeAccessCountries` (app setting).
3. The status is `TRIAL`, `ACTIVE`, `CANCELLED` or `GRACE_PERIOD` and `expiresAt` is in the future.

`BILLING_ISSUE`, `EXPIRED`, `REFUNDED` and `PAUSED` have no access.

## 6. Paywall and free content

Settings (`GET/PATCH /app-settings`): `paywallEnabled`, `freeLevelCount`, `freeAccessCountries`, `trialReminderDaysBefore`.

- A tower is free when `Level.isFree` or `Level.index <= freeLevelCount`.
- `GET /levels` (USER) returns `requiresSubscription` (`paywallEnabled` and not free) and `isPremiumLocked` (`requiresSubscription` and no access).
- `GET /questions/lesson/:lessonId` and `GET /questions?lessonId=` (USER) return `402` with `code: SUBSCRIPTION_REQUIRED` for a premium tower without access. An unfiltered `GET /questions` for such a user only lists questions of free towers.
- Chapters, lessons, progress and vocabulary are never gated. ADMIN is never gated.
- `GET /subscriptions/me` and `GET /profile` (`subscription`) return the summary the app should trust.

## 7. Free countries

`freeAccessCountries` takes uppercase ISO country codes (for example `["RU"]`). The check uses `Subscription.storeCountry`, which only exists after the first RevenueCat event for that user (the webhook carries `country_code`). A user who never reached the store therefore has no country and is not free; if stores are unavailable in a country, the product owner should decide whether to grant access by another route.

## 8. Trial reminder job

`src/app/jobs` runs once 30 seconds after boot and then hourly (disabled with `JOBS_ENABLED=false`). It takes a Postgres advisory lock so only one instance runs it. It sends one push per trial (`status = TRIAL`, `willRenew`, ending within `trialReminderDaysBefore` days) and sets `trialReminderSentAt`.
