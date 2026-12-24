// @vitest-environment jsdom
// <base-text-fit> lays out changed text, at the width of the host's content box
import { describe, it, expect, afterEach } from 'vitest';
import { installTextFitHooks, mountText } from './text-fit-test-helpers.js';
import { nextTask, stubRect } from '../../dom-test-helpers.js';

installTextFitHooks();
afterEach(() => { document.body.replaceChildren(); });

const TEXT = 'A'.repeat(50);
const NEW_TEXT = 'B'.repeat(50);

// After the mount the observer stays silent, as in a browser: new text in a
// one-line element does not resize its content box.
/**
 * @param {Partial<CSSStyleDeclaration>} style
 * @param {Record<string, string>} [attrs]
 */
async function mountStyled(style, attrs) {
  const mounted = await mountText(TEXT, attrs);
  Object.assign(mounted.el.style, style);
  return mounted;
}

describe('base-text-fit after a text change', () => {
  it('truncates the new text', async () => {
    const { el, textEl } = await mountStyled({ width: '200px' });
    el.textContent = NEW_TEXT;
    await nextTask();
    expect(textEl.textContent).toBe('B'.repeat(24) + '…');
  });

  it('wraps the new text', async () => {
    const { el, textEl } = await mountStyled({ width: '200px' }, { mode: 'wrap', lines: '0' });
    el.textContent = NEW_TEXT;
    await nextTask();
    expect(textEl.textContent).toBe('B'.repeat(25) + '\n' + 'B'.repeat(25));
  });
});

describe('base-text-fit width outside a resize', () => {
  // Every host below has a 200px content box, which holds 25 characters. The rect is
  // the border box, scaled by any transform.
  const edges = { paddingLeft: '30px', paddingRight: '10px', border: '5px solid' };
  /** @type {{ name: string, style: Partial<CSSStyleDeclaration>, rect: number }[]} */
  const hosts = [
    { name: 'padding and border', style: { ...edges, width: '200px' }, rect: 250 },
    { name: 'padding and border under border-box', style: { ...edges, width: '250px', boxSizing: 'border-box' }, rect: 250 },
    { name: 'a scaling transform', style: { width: '200px', transform: 'scale(2)' }, rect: 400 },
  ];

  it.each(hosts)('new text fits the content box of a host with $name', async ({ style, rect }) => {
    const { el, textEl } = await mountStyled(style);
    stubRect(el, { width: rect });
    el.textContent = NEW_TEXT;
    await nextTask();
    expect(textEl.textContent).toBe('B'.repeat(24) + '…');
  });

  it('a changed line limit fits the content box too', async () => {
    const { el, textEl } = await mountStyled({ ...edges, width: '200px' }, { lines: '0' });
    stubRect(el, { width: 250 });
    el.setAttribute('lines', '1');
    expect(textEl.textContent).toBe('A'.repeat(24) + '…');
  });

  it('shows the full text while the host has no box, whatever its CSS width says', async () => {
    const { el, textEl } = await mountStyled({ width: '50%', display: 'none' });
    el.textContent = NEW_TEXT;
    await nextTask();
    expect(textEl.textContent).toBe(NEW_TEXT);
  });
});
