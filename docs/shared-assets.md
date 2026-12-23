# Shared assets — cross-origin caching contract

`base.css` and `base-components.js` are served from the mase.fi webroot to other apps (helm, prospect, ghost, …). This doc is the contract between mase.fi and those consumers.

## Cache headers

nginx (`$shared_cc` in `conf.d/cache-control-map.conf`) keys on `$status:$arg_v`, not the URL alone. `add_header … always` would otherwise attach the success policy to error bodies. Only 200, 206, and 304 are cacheable; every other status, including a 5xx, is `no-store`. The map comment records why: on 2026-09-18 a rate-limit 503 on an immutable URL was cached for a year.

- **200 / 206 / 304, no `?v=`** (`https://mase.fi/base.css`): `public, max-age=0, stale-while-revalidate=604800`, plus nginx's ETag. The browser paints from its copy and revalidates in the background, so a mase.fi deploy reaches a returning visitor on their next load with **no consumer redeploy**. Plain `no-cache` used to put a ~300 ms 304 through Cloudflare in every page's critical path.
- **200 / 206 / 304 with any `?v=`**: `public, max-age=31536000, immutable`.
- **Any other status**: `no-store`.

`location = /base.css`, `location = /base-components.js`, and `location ^~ /fonts/` all send `$shared_cc`. `/fonts/` does not use `$asset_cc` (that map's unversioned branch is `no-cache, must-revalidate`). A font `?v=` is status-gated by this same map.

## Consumer rules

- **Link shared assets unversioned, unless you pin them.** Never append a `?v=` keyed to your own deploy hash: that pins the asset immutably to a string that never changes when *mase.fi's* content does, so deploys go unseen until the consumer redeploys.
- **A consumer service worker must not `cacheFirst` them** — that defeats revalidation regardless of the HTTP header.
- **An SRI pin (`integrity="sha384-…"`) goes on the hash-named copy, never on the plain URL** (next section).

## Hash-named copies for SRI pins

The build also writes each file to `/shared/<name>.<first 16 hex of its sha384>.<ext>` (`scripts/build-shared-copies.js`, last step of `pnpm build`) and prints the URL and `integrity` value of both. nginx's `location ^~ /shared/` sends them `immutable` for a year with the CORS header SRI needs.

- **Why the plain URL cannot be pinned:** its bytes change with the design system, while browsers and the Cloudflare edge may each keep serving older bytes under `stale-while-revalidate`. On 2026-12-23 ghost's pin matched the origin and the edge still answered with an earlier build, which the browser refused.
- **Copies are never deleted.** The server build only adds to the web root's `shared/`, so a mase.fi deploy cannot break an app that pins an older copy. Each distinct build adds about 110 KB.
- **A pinned app stays on its version until it is re-pinned.** Moving it means replacing both the URL and the `integrity` value and deploying that app. `helm/scripts/check-sri-pins` lists the pins that are behind, with the values to use; the server build prints that list in the deploy output and alerts Mase only when a pinned URL does not deliver the pinned bytes.

## The `/fonts/` exception

`base.css` references `jetbrains-mono.woff2?v=<content hash>`, so a font change is a new URL. `fonts.json` + `~/Projects/helm/scripts/webfonts` regenerate `src/fonts/` (then paste the new hash into `src/base/tokens.css`); the build copies `src/fonts/` into `dist/fonts/`, and nginx's `location ^~ /fonts/` adds the CORS header fonts need cross-origin (`base.css` itself only needs it for SRI). Cache-Control there is `$shared_cc`, not `$asset_cc`.

## Source layout

`src/base.css` is an ordered `@import` index of the section partials in `src/base/*.css`. Local consumers (the design-card prototypes, helm's design server) link the index and the browser follows the imports. The build's `scripts/build-base-css.js` replaces each import line with its partial and drops the partial's one-line header comment, so the published `dist/base.css` is one request and its bytes depend only on the CSS: an SRI pin goes stale when the design system changes, never because of how the source is split. A new partial needs a one-line `/* … */` first line and an `@import url('./base/<name>.css');` line in the index; any other import shape fails the build.
