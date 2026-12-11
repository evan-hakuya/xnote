# Testing xnote

Three layers, cheapest first. Run them in order: a failing layer makes the next one moot.

## 1. Unit tests

`pnpm test`. Pure logic only: lanes, timeline copies, file names, settings import. Blind to changes in X's page.

## 2. Self-check (`src/selftest.ts`)

On a page of X, the userscript manager's menu → **xnote self-check** (or `xnoteSelfTest()` in the console, which returns the rows).

Each row is ✅ pass, ❌ fail with its reason, or ⏭️ skipped (the page has nothing to check, or something else hides it there; the reason is in the row).

- **X's marks** (`NAV`, `POST`, `ACTIONS` …): the selectors of `x.ts` still find something. A ❌ here means X changed its page and xnote needs an update.
- **Switches**: every switch is tried off and then on, whatever the user set, and must do its work both ways. The trial is in memory only: the saved settings are never written. The page flickers for about ten seconds.
- **coverage**: ❌ names a switch that has neither a check here nor a step in the playbook (`PLAYBOOK` in `selftest.ts`).

No page has everything, so a switch counts as tested when it passes on at least one of these. Run it on each, after the feed has loaded:

| Page | URL |
|---|---|
| Home | `/home` |
| Home, with the ··· menu of a post open | `/home` |
| Home, with the navigation's More menu open | `/home` |
| Following (it has reposts) | `/home`, second tab |
| Profile | `/Khazix0918` |
| Post | `/Khazix0918/status/2124680457623425334` (an article) |
| Explore | `/explore` |
| Search | `/search?q=twitter` |

With a menu open, call `xnoteSelfTest()` from the console: the manager's menu would close it.

On 2026-12-11 all rows passed on some page but five, which X did not show: `hideJobsNav`, `hideMoneyNav` (not offered to the account), `hidePrompts`, `hideMorePosts`, `hideUnavailableQuotes` (depend on the posts served).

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
14. ··· on a card → "Share as image" is there, then "Download media" if the post has media; the window opens; "Download PNG" saves `user-postid.png`.
15. The same on a post page, and in a text popup → the same items; the picture has no reply box and no "Show more" of xnote's. Closing the window leaves the popup open.
16. The Repost and Share buttons' menus → only X's own items.
17. `shareImage` off → the item is gone from ···.
18. In the share window, each choice off and on (`shareReply` … `shareAllColumn`) → the preview follows.

### Settings
19. Open the settings window from the navigation entry → it opens; export shows JSON; importing the same JSON changes nothing.

### Switches that need interaction
Try each off and on, whatever the owner set, and restore it.

20. `detailOverlay` → off: a card opens X's own page; on: the popup.
21. `sheetCollapse` → off: a long text popup shows all of the text on the right; on: "Show more".
22. `mediaCtrlPreview` → on: Ctrl + click on a photo in the feed enlarges it; off: it does not.
23. `resumeForYou`, `resumeFollowing`, `resumeLists` → on: scroll, reload, the same post is at the top; off: X's fresh posts.
24. `downloadExternal` → on: a single file goes to the browser's download API, where a downloader extension may take it, and the name template is hidden in the settings; off: the file is named by the template.
25. `articleTocPinned` → on: the contents stay open; off: lines that open on hover.
26. `menuNormalFont` → on: menu items have `font-weight: 400`; off: X's own.
27. `monochromeFollow`, with `birdLogo` off → on: Follow buttons in the text colour; off: X's own.

### Not done here
Liking, following, posting, or any request xnote does not already make (ADR-0001).
