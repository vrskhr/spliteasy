# Design tokens

Source of truth in code: the `:root` block at the top of [web/css/style.css](../web/css/style.css).

## Colour
| Token | Value | Use |
|---|---|---|
| `--ink` | `#172e28` | Main text, dark surfaces |
| `--muted` | `#78857f` | Secondary text, hints |
| `--line` | `#e6ebe5` | Borders and dividers |
| `--paper` | `#f5f7f2` | App background |
| `--white` | `#fff` | Cards, inputs |
| `--green` | `#1d765e` | Primary buttons, positive balances ("you are owed") |
| `--green-deep` | `#174e42` | Hero card, brand block |
| `--mint` | `#e1f3eb` | Soft green fills, selected chips |
| `--lime` | `#d7ed77` | Accent highlight |
| `--coral` | `#e9775e` | Negative balances ("you owe"), warnings, Delete |
| `--coral-pale` | `#fff0eb` | Soft coral fills |
| `--shadow` | `0 16px 42px rgba(28,54,43,.07)` | Card elevation |

Balances: green means you are owed, coral means you owe. Never rely on colour alone; every amount also shows a +/- sign or a label.

## Type
- Body: **DM Sans** (400, 500, 600, 700).
- Headings and amounts: **Space Grotesk** (500, 600, 700).
- Currency is always US dollars, formatted with `Intl.NumberFormat('en-US', { currency: 'USD' })`.

## Shape and layout
- Small corner radii: about 5px on inputs and buttons, 7px on panels, 9px on the brand mark. Panels use a 1px `--line` border.
- Desktop: sidebar + top bar + page. Mobile (<= 700px; a tablet layout kicks in at <= 920px): bottom navigation with a round centre **+**, modals become bottom sheets.
- Safe areas: `--safe-b` / `--safe-t` keep content clear of the iPhone notch and home bar.

## Avatars
Initials on a pastel background picked from a fixed palette by member id (`AVATAR_COLORS` in `src/core/format.ts`), so a person keeps the same colour everywhere.

## Voice button
Outline microphone icon, 40 x 40, same height as the input. It turns red with a soft pulse while listening.
