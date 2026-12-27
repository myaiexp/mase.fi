// @vitest-environment jsdom
// <base-modal> Tab trap when focus is no longer on anything in the dialog: it goes back
// in, next to where the user last was, unless another layer over the dialog holds it.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createModal, focused, pressTab } from './modal-test-helpers.js';
import { $, $shadow, press } from '../../dom-test-helpers.js';

/** @typedef {import('./modal-test-helpers.js').ModalEl} ModalEl */

beforeAll(async () => {
  await import('./modal.js');
  await import('../dropdown/dropdown.js');
});

afterEach(() => {
  // jsdom reports a null activeElement once a focused shadow element is removed.
  /** @type {HTMLElement | null} */ (focused())?.blur();
  document.body.replaceChildren();
});

const FIELDS = '<button id="a">a</button><p id="text">text</p><button id="b">b</button>';

/** @param {string} html */
function openModal(html) {
  const modal = createModal(html);
  modal.open();
  return { modal, closeBtn: $shadow('[data-close]', modal) };
}

/** Drop focus to <body>, as a browser does when the focused element is hidden. */
function loseFocus() {
  /** @type {HTMLElement | null} */ (focused())?.blur();
  expect(document.activeElement).toBe(document.body);
}

/**
 * A press on something not focusable: the browser moves focus to <body>.
 * @param {Element} el
 */
function clickText(el) {
  el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
  loseFocus();
}

/** @param {string} html */
function appendToPage(html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

describe('base-modal Tab after focus dropped to <body>', () => {
  it('wraps when it was on the last stop, or with Shift on the first', () => {
    const { modal, closeBtn } = openModal(FIELDS);
    $('#b', modal).focus();
    loseFocus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);

    loseFocus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#b', modal));
  });

  it.each([[false, '#b'], [true, '#a']])('goes on from clicked text (shiftKey=%s)', (shiftKey, sel) => {
    const { modal } = openModal(FIELDS);
    clickText($('#text', modal));
    expect(pressTab({ shiftKey })).toBe(true);
    expect(focused()).toBe($(sel, modal));
  });

  it('starts at the first stop, or with Shift the last, when focus was never inside', () => {
    const { modal, closeBtn } = openModal(FIELDS);
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
    modal.close();
    loseFocus();
    modal.open();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#b', modal));
  });

  it('goes on from where a removed element was', () => {
    const { modal } = openModal('<button id="a">a</button><p><button id="gone">x</button></p><button id="b">b</button>');
    $('#gone', modal).focus();
    $('#gone', modal).remove();
    expect(document.activeElement).toBe(document.body);
    expect(pressTab()).toBe(true);
    expect(focused()).toBe($('#b', modal));
  });

  it.each(['Escape', 'Enter'])('goes on from a <base-dropdown> closed with %s', (key) => {
    const { modal } = openModal(`<base-dropdown>
      <button slot="trigger">menu</button>
      <base-dropdown-item slot="items" value="a">A</base-dropdown-item>
    </base-dropdown><button id="after">after</button>`);
    $('[slot="trigger"]', modal).click();
    press($('base-dropdown-item', modal), key);
    expect(modal.isOpen).toBe(true);
    loseFocus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe($('#after', modal));
  });

  it('leaves a Tab the page cancelled alone', () => {
    openModal(FIELDS);
    const cancel = (/** @type {Event} */ e) => e.preventDefault();
    document.body.addEventListener('keydown', cancel);
    pressTab();
    document.body.removeEventListener('keydown', cancel);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves the key to the browser when the dialog cannot take focus', () => {
    // A native showModal() over the dialog makes it inert, where focus() does nothing.
    const { modal, closeBtn } = openModal('text');
    closeBtn.focus = () => {};
    expect(modal._tabStops()).toEqual([closeBtn]);
    expect(pressTab()).toBe(false);
  });
});

describe('base-modal Tab with focus outside the dialog', () => {
  it('takes focus back from the page behind', () => {
    const page = appendToPage('<button>behind</button>');
    const { closeBtn } = openModal(FIELDS);
    $('button', page).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it.each([
    '<div role="dialog"><button>x</button></div>',
    '<div role="alertdialog"><button>x</button></div>',
    '<dialog open><button>x</button></dialog>',
    '<div popover><button>x</button></div>',
  ])('leaves focus in another layer of the page: %s', (html) => {
    const btn = $('button', appendToPage(html));
    openModal(FIELDS);
    btn.focus();
    expect(pressTab()).toBe(false);
    expect(focused()).toBe(btn);
  });

  it('takes focus back from a layer the dialog itself is in', () => {
    const layer = $('[role]', appendToPage('<div role="dialog"><button>behind</button></div>'));
    const { modal, closeBtn } = openModal(FIELDS);
    layer.append(modal); // the move closes it
    modal.open();
    $('button', layer).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('only the modal opened last takes focus back', () => {
    const { modal: outer } = openModal(FIELDS);
    const { modal: inner, closeBtn } = openModal('text');
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);

    inner.close();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#b', outer));
  });

  it.each([false, true])('takes focus back from the end stop of a modal behind it (shiftKey=%s)', (shiftKey) => {
    const { modal: rear, closeBtn: rearClose } = openModal(FIELDS);
    const { modal: front, closeBtn: frontClose } = openModal('<button id="c">c</button>');
    (shiftKey ? rearClose : $('#b', rear)).focus();
    expect(pressTab({ shiftKey })).toBe(true);
    expect(focused()).toBe(shiftKey ? $('#c', front) : frontClose);
  });

  it('goes on from the control that opened a nested modal, once that has closed', () => {
    const { modal } = openModal('<button id="a">a</button><base-modal>text</base-modal><button id="b">b</button>');
    const inner = /** @type {ModalEl} */ ($('base-modal', modal));
    $('#a', modal).focus();
    inner.open();
    $shadow('[data-close]', inner).focus();
    inner.close();
    loseFocus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe($('#b', modal));
  });

  // The nested dialog is gone with its content; the control that opened it is the place.
  it('goes on from the control that opened a nested modal, not from a press inside that one', async () => {
    const outer = createModal('<button>a</button><button id="b">b</button><button id="c">c</button>');
    outer.open();
    await new Promise((resolve) => { requestAnimationFrame(resolve); });
    const nested = /** @type {import('./modal-test-helpers.js').ModalEl} */ (document.createElement('base-modal'));
    nested.innerHTML = '<p>text</p>';
    outer.append(nested);
    const opener = $('#b', outer);
    opener.focus();
    nested.open();
    $('p', nested).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    opener.blur();
    nested.remove();
    press(document.body, 'Tab');
    expect(focused()).toBe($('#c', outer));
  });
});
