# SplitEasy

**Version 2.0.0** — a Splitwise-style app for sharing expenses with friends. Plain HTML, CSS and JavaScript (no build step), backed by [Supabase](https://supabase.com/). Installable on iPhone as a home-screen app. Amounts are in US dollars.

## Features
- Sign up / sign in, and stay signed in
- Groups; add friends **by name** (no account needed) or share an **invite link**
- Expenses with equal, exact or **by-item** splits, live per-person amounts, and optional **bill photos** (private storage)
- **Scan a bill** (new in v2): a dedicated screen where you upload a photo, the AI lists every item and price in a grid, and you tick which people shared each item (items × people). Tax and tip are shared in proportion to what each person's items cost, and the photo is kept with the expense
- Balances, suggested payments with **Mark paid**, and a **friend page** listing every transaction with one person
- **Group chat** (with voice input via a microphone button) and an **✨ Ask AI** assistant (Groq) that answers questions and can add or rename expenses, but only after you press Confirm
- Live updates for everyone through Supabase Realtime
- Overview dashboard, All expenses feed, mobile bottom navigation

## Quick start
1. **Create a Supabase project** at [supabase.com](https://supabase.com/).
2. In the SQL Editor run, in order: `supabase/schema.sql`, `supabase/002_invites_and_friends.sql`, `supabase/003_chat.sql`, `supabase/004_update_expense.sql`.
3. Edit `supabase-config.js` and put in your own Project URL and **publishable** key (Project Settings → API). These two values are public by design; see `supabase-config.example.js`.
4. Authentication → Providers → Email: turn **Confirm email** off while testing. Add `http://localhost:8080` and your deployed URL to Redirect URLs.
5. Run locally: `python scripts/dev-server.py`, then open http://localhost:8080.

### Optional: AI assistant
1. Create a key at [console.groq.com](https://console.groq.com/).
2. In Supabase → Edge Functions → Secrets add `GROQ_API_KEY`.
3. Deploy `supabase/functions/ai-ask`, `ai-expense` and `ai-bill` (the bill scanner, uses Groq model `qwen/qwen3.8-27b`) from the dashboard, or the Supabase CLI/MCP.

### Branches and GitHub Pages
- `main` is v1; `v2-bill-scan` is v2 (bill scanning, by-item split, mic). They are kept separate.
- Pages serves one branch, so the live site comes from `gh-pages`: v1 at the root and v2 in `/v2/` (Settings → Pages → Branch `gh-pages` / root). `gh-pages` is a snapshot that must be rebuilt after changes.

For a single-version site you can instead use Settings → Pages → **Deploy from a branch** → `main` / `(root)`. Then add `https://<you>.github.io/<repo>/` to Supabase → Authentication → URL Configuration (Site URL and Redirect URLs).

### Install on iPhone
Deploy the folder to any static **HTTPS** host (Netlify, Vercel, GitHub Pages, Cloudflare Pages; no build step), add the URL to Supabase Redirect URLs, open it in Safari, then Share → **Add to Home Screen**.

## Security
- Only the **publishable** key belongs in the browser. Never commit the `sb_secret_…` / `service_role` key, your database password or your Groq key. `.env` is git-ignored; `.env.example` shows the variables.
- Access is enforced by Postgres row-level security and `security definer` functions. The AI functions verify the signed-in user and never save anything themselves.

## More docs
- [INSTRUCTIONS.md](INSTRUCTIONS.md) — full setup, usage, testing and troubleshooting
- [CLAUDE.md](CLAUDE.md) — architecture and conventions for AI assistants working in this repo

## Notes
- Money is stored as integer cents to avoid rounding errors. No payments are processed; settling up happens outside the app.
- After changing shell files, bump the `?v=` query strings in `index.html` and `CACHE_NAME` in `sw.js`.
