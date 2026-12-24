// @vitest-environment jsdom
// <base-badge> tests: slotted text, status dot vs tag, variants, size, reactive attributes
import { describe, it, expect, beforeAll } from 'vitest';
import { $, $shadow, shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./badge.js');
});

/** @param {Record<string, string>} [attrs] @param {string} [text] */
function createBadge(attrs = {}, text = '') {
  const el = document.createElement('base-badge');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  document.body.appendChild(el);
  return el;
}

describe('base-badge', () => {
  it('renders slotted text content', () => {
    const el = createBadge({}, 'Active');
    const slot = /** @type {HTMLSlotElement} */ ($shadow('slot', el));
    expect(slot.assignedNodes().map((n) => n.textContent)).toEqual(['Active']);
  });

  it('defaults to tag (no dot)', () => {
    const el = createBadge({ variant: 'feature' });
    const span = $('span', shadow(el));
    expect(span.classList.contains('dot')).toBe(false);
  });

  it('type="status" renders a dot', () => {
    const el = createBadge({ type: 'status', variant: 'running' });
    const span = $('span', shadow(el));
    expect(span.classList.contains('dot')).toBe(true);
  });

  it('type="tag" omits the dot', () => {
    const el = createBadge({ type: 'tag', variant: 'feature' });
    const span = $('span', shadow(el));
    expect(span.classList.contains('dot')).toBe(false);
  });

  // Every documented variant (docs/base-components.md): a row missing from the lookup
  // table renders uncoloured in each consuming app.
  it.each([
    ['status', 'running', 'var(--green)', '8%'],
    ['status', 'idle', 'var(--text-dim)', '4%'],
    ['status', 'queued', 'var(--orange)', '8%'],
    ['status', 'error', 'var(--red)', '8%'],
    ['tag', 'feature', 'var(--blue)', '8%'],
    ['tag', 'security', 'var(--red)', '8%'],
    ['tag', 'chore', 'var(--text-dim)', '4%'],
  ])('type="%s" variant="%s" is %s at %s tint', (type, variant, color, tint) => {
    const el = createBadge({ type, variant });
    expect(el.style.getPropertyValue('--bb-color')).toBe(color);
    expect(el.style.getPropertyValue('--bb-tint')).toBe(tint);
  });

  it.each([['status', 'feature'], ['tag', 'running']])('type="%s" does not know the other type\'s variant "%s"', (type, variant) => {
    const el = createBadge({ type, variant });
    expect(el.style.getPropertyValue('--bb-color')).toBe('');
    expect(el.style.getPropertyValue('--bb-tint')).toBe('');
  });

  it('color attribute overrides variant and drives --bb-color', () => {
    const el = createBadge({ variant: 'feature', color: '#e8a308' });
    expect(el.style.getPropertyValue('--bb-color')).toBe('#e8a308');
  });

  it('unknown variant leaves badge uncolored', () => {
    const el = createBadge({ variant: 'bogus' });
    expect(el.style.getPropertyValue('--bb-color')).toBe('');
  });

  it('size="sm" applies smaller styling', () => {
    const el = createBadge({ size: 'sm' });
    const span = $('span', shadow(el));
    expect(span.classList.contains('sm')).toBe(true);
  });

  it('type change toggles the dot reactively', () => {
    const el = createBadge({ type: 'tag', variant: 'feature' });
    const span = $('span', shadow(el));
    expect(span.classList.contains('dot')).toBe(false);
    el.setAttribute('type', 'status');
    el.setAttribute('variant', 'running');
    expect(span.classList.contains('dot')).toBe(true);
    expect(el.style.getPropertyValue('--bb-color')).toBe('var(--green)');
  });
});
