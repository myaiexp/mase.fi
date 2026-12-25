# Shared assets — cross-origin caching contract

`base.css` and `base-components.js` are served from the mase.fi webroot to other apps (helm, prospect, ghost, …). This doc is the contract between mase.fi and those consumers.

## Cache headers

nginx (`$shared_cc` in `conf.d/cache-control-map.conf`) keys on `$status:$arg_v`, not the URL alone. `add_header … always` would otherwise attach the success policy to error bodies. Only 200, 206, and 304 are cacheable; every other status, including a 5xx, is `no-store`. The map comment records why: on 2026-09-18 a rate-limit 503 on an immutable URL was cached for a year.

- **200 / 206 / 304, no `?v=`** (`https://mase.fi/base.css`): `public, max-age=0, stale-while-revalidate=604800`, plus nginx's ETag. The browser paints from its copy and revalidates in the background, so a mase.fi deploy reaches a returning visitor on their next load with **no consumer redeploy**. Plain `no-cache` used to put a ~300 ms 304 through Cloudflare in every page's critical path.
- **200 / 206 / 304 with any `?v=`**: `public, max-age=31536000, immutable`.
- **Any other status**: `no-store`.

`location = /base.css`, `location = /base-components.js`, and `location ^~ /fonts/` all send `$shared_cc`. `/fonts/` does not use `$asset_cc` (that map's unversioned branch is `no-cache, must-revalidate`). A font `?v=` is status-gated by this same map.

## Consumer rules

- **Link shared assets unversioned.** Never append a `?v=` keyed to your own deploy hash: that pins the asset immutably to a string that never changes when *mase.fi's* content does, so deploys go unseen until the consumer redeploys.
- **A consumer service worker must not `cacheFirst` them** — that defeats revalidation regardless of the HTTP header.
- **Never SRI-pin them (`integrity="sha384-…"`).** Mase's decision, 2026-12-24. Every app here is served from this VPS: `mase` and root can edit the apps themselves, and the only other account that can write these files, `www-data`, would reach Helm through the same unpinned script, so a pin stops no one. It does break the app: the bytes change with the design system, and a cached older copy fails the pin even when the pin is current. ghost and diet-app had pins until then.

## The `/fonts/` exception

`base.css` references `jetbrains-mono.woff2?v=<content hash>`, so a font change is a new URL. `fonts.json` + `~/Projects/helm/scripts/webfonts` regenerate `src/fonts/`; the build copies `src/fonts/` into `dist/fonts/`, and nginx's `location ^~ /fonts/` adds the CORS header fonts need cross-origin (`base.css` itself does not need it). Cache-Control there is `$shared_cc`, not `$asset_cc`.

The hash is the first 8 hex digits of the file's sha256 (`sha256sum src/fonts/*.woff2`). After regenerating, paste it into every copy of the versioned URL:

- `src/base/tokens.css`: the published `base.css`
- `404.html`: the error page's inline `@font-face`
- `docs/design-cards/type-family/spec.md`: the quoted snippet

`src/font-hash.test.js` fails while any copy differs from the file. The homepage's `src/styles/tokens.css` needs no edit: it uses a relative path that Vite hashes.

## Source layout

`src/base.css` is an ordered `@import` index of the section partials in `src/base/*.css`. Local consumers (the design-card prototypes, helm's design server) link the index and the browser follows the imports. The build's `scripts/build-base-css.js` replaces each import line with its partial and drops the partial's one-line header comment, so the published `dist/base.css` is one request and its bytes depend only on the CSS, never on how the source is split. A new partial needs a one-line `/* … */` first line and an `@import url('./base/<name>.css');` line in the index; any other import shape fails the build.
