// Golden-file tests for mase-fi-projects: the showcase merge (map/unique_by/
// sort_by + extra-file overlay) and the leave-.projects-unchanged safety valves
// (API down, non-array reply, zero projects, malformed target or extras file),
// plus the shape of the shipped showcase-extra.json.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { SCRIPTS_DIR, makeTempDir, cleanup, writeJson, readJson, runScript, writeHelmStub, readHelmCalls } from './test-helpers.js';

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let apiFile;
/** @type {string} */
let extraFile;
/** @type {string} */
let privateFile;

// Point SHOWCASE_API at a local fixture via file:// (curl reads it directly),
// so the merge runs with no live helm API.
/** @param {unknown} value */
const setApi = (value) => {
  writeFileSync(apiFile, typeof value === 'string' ? value : JSON.stringify(value));
  return `file://${apiFile}`;
};
/** @param {unknown[]} arr */
const setExtra = (arr) => {
  writeFileSync(extraFile, JSON.stringify(arr));
  return extraFile;
};
// No project is private here; mase-fi-projects-private.test.js covers the ones that are.
/** @param {Record<string, string>} [env] */
const run = (env = {}) =>
  runScript('mase-fi-projects', [], { UPDATES_FILE: file, PRIVATE_API: `file://${privateFile}`, ...env });

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  apiFile = join(dir, 'showcase.json');
  extraFile = join(dir, 'extra.json');
  privateFile = join(dir, 'private.json');
  writeJson(privateFile, { private: [] });
  writeJson(file, { entries: [{ date: '2026-01-01', project: 'x', text: 'keep', category: 'log' }], projects: [] });
});
afterEach(() => cleanup(dir));

describe('mase-fi-projects — showcase merge', () => {
  it('maps API records to {name,slug,channel,url,desc} with channel = slug', () => {
    const SHOWCASE_API = setApi([{ name: 'Explorer', slug: 'explorer', url: 'https://mase.fi/explorer', tagline: 'file browser' }]);
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).toBe(0);
    expect(readJson(file).projects).toEqual([
      { name: 'Explorer', slug: 'explorer', channel: 'explorer', url: 'https://mase.fi/explorer', desc: 'file browser' },
    ]);
  });

  it('falls back slug → ascii_downcase(name) and desc → "" when absent', () => {
    const SHOWCASE_API = setApi([{ name: 'MixedCase', url: 'https://mase.fi/mixedcase' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(readJson(file).projects[0]).toMatchObject({ slug: 'mixedcase', channel: 'mixedcase', desc: '' });
  });

  it('overlays the SHOWCASE_EXTRA entries on top of the API list', () => {
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'aaa', url: 'https://a', tagline: 'a' }]);
    const SHOWCASE_EXTRA = setExtra([{ name: 'Porssi', slug: 'spot-price', channel: 'porssi', url: 'https://p', desc: 'spot' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA });
    const channels = readJson(file).projects.map((p) => p.channel);
    expect(channels).toEqual(['aaa', 'porssi']); // sorted, both present
  });

  it('dedupes by slug, the extra entry winning over the API (porssi overrides spot-price)', () => {
    const SHOWCASE_API = setApi([{ name: 'Spot Price', slug: 'spot-price', url: 'https://api', tagline: 'api one' }]);
    const SHOWCASE_EXTRA = setExtra([{ name: 'Porssi', slug: 'spot-price', channel: 'porssi', url: 'https://p', desc: 'spot' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA });
    expect(readJson(file).projects).toEqual([
      { name: 'Porssi', slug: 'spot-price', channel: 'porssi', url: 'https://p', desc: 'spot' },
    ]);
  });

  it('passes a null url through', () => {
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: null, tagline: 't' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(readJson(file).projects[0].url).toBeNull();
  });

  it('sorts the merged projects by channel', () => {
    const SHOWCASE_API = setApi([
      { name: 'Zed', slug: 'zed', url: 'https://z', tagline: '' },
      { name: 'Alpha', slug: 'alpha', url: 'https://a', tagline: '' },
      { name: 'Mid', slug: 'mid', url: 'https://m', tagline: '' },
    ]);
    // The dedupe before the sort already orders by slug, which would put this one last.
    const SHOWCASE_EXTRA = setExtra([{ name: 'Beta', slug: 'zz-beta', channel: 'beta', url: 'https://b', desc: '' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA });
    expect(readJson(file).projects.map((p) => p.channel)).toEqual(['alpha', 'beta', 'mid', 'zed']);
  });

  it('rewrites only .projects, leaving .entries untouched', () => {
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: 'https://a', tagline: '' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(readJson(file).entries).toEqual([{ date: '2026-01-01', project: 'x', text: 'keep', category: 'log' }]);
  });
});

// Helm's reply leaves out private and embargoed projects; an extra must not bring one back.
describe('mase-fi-projects — extras held back from the feed', () => {
  const ALPHA = { name: 'Alpha', slug: 'alpha', url: 'https://a', tagline: '' };
  const EXTRA = { name: 'Solver', slug: 'my-solver', channel: 'solver', url: 'https://s', desc: 'd' };
  const slugs = () => readJson(file).projects.map((p) => p.slug);

  it('drops an embargoed or private extra from both files', () => {
    const HELM_BIN = writeHelmStub(dir, { embargoed: ['my-solver'] });
    const r = run({ SHOWCASE_API: setApi([ALPHA]), SHOWCASE_EXTRA: setExtra([EXTRA]), HELM_BIN });
    expect(r.status).toBe(0);
    expect(slugs()).toEqual(['alpha']);
    expect(readJson(join(dir, 'projects.json')).projects.map((p) => p.slug)).toEqual(['alpha']);
    expect(r.stderr).toContain('my-solver');
  });

  it('drops an extra whose embargo cannot be determined', () => {
    const HELM_BIN = writeHelmStub(dir, { unknown: ['my-solver'] });
    const r = run({ SHOWCASE_API: setApi([ALPHA]), SHOWCASE_EXTRA: setExtra([EXTRA]), HELM_BIN });
    expect(r.status).toBe(0);
    expect(slugs()).toEqual(['alpha']);
    expect(r.stderr).toMatch(/cannot check the feed embargo/);
  });

  it('keeps an extra helm does not list but calls clear: a project outside its registry', () => {
    const HELM_BIN = writeHelmStub(dir);
    run({ SHOWCASE_API: setApi([ALPHA]), SHOWCASE_EXTRA: setExtra([EXTRA]), HELM_BIN });
    expect(slugs()).toEqual(['alpha', 'my-solver']);
    expect(readHelmCalls(HELM_BIN)).toEqual(['project embargo my-solver']);
  });

  // The slugs to check arrive on the loop's stdin, which the helm call must not inherit.
  it('checks every extra even when helm reads its stdin', () => {
    const HELM_BIN = join(dir, 'helm-reads-stdin');
    writeFileSync(HELM_BIN, '#!/usr/bin/env bash\ncat >/dev/null\n[[ "$3" != held ]] || exit 3\n', { mode: 0o755 });
    const extras = setExtra([EXTRA, { ...EXTRA, slug: 'held', channel: 'held' }]);
    expect(run({ SHOWCASE_API: setApi([ALPHA]), SHOWCASE_EXTRA: extras, HELM_BIN }).status).toBe(0);
    expect(slugs()).toEqual(['alpha', 'my-solver']);
  });

  it('takes a slug in the reply as cleared, without asking helm again', () => {
    const HELM_BIN = writeHelmStub(dir, { unknown: ['my-solver'] });
    const SHOWCASE_API = setApi([ALPHA, { name: 'S', slug: 'my-solver', url: null, tagline: '' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([EXTRA]), HELM_BIN });
    expect(readJson(file).projects.map((p) => p.channel)).toEqual(['alpha', 'solver']);
    expect(readHelmCalls(HELM_BIN)).toEqual([]);
  });

  it('publishes nothing when the extras cannot be compared with the reply', () => {
    const before = readFileSync(file, 'utf8');
    const HELM_BIN = writeHelmStub(dir, { embargoed: ['my-solver'] });
    const r = run({ SHOWCASE_API: setApi([{ ...ALPHA, slug: 7 }]), SHOWCASE_EXTRA: setExtra([EXTRA]), HELM_BIN });
    expect(r.status).not.toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it.each([
    ['invalid JSON', '[{"slug":"my-solver",'],
    ['nothing', ''],
    ['an object instead of an array', '{"slug":"my-solver","channel":"solver"}'],
    ['a row without a channel', '[{"slug":"my-solver"}]'],
    ['two documents', '[][{"slug":"my-solver","channel":"solver"}]'],
  ])('leaves .projects unchanged and exits 1 when the extras file holds %s', (_what, content) => {
    const before = readFileSync(file, 'utf8');
    writeFileSync(extraFile, content);
    const r = run({ SHOWCASE_API: setApi([ALPHA]), SHOWCASE_EXTRA: extraFile });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(extraFile);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

// The other suites run on fixtures. This reads the file the nightly run publishes from:
// the script checks only slug and channel, so a row missing the rest would go out as nulls.
describe('the shipped showcase-extra.json', () => {
  /** @returns {Record<string, unknown>[]} */
  const shipped = () => JSON.parse(readFileSync(join(SCRIPTS_DIR, 'showcase-extra.json'), 'utf8'));

  it('is an array of rows with every published field filled in', () => {
    const extras = shipped();
    expect(Array.isArray(extras)).toBe(true);
    for (const row of extras) {
      expect(row).toEqual({
        name: expect.stringMatching(/\S/),
        channel: expect.stringMatching(/\S/),
        slug: expect.stringMatching(/\S/),
        url: expect.stringMatching(/^https:\/\//),
        desc: expect.stringMatching(/\S/),
      });
    }
  });

  // Slug and channel are both match keys for entry.project, compared ignoring case.
  it('has no slug or channel that also belongs to another row', () => {
    const keys = shipped().flatMap((row) => [...new Set([row.slug, row.channel].map((k) => String(k).toLowerCase()))]);
    expect(keys).toEqual([...new Set(keys)]);
  });
});

// The 404 page reads only the channel list; the full feed is megabytes.
describe('mase-fi-projects — projects.json', () => {
  const listFile = () => join(dir, 'projects.json');

  it('publishes the channel list alone beside updates.json, world-readable for nginx', () => {
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: 'https://a', tagline: 't' }]);
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).toBe(0);
    expect(readJson(listFile())).toEqual({ projects: readJson(file).projects });
    expect(readJson(listFile()).projects).toHaveLength(1);
    expect(statSync(listFile()).mode & 0o777).toBe(0o644);
  });

  it('replaces the previous list and leaves no temp file behind', () => {
    writeJson(listFile(), { projects: [{ slug: 'gone' }] });
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: 'https://a', tagline: '' }]);
    run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(readJson(listFile()).projects.map((p) => p.slug)).toEqual(['a']);
    expect(readdirSync(dir).filter((n) => n.startsWith('.'))).toEqual([]);
  });

  it('exits non-zero when projects.json cannot be written', () => {
    mkdirSync(join(listFile(), 'in-the-way'), { recursive: true });
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: 'https://a', tagline: '' }]);
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/projects\.json/);
  });
});

describe('mase-fi-projects — leave-unchanged safety valves', () => {
  const snapshot = () => readFileSync(file, 'utf8');

  it('leaves .projects unchanged when the API is unreachable', () => {
    const before = snapshot();
    const r = run({ SHOWCASE_API: 'http://127.0.0.1:1/nope', SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).toBe(0);
    expect(snapshot()).toBe(before);
  });

  it('leaves .projects unchanged when the API returns a non-array', () => {
    const before = snapshot();
    const SHOWCASE_API = setApi('{"error":"nope"}');
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).toBe(0);
    expect(snapshot()).toBe(before);
  });

  it('leaves .projects unchanged when the channel list is empty', () => {
    const before = snapshot();
    const SHOWCASE_API = setApi([]);
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).toBe(0);
    expect(snapshot()).toBe(before);
  });

  it('refuses to rewrite a malformed updates.json and leaves it intact', () => {
    writeFileSync(file, '{ broken json ');
    const before = snapshot();
    const SHOWCASE_API = setApi([{ name: 'A', slug: 'a', url: 'https://a', tagline: '' }]);
    const r = run({ SHOWCASE_API, SHOWCASE_EXTRA: setExtra([]) });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/malformed JSON/i);
    expect(snapshot()).toBe(before);
  });
});
