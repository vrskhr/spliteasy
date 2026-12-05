# SplitEasy design

Everything about how SplitEasy looks lives here. The runtime stylesheet that ships to the browser is [web/css/style.css](../web/css/style.css); this folder is the reference it follows.

| File | What it is |
|---|---|
| [prototype.html](prototype.html) | The static visual mock the app was built from. Open it in a browser. |
| [tokens.md](tokens.md) | Colours, type, spacing, shape and component rules (kept in step with the `:root` variables in `style.css`). |
| [screens.md](screens.md) | The screens and flows, including the Scan a bill grid and the chat panel. |

Rule of thumb: change the look in `web/css/style.css`, then update `tokens.md` / `screens.md` in the same commit.
