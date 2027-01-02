// @vitest-environment jsdom
// <base-modal> Tab trap around elements the browser may stop on by its own rules: a
// scroller, iframe, media player, image-map area, <details> without a <summary>. The trap
// leaves the key to the browser there, and the dialog's edges catch focus on its way out.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createModal, focused, pressTab } from './modal-test-helpers.js';
import { $, $shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.body.replaceChildren();
});

/** @param {string} html */
function openModal(html) {
  const modal = createModal(html);
  modal.open();
  return {
    modal,
    closeBtn: $shadow('[data-close]', modal),
    edge: (/** @type {'start' | 'end'} */ side) => $shadow(`[data-focus-edge="${side}"]`, modal),
  };
}

/** jsdom lays nothing out, so say that the content is taller than the element. @param {Element} el */
function makeOverflow(el) {
  Object.defineProperty(el, 'scrollHeight', { value: 500 });
  Object.defineProperty(el, 'clientHeight', { value: 50 });
}

const SCROLLER = '<div id="x" style="overflow-y: auto">text</div>';

describe('base-modal Tab before a trailing element the browser may stop on', () => {
  it.each([
    ['an iframe', '<iframe id="x"></iframe>'],
    ['an audio player', '<audio id="x" controls></audio>'],
    ['a video player', '<video id="x" controls></video>'],
    ['a <details> without a <summary>', '<details id="x"><p>text</p></details>'],
  ])('%s: the browser gets the key', (_, html) => {
    const { modal } = openModal(`<button id="before">b</button>${html}`);
    $('#before', modal).focus();
    expect(pressTab()).toBe(false);
    expect(focused()).toBe($('#before', modal));
  });

  it('a scroller: the browser gets the key only when it overflows', () => {
    const { modal, closeBtn } = openModal(`<button id="before">b</button>${SCROLLER}`);
    $('#before', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);

    makeOverflow($('#x', modal));
    $('#before', modal).focus();
    expect(pressTab()).toBe(false);
  });

  it('so does a scroller that overflows sideways', () => {
    const { modal } = openModal('<button id="before">b</button><pre id="x" style="overflow-x: scroll">text</pre>');
    Object.defineProperty($('#x', modal), 'scrollWidth', { value: 500 });
    $('#before', modal).focus();
    expect(pressTab()).toBe(false);
  });

  it('content that overflows an element which does not scroll is not a stop', () => {
    const { modal, closeBtn } = openModal('<button id="before">b</button><div id="x">text</div>');
    makeOverflow($('#x', modal));
    $('#before', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('the body of a dialog with only long text is such a scroller', () => {
    const { modal, closeBtn } = openModal('long text');
    const body = $shadow('[data-body]', modal);
    body.style.overflowY = 'auto'; // jsdom does not apply the component's constructable sheet
    makeOverflow(body);
    closeBtn.focus();
    expect(pressTab()).toBe(false);
  });

  it.each([
    ['a player without controls', '<audio></audio><video></video>'],
    ['a hidden iframe', '<iframe hidden></iframe>'],
    ['an iframe that is not visible', '<iframe style="visibility: hidden"></iframe>'],
    ['an inert player', '<div inert><video controls></video></div>'],
    ['an iframe with a negative tabindex', '<iframe tabindex="-1"></iframe>'],
    ['an area without href', '<map name="m"><area></map>'],
  ])('%s is not one: Tab wraps', (_, html) => {
    const { modal, closeBtn } = openModal(`<button id="before">b</button>${html}`);
    $('#before', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });
});

describe('base-modal Tab on an element the browser may stop on', () => {
  it.each([false, true])('stays with the browser inside a media player (shiftKey=%s)', (shiftKey) => {
    // The player's own buttons are stops, while activeElement is the player for each.
    const { modal } = openModal('<video id="x" controls tabindex="0"></video>');
    $('#x', modal).focus();
    expect(pressTab({ shiftKey })).toBe(false);
  });

  it('wraps from a trailing scroller, which is one stop', () => {
    const { modal, closeBtn } = openModal('<div id="x" style="overflow-y: auto" tabindex="0">text</div>');
    makeOverflow($('#x', modal));
    $('#x', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });
});

describe('base-modal Tab around an image-map area', () => {
  // Firefox does not move at all when the key is left to it here. The tabindex is for
  // jsdom, which does not focus a bare area.
  it.each([
    ['the next stop', '<button id="from">b</button><map name="m"><area id="to" href="#" tabindex="0"></map>', false],
    ['the next stop, with others after it', '<button id="from">b</button><map name="m"><area id="to" href="#" tabindex="0"></map><button>c</button>', false],
    ['the previous stop', '<map name="m"><area id="to" href="#" tabindex="0"></map><button id="from">b</button>', true],
    ['focused', '<map name="m"><area id="from" href="#" tabindex="0"></map><button id="to">b</button>', false],
  ])('moves focus itself when an area is %s', (_, html, shiftKey) => {
    const { modal } = openModal(html);
    $('#from', modal).focus();
    expect(pressTab({ shiftKey })).toBe(true);
    expect(focused()).toBe($('#to', modal));
  });

  it('tries a trailing area, and wraps when no image uses its map', () => {
    // jsdom refuses focus to a bare area, as a browser does without a rendered image.
    const { modal, closeBtn } = openModal('<button id="before">b</button><map name="m"><area id="x" href="#"></map>');
    const focus = vi.spyOn($('#x', modal), 'focus');
    $('#before', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    expect(focused()).toBe(closeBtn);
  });

  it('wraps from a trailing area', () => {
    const { modal, closeBtn } = openModal('<map name="m"><area id="x" href="#" tabindex="0"></map>');
    $('#x', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });
});

describe('base-modal Tab across an image with a map', () => {
  // Firefox puts the areas at the image, wherever their map is, and does not move there.
  const IMG = '<img usemap="#m">';
  const MAP = '<map name="m"><area href="#"></map>';

  afterEach(() => { document.querySelector('body > map')?.remove(); });

  it.each([
    ['after it', `<button id="from">b</button>${IMG}<button id="to">c</button>${MAP}`, false],
    ['after it, backwards', `<button id="to">b</button>${IMG}<button id="from">c</button>${MAP}`, true],
    ['before it', `${MAP}<button id="from">b</button><p>${IMG}</p><button id="to">c</button>`, false],
  ])('moves focus itself when the map is further %s', (_, html, shiftKey) => {
    const { modal } = openModal(html);
    $('#from', modal).focus();
    expect(pressTab({ shiftKey })).toBe(true);
    expect(focused()).toBe($('#to', modal));
  });

  it('moves focus itself when the map is outside the dialog', () => {
    const { modal } = openModal(`<button id="from">b</button>${IMG}<button id="to">c</button>`);
    document.body.insertAdjacentHTML('beforeend', MAP);
    $('#from', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe($('#to', modal));
  });

  it.each([
    ['its map has no links', `${IMG}<button>c</button><map name="m"><area></map>`],
    ['no map has its name', `${IMG}<button>c</button><map name="other"><area href="#"></map>`],
    ['it is past the next stop', `<button>c</button>${IMG}<button>d</button>${MAP}`],
    ['it is hidden', `<img usemap="#m" hidden><button>c</button>${MAP}`],
  ])('leaves the key to the browser when %s', (_, html) => {
    const { modal } = openModal(`<button id="from">b</button>${html}`);
    $('#from', modal).focus();
    expect(pressTab()).toBe(false);
  });
});

describe('base-modal Shift+Tab from the first stop', () => {
  it('goes to a trailing iframe', () => {
    const { modal, closeBtn } = openModal('<button>b</button><iframe id="x"></iframe>');
    closeBtn.focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#x', modal));
  });

  it('passes over a trailing element that does not take focus', () => {
    const { modal, closeBtn } = openModal('<button id="last">b</button><details><p>text</p></details>');
    closeBtn.focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#last', modal));
  });
});

describe('base-modal edges', () => {
  it('are not among the dialog\'s stops', () => {
    const { modal, closeBtn } = openModal('text');
    expect(modal._tabStops()).toEqual([closeBtn]);
  });

  it('send focus that leaves at the end to the first stop', () => {
    const { modal, closeBtn, edge } = openModal('<button id="last">b</button>');
    $('#last', modal).focus();
    edge('end').focus();
    expect(focused()).toBe(closeBtn);
  });

  it('send focus that leaves at the start to the last stop', () => {
    const { modal, closeBtn, edge } = openModal('<button id="last">b</button>');
    closeBtn.focus();
    edge('start').focus();
    expect(focused()).toBe($('#last', modal));
  });

  it('send focus that enters at the start to the first stop', () => {
    const { closeBtn, edge } = openModal('<button id="last">b</button>');
    /** @type {HTMLElement | null} */ (focused())?.blur();
    edge('start').focus();
    expect(focused()).toBe(closeBtn);
  });

  it('send focus that leaves a leading iframe at the start to the last stop', () => {
    // Firefox does not say where focus came from when that was inside an iframe.
    const { modal, edge } = openModal('<iframe slot="header"></iframe><button id="last">b</button>');
    /** @type {HTMLElement | null} */ (focused())?.blur();
    edge('start').focus();
    expect(focused()).toBe($('#last', modal));
  });

  it('leave focus to a modal opened later', () => {
    const { closeBtn, edge } = openModal('text');
    openModal('text');
    edge('end').focus();
    expect(focused()).not.toBe(closeBtn);
    expect(pressTab()).toBe(true);
    expect(document.activeElement).toBe(document.querySelectorAll('base-modal')[1]);
  });
});
