# SplitEasy — Instructions

Step-by-step guide to set up, run, use, test, deploy and extend SplitEasy. Layout and build are explained in [ARCHITECTURE.md](ARCHITECTURE.md); coding rules for AI assistants are in [../CLAUDE.md](../CLAUDE.md).

## 1. What you get
- Sign up / sign in (stays signed in), **groups**, **friends by name** (no account needed) or invite links.
- **Expenses**: equal, exact or by-item split, optional bill photo, live per-person amounts, delete.
- **Scan a bill** (v2): upload a photo, the AI lists the items, you tick who shared each one.
- **Balances**, suggested payments with **Mark paid** (settle up), a **friend page** with all your transactions with one person.
- **Group chat** (with a **microphone** button for voice) and an **✨ Ask AI** assistant (answers questions, proposes new expenses or renames; you confirm every change).
- Overview dashboard, All expenses feed, installable on iPhone. Amounts are in **US dollars**.

## 2. One-time Supabase setup
Project `YOUR_PROJECT_ID` (us-west-2) is already set up. For a fresh project, run these in the SQL Editor **in order**:
1. `supabase/migrations/001_schema.sql`
2. `supabase/migrations/002_invites_and_friends.sql`
3. `supabase/migrations/003_chat.sql`
4. `supabase/migrations/004_update_expense.sql`

Then:
- Edit `web/supabase-config.js` and put in the **Project URL** and **publishable** key (public values, committed so GitHub Pages works) (`window.SPLITEASY_CONFIG = { supabaseUrl, supabaseAnonKey }`).
- Authentication → Providers → Email: turn **Confirm email** off while testing.
- Authentication → URL Configuration: add your deployed URL and `http://localhost:8080` to Redirect URLs.

### AI (Groq) setup
1. Create a key at console.groq.com.
2. Supabase → Edge Functions → **Secrets**: add `GROQ_API_KEY` (and optionally `GROQ_MODEL`).
3. Deploy the functions in `supabase/functions/` (`ai-ask`, `ai-expense`, `ai-bill`) from the dashboard or with the Supabase MCP `deploy_edge_function`. All require a signed-in user.
4. The model is `openai/gpt-oss-120b`. Without the secret the chat shows "AI is not switched on yet…".

### Secrets — read this
Never put the `sb_secret_…`/`service_role` key, the database password or the Groq key in tracked files or the browser. They belong in the git-ignored `.env` (copy `.env.example`) or in Supabase secrets. **If any of them was ever pasted into a chat, rotate it** (Supabase → Project Settings; Groq console).

## 3. Run it locally
```
cd SplitEasy
npm install        # first time only (TypeScript + test tools)
npm run dev        # builds src/ into web/, then serves web/ on port 8080
```
Open http://localhost:8080. The server (`scripts/dev-server.py`) sends no-cache headers so edits show up. After editing TypeScript run `npm run build` again (or `npm run dev`), then press **Ctrl+Shift+R**. `file://` will not work for sign-in.

## 4. Use the app
1. **Create account** with first name, last name, email, password (8+ chars) and sign in. You stay signed in on that device.
2. **Create a group** (Your groups → + New group).
3. **Add people**:
   - **+ Add a friend** → first/last name (they don't need an account). When they sign up they can tap **This is me**.
   - **Invite link** → copy/share the link; people sign in and join automatically (30 days, 25 joins).
4. **Add an expense** (top-right **+ Add expense**, the round **+** on mobile):
   - Optional **✨ Describe it** box, e.g. "Dinner 60 paid by me, split with Ravi", then **Fill**.
   - Choose the **Group** and **Paid by**. Both dropdowns end with **＋ Add group…** / **＋ Add person…**.
   - **Equally** (tick who shares; amounts show live), **Exact amounts** (must add up), or **By item** (below).
   - Optional bill photo (≤ 6 MB). **Save expense**.
   - **Scan a bill** has its own screen: open **+ Add expense** and press **📷 Scan a bill** at the top of the form, pick the group, and choose a photo of the bill. The AI reads it into a **grid: one row per item, one column per person**. Tick the people who shared each item (everyone starts ticked), or tap a person's name at the top of their column to tick/untick everything for them. Edit names and prices, remove items, **+ Add item**, or scan another photo. Enter **Tax / fees** and **Tip**: they are shared in proportion to what each person's items cost. The bottom row **Each person pays** updates live; set the description, date and **Paid by**, then **Save expense**. The bill photo is saved with the expense. An item with nobody ticked is highlighted and blocks saving. You can also choose *Or type the items in by hand*.
   - **By item** (in the Add expense form) is the same idea without a photo: type the items yourself and tick people for each.
5. **Balances**: Overview shows what you're owed/owe. In a group, **Suggested payments → Mark paid** records a settlement.
6. **Friends** → click a person to see their balance and every transaction between you.
7. Click any expense to see details, the bill photo and **Delete expense** (only the person who added it, or a group admin).
8. **Chat (💬 bottom-right)**: tap the **microphone** next to Send to dictate (it turns red while listening; tap again to stop; it never sends by itself; the browser asks for microphone permission the first time, and the button is hidden where speech recognition is unsupported, e.g. Firefox). *Group chat* for messages (you can delete your own; **Clear** removes your messages), *✨ Ask AI* for questions such as "Who owes me the most?", "add coffee 20 paid by me split equally" or "change Misc to Milk". The AI shows a card; nothing is saved until you press **Confirm**.
9. Changes made by anyone appear live on everyone's screen.

Settling up happens outside the app (cash, bank, UPI); there is no payment processing.

## 5. Branches and deploying (GitHub Pages)
- `v1-basic` is **v1**; `v2-bill-scan` is **v2** (scan a bill, by-item split, mic); `v3-statements` is **v3** (password reset, edit expense, search, statements). They are frozen backups; `main` holds the latest version and is where new work goes.
- Pages can serve only one branch, so the site is published from a third branch, `gh-pages`: v1 at `https://vrskhr.github.io/spliteasy/` and v2 at `https://vrskhr.github.io/spliteasy/v2/`. One-time: GitHub → Settings → Pages → Branch **gh-pages** / `(root)` → Save.
- Live addresses: the latest version (`main`) at the site root; older ones at `/v1/`, `/v2/`, `/v3/`.
- `gh-pages` is a snapshot. After changing `main`, rebuild it (ask Claude: "rebuild gh-pages") or the live site stays old.
- Both versions use the same database and the same sign-in.

## 6. Put it on your iPhone
Deploy the `web/` folder to any static **HTTPS** host (Netlify Drop, Vercel, GitHub Pages, Cloudflare Pages; no build step), add the URL to Supabase Redirect URLs, open it in **Safari** → Share → **Add to Home Screen**.

## 7. Changing the code
- Edit the TypeScript in `src/` (see [ARCHITECTURE.md](ARCHITECTURE.md) for where things live). Styles are in `web/css/style.css`; the page is `web/index.html`.
- Run `npm run typecheck`, then `npm run build`. The build writes `web/js/app.js` and `web/sql/`; commit those generated files too.
- After editing shell files bump the `?v=N` query strings in `web/index.html` **and** `CACHE_NAME` in `web/sw.js`.
- DB changes: add a numbered SQL file under `supabase/migrations/`, apply it (SQL Editor or Supabase MCP `apply_migration`), run `get_advisors`, then `npm run build`.
- Visual changes: also update `design/tokens.md` / `design/screens.md`.
- Money is always integer cents (`amount_cents`).

## 8. Testing end to end
**Automated (Playwright scripts in `tests/e2e/`)**: start `npm run dev`, then `npm run test:e2e` (36 checks, whole app) and `npm run test:scan` (10 checks, scan a bill). Clean up afterwards with `node tests/e2e/support/db.js clean`.

**With the Playwright MCP** (registered in `.mcp.json`, pre-approved in `.claude/settings.local.json`): reload the window, check `/mcp` shows `playwright`, then ask Claude to drive the app at http://localhost:8080.

**Manual checklist**
1. Sign in; reload — still signed in. Sign out → login page.
2. Create group; add friend (duplicate name is rejected).
3. Add equal expense (shares preview) and exact expense; a bad exact total is blocked.
4. Balances correct; **Mark paid** → "Everyone is settled up".
5. Open an expense → delete it. Add expense → **📷 Scan a bill** → tick people per item → totals match → Save.
6. Friends → click a friend → transactions listed.
7. Invite link → open in a second browser profile, sign up, joins the group and appears live.
8. Chat: send (also try the microphone), receive live, delete own message, Clear.
9. Ask AI: question, add-expense card → Confirm, rename card → Confirm.
10. Mobile width (390 px): bottom nav, centre **+**, no horizontal scroll.

Playwright can't use a real microphone or photograph a paper bill; try those by hand. The scan test cleans up after itself; after the full-app test run `node tests/e2e/support/db.js clean` to remove its `@mailinator.com` accounts and groups.

## 9. Connect Claude to Supabase (MCP)
`.mcp.json` points at the project. In Claude Code run `/mcp`, choose **supabase** → Authenticate. Claude can then inspect tables, run SQL, apply migrations, deploy functions and read advisors.

## 10. Troubleshooting
| Symptom | Fix |
|---|---|
| Old UI / raw `**` in AI answers | Browser cached old files: Ctrl+Shift+R, use `npm run dev`. |
| "Connect your Supabase project first" | `web/supabase-config.js` empty or page opened via `file://`. |
| Sign-up asks to check email | Email confirmation on; confirm or disable for testing. |
| "One-time setup needed" popup | Run `002_invites_and_friends.sql` (and later migrations). |
| Invite link invalid | Make a new one (30 days / 25 uses). |
| "I could not read that bill" | Use a clear, straight-on, well-lit photo; make sure `ai-bill` is deployed. |
| "AI is not switched on yet" | Add the `GROQ_API_KEY` secret and deploy `ai-ask`. |
| AI rename says needs migration 004 | Run `supabase/migrations/004_update_expense.sql`. |
| Microphone button missing / does nothing | Browser lacks speech recognition (use Chrome/Edge/Safari) or microphone permission was blocked. |
| `/v2/` shows 404 | Pages is set to another branch: switch it to the `gh-pages` branch. |
| Live site missing a new change | `gh-pages` is a snapshot: rebuild it. |
| Photo upload fails | Image under 6 MB and you must be a group member. |
| Not live | Realtime enabled for `expenses`, `expense_shares`, `group_members`, `messages`. |
| `run-sql.js` auth fails | DB password in `.env` is wrong/rotated; update it. |

## 11. Next features
Percentage/shares splits, AI amount edits, push notifications, 180×180 PNG apple-touch-icon.
