// Tests for the smart-404 matching ladder (notfound.js)
import { describe, it, expect } from 'vitest';
import {
  parentPrefixes, isJunkPath, buildRoutes, levenshtein,
  fuzzyCandidates, decide, reasonFor, EXTRA_ROUTES,
  isSafeRedirect,
} from './notfound.js';
import { sameOriginPath } from './same-origin.js';
import { candidate } from './notfound-test-helpers.js';
/** @import { ConfidentPlan } from './notfound.js' */

// Shape mirrors the live /projects.json entries.
const UPDATES = {
  projects: [
    { name: 'Explorer', slug: 'explorer', channel: 'explorer', url: 'https://mase.fi/explorer', desc: 'map explorer' },
    { name: 'Tulkkaus', slug: 'tulkki', channel: 'tulkkaussovellus', url: 'https://mase.fi/tulkki', desc: 'interpretation booking' },
    { name: 'Games', slug: 'games', channel: 'games', url: 'https://mase.fi/games', desc: 'browser games' },
    { name: 'Ruoka', slug: 'diet-app', channel: 'diet-app', url: 'https://diet.mase.fi', desc: 'meal planning' },
    { name: 'Central Hub', slug: 'central-hub', channel: 'central-hub', url: 'https://db.mase.fi', desc: 'app shell' },
    { name: 'Broken', slug: 'broken', channel: 'broken', url: 'not a url' },
    { name: 'NoUrl', slug: 'nourl', channel: 'nourl' },
  ],
};

describe('parentPrefixes', () => {
  it('yields parents longest-first, excluding the path itself and root', () => {
    expect(parentPrefixes('/explorer/operator')).toEqual(['/explorer']);
    expect(parentPrefixes('/a/b/c')).toEqual(['/a/b', '/a']);
  });
  it('handles trailing slashes, duplicate slashes and query strings', () => {
    expect(parentPrefixes('/a//b/')).toEqual(['/a']);
    expect(parentPrefixes('/a/b?x=1')).toEqual(['/a']);
  });
  it('returns nothing for root-level paths', () => {
    expect(parentPrefixes('/nonsense')).toEqual([]);
    expect(parentPrefixes('/')).toEqual([]);
    expect(parentPrefixes('')).toEqual([]);
  });
  it('caps the number of probes', () => {
    expect(parentPrefixes('/a/b/c/d/e/f/g/h', 3)).toHaveLength(3);
  });
});

describe('isJunkPath', () => {
  // Each path matches exactly one pattern, so losing any one pattern fails a case.
  it.each(['/wp-admin', '/index.php', '/.env', '/a%2Fb', '/default.asp', '/run.cgi'])('flags %s', (path) => {
    expect(isJunkPath(path)).toBe(true);
  });
  it('flags oversized paths', () => {
    expect(isJunkPath('/x' + 'a'.repeat(130))).toBe(true);
  });
  it.each(['/x.phpx', '/x.environment', '/x.cgis'])('passes %s: an extension matches only as a whole word', (path) => {
    expect(isJunkPath(path)).toBe(false);
  });
  it('passes ordinary wrong paths', () => {
    expect(isJunkPath('/explorer/operator')).toBe(false);
    expect(isJunkPath('/exploer')).toBe(false);
  });
});

describe('buildRoutes', () => {
  const routes = buildRoutes(UPDATES);
  it('turns mase.fi urls into path routes and subdomains into moved routes', () => {
    const explorer = routes.find((r) => r.href === '/explorer');
    expect(explorer).toMatchObject({ label: '/explorer', kind: 'path' });
    const diet = routes.find((r) => r.label === 'diet.mase.fi');
    expect(diet).toMatchObject({ href: 'https://diet.mase.fi', kind: 'subdomain' });
    expect(diet?.keys).toContain('diet');
  });
  it('a lookalike host ending in "mase.fi" without the dot is not a subdomain route', () => {
    const r = buildRoutes({ projects: [{ name: 'Evil', slug: 'evil', url: 'https://evilmase.fi' }] });
    expect(r.filter((x) => !x.extra)).toEqual([]);
  });
  it('skips entries with missing or unparsable urls', () => {
    expect(routes.some((r) => r.caption === 'broken' || r.caption === 'nourl')).toBe(false);
  });
  it('appends the extra webroot routes and survives junk input', () => {
    expect(routes.some((r) => r.href === '/blog')).toBe(true);
    expect(buildRoutes(null)).toEqual(EXTRA_ROUTES.map((r) => expect.objectContaining({ href: r.href })));
  });
  it('captions a project route with its short desc, else its name', () => {
    expect(routes.find((r) => r.href === '/explorer')?.caption).toBe('map explorer');
    const long = buildRoutes({ projects: [{ name: 'Wander', slug: 'wander', url: 'https://mase.fi/wander', desc: 'x'.repeat(49) }] });
    expect(long[0].caption).toBe('wander');
  });
  it('captions with the name when the desc is empty, as for a project without a tagline', () => {
    const [blank] = buildRoutes({ projects: [{ name: 'Wander', slug: 'wander', url: 'https://mase.fi/wander', desc: '' }] });
    expect(blank.caption).toBe('wander');
  });
  it('captions with a desc of up to 48 characters, and with the slug when there is no name', () => {
    const [short, nameless] = buildRoutes({ projects: [
      { name: 'Wander', slug: 'wander', url: 'https://mase.fi/wander', desc: 'x'.repeat(48) },
      { slug: 'tracker', url: 'https://mase.fi/tracker' },
    ] });
    expect(short.caption).toBe('x'.repeat(48));
    expect(nameless.caption).toBe('tracker');
  });
  it('makes no route of a project that lives at the site root', () => {
    const r = buildRoutes({ projects: [{ name: 'Home', slug: 'home', url: 'https://mase.fi/' }] });
    expect(r.filter((x) => !x.extra)).toEqual([]);
  });
  it('matches a moved project by its subdomain when the slug differs', () => {
    const [moved] = buildRoutes({ projects: [{ name: 'Spot Price', slug: 'spot-price', url: 'https://porssi.mase.fi' }] });
    expect(moved.keys).toEqual(['porssi', 'spot-price', 'spot price']);
  });
  it('shows an extra route as its href, captioned by its own caption', () => {
    expect(routes.find((r) => r.href === '/card-games')).toMatchObject({ label: '/card-games', caption: 'card games', keys: ['card-games'] });
  });
});

describe('levenshtein', () => {
  it('measures edit distance', () => {
    expect(levenshtein('exploer', 'explorer')).toBe(1);
    expect(levenshtein('tulki', 'tulkki')).toBe(1);
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
  });
});

describe('fuzzyCandidates', () => {
  const routes = buildRoutes(UPDATES);
  it('finds close typos', () => {
    const c = fuzzyCandidates('/exploer', routes);
    expect(c[0].route.href).toBe('/explorer');
    expect(c[0].distance).toBe(1);
  });
  it('matches moved apps by subdomain label', () => {
    const c = fuzzyCandidates('/diet', routes);
    expect(c[0].route.kind).toBe('subdomain');
    expect(c[0].distance).toBe(0);
  });
  it('scales the distance cap with segment length', () => {
    expect(fuzzyCandidates('/x', routes)).toEqual([]);
    expect(fuzzyCandidates('/zzzzzz', routes)).toEqual([]);
  });
  it('drops routes at the typed path or a parent prefix — both are known dead', () => {
    const hrefs = (/** @type {string} */ p) => fuzzyCandidates(p, routes).map((c) => c.route.href);
    expect(hrefs('/demos/')).not.toContain('/demos');
    expect(hrefs('/demos')).not.toContain('/demos');
    expect(hrefs('/games//sub/')).not.toContain('/games');
    // A different path that merely shares the segment still matches.
    expect(hrefs('/Games')).toContain('/games');
  });
  it('keeps the three closest of four matches, closest first', () => {
    // Distances 4, 3, 2, 1 from the typed path, all within its cap of 4. Farthest
    // first, so keeping the first three in route order would keep the wrong ones.
    const slugs = ['abcdwxyz', 'abcdexyz', 'abcdefyz', 'abcdefgz'];
    const near = buildRoutes({ projects: slugs.map((slug) => ({ slug, url: `https://mase.fi/${slug}` })) });
    const hits = (/** @type {typeof near} */ rs) => fuzzyCandidates('/abcdefgh', rs).map((c) => [c.route.href, c.distance]);
    // The farthest one does match on its own, so only the cap can drop it below.
    expect(hits(near.slice(0, 1))).toEqual([['/abcdwxyz', 4]]);
    expect(hits(near)).toEqual([['/abcdefgz', 1], ['/abcdefyz', 2], ['/abcdexyz', 3]]);
  });
});

describe('decide', () => {
  const routes = buildRoutes(UPDATES);
  it('prefix hit wins and renders as a diff', () => {
    const d = decide({
      prefixHit: { href: '/explorer', label: '/explorer', caption: 'explorer' },
      candidates: [],
      path: '/explorer/operator',
    });
    expect(d).toMatchObject({ state: 'confident', target: '/explorer', tail: '/operator', diff: true });
  });
  it('near-exact unique fuzzy hit is confident without a diff', () => {
    const d = decide({ prefixHit: null, candidates: fuzzyCandidates('/exploer', routes), path: '/exploer' });
    expect(d).toMatchObject({ state: 'confident', target: '/explorer', targetCaption: 'map explorer', diff: false });
  });
  it('redirects past a runner-up only with a margin of 2', () => {
    const state = (/** @type {number} */ best, /** @type {number} */ runner) => decide({
      prefixHit: null, candidates: [candidate('/a', 'a', best), candidate('/b', 'b', runner)], path: '/ab',
    }).state;
    expect(state(1, 2)).toBe('fuzzy');
    expect(state(1, 3)).toBe('confident');
  });
  it('moved app resolves confidently to its subdomain', () => {
    const d = /** @type {ConfidentPlan} */ (decide({ prefixHit: null, candidates: fuzzyCandidates('/diet', routes), path: '/diet' }));
    expect(d.state).toBe('confident');
    expect(d.target).toBe('https://diet.mase.fi');
    expect(d.targetCaption).toMatch(/moved/);
  });
  it('ambiguous candidates render as a pick-list', () => {
    const close = [candidate('/a', 'a', 2), candidate('/b', 'b', 2)];
    expect(decide({ prefixHit: null, candidates: close, path: '/ab' }).state).toBe('fuzzy');
  });
  it('weak matches render as a pick-list, no auto-redirect', () => {
    const weak = [candidate('/a', 'a', 3)];
    expect(decide({ prefixHit: null, candidates: weak, path: '/abcdefgh' }).state).toBe('fuzzy');
  });
  it('nothing matches -> state none', () => {
    expect(decide({ prefixHit: null, candidates: [], path: '/qqq' }).state).toBe('none');
  });
});

describe('reasonFor', () => {
  it('labels candidates for the pick-list', () => {
    expect(reasonFor(candidate('https://x.mase.fi', '', 0, 'subdomain'))).toBe('moved');
    expect(reasonFor(candidate('/a', '', 0))).toBe('exact');
    expect(reasonFor(candidate('/a', '', 1))).toBe('1 char off');
    expect(reasonFor(candidate('/a', '', 3))).toBe('fuzzy');
  });
});

// Navigation-sink check for the 404 auto-redirect.
const ORIGIN = 'https://mase.fi';

describe('isSafeRedirect', () => {
  it('allows same-origin paths and known mase.fi hosts (moved-app routes)', () => {
    expect(isSafeRedirect('/explorer', ORIGIN)).toBe(true);
    expect(isSafeRedirect('https://mase.fi/explorer', ORIGIN)).toBe(true);
    expect(isSafeRedirect('https://diet.mase.fi', ORIGIN)).toBe(true);
    expect(isSafeRedirect('http://diet.mase.fi', ORIGIN)).toBe(true);
  });
  it('refuses scheme-relative, backslash, and foreign-host targets', () => {
    expect(isSafeRedirect('//evil.com', ORIGIN)).toBe(false);
    expect(isSafeRedirect('/\\evil.com', ORIGIN)).toBe(false);
    expect(isSafeRedirect('https://evil.com/x', ORIGIN)).toBe(false);
    expect(isSafeRedirect('https://mase.fi.evil.com', ORIGIN)).toBe(false);
    // Lookalikes that end in "mase.fi" without the subdomain dot, and userinfo tricks.
    expect(isSafeRedirect('https://evilmase.fi/x', ORIGIN)).toBe(false);
    expect(isSafeRedirect('https://mase.fi@evil.com', ORIGIN)).toBe(false);
    expect(isSafeRedirect('javascript:alert(1)', ORIGIN)).toBe(false);
    expect(isSafeRedirect('', ORIGIN)).toBe(false);
  });
  it('refuses another scheme on a mase.fi host', () => {
    expect(isSafeRedirect('ftp://mase.fi/x', ORIGIN)).toBe(false);
    expect(isSafeRedirect('ftp://diet.mase.fi', ORIGIN)).toBe(false);
  });
  // `new URL` throws on a target or origin it cannot parse. The guard has to
  // answer false: a throw would escape go() instead of refusing the navigation.
  it('refuses, without throwing, a target or origin that does not parse', () => {
    expect(isSafeRedirect('http://[', ORIGIN)).toBe(false);
    expect(isSafeRedirect('/explorer', 'not a url')).toBe(false);
    expect(isSafeRedirect('/explorer', '')).toBe(false);
    expect(isSafeRedirect('/explorer', /** @type {any} */ (undefined))).toBe(false); // a missing origin on purpose
  });
  it('refuses a non-string target', () => {
    for (const target of [null, undefined, 42, {}, ['/explorer'], ['https://diet.mase.fi']]) {
      expect(isSafeRedirect(target, ORIGIN)).toBe(false);
    }
  });
  // On production the origin's own host is mase.fi, so the host allowance would
  // re-admit whatever sameOriginPath refuses unless it stands aside for the origin.
  it('keeps sameOriginPath\'s refusals on the mase.fi origin itself', () => {
    for (const target of ['/.//evil.com', '/..//evil.com', '/.\\/evil.com', 'https://mase.fi//evil.com']) {
      expect(sameOriginPath(target, ORIGIN)).toBeNull();
      expect(isSafeRedirect(target, ORIGIN)).toBe(false);
    }
  });
  it('allows the other scheme of the mase.fi host, which is a different origin', () => {
    expect(isSafeRedirect('http://mase.fi/explorer', ORIGIN)).toBe(true);
  });
});
