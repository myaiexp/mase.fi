# Homepage client

How the homepage (`index.html`, entry `src/main.js`) boots, routes, renders channels and takes commands. The data behind it is in `docs/content-pipeline.md`; the 404 page is a separate entry (`docs/error-page.md`).

## Boot

`src/boot.js` plays a 3-phase fake TTY start (POST lines, services, logo banner), then `main.js` wires the page.

- A click or a key press skips it. Keys count only after 400ms, so a keystroke left over from the previous page does not.
- It plays again once 7 days have passed since the localStorage stamp, `mase.boot.last`. That stamp is the only thing the client persists. Storage that throws is treated as "no stamp".
- Reduced motion always skips it.
- There is no visible replay button: `window.__maseReplayBoot()` in the console clears the stamp and reloads.

## Routing

`src/channels.js` routes on the hash: `#/home`, `#/activity`, `#/<project>`, with browser back/forward. An empty hash is home (`parseHash`); the last channel is not remembered. An unknown id renders home, and `navigate` replaces the hash with `#/home` so a reload does not land on the bad URL again.

## Channels

| Channel | Shows (`entriesFor` in `src/data.js`) |
| --- | --- |
| `#home` | every `daily` summary |
| a project channel | that project's `daily` and `feature` entries |
| `#activity` | every `log` entry (commits) |

- **Registry:** `buildRegistry` in `src/registry.js` builds `[home, ...projects, activity]`, projects ordered by their newest `log` or `feature` entry.
- **Imports:** `registry.js` imports nothing from the app. Every module reads the registry from it directly; `channels.js` only builds it. A renderer importing `channels.js` would create an import cycle, which is why the router passes `navigate` into `renderFeed` and `feed.js` announces archived rows with a `feed:archive` event.
- **Name and id:** the sidebar, tabs, topic bar and `/` popup show the product name (`name`, falling back to the id). The id is the address: the hash, `data-ch`, and what Tab completes after `/`.
- **Where each project appears:** the sidebar lists only projects with an entry in the hot file (`updates.json`) routed to them. The registry keeps every project, so the hash and `/` still open an empty one. The mobile tab bar does not apply the sidebar's filter.
- **Nicks:** a `log` speaks as `git`, any other entry as its project, and an entry without a project as `mase` (`pickNick` in `src/data-normalize.js`). `#home` therefore reads as a standup with one colour per project (`nickColor` in `src/feed-rows.js`).

## Search and commands

`src/command.js` owns the input and picks a mode from its first character. Escape clears the input and leaves it.

- **Plain text** searches the open channel (`applySearch` in `src/command-search.js`): a case-insensitive substring match, not fuzzy, on a row's text or its `#project` chip. Matches are marked and other rows dimmed. Only rows already in the DOM are searched; the search is re-applied when older rows are revealed or the feed is laid out again (`feed:relayout`). With no match, the hint words what `historyState` in `src/feed-history.js` returns: it says `no matches` only when the feed holds every row; while older rows remain it says `no matches yet · scroll up for older`, and when a log file failed to load, `no matches in loaded rows`. It is written again when the last older row is in (`feed:end`).
- **`/`** opens the popup (`src/command-complete.js`): at most 8 matches, picked with the arrows, completed with Tab, opened with Enter. Channels match fuzzily on name or id.
- **Slash commands** are easter eggs: `/help`, `/whoami`, `/uptime`, `/date`, `/clear` (`src/slash-commands.js`). They match on a name prefix only and are not listed for a bare `/`. Output is IRC server-notice lines in the feed, which the next channel render removes.
- **`?`** shows help in the same popup.

Global shortcuts, when no text field has focus: `/` focuses the input, `?` opens help, `g h` and `g a` go to home and activity (second key within 900ms). Key presses with Ctrl, Cmd or Alt are left to the browser.

## Feed scrolling

The feed reads like a chat: newest at the bottom, opened scrolled to the end. `src/feed.js` renders the newest 200 rows (`WINDOW_SIZE`), and an IntersectionObserver on a sentinel above them adds 200 older rows at a time as you scroll up, keeping the rows in view in place. On `#activity` the archive follows the last hot row; if it takes longer than 400ms, a `-!- loading older history…` line stands above the oldest row until it lands or fails. A resize that changes the row width wraps every row on screen again and keeps the row at the bottom edge where it was (`keepFromBottom` in `src/scroll-anchor.js`), also when the pane's height changes with it, as on a rotated phone. A resize that changes only the height (a shorter window, a pinned card that grew) keeps that row in place too, without wrapping anything again. When `#activity` runs out of loaded rows it fetches the log archive (`docs/content-pipeline.md` § Store).

## Mobile (≤820px)

`src/styles/mobile.css` hides the sidebar and the pinned card. In their place:

- `#tabbar`, a bottom tab bar with home, activity and the 4 most recently active projects (`renderChanlist` in `src/sidebar.js`).
- `#hero-line`, a quick-link row (`renderHeroLine` in `src/pinned.js`): activity and GitHub links on home; the demo chip, first link and status on a project; nothing on activity.
