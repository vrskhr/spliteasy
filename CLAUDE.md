# CLAUDE.md — SplitEasy

Guidance for Claude Code (and any AI assistant) working in this repo. Read this first. For setup, running and testing steps see [INSTRUCTIONS.md](INSTRUCTIONS.md).

## What this is
SplitEasy is a Splitwise-style shared-expense app. People sign in, create **groups**, add **friends by name** (no account needed) or by invite link, add **expenses** (equal or exact split, optional **bill photo**), see live **balances**, **settle up**, **chat** per group, and use an **AI assistant** (Groq) that answers questions and can add or rename expenses after the user confirms. It is a static, installable PWA (works from the iPhone home screen) backed by Supabase. There is no custom server and no build step. Currency is **US dollars only**.

## Tech stack
- Frontend: plain HTML + CSS + vanilla JS (no framework, no bundler, no npm in the app).
- Backend: Supabase (Auth email+password, Postgres + RLS, Storage, Realtime, Edge Functions). `@supabase/supabase-js@2` is loaded from the jsDelivr CDN.
- AI: Groq `openai/gpt-oss-120b`, called only from the `ai-ask` / `ai-expense` Edge Functions (key lives in the `GROQ_API_KEY` function secret, never in the browser).
- PWA: `manifest.json`, `sw.js` (network-first), `icon.svg`.
- Currency: USD, formatted with `Intl.NumberFormat('en-US', { currency: 'USD' })`. Amounts are not converted from anything; there is no currency switch.

## Repo map
| Path | Purpose |
|---|---|
| `index.html` | Single page: `#authView`, `#appView` (sidebar + topbar + `#page`), mobile bottom nav, modals (`#expenseModal`, `#groupModal`, `#friendModal`, `#setupModal`, `#detailModal`), chat FAB/panel, `#viewer`, `#toast`. Loads supabase-js CDN, `supabase-config.js`, `app.js` as classic scripts with `?v=N` cache-busters. |
| `app.js` | All client logic (~1,200 lines): auth, data loading, pages, expense form, groups/friends/invites, settle-up, chat, AI, realtime. |
| `style.css` | All styling (design tokens in `:root`; DM Sans + Space Grotesk; mobile bottom sheets). |
| `supabase-config.js` | Committed (public values only). `window.SPLITEASY_CONFIG = { supabaseUrl, supabaseAnonKey }` (public values only). Copy from `supabase-config.example.js`. |
| `supabase/schema.sql` | Base schema: tables, RLS, RPCs, storage bucket, realtime. |
| `supabase/002_invites_and_friends.sql` | Invite-code fix, placeholder friends (`add_placeholder_member`, `remove_placeholder_member`, `claim_placeholder`). |
| `supabase/003_chat.sql` | `messages` table + RLS + realtime. |
| `supabase/004_update_expense.sql` | `update_expense` RPC (rename / re-date an expense; creator or group admin only). |
| `supabase/functions/ai-ask/index.ts` | Chat AI. Returns `{kind:'answer'}`, `{kind:'expense'}` (proposal) or `{kind:'edit'}` (rename proposal). Saves nothing. |
| `supabase/functions/ai-bill/index.ts` | Bill scanner (v2): image in, `{merchant,date,items[{name,price}],tax,tip,total}` out. Groq vision model `qwen/qwen3.8-27b`. Saves nothing. |
| `supabase/functions/ai-expense/index.ts` | "Describe it" box in the Add expense form (text → proposed expense fields). |
| `sw.js` | Service worker. Bump `CACHE_NAME` whenever shell files change. |
| `scripts/dev-server.py` | Local no-cache static server (`python scripts/dev-server.py`, port 8080). Use this, not plain `http.server` (browser caching hid updates). |
| `scripts/run-sql.js` | Runs a SQL file against the DB using `.env` (needs the `pg` package). |
| `.env` (git-ignored), `.env.example` | Local secrets/config. `.env` holds DB password and Groq key — never commit. |
| `.mcp.json` (git-ignored; copy `.mcp.example.json`) | MCP servers: `supabase` (project `YOUR_PROJECT_ID`) and `playwright`. `.claude/settings.local.json` pre-approves them. |
| `design-prototype/index.html` | Static visual mock; the look the app follows. |

## Data model (public schema)
- `profiles(id, display_name, email, is_placeholder, created_by)` — real users are created by trigger `handle_new_user`; **placeholder** friends are profiles with no auth user (added by name, claimable via "This is me").
- `groups`, `group_members(group_id, user_id, role admin|member)`, `group_invites(code, …)` (RPC-only).
- `expenses(id, group_id, description, amount_cents, paid_by, expense_date, receipt_path, created_by)` and `expense_shares(expense_id, user_id, amount_cents)`.
- **Settlements** are ordinary expenses with description `Settlement` and exactly one share (`isSettlement()`).
- `messages(id, group_id, user_id, body, created_at)` — group chat (members read/insert as self, delete own).
- Storage bucket `group-receipts` (private, 6 MB, images, path `<group_id>/<uuid>.<ext>`, signed URLs).

### RPCs the client calls (security definer, granted to `authenticated` only)
`create_group`, `create_group_invite`, `accept_group_invite`, `create_expense`, `add_placeholder_member`, `remove_placeholder_member`, `claim_placeholder`, `update_expense`. Writes to groups/members/expenses/shares go through RPCs — there are intentionally no insert/update policies on those tables (a delete policy exists on `expenses`). `messages` has its own insert/delete policies.

### Balance logic
Per member: `+= amount` if they paid, `-= share` per share. `groupNet()` is per group; `pairwise()` is net between me and each person; `suggestSettlements()` is greedy debt simplification; `friendEffect()` is what one expense means between me and one friend. All computed client-side.

## App behaviour (for orientation)
- Pages: Overview (hero balance, owed/owe, groups, people to settle, scrollable Recent activity), Your groups, Group detail (expenses, balances, suggested payments + "Mark paid", Invite link, + Add a friend), All expenses, Friends, **Friend detail** (click a friend → their balance and every shared transaction).
- **Scan a bill (v2)**: The **Scan bill** screen (`#billModal`, state `scan`): `openScanModal` → `scanFileChosen` (shrinks the photo with `shrinkImage`, calls `ai-bill`) → `renderScan` draws an items × people grid (checkbox per person per item), `syncScan`/`updateScanTotals` keep totals live, `scanClick`/`scanChange` handle events, `saveScan` saves. The form's **By item** mode (`xMode === 'items'`: `renderItems`, `syncBill`, `updateItemTotals`, `itemsClick`) is the manual version. Both use `computeBill(src, ids)`. Each item is split equally among the people ticked on it (`equalShares`); tax+tip are shared by largest-remainder in proportion to each person's item subtotal, so shares always sum exactly to the total. `#xAmount` is read-only in this mode. It saves through the existing `create_expense` RPC (exact shares), so no schema change.
- Add expense: group/paid-by dropdowns have "＋ Add group…" / "＋ Add person…"; live per-person amounts; AI "Describe it" box; optional receipt photo.
- Chat panel (bottom-right 💬): **Group chat** tab and **✨ Ask AI** tab; a microphone button dictates into the box (Web Speech API, shown only where supported). AI answers render Markdown (safe `md()` renderer). Add/rename proposals appear as cards and nothing is saved until the user presses Confirm.
- The client snaps near-miss names in AI answers to real member names (`fixNames`); the prompt also forbids changing names.
- Session is persisted (`storageKey: 'spliteasy-auth'`), so users stay signed in.

## Conventions and rules
- **Money is integer cents (`amount_cents`)**, never floats. Convert with `Math.round(x * 100)`. `equalShares()` spreads the remainder one cent at a time.
- **Never put the Supabase secret / `service_role` key, the DB password or the Groq key in tracked files or the browser.** Only the publishable key is public. If a secret appears in chat, tell the user to rotate it. (The DB password in `.env` was rejected on the last attempt, so it may already be rotated.)
- Security is enforced by RLS + RPCs and by Edge Functions that verify the caller via `/auth/v1/user` (not the publishable key alone). Any new table needs `enable row level security` and policies.
- Schema changes: add a numbered file under `supabase/` (keep it re-runnable) and apply with the Supabase MCP `apply_migration`; keep `schema.sql` history consistent. Deploy functions with `deploy_edge_function`.
- Render user text with `textContent` or `esc()`; the AI Markdown renderer escapes first.
- Keep it dependency-free and buildless. Style: 2-space indent, single quotes, small named functions, `$('id')` helper.
- **Bump cache-busters** when shell files change: `?v=N` on `style.css`/`supabase-config.js`/`app.js` in `index.html` and `CACHE_NAME` in `sw.js` (currently v35).
- AI can only add (propose) and rename/re-date; it never deletes or changes amounts. Every AI write needs an explicit Confirm click.

## Testing
- Manual/automated E2E with Playwright: the Playwright MCP is registered (`.mcp.json`); a scripted run lives in the Claude scratchpad as `qa.js` (create group → add friend → equal/exact expenses → settle → delete → invite → second user → chat → AI → mobile). Test accounts use `@mailinator.com` addresses and leave test data in the project (groups "QA …", friends, messages) — clean up with SQL when done.
- After DB changes run the Supabase MCP `get_advisors` (security).
- Serve with `python scripts/dev-server.py` and hard-reload (Ctrl+Shift+R) after edits.

## Known gaps / roadmap
- AI cannot change amounts/payers/splits or delete (use the expense screen).
- No percentage/shares split, no push notifications, no multi-currency.
- iPhone install uses `icon.svg`; iOS prefers a 180×180 PNG apple-touch-icon.
- Email confirmation is on by default in Supabase (turn off for quick testing).
- Rotate any secrets that were ever pasted into chat (DB password, `sb_secret_…`, Groq key).
- Advisor notes: `group_invites` has RLS with no policies on purpose (RPC-only); keep `execute` revoked from `anon` on helper/trigger functions.
