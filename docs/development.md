# Development

Local data, type-checking and test-helper conventions. Commands and gates are in `CLAUDE.md` § Development; the content-pipeline script tests have their own harness (`docs/content-pipeline.md` § Tests).

## Local data

`pnpm dev` serves the app through Vite, and the app fetches its data at runtime. There is no `public/` in the checkout, so drop gitignored fixtures there:

- `public/updates.json`: `{"entries":[…],"projects":[…]}`, for the homepage. Without it the fetch 404s and the app gets `projects: [], entries: [], loadFailed: true`, which renders an empty shell with a load-failure notice.
- `public/projects.json`: `{"projects":[…]}`, for the 404 page.

## Types

The source is plain JS checked as strict TypeScript, tests included (`tsconfig.json`: `allowJs` + `checkJs` + `strict`).

- Annotate with JSDoc. Shared data shapes live in `src/types.d.ts`, imported as `/** @import { Entry } from './types.js' */`.
- No `@ts-ignore` / `@ts-expect-error`. Cast to `any` only for a deliberately malformed value, with a comment saying so.

## Test helpers

These two files are the only home for such helpers, so neither a suite nor its helper file (`*-test-helpers.js`) redefines one:

- `src/data-test-helpers.js`: the `appData` / `entry` / `project` fixture builders, built on `emptyData` in `src/empty-data.js`, `stubFetch(payload)` for a fetch that succeeds, and `hungFetch()` for one that never answers until its signal aborts.
- `src/dom-test-helpers.js`: DOM lookups that throw on a miss (selector first, scope second), `press(target, key)` (a cancelable keydown; jsdom runs no default action, so assert the returned event's `defaultPrevented` for a key the page must not also act on), rect stubs, `stubTextMeasure()` (fixed-width characters for suites that run the real pretext), `stubReducedMotion(reduced)` (the only `matchMedia` stub), the document-listener tracker, `nextTask()` (await it to let an observer callback or a settled promise's continuation run, and before a click that should close an overlay: the outside-click listener attaches one task after open), and the literal-markup assertion.
