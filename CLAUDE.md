> **Big picture: read the master handoff first** — `~/rowrunner/HANDOFF.md`
> (or https://github.com/chrisatrowrunner/rowrunnermvpv2/blob/main/HANDOFF.md).
> It covers the whole RowRunner system, the shared database, current state,
> next steps, and the founder's working preferences. This file is KDS-specific.

# RowRunner — Kitchen Display System (KDS)

The screen the kitchen (Pam's Grill food truck) uses: a landscape tablet kiosk
(Amazon Fire) with two columns — **New** (tap Confirm) → **Preparing** (tap Mark
ready). Marking ready makes the order claimable by runners. Live at
`rowrunnerkds.netlify.app`. Shares the Supabase `orders` table with the fan app,
runner app and label printer.

## Run
- Node is not on PATH: `export PATH="$HOME/.local/node-v24.16.0-darwin-arm64/bin:$PATH"`
- `npm install` · `npm run dev` · `npm run build` (what Netlify runs) · `npm run typecheck`
- Offline (no live DB): `vite --mode offline` (preview config `kds-offline`, port 5179)
  uses gitignored `.env.offline.local` → mock orders stream in; any email+password logs in.
- `kds-dev` (5175) talks to the LIVE database — careful.
- No automated tests; verify with `npm run build` + the offline preview.

## Key files
- `src/screens/Board.tsx` — the two-column board; `Login.tsx` — staff sign-in.
- `src/lib/orders.ts` — board query = `ready_at is null and stage < 4`, filtered
  server-side by `venue_id = VITE_VENUE_ID` and `event_id = VITE_EVENT_ID`; split
  into New/Preparing client-side by `confirmed_at`. Confirm sets `confirmed_at`,
  Mark ready sets `ready_at` (both idempotent). Also contains the offline mock.
- `src/lib/seat.ts` — **verbatim copy** of the fan app's seat formatter; keep it
  identical in fan, runner, KDS and the printer's `label.py:_seat_str`.
- `supabase/kds-columns.sql` — adds `confirmed_at` / `ready_at` / `printed_at`
  (already applied to production).

## Rules
- Every push to `main` deploys to Netlify and costs credits — ask first, batch,
  `[skip netlify]` for docs-only commits, never poll the live site.
- Never select or expose the `code` column.
- Schema changes: idempotent SQL for the founder to run in Supabase **before** deploying.
- No service worker (stale builds); `main.tsx` unregisters any old one.
- Layout is fixed landscape for the tablet — check changes at tablet width.
- New event: update `VITE_VENUE_ID` and `VITE_EVENT_ID` in `netlify.toml`.
- Match existing style: React function components, inline styles + CSS vars, navy/ice brand.
