# mase.fi

> Personal homepage as an IRC/terminal hybrid client at https://mase.fi

## Architecture

Client detail (boot, routing, channels, command input, feed scrolling, mobile): `docs/client.md`

- **Routing:** hash-based (`#/home`, `#/activity`, `#/<project>`); an unknown id renders home
- **Error page:** nginx serves `404.html` (a second Vite entry) for any unmatched mase.fi path, and for 403s. It suggests the nearest real route, and redirects after 5s when the match is confident. Preview any path as `/404.html?p=/some/path`. Matching, route sources and states: `docs/error-page.md`
- **Channels:** `#home` (daily summaries), one per project (its daily summaries + feature entries), `#activity` (commit log). The channel id is the address; the product name is only the heading
- **Imports:** renderers import `registry.js`, never the router `channels.js`, to keep the import graph acyclic
- **Boot:** TTY animation on first visit, again after 7 days; any click or key skips it
- **Search & commands:** plain text searches the open channel, `/` jumps to a channel or runs a slash command, `?` shows help
- **Mobile (≤820px):** bottom tab bar and a quick-link row replace the sidebar and pinned card
- **Scroll model:** chat-style, newest at the bottom; older entries load on scroll-up

## Content Management

- **Store:** `/var/lib/mase-fi/updates.json` (outside the webroot), served by nginx `alias` and fetched as `/updates.json`
- **Channel list alone:** `/projects.json`, a copy of `.projects` for the 404 page (`sync_projects_json` in `scripts/updates-write.sh`)
- **Hot window + archive:** one fetch holds all non-log entries + the last 90 days of `log`s; older logs lazy-load from `/updates-archive.json` on `#activity` scroll-up (`loadArchive` in `data-archive.js`)
- **Categories → channels:** every `daily` on `#home`, plus its project channel when the ref resolves; `log` only on `#activity`, as commit subjects for projects whose repo is public and one `N commits` row per day for the rest (§ Withheld commit text in the pipeline doc); a `feature` only on the resolved project channel (dropped otherwise)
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

- Default branch is `master` (renamed from `main` 2026-11-11, on Forgejo and the `github` mirror). Run `deploy`: the VPS checkout pushes to Forgejo (its `origin`) and `github`, then builds the site. In a session-host clone `origin` is the VPS checkout, and `deploy` there runs the same steps on the VPS. A bare `git push` deploys nothing.
- Server build (helm `scripts/server-build.d/mase.fi.sh`): checks out to `/var/lib/server-build/mase.fi/work/tree`, runs `CI=true pnpm install --frozen-lockfile && pnpm run build` (build-lock-wrapped, includes `build:components`) as user `mase`, then removes the webroot's old `assets/`, `index.html` and `v1`, copies `dist/.` → `/var/www/html` and, for each top-level entry the build emitted, chowns it to www-data and normalizes its mode (sibling apps' directories in the webroot are untouched). A build failure aborts before the removal, so the live site stays as it was; a copy that fails after it can leave the homepage missing until the next good deploy.

## Development

- **build-lock:** package.json's `build` and `build:components` scripts already wrap vite in `build-lock`. Do **not** double-prefix (e.g. `build-lock pnpm run build`) — invoke as plain `pnpm run build`.
- **Local / worktree:** `pnpm install` then `pnpm dev`. Without a gitignored `public/updates.json` fixture the shell renders empty with a load-failure notice; fixture shapes: `docs/development.md` § Local data
- **Gates:** `pnpm typecheck` (also run by `deploy` on the landed tree), `pnpm lint`, `pnpm test`, and `pnpm test:coverage`, which fails below the floors in `vitest.config.js`; a new `src/` module needs its own entry there.
- **Types:** plain JS checked as strict TypeScript through JSDoc, tests included. No `@ts-ignore` / `@ts-expect-error`. Conventions: `docs/development.md` § Types
- **Test helpers:** data fixtures live only in `src/data-test-helpers.js`, DOM lookups and stubs only in `src/dom-test-helpers.js`; a suite helper file never redefines one. Details: `docs/development.md` § Test helpers
