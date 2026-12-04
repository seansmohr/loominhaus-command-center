# LoominHaus Command Center

Operations desk for [loominhaus.com](https://loominhaus.com) (`ds2rih-0h.myshopify.com`, United States, USD). Sean signs in with one owner password and works from sixteen tabs: daily performance, the supply chain, and the storefront. Live numbers come only from configured APIs. Seeded figures appear only when `DEMO_MODE` is on, and they are hidden again as soon as that flag is off.

## Stack

- Next.js 16, React 19, TypeScript
- Tailwind CSS 4 and shadcn/ui
- Postgres via Prisma 6
- Railway (Dockerfile, health check at `/api/health`)

## Run locally

Postgres 16 is required. With Docker:

```bash
docker run --name loominhaus-db -e POSTGRES_PASSWORD=loominhaus -e POSTGRES_USER=loominhaus -e POSTGRES_DB=loominhaus -p 5432:5432 -d postgres:16-alpine
```

Then:

```bash
cp .env.example .env
# set DATABASE_URL, OWNER_PASSWORD, SESSION_SECRET, and DEMO_MODE=true for a first look
npm install
npx prisma migrate deploy
npm run dev -- --port 3847 --hostname 0.0.0.0
```

Open the printed URL and sign in with `OWNER_PASSWORD`. The first boot with `DEMO_MODE=true` seeds LoominHaus if the database is empty.

```bash
npm test
npm run build
```

## Railway

1. Create a Railway project and add Postgres. Copy its `DATABASE_URL` onto the web service.
2. Set every production variable from the list below. Leave `DEMO_MODE` unset or `false`.
3. Deploy with the included Dockerfile. The container runs `prisma migrate deploy` before `npm start`.
4. Set the service health check path to `/api/health`.
5. Optional cron: `GET /api/cron/sync` with `Authorization: Bearer $CRON_SECRET` every 30–60 minutes. The process also schedules itself from `SYNC_INTERVAL_MINUTES`. The daily Products snapshot at 7 AM PT keeps the share of active products with a compare-at in the 30–40% band (it lists top non-discounted performers to add a 30% compare-at if the share is under 30%, and flags if it is over 40%; it never writes prices to Shopify). That snapshot is followed by a collection sort (`GET /api/cron/collections` with the same bearer token) so discounted products stay first in every collection; that sort also runs after a compare-at change or a newly published product (Shopify webhook).

The app listens on Railway's `PORT`.

## What is enforced

- Price changes, title changes, and zombie archives are proposals. Shopify is called only after Approve. Reject writes nothing. In demo mode the Shopify client is a mock, so a demo deploy cannot edit the live catalog.
- Google Ads sync waits at least 30 minutes and at most 60. Each sync is two GAQL reports (`shopping_performance_view` and `campaign`) for today in the store timezone plus the previous 89 days, then the 7/14/30 product windows are summed locally. That 90-day history backs the Overview date-window selector (Today, Yesterday, Last 7/14/30 days, This month, and a custom range). Shopping offer ids are matched to Shopify products by `shopify_US_product_variant`, SKU, or variant id. Keyword Planner is a separate manual button and counts as one more operation. Explorer access is about 2,880 operations a day; the app stops Ads calls when the recorded count would pass that.
- Offer ids shaped `shopify_US_<productId>_<variantId>` map onto Shopify variants.
- Bot messages `POST` JSON `{ conversation_id, message, from: "dashboard", reply_url }` with `X-Loominhaus-Signature` set to the hex HMAC-SHA256 of the raw body. The bot answers `POST /api/bots/<key>/reply` with `Authorization: Bearer <secret>`.
- Session cookies are httpOnly. `/api/health`, `/api/auth/login`, the signed bot reply route, the Shopify webhook, and the cron route are the only unauthenticated endpoints. The webhook and cron use their own secrets.

## Environment variables

### Required

| Variable | How to get it |
| --- | --- |
| `DATABASE_URL` | Railway Postgres → Connect → Postgres connection URL. Locally, the URL of your own Postgres. |
| `OWNER_PASSWORD` | Choose the owner password. You may paste a bcrypt hash (`$2a$`, `$2b$`, `$2y$`) instead of the plain password. |
| `SESSION_SECRET` | `openssl rand -base64 32`. At least 16 characters. |

### App

| Variable | How to get it |
| --- | --- |
| `DEMO_MODE` | Set `true` only on a machine where seeded data is acceptable. Production should be `false` or unset. |
| `APP_BASE_URL` | The public https origin of this service, no trailing slash. Bots use it to build `reply_url`. |
| `SYNC_INTERVAL_MINUTES` | `30` to `60`. Values outside that range are clamped. Default 45. |
| `CRON_SECRET` | Any long random string. Send it as a bearer token from Railway cron. |
| `IMPORT_TOKEN` | Bearer token for `POST /api/import/fulfilz` and `POST /api/import/cs-rundown`. Falls back to `CRON_SECRET` if unset. |

### Shopify

The store app was created in Shopify's Dev Dashboard, so there is no long-lived Admin API token in the admin UI. The app exchanges the client id and secret for a 24-hour token and refreshes it five minutes before expiry. Tokens are cached in Postgres. A `scope` parameter is not sent; Shopify grants whatever the install already approved.

Granted scopes this desk expects: `read_products`, `write_products`, `read_orders`, `read_all_orders`, `read_fulfillments`, `read_inventory`, `read_customers`.

The client-credentials grant only works when the app and the store are in the same Shopify organization. Otherwise Shopify returns `shop_not_permitted`.

| Variable | How to get it |
| --- | --- |
| `SHOPIFY_SHOP_DOMAIN` | `ds2rih-0h.myshopify.com`. A bare subdomain is accepted and normalized. |
| `SHOPIFY_CLIENT_ID` | Dev Dashboard → the app → Settings → Client ID. |
| `SHOPIFY_CLIENT_SECRET` | Same Settings page → Client secret. |
| `SHOPIFY_ADMIN_TOKEN` | Optional override. If you still have a static Admin API token, set it and the client-credentials call is skipped. |
| `SHOPIFY_API_VERSION` | Current stable Admin API version, for example `2026-10`. See Shopify's API versioning page. |
| `SHOPIFY_WEBHOOK_SECRET` | The signing secret for the app's webhooks. Point `products/update` and `orders/updated` at `POST /api/webhooks/shopify`. |

### Google Ads

Developer tokens were sunset on 9 September 2026. API access now belongs to the Google Cloud project. Sending a developer token is optional and ignored by Google, and this app does not send one. `GOOGLE_ADS_DEVELOPER_TOKEN`, if present in the environment, is unused.

Primary auth is a service account that has been added as a user on the Google Ads account (Admin → Access and security → Users). The JWT has no `sub` claim, because the service account is the user. Access tokens are cached and refreshed five minutes early.

OAuth refresh-token auth is the fallback, and only when `GOOGLE_ADS_SERVICE_ACCOUNT_JSON` is empty. That Cloud project is the one that owns the OAuth client.

Explorer access allows about 2,880 operations a day on production accounts. Apply for it on the Google Ads API Overview page of the Cloud project. Test access cannot query a production customer (`CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` on v25+).

| Variable | How to get it |
| --- | --- |
| `GOOGLE_ADS_SERVICE_ACCOUNT_JSON` | Google Cloud console → IAM → Service accounts → Keys → Add key → JSON. Paste the whole file, or base64-encode it if the host dislikes newlines. Enable the Google Ads API on that project. |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads → the account id, 10 digits. Hyphens are fine; they are stripped. |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Optional. Set only when the service account is on a manager account and the target is a client under it. Omit it when the service account is a user on the store account itself. |
| `GOOGLE_ADS_API_VERSION` | Default `v26`. Use a current REST version from the Google Ads API release notes. |
| `GOOGLE_ADS_CLIENT_ID` | Fallback only. Google Cloud → APIs & Services → Credentials → OAuth client. |
| `GOOGLE_ADS_CLIENT_SECRET` | That same OAuth client. |
| `GOOGLE_ADS_REFRESH_TOKEN` | A refresh token from the OAuth installed-app or web flow with scope `https://www.googleapis.com/auth/adwords`. |

### Optional

| Variable | How to get it |
| --- | --- |
| `GOOGLE_MERCHANT_ID` | Merchant Center → settings → account id. Title rules run locally without it. |
| `GOOGLE_MAPS_API_KEY` | Google Cloud → enable Address Validation API → create an API key restricted to that API. |
| `FULFILZ_API_BASE_URL` | Base URL whose `GET /v1/landed-costs` returns `{ "products": [{ "sku", "landed_cost" }] }` or a bare array. Fulfilz does not publish a stable public API; leave this empty and use CSV import until they give you an endpoint. |
| `FULFILZ_API_KEY` | Bearer token for that endpoint. |
| `BOT_BUILD_WEBHOOK_URL` / `BOT_BUILD_SECRET` | URL and shared secret for the Build assistant. |
| `BOT_ACCOUNTING_WEBHOOK_URL` / `BOT_ACCOUNTING_SECRET` | Accounting assistant. |
| `BOT_ADS_WEBHOOK_URL` / `BOT_ADS_SECRET` | Ads assistant. |
| `BOT_CUSTOMER_SERVICE_WEBHOOK_URL` / `BOT_CUSTOMER_SERVICE_SECRET` | Customer service assistant. |
| `BOT_ANALYST_WEBHOOK_URL` / `BOT_ANALYST_SECRET` | Analyst. If the URL is empty, the tab answers from snapshots already in Postgres and labels that answer as local. |

Admin can store a webhook URL and secret per bot. A value saved there overrides the env var. Secrets are not shown back in full.

Payment fees default to 2.9% plus $0.30 and live in the thresholds JSON on the Admin and Profit tabs, not in the environment.

## Deploy blockers

A production deploy needs `DATABASE_URL`, `OWNER_PASSWORD`, and `SESSION_SECRET` before the health check can go green and anyone can sign in.

Live catalog and orders need the Dev Dashboard client id, secret, and shop domain, the app installed on `ds2rih-0h` in the same organization, and the scopes listed above. Without them the Shopify cards stay on “not connected”.

Live ROAS needs the service account key, the customer id, the service account invited into Google Ads, the Google Ads API enabled, and Explorer (or higher) access on that Cloud project. OAuth is only a fallback. Keyword volumes stay empty until someone presses Pull Keyword Planner.

Landed cost from Fulfilz needs an endpoint that matches the JSON shape above. Until then, enter costs by hand or import `sku,landed_cost` CSV. Address checks need the Maps key. Bots other than the local analyst stay “not connected” until their webhook URLs exist.

Do not turn `DEMO_MODE` on in production. If demo rows were loaded and the flag is later turned off, the UI hides them. Clear them with a fresh database before the first live sync so seeded products are not mixed with Shopify.
