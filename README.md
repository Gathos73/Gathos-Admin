# Gathos Admin

Internal Next.js administration console for managing Gathos platform records. The interface uses
the App Router and a compact, Django Admin/Unfold-inspired design while keeping all data access
behind the existing FastAPI admin authorization checks.

## Managed resources

- Users
- API keys
- Security blocklist entries
- Meta deletion requests
- Newsletter subscribers
- Affiliates
- Generations
- GPUs and ML services (including collector configuration and credentials)

## GPU and service registry

Open **GPUs & Services** in the sidebar (`/gpus`). **Add GPU** registers a server,
its required collector and one or more image, image-to-image, TTS, video or music
services. Open a GPU to edit endpoints and credentials or use **Add service** to
attach another product to the same GPU. Existing services are retained on edits.
Draining stops new work while allowing an active execution to finish.

Credentials are submitted through the authenticated admin BFF and encrypted by
the backend; saved secrets are never read back into the form. Create requests
use idempotency keys, and updates use the GPU revision to prevent overwriting
concurrent edits. Failed, ambiguous saves retain their original request for retry
while the form remains open. Reload the saved record to resolve conflicting edits.

The backend requires migrations `0013` and `0014`, its registry encryption key,
and approved GPU hosts/IP ranges before registration. Configure its proxy webhook
to publish changes automatically. See the [backend setup guide](../backend/docs/compute-registry.md)
and [proxy setup guide](../KokoLearn-RedisProxy/docs/compute-registry.md).
GPU inventory status is desired configuration and reservation state; use
**GPU health** for the existing scheduler health view.

## Local development

The FastAPI project uses port `8000`, so the admin frontend runs on port `3000`.

1. Copy `.env.example` to `.env.local` and adjust the backend origin if needed.
2. Install dependencies with `npm install`.
3. Start FastAPI from `backend/` on `http://localhost:8000`.
4. Run `npm run dev` from this directory.
5. Open `http://localhost:3000`.

The production session cookie is scoped to `.gathos.com`, allowing the main application and
`admin.gathos.com` to share the signed `gathos_session` cookie. Local cookies are host-only.

## Environment variables

| Variable | Visibility | Purpose |
| --- | --- | --- |
| `BACKEND_URL` | Server only | FastAPI origin used by server rendering and the BFF. |

Production values should resemble:

```dotenv
BACKEND_URL=https://backend.gathos.com
```

## Authentication and API flow

The protected route-group layout rejects missing sessions locally. When server-only
`SESSION_SECRET` matches FastAPI, it also verifies signatures and expiry locally.
New sessions carry the administrator claim established at login, so the layout does not make a
second `GET /api/admin/check` request. Sessions issued before this claim was introduced use that
endpoint once as a compatibility fallback. Every admin data API still checks current user status
and `is_superuser` in FastAPI, so demotion or suspension takes effect on protected operations;
there is no frontend or development bypass.

The Admin login is separate from the landing and dashboard login screens. It offers email and
password only and submits to FastAPI's dedicated `POST /api/admin/login` through the same-origin
BFF. FastAPI verifies the password, current account state, and admin role before issuing a
time-limited `gathos_session` cookie. The browser then navigates directly to the requested Admin
page, where the layout verifies the signed claim without another database round trip. Login no
longer makes a duplicate browser-side check.

Browser-side requests use the same-origin endpoint:

```text
/api/backend/<fastapi-path>
```

The catch-all route forwards the method, query string, request body, cookies, response status,
response body, and `Set-Cookie` headers. For example:

```text
GET /api/backend/api/admin/resources/users?page=1&page_size=25
    → http://localhost:8000/api/admin/resources/users?page=1&page_size=25
```

For safety, the BFF exposes only `/api/admin/*` and `/api/auth/logout`. FastAPI remains the source
of truth for session-cookie creation, administrator permission, and logout.

## Customizing list columns

Each managed resource declares a Django-style `listDisplay` array in `lib/resources.ts`. Reorder,
add, or remove descriptors in that array to change the columns without editing the generic table
component. A descriptor names the physical database field used for sorting and may optionally use
a nested value returned by FastAPI for display:

```ts
listDisplay: [
  { name: "name", label: "Name", sortable: true },
  {
    name: "user_id",
    label: "User",
    display: {
      primaryPath: "user.name",
      secondaryPath: "user.email",
      fallbackPaths: ["user.email", "user_id"],
    },
  },
]
```

Related labels are intentionally not sortable: sorting `user_id` would order UUIDs while the
screen appears to show names. Add an explicit related-name sort to FastAPI before enabling it.

## Customizing record pages

List rows open dedicated record pages instead of overlay drawers:

```text
/<resource>/<record-id>       read-only record view
/<resource>/<record-id>/edit  configurable change form
```

The `fields` array in `lib/resources.ts` is the Django-style editable field list used by create and
change forms. Reorder, add, or remove entries there to customize a resource form. An optional
`detailDisplay` string array controls the preferred order on the read-only page; any other safe
fields returned by FastAPI follow it. Detail field names are deduplicated automatically when they
also appear in `listDisplay` or `fields`.

## Commands

```bash
npm run dev        # Next.js development server on port 3000
npm run build      # Production build
npm run start      # Serve the production build on port 3000
npm run lint       # ESLint with Next.js Core Web Vitals rules
npm run typecheck  # TypeScript without emitting files
```

## Catalog management

Products, product routes, plans, and plan limits are managed through the catalog
sections and `/api/admin/catalog/*`. Apply backend migration
`0006_live_plan_management` before deploying these controls.

Editing an active plan or its allowance updates the existing plan in place and
affects every user assigned to it. Zero blocks the measured usage; an absent
rule imposes no limit for that metric and window. Used rules retain their metric,
window, and scope to preserve usage accounting; add a separate rule to change
those semantics.

For an individual exception, create a plan with a unique code and Public disabled,
configure its products and limits, then select it in the user's Plan field.
Existing provider subscriptions can retain their billing when assigned a private
plan; granting paid access without a subscription requires the comped setting.

`SESSION_SECRET` is optional for rollout: unset deployments retain backend verification.
Keep it server-only; configuring it gives this server signing capability as well as verification.

GPU health at `/gpu-health` now reads registered GPUs and their collectors through
admin-only backend endpoints. The inventory includes every product and refreshes
every 15 seconds while visible. Selecting a GPU shows system/device measurements,
configuration and reservation state. Collector telemetry is distinct from model
readiness; unreachable, stale and mismatched collectors are explicitly labeled.
Hardware UUIDs select one device; without a UUID the page labels device data as
covering the whole collector host. Collector URLs and credentials stay server-side.

History is fetched on demand from each collector's existing seven-day SQLite
retention. The selected range is fixed while paging; charts show the actual loaded
sample timestamps, with gaps for missing readings. Pages contain 100 samples,
oldest first, and **Load next 100 samples** retrieves more. History is not copied
into Supabase. Deploy the matching backend monitoring endpoints with this admin
version. Optional collector registration requires backend migration
`0031_optional_gpu_collector` before deployment; no Redis Proxy changes are needed.
New GPUs can skip collector setup and configure monitoring later.

## Self-hosted environment isolation

Set server-only `APP_ORIGIN` to the external HTTPS origin when a reverse proxy
forwards to a local listener. Browser mutations must match this configured
origin; forwarded client headers do not select the allowed origin.

Set server-only `COOKIE_PREFIX` to the same value as the backend (for example
`dev_`) when environments share a parent domain. The default empty prefix
preserves existing cookies. Keep session signing secrets separate between
environments. The dashboard referral route also accepts `COOKIE_DOMAIN`.

## Blog and SEO publishing

**Blog** (`/blog`) and **SEO pages** (`/seo`) manage articles, comparisons,
workflow pages, agent pages, alternatives, industry pages, and voice/language
pages through `/api/admin/content*`. Open a record to edit its content and SEO
metadata, use the block/form editor or JSON view, and save a working draft.
Saving a published page leaves its current public version unchanged. **Publish**
validates and replaces the public version; **Archive / unpublish** takes it offline.
The last ten published versions can be restored into the editor.

**Preview saved draft** opens the actual landing template using a signed,
five-minute preview link. Save unsaved edits before previewing. Backend `SITE_URL`
must point to the deployed landing renderer; a static-only landing deployment
cannot render these previews. Publication and archive changes reach public caches
within a minute. Concurrent saves produce a conflict instead of overwriting edits.

New blog posts can be written manually. New SEO pages start with a reference
structure that must be reviewed and rewritten before publication. Migrated JSX
blogs use editable HTML to preserve their custom layouts; clear the HTML body to
replace it with typed section blocks. Unsafe HTML is removed by the backend.

AI generation is available for blogs, comparisons and workflow pages. The admin
submits a background job and polls its status, avoiding the BFF's 30-second timeout.
The backend requires `GEMINI_API_KEY`. Jobs and resulting drafts are persisted;
an interrupted worker is reported as failed after five minutes. Check the content
list before retrying an interrupted job. Generation does not publish automatically.

Deploy the matching backend and landing changes before enabling this interface.
The backend imports the packaged legacy content on startup; no legacy Node server,
Supabase frontend credentials, or additional database tables are needed.

## Record search and filters

Record lists use a submitted search bar (`Enter` or the search icon; `/` focuses
search), quick filter tabs, and a right-hand Filters panel. Panel changes and
Reset stay local until **Apply filters**. Closing the panel discards its draft.
Quick tabs and **Clear all** apply immediately. Applying resets pagination,
retains sorting, and updates the URL without a server navigation. Search and
filters remain combined while paging or sorting. Filter option catalogs load
with the page; editing controls and opening the panel do not fetch records.

Resources and Accounts & access also include creation-date ranges in local time
(the upper bound is exclusive), plus category-specific filters:

- Plans: visibility, priority support, billing interval, availability.
- Subscriptions: status, plan, source.
- Products: availability, user retries.
- Generations: status, product, plan.
- Users: plan, superuser, suspension, complimentary access.
- API keys: owner ID, product type, active status.
- Priority support: status, product, owner ID.

Plans opens with Availability set to Available (non-retired). Choosing All or
Retired explicitly overrides that default, including when sharing or reloading
the resulting URL. Navigating back to `/plans` restores the default.

Deploy the matching backend with this admin version. Combined criteria use the
`filters` JSON query parameter; the backend validates public columns and values
and applies all predicates before counts and pagination. Legacy single-filter
and generation filter URLs remain supported. No database migration is needed.

## Customer offers

**Offers** (`/offers`) creates recipient-specific percentage coupons for one or
multiple paid plans. Save a personalized email draft, review its exact preview,
then send. Sending automatically creates or recovers the Dodo coupon before
queueing the email. The redemption link can then be copied. Delivery status,
resend and withdrawal are available from the same screen. No customer account
is required when the admin creates the offer.

**Offers → Sales campaigns** adds CSV imports (up to 1,000 rows), editable
personalized templates and exact previews. Launch creates one coupon/link per
customer and queues email. Track attempts, next retry, mail-server acceptance,
skipped opt-outs and payment-confirmed redemption. Pause/resume and Retry failures
continue pending work without resending successful recipients. Templates lock
after launch; SMTP acceptance does not measure inbox delivery or opens.

Deploy with backend migrations through `0043_offer_campaigns`, the matching
dashboard, and the backend's enabled background jobs for durable batch processing.
See [deployment and recovery notes](../backend/docs/customer-offers.md).

## Dev server deployment

The VS Code Remote SSH workspace `gathos-dev` contains this checkout at
`/root/gathos-dev/dev-admin`, tracking `dev`. `dev-admin.gathos.com` is served by
Caddy, which proxies to `127.0.0.1:3101` and overwrites `X-Gathos-Edge-IP` with the
client IP. `gathos-dev-admin.service` runs the Next.js standalone server as the
unprivileged `gathos-dev` user. The unit keeps its filesystem sandbox, resource
limits and writable cache at `/var/cache/gathos-dev-admin`.

The existing `/root/gathos-dev/dev-admin/.env.local` is server-only configuration:
`BACKEND_URL=http://127.0.0.1:8100`, `APP_ORIGIN=https://dev-admin.gathos.com`,
`COOKIE_PREFIX=dev_`, and the dev backend's forwarding secret with
`BFF_TRUSTED_CLIENT_IP_HEADER=x-gathos-edge-ip`. If `SESSION_SECRET` is set it must
match the dev backend. Preserve the file's `root:gathos-dev` ownership and mode
`0640`; do not commit it or copy production credentials. The backend supplies
cookie attributes and enforces admin authorization. Caddy retains the dev
site's `X-Robots-Tag: noindex, nofollow` header.

An isolated Node 24 installation already exists at
`/opt/gathos-dev/node-runtime/node_modules/node/bin/node`. On a replacement server,
install it with `npm install --prefix /opt/gathos-dev/node-runtime node@24` before
using the script. The existing systemd unit and Caddy host must also be present.

After pushing the desired changes to `dev`, run this in VS Code's remote terminal
or after `ssh gathos-dev`:

```sh
cd /root/gathos-dev/dev-admin
git status --short                    # stop and preserve any local changes
git fetch origin dev
git switch dev
git merge --ff-only origin/dev
bash deploy/dev-admin.sh origin/dev
```

The script deploys the exact committed revision. It runs `npm ci` and the
repository's unit tests, then builds with webpack and IPv4 font downloads.
Next's build includes TypeScript validation. It stages the standalone app and
`.next/static` (plus `public` when present) under
`/root/gathos-dev/admin-releases/<timestamp>-<revision>` while the current app
continues running. A systemd drop-in binds `/root/gathos-dev/admin-current` into
`/opt/gathos-dev/admin`; switching that symlink and restarting only
`gathos-dev-admin` activates the release. The original checkout/environment,
Caddy, backend, unified landing/dashboard/affiliate app and production Vercel
are independent of this restart. GitHub Actions verifies pushes but does not
automatically deploy this server.

Verify the release:

```sh
systemctl is-active gathos-dev-admin
readlink -f /root/gathos-dev/admin-current
cat /root/gathos-dev/admin-current/REVISION
curl --fail --silent --output /dev/null https://dev-admin.gathos.com/login
curl --silent --head https://dev-admin.gathos.com/  # redirects to /login
curl --fail --silent --output /dev/null https://dev-api.gathos.com/api/health
journalctl -u gathos-dev-admin -n 50 --no-pager
```

Open the admin login in a browser and check that JavaScript, CSS and fonts load.
Anonymous `/api/backend/api/admin/check` requests return 200 with
`authenticated: false` and `isAdmin: false`; protected record APIs such as
`/api/backend/api/admin/resources/plans` must return 401. Foreign-origin login
POSTs must return 403. For a complete authenticated check,
sign in with an existing dev administrator, open Plans and a plan editor, and
verify that the Markdown description editor is available. Avoid saving or
sending customer offers just to smoke-test a frontend deployment.

If restart or the local `/login` health check fails, the script restores the
previous release and restarts the service. Backups under
`/root/gathos-dev/backups/admin-release-*` record the previous target and unit
configuration. To roll back a successfully activated release, run as root:

```sh
# Choose the backup created by the release you want to undo.
release_backup=/root/gathos-dev/backups/admin-release-REPLACE_WITH_TIMESTAMP
previous_release=$(cat "$release_backup/previous-release")
test -f "$previous_release/.next/standalone/server.js"
ln -s "$previous_release" /root/gathos-dev/admin-current.rollback
mv -Tf /root/gathos-dev/admin-current.rollback /root/gathos-dev/admin-current
systemctl restart gathos-dev-admin
curl --fail --silent --output /dev/null https://dev-admin.gathos.com/login
```

The original in-place `.next` build is retained for the initial rollback. Later
releases remain available under `admin-releases`; do not overwrite an active
release's files with an in-place build.

The server's `/root/gathos-dev/build-frontends.sh` calls this staged admin script
before the unified web deployment script. Use the focused admin command above
when only updating this project. The previous combined build entry point is
saved alongside the initial admin release backup.
