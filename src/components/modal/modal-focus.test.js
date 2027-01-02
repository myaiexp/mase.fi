// @vitest-environment jsdom
// <base-modal> focus handling: the initial focus on open() and the Tab trap's
// stop list (what counts as a Tab stop) and wrap boundaries.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createModal, appendButton, focused, pressTab } from './modal-test-helpers.js';
import { $, $shadow, press, shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.querySelectorAll('base-modal').forEach(el => el.remove());
});

describe('base-modal focus', () => {
  it('open() focuses the first light-DOM field, not the close button', async () => {
    // Initial focus must land on the first user-meaningful slotted control, not
    // the shadow close button (which comes first in Tab order).
    const modal = createModal();
    const field = appendButton(modal, 'First field');
    appendButton(modal, 'Second field');
    const closeBtn = $shadow('[data-close]', modal);
    const fieldSpy = vi.spyOn(field, 'focus');
    const closeSpy = vi.spyOn(closeBtn, 'focus');
    modal.open();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(fieldSpy).toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('open() falls back to the close button when there is no light-DOM stop', async () => {
    const modal = createModal();
    const closeBtn = $shadow('[data-close]', modal);
    const closeSpy = vi.spyOn(closeBtn, 'focus');
    modal.open();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(closeSpy).toHaveBeenCalled();
  });

  it('Shift+Tab from the shadow close button wraps to the last light element', () => {
    // Regression: the close button lives in the shadow root, so document.active-
    // Element reports the host, not the button. The trap must use shadowRoot.active-
    // Element to detect it; otherwise Shift+Tab from the close button escapes the modal.
    const modal = createModal();
    appendButton(modal, 'B1');
    appendButton(modal, 'B2');
    modal.open();

    const stops = modal._tabStops();
    const closeBtn = $shadow('[data-close]', modal);
    expect(stops[0]).toBe(closeBtn); // close button leads the Tab order
    const last = stops[stops.length - 1];

    closeBtn.focus();
    expect(shadow(modal).activeElement).toBe(closeBtn);

    const lastFocusSpy = vi.spyOn(last, 'focus');
    press(document, 'Tab', { shiftKey: true });
    expect(lastFocusSpy).toHaveBeenCalled();
  });

  it('focus trap excludes disabled controls', () => {
    const modal = createModal();
    const b1 = appendButton(modal, 'B1');
    const disabled = appendButton(modal, 'B2', { disabled: true });
    const b3 = appendButton(modal, 'B3');

    const stops = modal._tabStops();
    expect(stops).toContain(b1);
    expect(stops).toContain(b3);
    expect(stops).not.toContain(disabled);
  });

  it('focus trap excludes hidden controls (#1789)', () => {
    // The trap must skip controls the user can't see: the hidden attribute,
    // display:none, and visibility hidden or collapse all disqualify an element.
    const modal = createModal();
    const visible = appendButton(modal, 'V');
    const hidden = appendButton(modal, 'H', { hidden: true });

    const displayNone = appendButton(modal, 'D');
    displayNone.style.display = 'none';
    const invisible = appendButton(modal, 'I');
    invisible.style.visibility = 'hidden';
    const collapsed = appendButton(modal, 'C');
    collapsed.style.visibility = 'collapse';

    const stops = modal._tabStops();
    expect(stops).toContain(visible);
    expect(stops).not.toContain(hidden);
    expect(stops).not.toContain(displayNone);
    expect(stops).not.toContain(invisible);
    expect(stops).not.toContain(collapsed);
  });

  it('focus trap excludes a disabled control that carries a tabindex (#1789)', () => {
    // A tabindex makes most elements a stop, but not a disabled control.
    const modal = createModal();
    const ok = appendButton(modal, 'OK');
    const sneaky = appendButton(modal, 'SNEAKY', { disabled: true });
    sneaky.setAttribute('tabindex', '0');

    const stops = modal._tabStops();
    expect(stops).toContain(ok);
    expect(stops).not.toContain(sneaky);
  });

  it('focus trap excludes controls with a negative tabindex', () => {
    // tabindex="-1" takes a control out of the Tab order, but the selectors
    // still match it, and any negative value counts, not only the literal "-1".
    const modal = createModal();
    const ok = appendButton(modal, 'OK');
    const skipped = appendButton(modal, 'Skipped');
    skipped.setAttribute('tabindex', '-1');
    const input = document.createElement('input');
    input.setAttribute('tabindex', '-1');
    const div = document.createElement('div');
    div.setAttribute('tabindex', '-2');
    const zero = document.createElement('div');
    zero.setAttribute('tabindex', '0');
    modal.append(input, div, zero);

    const stops = modal._tabStops();
    expect(stops).toContain(ok);
    expect(stops).toContain(zero);
    expect(stops).not.toContain(skipped);
    expect(stops).not.toContain(input);
    expect(stops).not.toContain(div);
  });

  it('Tab from the last real stop wraps even when a tabindex=-1 control follows it', () => {
    // Were the trailing tabindex=-1 button the trap's "last" entry, Tab from the
    // real last stop would match nothing: no preventDefault, and focus leaves the dialog.
    const modal = createModal();
    appendButton(modal, 'First');
    const lastStop = appendButton(modal, 'Last stop');
    appendButton(modal, 'Not a stop').setAttribute('tabindex', '-1');
    modal.open();

    const closeBtn = $shadow('[data-close]', modal);
    const wrapSpy = vi.spyOn(closeBtn, 'focus');
    lastStop.focus();
    expect(document.activeElement).toBe(lastStop);

    expect(press(document, 'Tab').defaultPrevented).toBe(true);
    expect(wrapSpy).toHaveBeenCalled();
  });

  it.each([
    { stop: 'last', shiftKey: false, html: '<button>B</button><textarea></textarea>' },
    { stop: 'first', shiftKey: true, html: '<textarea slot="header"></textarea><button>B</button>' },
  ])('keeps focus on the $stop stop when it used the key itself (shiftKey=$shiftKey)', ({ shiftKey, html }) => {
    // An editor that indents on Tab and outdents on Shift+Tab.
    const modal = createModal(html);
    const editor = $('textarea', modal);
    editor.addEventListener('keydown', (e) => e.preventDefault());
    modal.open();
    editor.focus();
    pressTab({ shiftKey });
    expect(focused()).toBe(editor);
  });

  it('open() skips a leading tabindex=-1 field for the initial focus', async () => {
    const modal = createModal();
    const skipped = appendButton(modal, 'Not a stop');
    skipped.setAttribute('tabindex', '-1');
    const field = appendButton(modal, 'First field');
    const skippedSpy = vi.spyOn(skipped, 'focus');
    const fieldSpy = vi.spyOn(field, 'focus');
    modal.open();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(fieldSpy).toHaveBeenCalled();
    expect(skippedSpy).not.toHaveBeenCalled();
  });

  it('leaves every key but Tab to the last stop, such as typing in an input', () => {
    const modal = createModal('<button>first</button><input>');
    modal.open();
    const input = $('input', modal);
    input.focus();
    for (const key of ['a', 'ArrowDown', 'Enter', 'Shift']) {
      expect(press(input, key).defaultPrevented, key).toBe(false);
      expect(focused(), key).toBe(input);
    }
  });
});
