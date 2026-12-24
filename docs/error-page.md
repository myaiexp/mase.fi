# Error page

The smart 404/403 page. nginx serves `/404.html` for its own 404 and 403 errors on mase.fi (`error_page` in `sites-available/default`); errors from proxied apps pass through untouched. The address bar keeps the path the visitor typed, and the page works out what they meant.

Preview any path as `/404.html?p=/some/path`. The value must start with a single `/` and stay on this origin, or it is ignored. On the live site the preview itself answers with status 404, because nginx marks `/404.html` internal; the page still renders.

## Files

- `404.html`: markup and styles, the `notfound` entry in `vite.config.js`. Its module script calls `start()`.
- `src/notfound-page.js`: everything that touches the DOM or the network, i.e. the HEAD probes, the rendering and the countdown.
- `src/notfound.js`: the matching logic (`decide` and the functions feeding it), free of side effects so it is unit-tested directly.

## Where routes come from

`loadRoutes` fetches `/projects.json` at runtime and `buildRoutes` turns it into routes. That file is the channel list alone, because the page holds back its suggestion until the list arrives and waits at most 1.5s (`docs/content-pipeline.md` covers how it is written). `buildRoutes` adds `EXTRA_ROUTES`, the webroot directories that are not showcase projects; add a new one there by hand. If the fetch fails, only `EXTRA_ROUTES` are matched.

## What it shows

- **Junk path:** scanner traffic (`isJunkPath`: `wp-`, `.php`, `.env` and similar, or an overlong path) skips matching and gets the no-match state.
- **Confident:** a parent of the typed path answers a HEAD request (`probePrefixes`, deepest first), or one route is a near-exact fuzzy match (at most 2 characters off) clearly ahead of the runner-up. Shows that target and redirects after 5s. Any other key, click, scroll or touch cancels; Enter, the go button or the target link goes now. Key presses with Ctrl, Cmd or Alt are left to the browser and do neither. With reduced motion there is no timer, only the buttons and the links; no key or tap is wired, and the footer does not mention any.
- **Fuzzy:** up to 3 candidates to pick from, no redirect.
- **None:** one link home.

A surviving parent path always beats a fuzzy match. Every redirect target passes `isSafeRedirect`: this origin, `mase.fi` or `*.mase.fi` only.

## 404 or 403

`error_page` keeps the original status but the page's own script cannot read it, so `applyRealStatus` sends a HEAD for the typed path and swaps in the 403 wording when that returns 403. It is skipped in a preview.
