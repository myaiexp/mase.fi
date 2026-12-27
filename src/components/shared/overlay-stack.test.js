// @vitest-environment jsdom
// Unit tests for the overlay stack: which overlay is on top, and one Escape per overlay
import { describe, it, expect, afterEach } from 'vitest';
import { claimEscape, isTopOfItsClass, pushOverlay, removeOverlay } from './overlay-stack.js';
import { press } from '../../dom-test-helpers.js';

class Modal {}
class Menu {}
const outer = new Modal();
const inner = new Modal();
const menu = new Menu();

afterEach(() => { for (const overlay of [outer, inner, menu]) removeOverlay(overlay); });

/** @param {string} key */
const keydown = (key) => press(new window.EventTarget(), key);

describe('isTopOfItsClass', () => {
  it('looks past an overlay of another class, not past a later one of the same class', () => {
    pushOverlay(outer);
    pushOverlay(menu);
    expect(isTopOfItsClass(outer)).toBe(true);
    pushOverlay(inner);
    expect(isTopOfItsClass(outer)).toBe(false);
    expect(isTopOfItsClass(inner)).toBe(true);
    removeOverlay(inner);
    expect(isTopOfItsClass(outer)).toBe(true);
  });
});

describe('claimEscape', () => {
  it('gives one press to the top overlay only, though closing it uncovers the next', () => {
    pushOverlay(outer);
    pushOverlay(menu);
    const e = keydown('Escape');
    expect(claimEscape(e, outer)).toBe(false);
    expect(e.defaultPrevented).toBe(false);
    expect(claimEscape(e, menu)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
    removeOverlay(menu);
    expect(claimEscape(e, outer)).toBe(false);
    expect(claimEscape(keydown('Escape'), outer)).toBe(true);
  });

  it('leaves other keys alone', () => {
    pushOverlay(outer);
    const e = keydown('Enter');
    expect(claimEscape(e, outer)).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  });
});
