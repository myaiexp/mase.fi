// @vitest-environment jsdom
// Where focus goes when <base-modal> closes: back to what had it before open(), unless
// focus is already somewhere else.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createModal, focused } from './modal-test-helpers.js';
import { $, $shadow, press } from '../../dom-test-helpers.js';

/** @typedef {import('./modal-test-helpers.js').ModalEl} ModalEl */

beforeAll(async () => {
  await import('./modal.js');
  await import('../dropdown/dropdown.js');
  await import('../select/select.js');
});

afterEach(() => {
  // jsdom reports a null activeElement once a focused shadow element is removed.
  loseFocus();
  document.body.replaceChildren();
});

function loseFocus() {
  /** @type {HTMLElement | null} */ (focused())?.blur();
}

const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve); });

/** @param {ParentNode & Node} [parent] */
function addButton(parent = document.body) {
  const btn = document.createElement('button');
  parent.appendChild(btn);
  return btn;
}

/** Open a modal as a focused page button does, and wait for its initial focus. */
async function openFromButton() {
  const opener = addButton();
  const modal = createModal('<button id="field">field</button>');
  opener.focus();
  modal.open();
  await nextFrame();
  expect(focused()).toBe($('#field', modal));
  return { opener, modal };
}

/** @param {ModalEl} modal */
function clickBackdrop(modal) {
  const backdrop = $shadow('[data-backdrop]', modal);
  backdrop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
  // The backdrop is not focusable, so the browser drops focus to <body> on the press.
  loseFocus();
  backdrop.click();
}

describe('base-modal closing returns focus', () => {
  // The browser blurs a button that its own click handler disables or hides for a moment.
  it('to an opener that lost it before the first frame', async () => {
    const opener = addButton();
    const modal = createModal('<button>field</button>');
    opener.focus();
    modal.open();
    opener.blur();
    await nextFrame();
    modal.close();
    expect(focused()).toBe(opener);
  });

  it('without scrolling the page to the opener', async () => {
    const { opener, modal } = await openFromButton();
    const focus = vi.spyOn(opener, 'focus');
    modal.close();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  /** @type {Array<[string, (modal: ModalEl) => void]>} */
  const WAYS = [
    ['Escape', () => { press(/** @type {Element} */ (focused()), 'Escape'); }],
    ['[x]', (modal) => { $shadow('[data-close]', modal).focus(); $shadow('[data-close]', modal).click(); }],
    ['a backdrop click', clickBackdrop],
    ['close()', (modal) => { modal.close(); }],
  ];

  it.each(WAYS)('%s puts focus on the element that had it', async (_way, close) => {
    const { opener, modal } = await openFromButton();
    close(modal);
    expect(modal.isOpen).toBe(false);
    expect(focused()).toBe(opener);
  });

  it('finds the opener inside another component\'s shadow root', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const opener = addButton(host.attachShadow({ mode: 'open' }));
    const modal = createModal('<button>field</button>');
    opener.focus();
    modal.open();
    await nextFrame();
    modal.close();
    expect(focused()).toBe(opener);
  });

  it('a nested modal returns to the outer one, and that to the page', async () => {
    const { opener, modal: outer } = await openFromButton();
    const inner = createModal('<button id="inner">x</button>');
    outer.append(inner);
    inner.open();
    await nextFrame();
    expect(focused()).toBe($('#inner'));
    press($('#inner'), 'Escape');
    expect(focused()).toBe($('#field', outer));
    press($('#field', outer), 'Escape');
    expect(focused()).toBe(opener);
  });

  it('closing an outer modal takes focus out of the one nested in it', async () => {
    const { opener, modal: outer } = await openFromButton();
    const inner = createModal('<button id="inner">x</button>');
    outer.append(inner);
    inner.open();
    await nextFrame();
    outer.close();
    expect(focused()).toBe(opener);
  });

  it('has focus back before `close` fires, so a handler can move it', async () => {
    const { opener, modal } = await openFromButton();
    const next = addButton();
    /** @type {(Element | null)[]} */
    const seen = [];
    modal.addEventListener('close', () => { seen.push(focused()); next.focus(); });
    modal.close();
    expect(seen).toEqual([opener]);
    expect(focused()).toBe(next);
  });

  it('still returns focus after the opener reopened the dialog on getting it back', async () => {
    const { opener, modal } = await openFromButton();
    opener.addEventListener('focus', () => modal.open(), { once: true });
    modal.close();
    expect(modal.isOpen).toBe(true);
    $('#field', modal).focus(); // before the first frame, which would look again
    modal.close();
    expect(focused()).toBe(opener);
  });
});

describe('base-modal opened from a menu', () => {
  function dropdown() {
    const host = document.createElement('div');
    host.innerHTML = `<base-dropdown>
      <button slot="trigger">menu</button>
      <base-dropdown-item slot="items" value="a">A</base-dropdown-item>
    </base-dropdown>`;
    document.body.append(host);
    const trigger = $('[slot="trigger"]', host);
    return { menu: $('base-dropdown', host), trigger, item: $('base-dropdown-item', host) };
  }

  it('returns to the trigger, which takes focus as the menu closes', async () => {
    const { menu, trigger, item } = dropdown();
    const modal = createModal('<button>field</button>');
    menu.addEventListener('select', () => modal.open());
    trigger.click();
    press(item, 'Enter');
    await nextFrame();
    modal.close();
    expect(focused()).toBe(trigger);
  });

  it('returns to the trigger when the handler itself moved focus into the dialog', async () => {
    const { menu, trigger, item } = dropdown();
    const modal = createModal('<button id="field">field</button>');
    menu.addEventListener('select', () => { modal.open(); $('#field', modal).focus(); });
    trigger.click();
    press(item, 'Enter');
    await nextFrame();
    modal.close();
    expect(focused()).toBe(trigger);
  });

  it('returns to the item while its menu is still open', async () => {
    const { trigger, item } = dropdown();
    const modal = createModal('<button>field</button>');
    trigger.click();
    modal.open();
    await nextFrame();
    modal.close();
    expect(focused()).toBe(item);
  });

  it('returns to the <base-select> control after its action button is hidden', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<base-select value="a"><base-option value="a" action>A</base-option></base-select>';
    document.body.append(host);
    const select = /** @type {HTMLElement & { open: () => void, close: () => void }} */ ($('base-select', host));
    const modal = createModal('<button>field</button>');
    select.addEventListener('option-action', () => modal.open());
    select.open();
    const action = $shadow('.action-btn', select);
    action.focus();
    action.click();
    await nextFrame();
    select.close();
    modal.close();
    expect(focused()).toBe($shadow('[part="trigger"]', select));
  });
});

describe('base-modal closing leaves focus alone', () => {
  it('when it is already elsewhere on the page', async () => {
    const { modal } = await openFromButton();
    const other = addButton();
    other.focus();
    modal.close();
    expect(focused()).toBe(other);
  });

  it('when another modal opened over it, even with focus on nothing', async () => {
    const { modal } = await openFromButton();
    createModal('text').open();
    loseFocus();
    modal.close();
    expect(focused()).toBe(document.body);
  });

  it('when the opener is gone', async () => {
    const { opener, modal } = await openFromButton();
    opener.remove();
    loseFocus();
    modal.close();
    expect(focused()).toBe(document.body);
  });

  it('when the dialog is removed or moved while open', async () => {
    const { opener, modal } = await openFromButton();
    loseFocus();
    modal.remove();
    expect(modal.isOpen).toBe(false);
    expect(focused()).not.toBe(opener);
  });

  it('when it was not open', async () => {
    const { modal } = await openFromButton();
    modal.close();
    loseFocus();
    modal.close();
    expect(focused()).toBe(document.body);
  });

  it('and a close() before the first frame keeps the dialog from taking focus later', async () => {
    const opener = addButton();
    const modal = createModal('<button>field</button>');
    opener.focus();
    modal.open();
    modal.close();
    await nextFrame();
    expect(focused()).toBe(opener);
  });
});
