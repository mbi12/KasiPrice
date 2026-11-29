# Manual Vercel-preview Checklist — Audit 2026-11

Use a fresh Vercel **Preview** deployment from branch `fix/audit-2026-11`.
Set the required env vars in the Vercel project settings **before** the first
visit:

| Var | Required | Purpose |
| --- | --- | --- |
| `ADMIN_TOKEN_SECRET` | **yes** | Signs admin tokens. No fallback. |
| `ADMIN_PHONE` | recommended | Admin login phone (or keep the stored hash). |
| `ADMIN_PASSWORD` | recommended | Admin password (or the stored hash). |
| `SITE_URL` | **yes** | Locks API CORS to this exact origin. |
| `STORAGE_DRIVER` | no | `postgres` (Supabase) or `memory` (default). |
| `DATABASE_URL` / `SUPABASE_URL` | if postgres | Postgres / Supabase connection. |
| `RESEND_API_KEY`, `ADMIN_EMAIL` | optional | Booking confirmation emails. |
| `SUPABASE_URL`, `SUPABASE_STORAGE_KEY`, `STORAGE_BUCKET` | optional | Image uploads. |

## A. Public site
1. Homepage loads in < ~2.2s with the animated splash (F3).
2. **Topbar open/closed badge** (F2) correctly shows *Open* or *Closed* for the
   current Gaborone time (07:30–19:00, Mon–Sat open, Sunday closed).
3. Services catalog: the **"All" chip** (F1) is first and filters show every
   hairstyle; individual category chips still filter.
4. **Price List** shows the 5×3 matrix (jumbo→small × midback/butt/knee) and
   the P250 flat-rate specialty styles.
5. **Booking flow**: select a style → size/length/hair-color/add-ons/stylist →
   pick a date + free time slot → confirm. The summary shows date, time, and
   braider. Submitting a **taken** slot is blocked client-side and returns **409**
   if forced.
6. **Contact** panel shows WhatsApp + Call only (no chat UI) (B4).

## B. Bookings (server authority)
7. After a client booking, the booking appears on the admin **Bookings** pane
   and `/api/admin/bookings`.
8. Tamper with the booking total in the network request — the server **ignores**
   the client total and recomputes it (B3).
9. **Lookup bookings** by phone: a client sees only bookings matching their
   phone; other clients' bookings are not returned (A5).
10. **Cancel** a booking from the client lookup with the correct phone →
    `Cancelled`. Attempt with a wrong phone → **403** (A4).

## C. Admin (sign in at `/#admin`)
11. `/#admin` opens the admin gate directly (no topbar button needed).
12. Wrong password → blocked; after 5 fails within 15 min → rate-limited (A2).
13. **Price Matrix** pane: change a cell, click **Save Matrix** → `✓ Matrix
    saved`. Prices update on the public Price List (C1).
14. **Repair to official prices** resets the matrix to the declared official
    prices (C1).
15. **Add/edit hairstyle** with a photo → photo upload uses Supabase Storage
    when configured, or a local data URL as fallback (E2).
16. **Admin Bookings** badge updates within ~30s of a new booking without a
    manual refresh (D2).
17. `PATCH /api/bookings/:id` and all admin writes require a valid token (A3).

## D. Security
18. `/api/state` returns only `{ matrix, styles, promotions }` — **no bookings,
    messages, or client phones** (A5).
19. Unauthenticated `POST /api/bookings/lookup`, `PATCH /api/bookings/:id`,
    `POST /api/uploads`, and style/promotion writes return **401/403**.
20. `/api/uploads` returns **501** when Supabase Storage is unconfigured (E2).
21. Browser dev-tools: CORS requests to `/api/*` are allowed only from the
    configured `SITE_URL` origin (A6).
22. `robots.txt` is served and disallows `/api/` (F5); the page has JSON-LD
    structured data (F5).

## E. Service worker
23. `/sw.js` registers and caches each core asset (F6). Reload offline (DevTools
    → Network → Offline): homepage assets still load from cache.

## F. Postgres / Supabase (if using `STORAGE_DRIVER=postgres`)
24. Run `supabase/migrations/001_init.sql` against the DB.
25. RLS is enabled on all `nbp_*` tables; the partial unique index prevents
    double-booking an active slot (E1).
26. Bookings persist across restarts and are read by the driver (E1).

## Pass criteria
Every numbered check above should pass. Anything that fails should be noted in
the final report under **Unverified**.
