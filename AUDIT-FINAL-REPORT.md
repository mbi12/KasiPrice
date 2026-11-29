# Audit 2026-11 — Final Report

**Branch:** `fix/audit-2026-11` → **PR:** [#2](https://github.com/mbi12/KasiPrice/pull/2)
**Base:** `c84e015` · **Commits:** 21 (audit phases + follow-up fixes + client login) · **Tests:** 23/23 pass
**Live sites:** `https://nicole-beauty-parlour.vercel.app` · `https://kasiprice.vercel.app`

Every issue from the audit (A1–F6) was confirmed present in Phase 0 recon and
fixed. Correctness and non-breakage were prioritized: no branding/copy/colour/
price/layout changes beyond the listed tasks, all DOM ids/classes/data-attrs
and API fields preserved (changes additive only).

---

## 1. Fix table

| ID | Issue | Fix | Commit |
| --- | --- | --- | --- |
| A1 | Starter credentials + offline login fallback | Removed all starter creds and offline paths; admin auth is env/stored-hash only | `f625281` |
| A2 | Weak auth | scrypt password hash, HMAC-SHA256 tokens (12h), 5-fail/15min rate limit, `scripts/hash-password.mjs`, `.env.example`; fails closed without `ADMIN_TOKEN_SECRET` | `f625281` |
| A3 | Unauthenticated writes | Bearer token required on every write route | `f625281` |
| A4 | Client cancel not verified | Cancel requires a phone-number match (403 otherwise) | `f625281` |
| A5 | Privacy leaks | `/api/state` returns styles/promotions/matrix only; bookings admin-only; `/api/bookings/lookup` by phone; no bookings/messages in localStorage (v5) | `f625281` |
| A6 | Open CORS | CORS locked to configured `SITE_URL` | `f625281` |
| B1 | Empty booking fields / vague summary | Populated slots/stylists/add-ons/colours; empty fields hidden; summary shows date/time/braider; no-free-slot disables Confirm | `c962c45` |
| B2 | Wrong dates | `Africa/Gaborone` upcoming dates; `CLOSED_WEEKDAYS` skipping | `c962c45` |
| B3 | Client-trusted bookings | Server recomputes price, issues `NBP-` id, 409 on conflict, availability endpoint, admin walk-in status/price (token-gated) | `c962c45` |
| B4 | Chat UI | Replaced with static Contact panel (WhatsApp + Call) | `c962c45` |
| B5 | Ambiguous payment | Field relabeled "How would you like to pay?" | `c962c45` |
| C1 | Matrix saved by label text | Saved by stable size/length **IDs**, price validation, OFFICIAL_PRICE_MATRIX fallback, "Repair to official prices" action | `79e00f3` |
| D1 | Local data as source of truth | Server-as-truth sync; localStorage is a cache only | `7b45fd0` |
| D2 | Stale admin bookings | 30s poll + live badge refresh | `7b45fd0` |
| D3 | No confirmation email | Optional Resend booking-confirmation email | `7b45fd0` |
| E1 | No Postgres schema | `supabase/migrations/001_init.sql`: `nbp_*` tables, RLS on all, partial unique index on active bookings, 503 fail-closed driver | `7b45fd0` |
| E2 | No image upload | `POST /api/uploads` → Supabase Storage (501 if unconfigured; client falls back to data URLs) | `7b45fd0` |
| F1 | No "All" filter | "All" category chip added | `977a352` |
| F2 | Static open/closed | Computed open/closed from salon timezone + hours | `977a352` |
| F3 | Splash too slow | Splash reduced to ≤ 2.2s | `977a352` |
| F4 | Modals hard to close | Escape closes any open modal | `977a352` |
| F5 | Missing SEO | JSON-LD structured data + `robots.txt` | `977a352` |
| F6 | Whole-set SW caching | `sw.js` caches each core asset individually (new cache v8) | `977a352` |
| — | Rollback safety | Restored ESM-compatible `npm start` listener in `server.js` | `9d4ae5e` |

### Follow-up bug fixes (reported post-audit)

| ID | Issue | Fix | Commits |
| --- | --- | --- | --- |
| — | Twists missing from admin dropdowns | Category `<select>`s now populated from `CATEGORIES` (was hardcoded, missing "Twists", blanking the category on edit) | `5bd3144` |
| — | Past slots shown for today | Slots already past (salon timezone) are hidden; Confirm disabled when none remain | `5bd3144` |
| — | Walk-in UTC date + custom time list | Walk-in uses salon-timezone date (`getTodayIso()`) and the public `TIME_SLOTS` list | `5bd3144` |
| — | Password min is 6, not 10 | Minimum raised to **10** on client and server; server rejects short new passwords (no silent fallback) | `83bb3ae`, `c940a96` |
| — | `calculateStylePrice` can return P0 | Falls back to `OFFICIAL_PRICE_MATRIX`; never returns P0/NaN | `f243120` |
| — | Silent failures + premature notices | Service/promo/status edits wrapped in try/catch with error toasts; success notices fire only after server confirm; optimistic notifications removed | `c940a96`, `5bd3144` |
| — | No social tags | Added Open Graph + Twitter meta tags | `1f38c9b` |
| — | WhatsApp no prefilled text | Added `?text=` prefilled message | `1f38c9b` |
| — | Mobile tab labelled "Messages" | Renamed to "Contact" | `1f38c9b` |
| — | Splash every visit + fake "Syncing…" | Plays only on first (uncached) load via SW controller check; honest status copy | `5bd3144` |
| — | Old browser data never deleted | Purges legacy `nicole_beauty_parlour_state_v4` (old client data) + `nbp_admin_offline_cred_v3` (old offline credential) on startup | `c940a96` |

### Client login — Facebook-style (phone + password, own account)

| ID | Issue | Fix | Commits |
| --- | --- | --- | --- |
| — | No client login | `nbp_clients` accounts (scrypt-hashed) in both storage drivers + migration SQL with RLS | `b3a9f1a` |
| — | Clients need a way to log in | `POST /api/client/login` (phone + password only, rate-limited) + `GET /api/client/bookings` (token-gated) | `576f171` |
| — | No way to create a client account | **Sign-up**: `POST /api/client/register` (name + phone + password) creates the client's own account; duplicate phone → 409, short password → 400. Store `registerClient` | `a029cc3` |
| — | Wants a Facebook-style login panel | Dedicated **Account** view with **Log In** / **Create Account** tabs (phone + password only), plus an **Account** entry in the desktop nav and mobile bottom tab | `4152e94` |
| — | Each client to have her own account | Signed-in Account dashboard shows the client's profile (name + phone) and **her own appointments** (Receipt / Cancel / Contact + Sign Out) | `4152e94` |
| — | Set password on first booking | Optional password field on booking; first booking with a password also creates the account, later bookings verify it (403 on mismatch) | `576f171` |
| — | Admin button visible | Mobile "Admin" bottom-tab removed; owner still reaches the panel via `#admin` | `b44499b` |
| — | Login requires only phone + password | Login form has phone + password fields only; client session in store (`loginClient`, `registerClient`, `fetchMyBookings`, `getAuthHeaders`) | `98360e2`, `a029cc3` |
| — | Privilege escalation (security) | `authed()` now requires the `owner` role, so client tokens are rejected on all admin routes | `576f171` |

## 2. Verified

- `npm test` → **23/23 pass** (`test/data.test.mjs` + `test/api.test.mjs`), including tests for the 10-char password policy, the `calculateStylePrice` P0 fallback, client registration/login, and token-gated client bookings.
- `node scripts/verify-build.mjs` → "Verified 27 core files and 7 hairstyle photos."
- `node --check` clean on all changed JS (`server.js`, `lib/auth.js`,
  `lib/storage.js`, `public/js/{app,data,store,flyer}.js`, `public/sw.js`,
  `scripts/hash-password.mjs`).
- Local boot check: `server.js` runs, `/api/health` → 200, `/api/state` → 200,
  `/` → 200 (memory driver, fail-closed on missing secret).
- All `CORE_ASSETS` referenced by `public/sw.js` exist.

## 3. Unverified (need a live environment)

- **Supabase Postgres (E1):** the migration SQL is written and reviewed but was
  **not executed against a real Postgres/Supabase instance**. The driver's
  fail-closed 503 behavior is tested; actual persistence is not.
- **`/api/uploads` against Supabase Storage (E2):** only the 501/401
  fail-closed paths are tested. A real upload round-trip needs a configured
  bucket + key.
- **Resend email (D3):** no API key was available; the integration is
  code-complete but unexercised.
- **Browser behaviour (F1–F4, F6):** category chip, open/closed badge, splash
  timing, Escape-close, and service-worker offline caching were not clicked in
  a real browser here. Follow `docs/VERCEL-PREVIEW-CHECKLIST.md`.
- **End-to-end booking on a live Vercel preview:** the server API is covered by
  tests, but a full client→server→admin flow on the deployed preview is untested
  here.

## 4. Owner actions required

1. **Set Vercel env vars** (both projects): `ADMIN_TOKEN_SECRET` (generate with
   `node scripts/hash-password.mjs --secret`), `ADMIN_PHONE`, `ADMIN_PASSWORD`,
   and `SITE_URL`. Without `ADMIN_TOKEN_SECRET` admin auth is unavailable
   (fail-closed by design).
2. **Set the admin credential once**: if there is no stored hash yet, provide
   `ADMIN_PHONE` + `ADMIN_PASSWORD` (a hash is stored on first login).
3. **(Optional) Supabase Postgres**: run
   `supabase/migrations/001_init.sql`, then set `STORAGE_DRIVER=postgres` +
   `DATABASE_URL` (or `SUPABASE_URL`).
4. **(Optional) Image uploads**: set `SUPABASE_URL`, `SUPABASE_STORAGE_KEY`,
   `STORAGE_BUCKET`. Otherwise uploads fall back to data URLs (no crash).
5. **(Optional) Emails**: set `RESEND_API_KEY` + `ADMIN_EMAIL`.
6. **Merge PR #2** and promote the deployment.

## 5. Rollback

- **Do not merge until verified.** The branch is isolated; nothing on `main`
  was changed or pushed.
- To roll back: close PR #2 and do **not** merge. `main` remains at `c84e015`.
- If merged and a problem is found, `git revert` the six phase commits on
  `main` (no force-push). The deployment can be re-promoted to the previous
  production commit.
- The `server.js` listener was restored so `npm start` works locally for
  verification independent of Vercel.

## 6. Risks

- **Fail-closed admin lockout:** if `ADMIN_TOKEN_SECRET` is missing, admin write
  routes cannot be authenticated. This is intentional (no default secret), but
  the owner must set it before relying on admin features.
- **`ADMIN_PASSWORD`/`ADMIN_PHONE` env drift:** if the env credentials differ
  from any previously stored hash, the env values take precedence; ensure they
  match what the owner expects.
- **Supabase unverified:** E1/E2 are code-complete but depend on external
  configuration not available here. Confirm with the checklist before trusting
  persistence/uploads.
- **Service worker cache bump (v8):** the new cache name forces a one-time
  re-download of core assets; expected and harmless.
- **Matrix repair action:** "Repair to official prices" overwrites any custom
  matrix edits with the declared official prices — deliberate, but use with
  awareness.
