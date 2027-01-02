// Vitest config: v8 coverage over src/ (tests and harnesses excluded) with global and per-file fail-on-drop floors
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      // src/ only: the pipeline under scripts/ is bash, invisible to v8 — its golden-file
      // suites run under `pnpm test` but nothing here can measure them. Test harnesses
      // are excluded too: every suite that imports one would count it as covered.
      include: ['src/**/*.js'],
      exclude: ['**/*.test.js', '**/*test-helpers.js', 'dist/**'],
      reporter: ['text'],
      // Fail-on-drop floor: `pnpm test:coverage` exits non-zero below these.
      // Set a few points under the measured totals so noise doesn't trip it but
      // a real regression does — raise it as coverage grows, never lower it to pass.
      // The global floor alone lets one file rot while the aggregate holds, so every
      // module carries its own; src/coverage-floors.test.js fails when one has none.
      // One key per file: a glob key is checked against its matches' aggregate (vitest
      // ignores perFile inside a glob entry), which would reopen the same hole. A floor
      // sees unexecuted code only: removing a test whose lines other tests still run
      // passes it, so deleting an escaping or inherited-key test is not caught here.
      thresholds: {
        lines: 97, functions: 96, statements: 96, branches: 88,
        // The feed renderer/windowing and the search + slash-command input path.
        'src/feed.js': { lines: 98, functions: 100, statements: 97, branches: 93 },
        'src/feed-history.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/feed-rows.js': { lines: 98, functions: 100, statements: 97, branches: 93 },
        'src/command.js': { lines: 98, functions: 93, statements: 94, branches: 86 },
        'src/command-search.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/slash-commands.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // The other modules that write updates.json fields through innerHTML, and the
        // escaper and highlighter that make those writes safe.
        'src/pinned.js': { lines: 98, functions: 100, statements: 98, branches: 89 },
        'src/sidebar.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/command-complete.js': { lines: 96, functions: 93, statements: 94, branches: 92 },
        'src/command-aria.js': { lines: 92, functions: 100, statements: 93, branches: 80 },
        'src/command-fuzzy.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/html.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // The hash router, and the registry whose Map lookup keeps inherited Object
        // keys out of the channel namespace.
        'src/channels.js': { lines: 98, functions: 100, statements: 98, branches: 94 },
        'src/registry.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // Off-origin rejection and URL-scheme filtering: every branch is a safety rule.
        'src/project-link.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/same-origin.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // The 404 matching ladder and its redirect/probe driver.
        'src/notfound.js': { lines: 96, functions: 100, statements: 93, branches: 86 },
        'src/notfound-page.js': { lines: 95, functions: 100, statements: 94, branches: 86 },
        // Normalization, channel routing and the stats rules.
        'src/data.js': { lines: 98, functions: 100, statements: 97, branches: 87 },
        'src/log-stats.js': { lines: 100, functions: 100, statements: 100, branches: 95 },
        'src/data-normalize.js': { lines: 98, functions: 100, statements: 98, branches: 85 },
        'src/data-archive.js': { lines: 98, functions: 100, statements: 98, branches: 85 },
        'src/data-demos.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/entry-order.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/dates.js': { lines: 98, functions: 100, statements: 98, branches: 87 },
        'src/fetch-json.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // Whether the page is ever revealed, and the feed's line layout and wiring.
        'src/main.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/boot.js': { lines: 97, functions: 100, statements: 97, branches: 96 },
        'src/feed-layout.js': { lines: 98, functions: 100, statements: 98, branches: 75 },
        'src/font-load.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/feed-wiring.js': { lines: 98, functions: 100, statements: 98, branches: 90 },
        'src/scroll-anchor.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // Effects, notices and the small state helpers around them.
        'src/ascii.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/beam.js': { lines: 100, functions: 100, statements: 100, branches: 90 },
        'src/empty-data.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/jitter.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/motion.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/sys-notice.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/tickers.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/transition.js': { lines: 100, functions: 100, statements: 100, branches: 85 },
        'src/uptime.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        // The base-components library: other apps load it unversioned, so every
        // push reaches them with no redeploy on their side.
        'src/components/badge/badge.js': { lines: 99, functions: 100, statements: 99, branches: 98 },
        'src/components/context-menu/context-menu.js': { lines: 99, functions: 100, statements: 97, branches: 84 },
        'src/components/dropdown/dropdown.js': { lines: 99, functions: 100, statements: 99, branches: 79 },
        'src/components/modal/modal.js': { lines: 99, functions: 91, statements: 95, branches: 80 },
        'src/components/select/select.js': { lines: 97, functions: 95, statements: 94, branches: 83 },
        'src/components/select/select-menu.js': { lines: 99, functions: 100, statements: 99, branches: 88 },
        'src/components/select/select-option.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/tabs/tabs.js': { lines: 99, functions: 100, statements: 96, branches: 82 },
        'src/components/text-fit/text-fit.js': { lines: 99, functions: 100, statements: 97, branches: 86 },
        'src/components/toast/toast.js': { lines: 99, functions: 100, statements: 99, branches: 88 },
        // What those components are built from: same bundle, same reach.
        'src/components/dropdown/dropdown-item.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/select/select-trigger.js': { lines: 98, functions: 100, statements: 96, branches: 72 },
        'src/components/modal/tab-stops.js': { lines: 100, functions: 100, statements: 100, branches: 92 },
        'src/components/modal/other-layer.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/modal/return-focus.js': { lines: 100, functions: 100, statements: 100, branches: 85 },
        'src/components/select/letter-jump.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/text-fit/text-fit-layout.js': { lines: 98, functions: 100, statements: 97, branches: 91 },
        'src/components/shared/composed-tree.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/menu-flip.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/menu-nav.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/mount-shadow.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/overlay-stack.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/overlay-utils.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/upgrade-properties.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/shadow-styles.js': { lines: 98, functions: 100, statements: 98, branches: 80 },
        'src/components/shared/menu-styles.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/shared/token-fallbacks.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/context-menu/context-menu-styles.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/modal/modal-styles.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/select/select-styles.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/tabs/pick-tab.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/tabs/tabs-styles.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
        'src/components/index.js': { lines: 100, functions: 100, statements: 100, branches: 100 },
      },
    },
  },
});
