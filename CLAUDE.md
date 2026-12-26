# ¿Cuánto? (formerly CalPyg)

> **Product principle (26/12/2026):** the user types the price in guaraníes and
> sees it in dollars and pesos, nothing more. Everything shop-specific (discounts,
> promos, which methods a shop takes) is the user's call, because it varies by
> shop.

## Lessons learned
Mistakes that reached the owner's phone or came close, and the rule that keeps
each one out. Every rule has a `@regression` test: in `e2e/lessons.spec.ts`
unless noted. Don't loosen one to make a change pass.

| Mistake | Rule |
|---|---|
| Two different dollar amounts for the same price (compra vs venta) | The page shows one dollar value. |
| "Más barato" at the top with nothing to compare | The top shows only the answer; "Más barato" is a badge in "¿Cómo vas a pagar?", and only with 2+ options. |
| Dark mode turned on by the phone | Light theme always. |
| Resident-only options (Paraguayan bank card, local bank promos) used as if a tourist had them | Tourists only. |
| Tourist discount assumed by default | Off every time the app opens. |
| Wallets the user doesn't have shown and compared | Only wallets marked "las tengo". |
| Cash valued at the venta | Cash uses the compra. |
| "Compra ₲5.900" read as the price of buying a dollar, so a right number was reported as a bug | Say it from the user's side: "La casa te paga ₲X por dólar". |
| Layout shifted on the iPhone Duo (closed, open, landscape, after folding) | Centered in every posture, except closed and upright, where the card fills the width next to the strip (`e2e/safe-area.spec.ts`). |
| Closed iPhone Duo: the 84px strip mirrored on the left, leaving a narrow card | A margin never narrows the card: below 576px wide it is 12px on each side (`e2e/safe-area.spec.ts`). |
| Title blurred by iOS under the status bar of the installed app | The header starts 32px below the status bar, when there is one on top (`e2e/safe-area.spec.ts`). |
| Old rates labelled "en vivo", and calibration typos winning | "en vivo" is earned, and a calibration outside 4,000–10,000 is never used (`e2e/rate-states.spec.ts`). |

Next.js (App Router) PWA on Vercel: converts guaraníes → USD → ARS and compares
Argentine payment methods. Production: https://calpyg.vercel.app (the old
https://calculadora-pyg.vercel.app keeps working and is what the push script
and the live monitor use; see README.md for the full overview). UI copy is Spanish; code comments,
docs and commit messages are English.

## Key decisions (don't revert without discussing)

### Branding
- The app is called **¿Cuánto?**, tagline "guaraníes a pesos y dólares" (decided
  26/12/2026). The URL (calpyg.vercel.app), the repo and the Vercel project keep
  their old names, and so do the native CalPyg apps.
- Planned, not built: a country selector (PY now, BR later). Don't build it, or
  prepare the code for it, until the owner asks.
- Name, texts, URL and theme color live in `src/config/brand.ts` (+ images in
  `public/brand/`); the web manifest is generated from it (`src/app/manifest.ts`).
- The colors and flag stripe are also hardcoded in `src/app/globals.css`, and
  the name and blue in `public/manual.html` and `public/offline.html`. A sibling
  app (CalBra) has to change those too.

### PYG/USD rate: Cambios Chaco, pushed from the maintainer's Mac
- Cambios Chaco is the source. Cloudflare blocks Vercel and GitHub Actions IPs
  (HTTP 403 "Just a moment..."), but the widget reads fine from a residential IP.
- `scripts/push-chaco.ts` (Playwright + `parseChaco`) reads the widget on the
  maintainer's Mac and calls `POST /api/pyg-rates/push` with
  `Authorization: Bearer $PUSH_TOKEN`. Body: `{ compra, venta, updatedAt, readAt }`.
- launchd agent, installed with `scripts/launchd/install.sh` from
  `scripts/launchd/calpyg.chaco.plist.template`: every 30 min, Mon–Sat
  08:00–19:00 Paraguay time; runs while the Mac sleeps are skipped.
  Log: `~/Library/Logs/calculadora-pyg-chaco.log` (raw HTML of the last 5
  parse failures is saved next to it).
- The pushed value lives in Upstash Redis (Vercel Marketplace; env
  `KV_REST_API_URL` / `KV_REST_API_TOKEN`), key `pyg:chaco:pushed`.
- **No proxies or anti-Cloudflare services.** Chaco is only read from the Mac.
- The push endpoint: bearer token (timing-safe compare), 2 KB body limit (413),
  10 req/min per IP via Redis (429, fails open), same sanity checks (400).
- **Chaco-vs-Maxi gap over 5% → push rejected (decided 22/12/2026):** after the
  checks above, the pushed venta is compared with Maxicambios (30-min HTML
  cache). Over `MAX_CHACO_MAXI_GAP_PCT` (`src/lib/rateGap.ts`, shared with the
  live monitor) it returns 400 `{ error: "gap_too_large", chacoVenta, maxiVenta,
  gapPct }` and stores nothing; the previous push stays until its 3 h expire.
  Fails open: if Maxi can't be read, parsed or answer within 4 s
  (`src/lib/rateGapCheck.ts`), the push is accepted and the reason logged.
  Why 5%: 493 pushes (23/11–22/12/2026) had median 0.47%, p95 1.09%, max 1.26%,
  none over 2%.
- Every push that reaches the comparison is logged in Redis `pyg:chaco:gaps`
  (last 2000) with `status` accepted / rejected / unchecked.
  `GET /api/pyg-rates/gaps` (same bearer) returns the last 30 days;
  `npm run report:gaps` summarizes them.

### Resolution order (`resolveRate`, src/lib/pygRatesFallback.ts)
1. Pushed Chaco with `readAt` < 3 h → `source: "chaco"`, `chacoVia: "push"`.
2. Chaco fetched directly (almost always 403 in production).
3. Maxicambios — `parseMaxi` anchors on `flags/USD.png` (Maxi lists CAD and
   AUD with the same "Dólar" text; never take "the first Dólar").
4. `source: "none"`.

`GET /api/pyg-rates` reads the store on every request; only scraped HTML is
cached in memory (30 min). The resolution and the scraping cache live in
`src/lib/liveRates.ts`, shared with `/api/v1/rates`.

### `GET /api/v1/rates`: frozen contract for the native apps
- The native CalPyg apps (separate repo, CalPyg-Apple) read only this route.
  Installed apps can't be updated in lockstep, so the shape in
  `src/lib/ratesV1.ts` is **frozen**: adding a field is fine; renaming,
  removing or retyping one needs a new `/api/v2`. The CONTRACT test in
  `ratesV1.test.ts` guards it — never "fix" it by editing the expected keys.
- Body: `{ schemaVersion: 1, generatedAt, pyg: { venta, compra, houseUpdatedAt
  (ISO, Paraguay offset), houseUpdatedAtLabel ("DD/MM HH:MM"), source } | null,
  ars: { oficial, tarjeta, mep, cripto, updatedAt } | null }`.
- `pyg` is null when no house answered or the rate fails the sanity checks;
  `ars` comes from DolarAPI (server-side, 5-min cache of successes; same
  mapping as `rates.ts`, `bolsa` → `mep`). `source` is diagnostic only.
- `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`.

### Calculation
- **The top is only the answer (decided 26/12/2026):** U$D at the house's compra,
  that amount in AR$ at the oficial, and AR$ "Con tarjeta". They are the same
  figures as the Efectivo USD and bank card cards below, never a third one.
- **How it looks (decided 26/12/2026):** U$D large on the left with the
  rate's state ("en vivo", offline, shop's rate) small on the right of the same
  row; a thin divider; two identical AR$ rows, label left and amount right, with
  tabular figures. An old AR$ rate gets a dated line at the bottom. A
  right-aligned U$D with "en vivo" at the bottom was tried and rejected: it left
  a gap on the left (`e2e/answer.spec.ts`).
- **Three text sizes, no more (decided 26/12/2026):** `--text-large` only for
  the U$D at the top (1.6x medium), `--text-medium` for every other amount, the
  inputs and the title, `--text-small` for the rest. A currency sign has the
  weight and color of its number at 0.75x its size. A test reads every text on
  the page (`e2e/answer.spec.ts`).
- **One dollar value on the page:** only Efectivo USD shows U$D. Wallbit and the
  shop's rate pay with another amount of dollars, so their cards show AR$ at the
  oficial.
- **Cards and wallets use the house's VENTA (decided 13/10/2026)** (the Maxi
  fallback uses its venta too). "Con tarjeta" does as well, so it is not the
  dollars at the top × the dólar tarjeta.
- "Más barato" is only a badge on a payment card, and needs at least two methods
  with an amount (`getCheapestMethodIds`).
- **"Más opciones"**, below the cards and closed on every open, holds the shop's
  rate, the tourist discount, the USD → ARS rates and the exchange houses.
- **Light theme always:** `color-scheme: only light` in the page, the manual and
  the offline page. Never add a `prefers-color-scheme` rule.
- **"Mis billeteras" (decided 26/12/2026):** Mercado Pago, ARQ/DollarApp, Payoneer
  and Wallbit show only when the user marks them as "las tengo"
  (`src/lib/wallets.ts`, saved in `my_wallets_v1`). A new user starts with none;
  on the first open after updating, the wallet the old one-wallet selector showed
  starts marked (DollarApp if it was never touched: the old app saved that default
  too). Every marked wallet takes part in "Más barato" (DollarApp once calibrated,
  see below). The Argentine bank card and cash always show. Unmarking a wallet
  keeps its calibration.
- **Wallbit (added 26/12/2026)** is a USD balance; its card shows AR$ at the
  oficial. The user calibrates it with a real purchase, like DollarApp: same rules, range and
  "Borrar calibración", own key (`pyg_calc_effective_wallbit`), fee already
  inside. Without a calibration it uses venta ÷ 1,02 (`estimateWallbitRate`),
  labelled "estimado, +2% incluido", and competes. The 2% is Wallbit's published
  fee for paying in another currency on every plan
  (https://www.wallbit.io/en/pricing). UNVERIFIED: Visa's ₲ rate; the venta stands
  in for it.
- **Efectivo USD = the house's COMPRA, its BUY rate (decided 26/12/2026):** what
  the house pays the user per dollar. It is the only method where the user sells
  dollars. With 5.900/6.180, ₲120.000 is U$D 20,34; the venta's 19,42 would fall
  ₲5.422 short. The page says "La casa te paga ₲X por dólar", never "Compra ₲X".
  The top of the page repeats it. `compra` is never a fallback, nor is the venta
  one for it: without it both show "-" and cash doesn't compete.
  **PENDING, not checked:** the native apps (CalPyg-Apple) reportedly still use the
  SELL rate (venta) for cash, which is wrong. Don't touch them until the owner asks.
- **"Tasa del local" (decided 26/12/2026)** is the only rate the user can type
  (`src/lib/shopRate.ts`, localStorage `shop_rate_v1`, 12 h). It never replaces
  the house's venta, except when there is no house rate at all, not even a saved
  one: then it stands in as the reference and the page says "✏️ tasa del local".
  It is compared as its own method, "Efectivo USD (tasa del local)" (₲ ÷ shop
  rate), so it beats Efectivo USD only when the shop takes a dollar for more ₲
  than the house's compra.
  Same 4,000–10,000 range: an out-of-range value stays in the field with a hint
  but is never saved or used. It replaced a typed "Venta USD" and "El local usa
  otra tasa"; what those two saved is deleted on load, never read.
- **Tourist discount (decided 26/12/2026)** is one switch: a sale without IVA, so
  the price is ÷ 1,1 (`priceWithoutIva`), not −10%. Off on every open, never
  saved. Every method gets it, "Tasa del local" included: Decreto 2063/2024 ties
  the exemption to the buyer (a non-resident foreigner) and the shop, not to how
  they pay. A shop may still refuse it with one method, so each can be unticked
  (`src/lib/touristDiscount.ts`, saved in `tourist_methods_v1`); only then can the
  discount change which one is cheapest. The top follows its two cards and says
  "sin IVA" when they do.
- **DollarApp estimate (decided 16/11/2026, same rule in the native app):**
  `estimateDollarAppRate` in `src/lib/calculator.ts`. The shipped reference
  (5.991,05 from 28/07/2026) is shown but never competes for "cheapest"
  (label "valor de referencia" + hint to calibrate). A calibration stores
  `ventaAtCalibration` (the house's venta, never the shop rate) and
  follows the market: rate × todayVenta / ventaAtCalibration, competes,
  "estimado desde tu calibración del DD/MM", "· recalibrá" after 30 days.
  A legacy calibration (no or out-of-range `ventaAtCalibration`) competes
  unadjusted ("medida DD/MM") only up to 30 days old; older, it is shown
  with "· recalibrá" + the hint and doesn't compete.
  A calibration whose rate is outside 4,000–10,000 is never saved, and a stored
  one is ignored with a notice (decided 26/12/2026; web only for now).
- **No market rate** (never fall back to exchangerate-api or similar). No rate → "-",
  plus a visible hint to retry or type the shop's rate.
- **"en vivo" is earned (decided 26/12/2026):** only a rate fetched successfully
  in this session under 45 min ago (`LIVE_MAX_AGE_MS`, `src/lib/rates.ts`).
  Otherwise the number stays but is dated: "🟡 sin conexión · tasa del DD/MM
  HH:MM" (Paraguay time). The service worker
  must not cache dolarapi.com: it would pass an old rate off as fresh.
- **Opens without internet:** the service worker precaches "/" with its scripts
  (registered by `src/app/RegisterServiceWorker.tsx`, production only). Undoing
  it needs the steps in "Removing the service worker" below.
- Sanity everywhere (parsers and push): compra and venta in **4,000–10,000** and
  venta > compra; otherwise discarded (null / 400).
- Neutral UI: the main card never names Chaco/Maxi: "Venta USD ₲X · act. DD/MM
  HH:MM" in "Más opciones" and "La casa te paga ₲X por
  dólar" on Efectivo USD. "act." is the house's own
  `updatedAt`, not the fetch time.

### iPhone Duo
- Opened from the Home Screen, iOS keeps an 84px strip on one side of the page and
  reports every safe-area inset as 0, so CSS alone centers the page off-center.
  `src/app/sideStrip.ts` measures the strip; `body` leaves the same margin on the
  other side when the 480px card fits anyway. Closed and upright it doesn't: the
  card fills the page (12px margins) and the header is centered over the card.
- Opened upright, the strip is on top (82px) and iOS blurs the page right below
  it, so the header starts 32px down. Turning back to landscape, iOS leaves the
  page scrolled to -72 (an empty band on top): the same script scrolls it back.
  Turning it upright, iOS moves the page down (38px measured, 82 at most): if it
  was at the top, the script returns it there, so the title isn't left blurred.
  `e2e/safe-area.spec.ts` covers each posture.

### Security headers (next.config.js)
CSP (`script-src 'self' 'unsafe-inline'` because the App Router injects inline
scripts; `frame-src` allows www and bare domains of both houses for the
"Ver cotizaciones" iframes), `X-Content-Type-Options`, `Referrer-Policy`,
`X-Frame-Options`, `Permissions-Policy`.

## Commands
- `npm run lint`, `npm run typecheck` (app + scripts + e2e)
- `npm test`: vitest (unit, fixtures in `src/lib/__tests__/fixtures`)
- `npm run test:e2e`: Playwright against the local dev server (Chromium + a
  WebKit/iPhone layout check)
- Before a production deploy (all against the production build, no retries; stop
  `npm run dev` first, both use `.next`):
  - `npm run test:sanity`: the few `@sanity` tests, under a minute.
  - `npm run test:regression`: every test, offline and `@sanity` included.
  - `npm run test:predeploy`: lint, types, unit and the regression suite.
  - `npm run test:offline`: only the offline and rollback-file tests.
- Import `test` from `e2e/helpers.ts` in every spec: it mocks the rates and
  blocks the internet. Only `live-rates.spec.ts` uses live APIs.
  `e2e/golden-numbers.spec.ts` holds every ₲550.000 figure, and the ₲100.000
  answer: edit it only when a
  change in the numbers was decided.
- `npm run phone`: serves the production build over HTTPS on the local Wi-Fi, to
  try it (offline included) on an iPhone. A build rewrites the generated PWA files
  in `public/`; this and the test commands put them back on exit.
- `npm run test:live`: Playwright against production. With `source=chaco` it
  doesn't re-read Chaco (the runner is blocked); during business hours it
  requires `source=chaco` and a push < 3 h old; outside them it accepts Maxi.
  Run by `.github/workflows/live-rates.yml`, which opens a `live-rates` issue
  on failure and closes it on recovery.
  It also checks that `/api/v1/rates` serves the same venta (±50 Gs) and ARS rates,
  and, with `source=chaco`, that the pushed venta is within 5% of Maxicambios
  (`MAX_CHACO_MAXI_GAP_PCT`, alert only; no failure if Maxi can't be read).
- `npm run report:gaps`: Chaco-vs-Maxi gap summary from the push log (needs `PUSH_TOKEN`).
- `node --import tsx scripts/push-chaco.ts [--force] [--dry-run]`: manual push.
- **Deploys: `npm run deploy` is the only way to deploy to production.** It runs
  `test:predeploy` and, only if every check passes, `vercel deploy --prod`; any
  failure stops it with nothing published. Never run `vercel deploy --prod` by
  hand. The one exception is "Removing the service worker" below.
  - It refuses to start unless the branch is `master` and everything is
    committed (untracked files count; only `PENDIENTES.md` is allowed).
  - It uses the **global** `vercel` CLI, logged in as the project owner. nvm keeps
    global tools per Node version, so Node 24 needs its own copy:
    `npm install -g vercel@54.21.1`. `npx vercel` resolves to a newer CLI that is
    logged out, so don't use it.
- **Node 24** (`.nvmrc`), the version set in the Vercel project: `nvm use` before
  the commands above. GitHub Actions reads the same file, and `test:predeploy`
  and `deploy` refuse to run on another version. If Vercel's changes, change
  `.nvmrc` with it.

## Before a production deploy (the gate)
`npm run deploy` is the gate: it can't publish unless `test:predeploy` passes.

`.github/workflows/predeploy.yml` runs the same checks on every pull request and
push to master. On its own it only reports. To keep untested code out of master
(done by the owner, in this order):
1. Push the branch, open a pull request to master, and wait for the `predeploy`
   check to pass. GitHub only lists a check after its first run.
2. GitHub → Settings → Rules → Rulesets → New branch ruleset: Active, empty
   bypass list, target the default branch. Tick "Require a pull request before
   merging" (0 approvals) and "Require status checks to pass" with `predeploy`
   and "Require branches to be up to date before merging".

Merging doesn't deploy. Don't connect Vercel to the GitHub repo: every merge
would then deploy by itself, a second way around `npm run deploy`.

## Removing the service worker (rollback)
Redeploying a version from before 26/12/2026, or Vercel's Instant Rollback to
one, leaves phones stuck on the last saved app. Instead:
1. Check out the code to publish, on its own branch (an older commit, or the
   current code to remove only the service worker).
2. From the repo root, put the removal file in place and stop the build from
   overwriting it (works on any version, even one without `scripts/rollback/`):
   ```bash
   git show "$(git log --all --diff-filter=A --format=%H -1 -- scripts/rollback/sw.js):scripts/rollback/sw.js" > public/sw.js
   sed -i '' "s/disable: process.env.NODE_ENV === 'development'/disable: true/" next.config.js
   ```
3. `npm run build`, then `git diff --stat`: it must list only `next.config.js`
   and `public/sw.js`, and `head -1 public/sw.js` must say "Removes the service
   worker". Commit both and deploy.
4. Each phone gets the published version on its **second** open with internet.
   Keep both changes in later deploys: a phone that hasn't opened since still
   needs them. Saved rates and the calibration are kept.

This can't pass the gate: the offline and rollback-kit tests fail once the
service worker is off, so `npm run deploy` refuses it. This is the only case for
running `vercel deploy --prod` by hand. To keep it on master, delete `e2e/offline.spec.ts` and `src/lib/__tests__/rollbackKit.test.ts`.

## Secrets
- `PUSH_TOKEN`: in Vercel (production) and in `.env.local` (gitignored). The
  Mac only needs `PUSH_TOKEN`; the `KV_*` variables stay in Vercel.
