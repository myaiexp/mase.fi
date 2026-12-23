// @vitest-environment jsdom
// <base-modal> Tab trap over the rendered composed tree: the library's own components,
// nested shadow roots and hidden ancestors inside the dialog.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createModal } from './modal-test-helpers.js';
import { $, $shadow, shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
  await import('../select/select.js');
  await import('../tabs/tabs.js');
  await import('../dropdown/dropdown.js');
});

afterEach(() => {
  document.querySelectorAll('base-modal').forEach((el) => el.remove());
});

/** The focused element, looked up through every nested shadow root. */
function focused() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/**
 * Press Tab on the focused element. jsdom has no default Tab action, so focus moves
 * only when the trap wraps; returns whether it cancelled the key.
 * @param {{ shiftKey?: boolean }} [opts]
 */
function pressTab({ shiftKey = false } = {}) {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, composed: true, cancelable: true });
  /** @type {Element} */ (focused()).dispatchEvent(e);
  return e.defaultPrevented;
}

/** @param {string} html */
function openModal(html) {
  const modal = createModal(html);
  modal.open();
  return { modal, closeBtn: $shadow('[data-close]', modal) };
}

const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve); });

const SELECT = '<base-select><base-option value="a">A</base-option></base-select>';

describe('base-modal Tab trap with a <base-select>', () => {
  for (const [kind, html, sel] of [
    ['plain', SELECT, 'button'],
    ['searchable', SELECT.replace('<base-select', '<base-select searchable'), 'input'],
  ]) {
    it(`a trailing ${kind} select is the last stop`, () => {
      const { modal, closeBtn } = openModal(`<input>${html}`);
      const trigger = $shadow(sel, $('base-select', modal));

      $('input', modal).focus();
      expect(pressTab()).toBe(false); // the browser moves on to the select

      trigger.focus();
      expect(focused()).toBe(trigger);
      expect(pressTab()).toBe(true);
      expect(focused()).toBe(closeBtn);

      expect(pressTab({ shiftKey: true })).toBe(true);
      expect(focused()).toBe(trigger);
    });
  }

  it('open() focuses a leading select', async () => {
    const { modal } = openModal(`${SELECT}<input>`);
    await nextFrame();
    expect(focused()).toBe($shadow('button', $('base-select', modal)));
  });

  it('a disabled select, or one with a negative tabindex, is not a stop', () => {
    const { modal, closeBtn } = openModal(
      `<input>${SELECT.replace('<base-select', '<base-select disabled')}${SELECT.replace('<base-select', '<base-select tabindex="-1"')}`,
    );
    $('input', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('a host that delegates focus is not a stop beside its own trigger', () => {
    const { modal } = openModal(SELECT.replace('<base-select', '<base-select tabindex="0"'));
    const select = $('base-select', modal);
    // jsdom does not expose ShadowRoot.delegatesFocus.
    Object.defineProperty(shadow(select), 'delegatesFocus', { value: true });
    expect(modal._getFocusableElements()).not.toContain(select);
    expect(modal._getFocusableElements()).toContain($shadow('button', select));
  });
});

describe('base-modal Tab trap with hidden ancestors', () => {
  it('skips controls in the inactive panel of a trailing <base-tabs>', () => {
    const { modal, closeBtn } = openModal(`<base-tabs>
      <base-tab label="One"><button id="shown">shown</button></base-tab>
      <base-tab label="Two"><button id="off">off</button></base-tab>
    </base-tabs>`);
    const shown = $('#shown', modal);

    closeBtn.focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe(shown);

    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('counts the active tab button as the last stop when its panel has no control', () => {
    const { modal, closeBtn } = openModal(`<base-tabs>
      <base-tab label="One">text</base-tab>
      <base-tab label="Two"><button>off</button></base-tab>
    </base-tabs>`);
    $shadow('[aria-selected="true"]', $('base-tabs', modal)).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('skips a control inside a hidden wrapper', () => {
    const { modal } = openModal('<button id="a">a</button><div hidden><p><button id="b">b</button></p></div>');
    expect(modal._getFocusableElements()).toContain($('#a', modal));
    expect(modal._getFocusableElements()).not.toContain($('#b', modal));
  });

  it('skips a control the browser reports as not visible', () => {
    // Content of a closed <details> is hidden by content-visibility, not display.
    // jsdom has no checkVisibility, so the test supplies the browser's answer.
    const { modal } = openModal('<details><button>b</button></details>');
    const btn = $('button', modal);
    expect(modal._getFocusableElements()).toContain(btn);
    btn.checkVisibility = () => false;
    expect(modal._getFocusableElements()).not.toContain(btn);
  });

  it('skips light children that no slot renders', () => {
    const { modal } = openModal('<button slot="nope">b</button>');
    expect(modal._getFocusableElements()).not.toContain($('button', modal));
  });
});

describe('base-modal Tab trap order', () => {
  it('follows the slots, not the order the children were written in', () => {
    const { modal, closeBtn } = openModal(
      '<button slot="footer" id="f">f</button><button id="b">b</button><button slot="header" id="h">h</button>',
    );
    expect(modal._getFocusableElements()).toEqual([$('#h', modal), closeBtn, $('#b', modal), $('#f', modal)]);
  });

  it('Tab on an item of a trailing <base-dropdown> stays in the dialog', () => {
    // Items carry tabindex=-1, and the menu is already closed when the trap runs.
    const { modal, closeBtn } = openModal(`<base-dropdown>
      <button slot="trigger">menu</button>
      <base-dropdown-item slot="items" value="a">A</base-dropdown-item>
    </base-dropdown>`);
    $('button', modal).click();
    expect(focused()).toBe($('base-dropdown-item', modal));
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('uses slot fallback content only when nothing is assigned', () => {
    const { modal } = openModal('<div class="empty"></div><div class="filled">text</div>');
    const [empty, filled] = ['.empty', '.filled'].map((sel) => {
      const root = $(sel, modal).attachShadow({ mode: 'open' });
      const slot = document.createElement('slot');
      const btn = document.createElement('button');
      slot.append(btn);
      root.append(slot);
      return btn;
    });
    expect(modal._getFocusableElements()).toContain(empty);
    expect(modal._getFocusableElements()).not.toContain(filled);
  });

  it('leaves Tab in a nested open modal to that modal', () => {
    const { modal } = openModal('<button>outer</button><base-modal><p>text</p></base-modal>');
    const inner = /** @type {import('./modal-test-helpers.js').ModalEl} */ ($('base-modal', modal));
    inner.open();
    const innerClose = $shadow('[data-close]', inner);
    innerClose.focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(innerClose);
  });
});
