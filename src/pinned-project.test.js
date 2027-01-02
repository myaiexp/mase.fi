// @vitest-environment jsdom
// Unit tests for pinned.js's renderPinned — project card: commits, heat labels,
// description escaping, demo chip, and link escaping. See pinned.test.js for the
// shared cardHead/home coverage and jsdom harness note.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderPinned } from './pinned.js';
import { PROJECT_ART } from './ascii.js';
import { appData, entry } from './data-test-helpers.js';
/** @import { Entry, Project } from './types.js' */
import { $, mountIds, stubReducedMotion } from './dom-test-helpers.js';

beforeEach(() => {
  stubReducedMotion(true);
  mountIds(['pinned', 'hero-line']);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const pinnedEl = () => $('#pinned');

describe('renderPinned — project', () => {
  // demos and stats mirror fetchData's canonical shape (always present).
  /** @param {Partial<Project>} project @param {Partial<Entry>[]} [entries] @param {string[]} [demos] */
  const projectData = (project, entries = [], demos = []) => appData({ projects: [project], entries, demos, stats: {} });

  it('renders a project card with commits, heat, status, description and links', () => {
    const project = {
      channel: 'explorer',
      heat: 0.8,
      description: 'a terminal file explorer',
      links: [{ href: 'https://mase.fi/explorer', label: 'mase.fi' }],
    };
    const data = projectData(project, [
      entry('log', 'explorer'),
      entry('log', 'explorer'),
      entry('log', 'porssi'), // different channel — must not be counted
    ]);
    renderPinned('explorer', data);
    const html = pinnedEl().innerHTML;
    expect(html).toContain('a terminal file explorer');
    expect(html).toContain('80%');                  // heat → (0.8*100|0)
    expect(html).toContain('2 commits · heat');     // count is real; the rows are on #activity
    expect(html).not.toContain('in feed');
    expect(html).toContain('● shipping');           // heat > 0.6 label
    expect(html).toContain('actively shipping');    // heat > 0.6 status text
    expect(html).toContain('href="https://mase.fi/explorer"');
    expect(html).toContain('>mase.fi</a>');
  });

  it('leaves the links row empty for a project without a demo or links', () => {
    renderPinned('explorer', projectData({ channel: 'explorer', name: 'Explorer', heat: 0, links: [] }));
    expect($('dd.links', pinnedEl()).innerHTML).toBe('');
  });

  it('takes the tagline from the description, then the name, then the channel', () => {
    const tagline = (/** @type {Partial<Project>} */ p) => {
      renderPinned('explorer', projectData({ channel: 'explorer', heat: 0, links: [], ...p }));
      return $('.pin-tagline', pinnedEl()).textContent;
    };
    expect(tagline({ description: 'a file explorer', name: 'Explorer' })).toBe('a file explorer');
    expect(tagline({ description: '', name: 'Explorer' })).toBe('Explorer');
    expect(tagline({ description: '', name: '' })).toBe('explorer');
  });

  it("shows the project's own art, and none for a project without one", () => {
    const art = (/** @type {string} */ channel) => {
      renderPinned(channel, projectData({ channel, heat: 0, links: [] }));
      return $('pre.ascii', pinnedEl()).textContent;
    };
    expect(art('wander')).toBe(PROJECT_ART.wander);
    expect(art('no-art-for-this')).toBe('');
  });

  it.each([[0.61, '● shipping'], [0.6, '● steady'], [0.31, '● steady'], [0.3, '○ idle']])('labels heat %d as %s', (heat, label) => {
    renderPinned('explorer', projectData({ channel: 'explorer', heat, links: [] }));
    expect($('.card-head .right', pinnedEl()).textContent).toBe(label);
  });

  it('uses stats.commitsByProject when the hot file no longer holds all logs', () => {
    const project = {
      channel: 'explorer',
      slug: 'explorer',
      heat: 0.5,
      description: 'desc',
      links: [],
    };
    const data = projectData(project, [entry('log', 'explorer')]);
    data.stats = { commitsByProject: { explorer: 42 } };
    renderPinned('explorer', data);
    expect(pinnedEl().innerHTML).toContain('42 commits · heat');
    expect(pinnedEl().innerHTML).not.toContain('in feed');
  });

  it('uses the project name when the description is empty', () => {
    renderPinned('explorer', projectData({
      channel: 'explorer', heat: 0.5, description: '', name: 'Helm', links: [],
    }));
    expect($('.pin-tagline', pinnedEl()).textContent).toBe('Helm');
  });

  it('escapes a name standing in for an empty description', () => {
    renderPinned('explorer', projectData({
      channel: 'explorer', heat: 0.5, description: '', name: '<script>', links: [],
    }));
    expect(pinnedEl().querySelector('.pin-tagline script')).toBeNull();
    expect($('.pin-tagline', pinnedEl()).textContent).toBe('<script>');
  });

  it('labels a mid-heat project as steady', () => {
    renderPinned('explorer', projectData({ channel: 'explorer', heat: 0.5, description: 'd', links: [] }));
    const html = pinnedEl().innerHTML;
    expect(html).toContain('● steady');                       // heat > 0.3 label
    expect(html).toContain('<dd class="accent">steady</dd>'); // status text
  });

  it('labels a cold project as idle on the badge, the card line and nowhere else', () => {
    renderPinned('explorer', projectData({ channel: 'explorer', heat: 0.1, description: 'd', links: [] }));
    const html = pinnedEl().innerHTML;
    expect(html).toContain('○ idle');               // heat <= 0.3 badge
    expect(html).toContain('<dd class="accent">idle</dd>');
    expect(html).not.toContain('maintenance');
  });

  it('escapes a malicious project description (no script injected)', () => {
    const project = {
      channel: 'explorer',
      heat: 0.5,
      description: '<script>alert(1)</script> & "quoted"',
      links: [],
    };
    renderPinned('explorer', projectData(project));
    expect(pinnedEl().querySelector('script')).toBeNull();
    const html = pinnedEl().innerHTML;
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
    expect(html).not.toContain('<script>');
  });

  it('renders a "try demo →" chip when the channel has a published demo', () => {
    const data = projectData({ channel: 'explorer', heat: 0.5, description: 'd', links: [] }, [], ['explorer']);
    renderPinned('explorer', data);
    const a = $('.demo-link', pinnedEl());
    expect(a).not.toBeNull();
    expect(a.getAttribute('href')).toBe('/demos/explorer/');
    expect(a.textContent).toContain('try demo');
  });

  it('escapes a quote in the demo slug so the href cannot break out', () => {
    const slug = '"><script>alert(1)</script>';
    const data = projectData(
      { channel: slug, heat: 0.5, description: 'd', links: [] },
      [],
      [slug],
    );
    renderPinned(slug, data);
    // Same shape as the link-escape test above: the payload round-trips as the
    // attribute value, and a raw quote would have closed href= and spawned a script.
    const a = $('.demo-link', pinnedEl());
    expect(pinnedEl().querySelector('script')).toBeNull();
    expect(a.getAttribute('href')).toBe(`/demos/${slug}/`);
    expect(pinnedEl().innerHTML).toContain('&quot;');
    expect(pinnedEl().innerHTML).not.toContain(`href="/demos/${slug}/"`);
  });

  it('omits the demo chip when the channel has no demo', () => {
    renderPinned('explorer', projectData({ channel: 'explorer', heat: 0.5, description: 'd', links: [] }));
    expect(pinnedEl().querySelector('.demo-link')).toBeNull();
  });

  it('escapes malicious link href and label (no attribute breakout)', () => {
    const project = {
      channel: 'explorer',
      heat: 0.5,
      description: 'd',
      links: [{ href: '"><script>alert(1)</script>', label: '<b>x</b>' }],
    };
    renderPinned('explorer', projectData(project));
    // Without escapeHtml the unescaped quote would close href= and the <script>
    // would become a live element. Assert against the DOM (serialization-robust):
    // no breakout, and the whole payload is trapped as the href value / link text.
    const a = $('.links a', pinnedEl());
    expect(pinnedEl().querySelector('script')).toBeNull();
    expect(pinnedEl().querySelector('.links b')).toBeNull();
    expect(a.getAttribute('href')).toBe('"><script>alert(1)</script>');
    expect(a.textContent).toBe('<b>x</b>');
  });
});
