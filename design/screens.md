# Screens and flows

| Screen | Where | Notes |
|---|---|---|
| Sign in / Create account | `#authView` | First + last name on sign-up. Stays signed in. |
| Overview | Sidebar > Overview | Hero balance, you are owed / you owe, groups, people to settle, recent activity. |
| Your groups / Group detail | Sidebar > Your groups | Expenses, balances, suggested payments with **Mark paid**, Invite link, + Add a friend. |
| Friends / Friend detail | Sidebar > Friends | Click a person to see their balance and every shared transaction. |
| All expenses | Sidebar > All expenses | Full feed; click one for details, photo and Delete. |
| Add expense | **+ Add expense** (round + on mobile) | Starts with **Scan a bill**, then the "Describe it" box, group, paid by, split mode (Equally / Exact / By item), optional photo. |
| Scan a bill | Add expense > **Scan a bill** (`#billModal`) | Pick a photo, the AI fills a grid: one row per item, one column per person. Tick who shared each item; tap a name to tick or untick a whole column. Tax and tip are shared in proportion. The bottom row shows what each person pays. |
| Chat | Round button, bottom right | Tabs: Group chat and Ask AI. Microphone button for voice. AI proposals appear as cards and nothing is saved until Confirm. |

Design principles: one clear primary action per screen, money always signed and in dollars, and anything the AI proposes needs an explicit Confirm.
