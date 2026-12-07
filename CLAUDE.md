# CLAUDE.md — SplitEasy

Guidance for Claude Code (and any AI assistant) working in this repo. Read this first. For setup, running and testing steps see [docs/INSTRUCTIONS.md](docs/INSTRUCTIONS.md); for the layout and build see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What this is
SplitEasy is a Splitwise-style shared-expense app. People sign in, create **groups**, add **friends by name** (no account needed) or by invite link, add **expenses** (equal, exact or by-item split, optional **bill photo**, or **scan a bill** and tick who shared each item), see live **balances**, **settle up**, **chat** per group, and use an **AI assistant** (Groq) that answers questions and can add or rename expenses after the user confirms. It is a static, installable PWA (works from the iPhone home screen) backed by Supabase. There is no custom server. The client is written in TypeScript and compiled by `npm run build` into one static script. Currency is **US dollars only**.

## Tech stack
- Frontend: plain HTML + CSS + **TypeScript** compiled with `tsc` into one classic script (no framework, no bundler, no runtime npm packages). `npm install` is only for dev tooling.
- Backend: Supabase (Auth email+password, Postgres + RLS, Storage, Realtime, Edge Functions). `@supabase/supabase-js@2` is loaded from the jsDelivr CDN.
- AI: Groq `openai/gpt-oss-120b` (chat and "Describe it") via the `ai-ask` / `ai-expense` Edge Functions, and the vision model `qwen/qwen3.8-27b` (bill scanning) via `ai-bill`. The key lives in the `GROQ_API_KEY` function secret, never in the browser.
- Voice: the chat microphone button uses the browser Web Speech API (`SpeechRecognition`); hidden where unsupported. No server involved.
- PWA: `web/manifest.json`, `web/sw.js` (network-first), `web/icon.svg`.
- Currency: USD, formatted with `Intl.NumberFormat('en-US', { currency: 'USD' })`. Amounts are not converted from anything; there is no currency switch.

## Repo map
| Path | Purpose |
|---|---|
| `src/` | **TypeScript source. Edit here, never in `web/js/app.js`.** `types.ts` (shared types), `core/` (state, format, ui, balances, ai-text), `features/` (auth, password, edit-expense, search, statement, data, pages, groups, setup, chat, voice, friends, expense-form, scan, expense-save), `app/` (legacy, init). Compiled to ONE classic script; all files share one global scope; compile order = `files` in `tsconfig.json` (`app/init.ts` last). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). |
| `web/` | The deployable static site. `index.html` (single page: `#authView`, `#appView`, modals incl. `#billModal`, chat panel with `#chatMic`), `css/style.css`, `sw.js`, `manifest.json`, `icon.svg`, `supabase-config.js` (public values only; copy from `supabase-config.example.js`). |
| `web/js/app.js`, `web/sql/` | **Generated** by `npm run build` (committed so the site works without a build). Do not hand-edit. |
| `supabase/migrations/` | `001_schema.sql` (tables, RLS, RPCs, storage, realtime), `002_invites_and_friends.sql`, `003_chat.sql`, `004_update_expense.sql` (`update_expense` RPC), `005_edit_expense.sql` (`edit_expense` RPC, v3). Numbered, re-runnable. |
| `supabase/functions/ai-ask`, `ai-expense`, `ai-bill` | Edge Functions. `ai-ask` returns `{kind:'answer'|'expense'|'edit'}` (saves nothing); `ai-expense` is the "Describe it" box; `ai-bill` is the bill scanner (image in, `{merchant,date,items[{name,price}],tax,tip,total}` out; vision model `qwen/qwen3.8-27b`). |
| `design/` | `prototype.html` (visual mock), `tokens.md` (colours/type/shape), `screens.md` (screens and flows). Update with any visual change. |
| `docs/` | `ARCHITECTURE.md` (layout and build) and `INSTRUCTIONS.md` (setup, usage, deploy, testing, troubleshooting). |
| `scripts/` | `build.js` (tsc + publish to `web/`), `dev-server.py` (no-cache server for `web/`, port 8080), `run-sql.js` (run a SQL file using `.env`). |
| `tests/` | `e2e/app.e2e.js` (full app, 36 checks), `e2e/scan.e2e.js` (scan grid, 10 checks), `e2e/support/db.js` (create/clean test users), `fixtures/bill-test.jpg`, `artifacts/` (git-ignored screenshots). |
| `package.json`, `tsconfig.json` | Dev tooling only: typescript, playwright, pg. Scripts: `build`, `typecheck`, `dev`, `test:e2e`, `test:scan`. |
| `.env` (git-ignored), `.env.example` | Local secrets/config. `.env` holds DB password and Groq key; never commit. |
| `.mcp.json` (git-ignored; copy `.mcp.example.json`) | MCP servers: `supabase` and `playwright`. `.claude/settings.local.json` pre-approves them. |

## Data model (public schema)
- `profiles(id, display_name, email, is_placeholder, created_by)` — real users are created by trigger `handle_new_user`; **placeholder** friends are profiles with no auth user (added by name, claimable via "This is me").
- `groups`, `group_members(group_id, user_id, role admin|member)`, `group_invites(code, …)` (RPC-only).
- `expenses(id, group_id, description, amount_cents, paid_by, expense_date, receipt_path, created_by)` and `expense_shares(expense_id, user_id, amount_cents)`.
- **Settlements** are ordinary expenses with description `Settlement` and exactly one share (`isSettlement()`).
- `messages(id, group_id, user_id, body, created_at)` — group chat (members read/insert as self, delete own).
- Storage bucket `group-receipts` (private, 6 MB, images, path `<group_id>/<uuid>.<ext>`, signed URLs).

### RPCs the client calls (security definer, granted to `authenticated` only)
`create_group`, `create_group_invite`, `accept_group_invite`, `create_expense`, `add_placeholder_member`, `remove_placeholder_member`, `claim_placeholder`, `update_expense`, `edit_expense` (v3). Writes to groups/members/expenses/shares go through RPCs — there are intentionally no insert/update policies on those tables (a delete policy exists on `expenses`). `messages` has its own insert/delete policies.

### Balance logic
Per member: `+= amount` if they paid, `-= share` per share. `groupNet()` is per group; `pairwise()` is net between me and each person; `suggestSettlements()` is greedy debt simplification; `friendEffect()` is what one expense means between me and one friend. All computed client-side.

## App behaviour (for orientation)
- Pages: Overview (hero balance, owed/owe, groups, people to settle, scrollable Recent activity), Your groups, Group detail (expenses, balances, suggested payments + "Mark paid", Invite link, + Add a friend), All expenses, Friends, **Friend detail** (click a friend → their balance and every shared transaction).
- **Scan a bill (v2)**: The **Scan bill** screen (`#billModal`, state `scan`): `openScanModal` → `scanFileChosen` (shrinks the photo with `shrinkImage`, calls `ai-bill`) → `renderScan` draws an items × people grid (checkbox per person per item), `syncScan`/`updateScanTotals` keep totals live, `scanClick`/`scanChange` handle events, `saveScan` saves. The form's **By item** mode (`xMode === 'items'`: `renderItems`, `syncBill`, `updateItemTotals`, `itemsClick`) is the manual version. Both use `computeBill(src, ids)`. Each item is split equally among the people ticked on it (`equalShares`); tax+tip are shared by largest-remainder in proportion to each person's item subtotal, so shares always sum exactly to the total. `#xAmount` is read-only in this mode. It saves through the existing `create_expense` RPC (exact shares), so no schema change.
- Add expense: the form starts with a **📷 Scan a bill** button (`#scanBtn`; there is intentionally no Scan button in the top bar), then the "Describe it" box. Group/paid-by dropdowns have "＋ Add group…" / "＋ Add person…"; live per-person amounts; AI "Describe it" box; optional receipt photo.
- Chat panel (bottom-right 💬): **Group chat** tab and **✨ Ask AI** tab; the microphone button (`setupMic()`, `#chatMic`) dictates into the box via the Web Speech API: tap to start (button turns red), tap again to stop; it never auto-sends and is shown only where supported. AI answers render Markdown (safe `md()` renderer). Add/rename proposals appear as cards and nothing is saved until the user presses Confirm.
- The client snaps near-miss names in AI answers to real member names (`fixNames`); the prompt also forbids changing names.
- Session is persisted (`storageKey: 'spliteasy-auth'`), so users stay signed in.

## v3 additions
- **Forgot password** (`password.ts`): emails a reset link back to the current page, then `#passwordModal` sets the new one. The page URL must be listed in Supabase → Authentication → URL Configuration → Redirect URLs.
- **Edit expense** (`edit-expense.ts`): reuses the Add expense form; same permission as delete; the group is fixed; settlements are not editable; by-item bills reopen as exact amounts. Needs migration `005`.
- **Search and CSV export** (`search.ts`): filters on All expenses; "Export CSV" there and on a group page.
- **Statements** (`statement.ts`): Friend page "Send statement" (share sheet or copy) and "Download Excel" (`core/xlsx.ts`, a small built-in .xlsx writer; +green / −red) cover only what is between you and that friend; an expense has "Share this bill".

## v4 additions (on `main`)
- **Group settings** (`group-settings.ts`, migration `006`): admins rename/delete; members leave when their balance is zero. Expenses involving someone who left are locked (no edit/delete).
- PNG icons (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) rendered from `icon.svg`. Dates are US format.

## Conventions and rules
- **Money is integer cents (`amount_cents`)**, never floats. Convert with `Math.round(x * 100)`. `equalShares()` spreads the remainder one cent at a time.
- **Never put the Supabase secret / `service_role` key, the DB password or the Groq key in tracked files or the browser.** Only the publishable key is public. If a secret appears in chat, tell the user to rotate it. (The DB password in `.env` was rejected on the last attempt, so it may already be rotated.)
- Security is enforced by RLS + RPCs and by Edge Functions that verify the caller via `/auth/v1/user` (not the publishable key alone). Any new table needs `enable row level security` and policies.
- Schema changes: add a numbered file under `supabase/migrations/` (keep it re-runnable), apply with the Supabase MCP `apply_migration`, then run `npm run build` so `web/sql/` gets the copy. Deploy functions with `deploy_edge_function`.
- Render user text with `textContent` or `esc()`; the AI Markdown renderer escapes first.
- No runtime dependencies. Edit `src/**/*.ts`, then run `npm run typecheck` and `npm run build`, and commit the regenerated `web/js/app.js`. Style: 2-space indent, single quotes, small named functions, `$('id')` helper (returns `any`). Types for data live in `src/types.ts`; `strict` is off.
- **Bump cache-busters** when shell files change: `?v=N` on `css/style.css`, `supabase-config.js` and `js/app.js` in `web/index.html`, and `CACHE_NAME` in `web/sw.js` (currently v39).
- AI can only add (propose) and rename/re-date; it never deletes or changes amounts. Every AI write needs an explicit Confirm click.

## Branches and deployment
- `main` = **the latest version; do all new work here**. When a version is finished, save it as a backup branch (`vN-name`); backup branches stay frozen.
- `v3-statements` = backup of v3: v2 plus password reset, edit expense, search and CSV export; deployed at https://vrskhr.github.io/spliteasy/v3/.
- `v1-basic` (backup) = **v1** (no bill scan). `v2-bill-scan` = **v2** (scan a bill, by-item split, mic button). They are kept **separate on purpose; do not merge unless the user asks**.
- GitHub Pages serves one branch only, so the live site is built from `gh-pages`: **latest (`main`) at the root** (https://vrskhr.github.io/spliteasy/), backups at `/v1/`, `/v2/`, `/v3/`. `gh-pages` is a **snapshot**: rebuild it (orphan branch; `git archive main web` into the root with `--strip-components=1`; `git archive v1-basic` into `v1/` (old flat layout); `git archive v2-bill-scan web` and `v3-statements web` into `v2/`, `v3/` with `--strip-components=1`; add `.nojekyll`; force-push with lease). Pages setting: branch `gh-pages` / root (changed by the user in the GitHub UI; `gh` is not installed).
- Both versions share one Supabase project/database and the same `spliteasy-auth` session. v2 needs no schema change beyond `004`; deploy `ai-bill` for scanning.
- Commits made by Claude end with the `Co-Authored-By` line from the harness.

## Testing
- Serve with `npm run dev` (builds, then `python scripts/dev-server.py` on port 8080) and hard-reload (Ctrl+Shift+R) after edits.
- `npm run typecheck` must pass before committing.
- E2E with Playwright (needs the dev server running and the `pg`/`playwright` dev dependencies): `npm run test:e2e` (full app, 36 checks) and `npm run test:scan` (scan-a-bill grid, 10 checks; it creates and removes its own test user). `node tests/e2e/support/db.js clean` deletes all test accounts (`se.v2@` and `se.e2e.*@mailinator.com`), their groups and placeholder friends. The Playwright MCP is also registered (`.mcp.json`) for ad-hoc browsing.
- Playwright cannot test the real microphone or a real paper-bill photo; try those by hand.
- After DB changes run the Supabase MCP `get_advisors` (security).

## Known gaps / roadmap
- AI cannot change amounts/payers/splits or delete (use the expense screen; editing there is v3 only).
- No percentage/shares split, no push notifications, no multi-currency.
- Email confirmation is **off** in this project's Supabase; turn it on again before a public launch (the built-in mailer has a low rate limit).
- v2 and v3 are not merged into `v1-basic`; `gh-pages` must be rebuilt by hand.
- Rotate any secrets that were ever pasted into chat (DB password, `sb_secret_…`, Groq key).
- Advisor notes: `group_invites` has RLS with no policies on purpose (RPC-only); keep `execute` revoked from `anon` on helper/trigger functions.
