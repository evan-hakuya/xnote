# Testing xnote

Three layers, cheapest first. Run them in order: a failing layer makes the next one moot.

## 1. Unit tests

`pnpm test`. Pure logic only: lanes, timeline copies, file names, settings import. Blind to changes in X's page.

## 2. Self-check (`src/selftest.ts`)

On a page of X, the userscript manager's menu → **xnote self-check** (or `xnoteSelfTest()` in the console, which returns the rows).

Each row is ✅ pass, ❌ fail with its reason, or ⏭️ skipped (the switch is off, or the page has nothing to check).

- **X's marks** (`NAV`, `POST`, `ACTIONS` …): the selectors of `x.ts` still find something. A ❌ here means X changed its page and xnote needs an update.
- **Switches**: what a switch that is on does on this page, e.g. the bird logo, the blue tab bar, hidden buttons.

Run it on these pages, each after the feed has loaded:

| Page | URL |
|---|---|
| Home | `/home` |
| Profile | `/Khazix0918` |
| Post | `/Khazix0918/status/2124680457623425334` (an article) |

A new check goes into `checksFor()`. It reuses the selector of the feature it checks, from `x.ts` or the feature's module, so a check and its feature break together.

## 3. Playbook

Interactions the self-check cannot do. The agent runs them in a fresh test tab (never the owner's own tab), records what it measured, and writes a report with screenshots to `/tmp/xnote-ref/`. Restore any setting changed for a step.

Each step: what to do → what must be seen.

### Feed
1. Load `/home` → masonry lanes > 1 at a window ≥ 1000px wide; X's loading placeholders, if caught, sit in the same columns.
2. Scroll down five screens → no lane shows blank to the window's bottom for more than a moment.
3. Toggle the navigation narrow and back → the post at the top of the window stays within 2px of where it was.

### Popups
4. Click the text of a text-only card → URL `/…/status/…`, `html.xnote-sheet`, `#xnote-cover` present.
5. Close with × → back on the feed URL; the card is where it was (±2px).
6. Click the text of a photo card → URL ends `/photo/1`; the viewer's dialog is the popup width (1280px at 1489px) **from its first frame**.
7. Click the text of a video card → URL ends `/video/1`; same width from the first frame.
8. Close with Esc → back on the feed URL.
9. Repeat 4–8 on another card → same results (nothing left over from the first round).
10. Open an article card → its table of contents shows on the left.

### Dock
11. Back to top → `scrollY` 0, no reload.
12. With timeline history on: clear and refresh → `scrollY` 0 after the reload.
13. Search → the search panel opens over a dimmed page; Esc closes it. Never press Enter.

### Post menu
14. ··· on a card → "Share as image" is the last item; it opens the share window; "Download PNG" saves a file whose name is `user-postid.png`.

### Settings
15. Open the settings window from the navigation entry → it opens; export shows JSON; importing the same JSON changes nothing.
16. Switch "Classic Twitter style" off → logo is X, tab bar black; on again → bird, blue.

### Not done here
Liking, following, posting, or any request xnote does not already make (ADR-0001).
