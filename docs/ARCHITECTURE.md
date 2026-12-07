# Architecture

SplitEasy is a static PWA written in **TypeScript**, compiled to one plain script, and backed by Supabase. There is no custom server.

```
SplitEasy/
├─ src/                 TypeScript source (the only place app code is edited)
│  ├─ types.ts          shared types (Group, Expense, ScanState, ...)
│  ├─ core/             state, formatting, UI helpers, money maths, AI-text cleanup
│  ├─ features/         auth, data, pages, groups, chat, voice, friends, expense form, scan, save
│  └─ app/              legacy helpers and init (wires every button)
├─ web/                 what is deployed (static site)
│  ├─ index.html, css/style.css, manifest.json, sw.js, icon.svg, supabase-config.js
│  ├─ js/app.js         GENERATED from src/ by `npm run build` (committed so the site works without a build)
│  └─ sql/              GENERATED copy of supabase/migrations (shown by the in-app setup popup)
├─ supabase/
│  ├─ migrations/       001_schema.sql ... 004_update_expense.sql (run in order)
│  └─ functions/        ai-ask, ai-expense, ai-bill (Edge Functions, TypeScript/Deno)
├─ design/              prototype, design tokens and screen notes
├─ docs/                this file and INSTRUCTIONS.md (setup, usage, testing)
├─ scripts/             build.js, dev-server.py, run-sql.js
├─ tests/               e2e/ (Playwright), fixtures/, artifacts/ (git-ignored output)
├─ package.json, tsconfig.json
└─ CLAUDE.md, README.md
```

## Build
`npm install` once, then `npm run build`:
1. `tsc` type-checks `src/**/*.ts` and emits one file, `build/app.js` (git-ignored).
2. `scripts/build.js` copies it to `web/js/app.js` with a "generated" banner and copies the migrations to `web/sql/`.

The output is a **classic script** (not ES modules). All `src` files share one global scope, so state such as `groups`, `expenses` and `me` is a plain global. The compile order is the `files` list in `tsconfig.json`; `src/app/init.ts` must stay last. `strict` is off on purpose; the data models in `src/types.ts` are typed, DOM lookups return `any`.

`npm run typecheck` checks types without writing files. `npm run dev` builds and serves `web/` on http://localhost:8080 (no-cache server).

## Data flow
Browser (`web/`) -> Supabase Auth, Postgres (RLS + security-definer RPCs), Storage (bill photos), Realtime. AI calls go browser -> Edge Function (verifies the signed-in user) -> Groq. The Groq key only exists as the `GROQ_API_KEY` function secret.

## Where things are
| Want to change... | Edit |
|---|---|
| Balances / settle-up maths | `src/core/balances.ts` |
| A page (overview, friends, group) | `src/features/pages.ts` |
| Add expense form, split modes | `src/features/expense-form.ts` |
| Scan a bill grid | `src/features/scan.ts` (+ `ai-bill` function) |
| Chat, Ask AI cards | `src/features/chat.ts` (+ `ai-ask` function) |
| Microphone | `src/features/voice.ts` |
| Button wiring | `src/app/init.ts` |
| Look and feel | `web/css/style.css`, then `design/` notes |
| Database | new numbered file in `supabase/migrations/` |

## Branches
`v1-basic` is v1 (old flat layout, no scan). `v2-bill-scan` is v2 and `v3-statements` is v3; both use this structure. `main` holds the latest version; the `v…` branches are backups. `gh-pages` is a deploy snapshot; see [INSTRUCTIONS.md](INSTRUCTIONS.md) section 5.
