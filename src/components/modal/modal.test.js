// @vitest-environment jsdom
// <base-modal> tests: open/close, slots, backdrop/Escape dismissal, focus trap, close event
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createModal } from './modal-test-helpers.js';
import { modalStyles } from './modal-styles.js';
import { $shadow, trackDocumentListeners } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.querySelectorAll('base-modal').forEach(el => el.remove());
});

// isOpen reads a private flag; what displays the dialog is the `open` attribute
// plus the :host([open]) rule. jsdom does not apply shadow stylesheets, so the
// tests check the two halves: the attribute here, the rule in its own test.
/** @param {HTMLElement} modal */
const isShown = (modal) => modal.hasAttribute('open');

/**
 * The `display` modal-styles.js declares for exactly `selector`, last rule wins.
 * @param {string} selector
 */
function declaredDisplay(selector) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(modalStyles.cssText);
  const rules = /** @type {CSSStyleRule[]} */ ([...sheet.cssRules]);
  return rules.filter((r) => r.selectorText === selector).map((r) => r.style.display).filter(Boolean).at(-1);
}

describe('base-modal', () => {
  it('starts hidden; open() makes it visible', () => {
    const modal = createModal();
    expect(modal.isOpen).toBe(false);
    expect(isShown(modal)).toBe(false);
    modal.open();
    expect(modal.isOpen).toBe(true);
    expect(isShown(modal)).toBe(true);
  });

  it('the stylesheet hides the backdrop unless the host has the open attribute', () => {
    expect(declaredDisplay('[data-backdrop]')).toBe('none');
    expect(declaredDisplay(':host([open]) [data-backdrop]')).toBe('flex');
  });

  it('close() hides modal and dispatches close event', () => {
    const modal = createModal();
    modal.open();
    expect(modal.isOpen).toBe(true);

    const handler = vi.fn();
    modal.addEventListener('close', handler);

    modal.close();
    expect(modal.isOpen).toBe(false);
    expect(isShown(modal)).toBe(false);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('Escape key closes modal', () => {
    const modal = createModal();
    modal.open();
    expect(modal.isOpen).toBe(true);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    document.dispatchEvent(event);

    expect(modal.isOpen).toBe(false);
    expect(isShown(modal)).toBe(false);
  });

  it('backdrop click closes modal', () => {
    const modal = createModal();
    modal.open();

    const backdrop = $shadow('[data-backdrop]', modal);
    expect(backdrop).toBeTruthy();

    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(modal.isOpen).toBe(false);
    expect(isShown(modal)).toBe(false);
  });

  it('click inside content does NOT close modal', () => {
    const modal = createModal('<p>body text</p>');
    modal.open();

    const content = $shadow('[data-content]', modal);
    expect(content).toBeTruthy();

    content.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(modal.isOpen).toBe(true);
  });

  it('slots render header, body, and footer content', () => {
    const modal = createModal(`
      <span slot="header">My Title</span>
      <p>Body text here</p>
      <button slot="footer">OK</button>
    `);

    const headerSlot = /** @type {HTMLSlotElement} */ ($shadow('slot[name="header"]', modal));
    const defaultSlot = /** @type {HTMLSlotElement} */ ($shadow('slot:not([name])', modal));
    const footerSlot = /** @type {HTMLSlotElement} */ ($shadow('slot[name="footer"]', modal));

    expect(headerSlot).toBeTruthy();
    expect(defaultSlot).toBeTruthy();
    expect(footerSlot).toBeTruthy();

    const headerAssigned = headerSlot.assignedNodes();
    const bodyAssigned = defaultSlot.assignedNodes();
    const footerAssigned = footerSlot.assignedNodes();

    expect(headerAssigned.length).toBeGreaterThan(0);
    expect(bodyAssigned.length).toBeGreaterThan(0);
    expect(footerAssigned.length).toBeGreaterThan(0);
  });

  it('focus trap keeps focus cycling inside modal', () => {
    const modal = createModal(`
      <button>B1</button>
      <button>B2</button>
      <button slot="footer">F</button>
    `);
    modal.open();

    // Verify _getFocusableElements returns multiple elements (trap is meaningful)
    const focusable = modal._getFocusableElements();
    expect(focusable.length).toBeGreaterThan(1);

    // Spy on focus() for the first and last elements to verify wrapping behavior
    const firstFocusSpy = vi.spyOn(focusable[0], 'focus');
    const lastFocusSpy = vi.spyOn(focusable[focusable.length - 1], 'focus');

    // Place focus on last element, then dispatch Tab — should wrap to first
    focusable[focusable.length - 1].focus();
    // Manually simulate: component checks document.activeElement === last
    // Since jsdom shadow focus is tricky, call _handleKeyDown directly
    // with a stubbed activeElement matching last
    const lastEl = focusable[focusable.length - 1];
    const firstEl = focusable[0];

    // Stub activeElement to return lastEl for Tab-forward wrap test
    const activeStub = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(lastEl);
    modal._handleKeyDown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: false }));
    expect(firstFocusSpy).toHaveBeenCalled();
    activeStub.mockRestore();

    // Stub activeElement to return firstEl for Shift+Tab backward wrap test
    const activeStub2 = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(firstEl);
    modal._handleKeyDown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
    expect(lastFocusSpy).toHaveBeenCalled();
    activeStub2.mockRestore();
  });

  it('close() on a never-opened modal does not throw and stays closed', () => {
    const modal = createModal();
    expect(modal.isOpen).toBe(false);
    expect(() => modal.close()).not.toThrow();
    expect(modal.isOpen).toBe(false);
  });

  it('close() dispatches close on every call — no double-dispatch guard', () => {
    // Characterizes ACTUAL behavior: close() calls dispatchEvent unconditionally
    // (no open check), so closing an already-closed modal fires another close event.
    // The component has no guard for repeated/no-op close().
    const modal = createModal();
    modal.open();
    const handler = vi.fn();
    modal.addEventListener('close', handler);
    modal.close(); // first close
    modal.close(); // already closed — still dispatches
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('open() twice then close() leaves no keydown listener on document', () => {
    const listeners = trackDocumentListeners();
    const modal = createModal();
    modal.open();
    modal.open();
    expect(listeners.live()).toContain('keydown');
    modal.close();
    const live = listeners.live();
    listeners.restore();
    expect(live).toEqual([]);
  });

  it('close event carries bubbles, composed, and null detail', () => {
    const modal = createModal();
    modal.open();
    /** @type {Event[]} */
    const captured = [];
    modal.addEventListener('close', (e) => { captured.push(e); });
    modal.close();
    const ev = /** @type {CustomEvent} */ (captured[0]);
    expect(ev).toBeInstanceOf(CustomEvent);
    expect(ev.bubbles).toBe(true);
    expect(ev.composed).toBe(true);
    expect(ev.detail).toBe(null);
  });
});
