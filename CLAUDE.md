# mase.fi

> Personal homepage as an IRC/terminal hybrid client at https://mase.fi

## Architecture

- **Routing:** Hash-based (`#/home`, `#/activity`, `#/<project>`), browser back/forward; defaults to `#home` via `parseHash()` (no last-channel persistence — only the boot animation uses localStorage). An unknown id still renders home, and `navigate` replaces the hash with `#/home` so reload is not stuck on the bad URL.
- **Error page:** the smart 404/403 nginx serves for any unmatched mase.fi path (`error_page 404`/`403` in `sites-available/default`). `404.html` is a second Vite entry (`notfound` in `vite.config.js`) whose module script calls `start()` in `src/notfound-page.js` (DOM, HEAD probes, countdown); the matching ladder is pure in `src/notfound.js` (`decide`, tested). Routes are fetched at runtime: `/projects.json` (`buildRoutes`, `loadRoutes`; the channel list alone, because the page waits at most 1.5s for it) plus `EXTRA_ROUTES` (webroot dirs that are not showcase projects). Three states: confident — a parent path answers a HEAD (`probePrefixes`) or one near-exact fuzzy winner — with a 5s cancellable auto-redirect; fuzzy — up to 3 candidates, no redirect; none — junk paths (`isJunkPath`) or no match, one link home. `error_page` hides the status from the body, so `applyRealStatus` re-HEADs the path and swaps in the 403 copy. Preview any path as `/404.html?p=/some/path`.
- **Channels:** `#home` (daily summaries), project channels (that project's daily summaries + feature entries), `#activity` (commit log). Non-log entries are nick'd by their project, so `#home` reads as a color-coded standup (`pickNick` in `data-normalize.js`). Registry built in `registry.js` (`buildRegistry`) as `[home, ...projects, activity]`; `channels.js` is the hash-routing orchestrator and re-exports the registry reads as a facade — renderers import `registry.js` directly to keep the import graph acyclic. A project channel is headed by its product name (registry `name`, falling back to the id) in the sidebar, tabs, topic and `/` popup; the channel id stays the address (hash, `data-ch`, `/` token). The sidebar lists only projects with a hot-file entry routed to them; the registry keeps every project, so the hash and `/` still open an empty one, and the mobile tab bar is unfiltered.
- **Boot:** 3-phase TTY animation on first visit (7-day localStorage TTL), skip on click/key; replay via the `window.__maseReplayBoot()` console helper (no visible replay button)
- **Search & commands:** Plain text highlights matching substrings and dims non-matching rows (`applySearch` in `command-search.js` — case-insensitive `includes`, not fuzzy). `/` prefix navigates to channels with autocomplete and runs easter-egg slash commands (`/help`, `/whoami`, `/uptime`, `/date`, `/clear` — registry in `slash-commands.js`, surfaced in the `/` popup on name-prefix match, output as ephemeral IRC server-notice lines in the feed via `command.js`). Global shortcuts: `/` to focus, `?` for help, `g h` / `g a` jump to home / activity.
- **Mobile (≤820px):** Sidebar hidden; sticky bottom tab bar (`#tabbar`) with home + activity + the 4 most-recently-active projects, plus a mobile-only `.hero-line` quick-link row.
- **Scroll model:** Chat-style (newest at bottom), IntersectionObserver lazy loads older entries on scroll-up

## Content Management

- **Store:** `/var/lib/mase-fi/updates.json` (outside the webroot), served by nginx `alias` and fetched as `/updates.json`
- **Channel list alone:** `/projects.json`, a copy of `.projects` for the 404 page (`sync_projects_json` in `scripts/updates-write.sh`)
- **Hot window + archive:** one fetch holds all non-log entries + the last 90 days of `log`s; older logs lazy-load from `/updates-archive.json` on `#activity` scroll-up (`loadArchive` in `data-archive.js`)
- **Categories → channels:** every `daily` on `#home`, plus its project channel when the ref resolves; `log` only on `#activity`; a `feature` only on the resolved project channel (dropped otherwise)
- Full pipeline (shape, stats, writers, lock, public channel list, daily summaries, client archive semantics, script tests): `docs/content-pipeline.md`. The writers default to the live store, so script tests go through `scripts/test-helpers.js` (§ Tests)

## Demo Convention

Apps requiring login support `?demo` query param (per-app, not centrally).

**Demo links:** a project channel shows a `try demo →` chip when the `demos` repo publishes a demo for it; adding one is a demos-repo-only change. Manifest and chip mechanics: `docs/content-pipeline.md` § Demo chips.

## Design

- **Background:** `#09090b` (near-black)
- **Accent:** `#e8a308` (golden-orange)
- **Text:** `#fafafa` (off-white), dim `#a1a1aa`, muted `#52525b`
- **Terminal colors:** green `#22c55e`, red `#ef4444`, cyan `#06b6d4`
- **Nick colors:** `git` (cyan) and `mase` (accent) are pinned; every other nick hashes into a 7-colour warm palette (`nickColor` in `feed-rows.js`)
- **Effects:** Boot line-reveal animation (`boot.js`), modem-decode jitter scramble on the newest feed rows (`jitter.js`), the `#home` ASCII-logo beam (`beam.js`), hand-rolled CRT scanline sweep for channel switches (`playSwitchTransition` in `transition.js`; content swaps about a third of the way into the sweep, reduced-motion bypasses it), blinking cursor
- **Design cards:** `docs/design-cards/` is the live spec for `base.css` (tokens, type-family, type-scale, spacing, elevation, themes, inputs, buttons, badges, iconography, flagged, search-match) — each card is a `spec.md` and/or `prototype.html`. Token/type changes in `base.css` track the cards.
- Historical design/impl plans: `docs/plans/`

## Base Components

- Shared web components from `src/components/`, published as `https://mase.fi/base-components.js`. Build, per-component API and conventions: `docs/base-components.md`
- **base.css source:** `src/base.css` is an `@import` index of the section partials in `src/base/*.css`; the build inlines them into one byte-stable `dist/base.css` (`scripts/build-base-css.js`). Edit a partial, never the published file. Details: `docs/shared-assets.md` § Source layout
- **Cross-origin caching:** `base.css`, `base-components.js`, and `/fonts/` are served with a status-gated Cache-Control map (`$shared_cc`), and consumers link the CSS and JS unversioned and never `cacheFirst` them. Contract: `docs/shared-assets.md`

## Deploy

- Default branch is `master` (renamed from `main` 2026-11-11, on Forgejo and the `github` mirror). Run `deploy` — pushes to the Forgejo `origin` and `github`, which fires a post-receive hook → `sudo forgejo-deploy mase.fi`.
- Server-side build (`/usr/local/bin/forgejo-deploy`, `mase.fi` case): checks out to `/var/www/homepage-build`, runs `CI=true pnpm install --frozen-lockfile && pnpm run build` (build-lock-wrapped, includes `build:components`) as user `mase`, then copies `dist/.` → `/var/www/html` and chowns `assets/`, `index.html`, `base-components.js`, `base.css` and `fonts/` to www-data (other copied files keep their existing owner). Build failure aborts before the copy, so a broken build can't ship a stale/empty webroot.
- **build-lock:** package.json's `build` and `build:components` scripts already wrap vite in `build-lock`. Do **not** double-prefix (e.g. `build-lock pnpm run build`) — invoke as plain `pnpm run build`.
- **Local / worktree:** `pnpm install` then `pnpm dev` (Vite). The app fetches `/updates.json`; drop a gitignored fixture at `public/updates.json` (`{"entries":[…],"projects":[…]}`; the 404 page reads `public/projects.json`, `{"projects":[…]}`) or the shell renders empty with a load-failure notice (404 → `projects: [], entries: [], loadFailed: true`). Gates: `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:coverage`, which fails below the floor in `vitest.config.js`.
- **Types:** plain JS checked as strict TypeScript, tests included (`tsconfig.json`: `allowJs` + `checkJs` + `strict`, `pnpm typecheck`, which `deploy` also runs on the landed tree). Annotate with JSDoc; shared data shapes live in `src/types.d.ts` (`/** @import { Entry } from './types.js' */`). Tests build fixtures with `appData`/`entry`/`project` (`data-test-helpers.js`) (built on `emptyData` in `empty-data.js`) and query and stub the DOM with the helpers exported by `dom-test-helpers.js` (throwing lookups, selector first, scope second; rect stubs; the literal-markup assertion). Those two files are the only home for such helpers, so a suite helper file never redefines one. No `@ts-ignore` / `@ts-expect-error`; a cast to `any` only for a deliberately malformed value, with a comment.
