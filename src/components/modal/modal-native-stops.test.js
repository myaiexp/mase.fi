// @vitest-environment jsdom
// <base-modal> Tab trap at the end of a dialog whose last controls are native ones the
// browser treats specially: <summary>, editable elements, disabled fieldsets, inert, radio groups.
// The expected stops are what Chrome 159 and Firefox 159 do; where they differ, the
// trap must not count the control, since a stop the browser skips lets focus out.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createModal, focused, pressTab } from './modal-test-helpers.js';
import { $, $shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.querySelectorAll('base-modal').forEach((el) => el.remove());
});

/** @param {string} trailing */
function openModal(trailing) {
  const modal = createModal(`<input id="before">${trailing}`);
  modal.open();
  return { modal, closeBtn: $shadow('[data-close]', modal) };
}

/** Ids of the stops the page put in the dialog, after #before. @param {string} trailing */
function stopsOf(trailing) {
  const { modal, closeBtn } = openModal(trailing);
  const stops = modal._tabStops();
  expect(stops.slice(0, 2)).toEqual([closeBtn, $('#before', modal)]);
  return stops.slice(2).map((el) => el.id);
}

const radio = (/** @type {string} */ id, attrs = '') => `<input type="radio" name="r" id="${id}" ${attrs}>`;

describe('base-modal Tab trap with a trailing control the browser stops on', () => {
  it.each([
    ['a <summary>', '<details><summary id="last">Advanced</summary><p>text</p></details>'],
    ['an editable element', '<div id="last" contenteditable>text</div>'],
    ['a checked radio', radio('last', 'checked') + radio('other')],
    ['an unchecked group', radio('last') + radio('other')],
  ])('%s is the last stop in both directions', (_, html) => {
    const { modal, closeBtn } = openModal(html);
    const last = $('#last', modal);

    $('#before', modal).focus();
    expect(pressTab()).toBe(false); // the browser moves on to it

    last.focus();
    expect(focused()).toBe(last);
    expect(pressTab({ shiftKey: true })).toBe(false); // the browser moves back to #before
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);

    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe(last);
  });
});

describe('base-modal Tab trap with trailing controls the browser skips', () => {
  it.each([
    ['controls in a disabled fieldset', '<fieldset disabled><input><button>b</button><select></select><textarea></textarea></fieldset>'],
    ['controls in an inert element', '<div inert><p><button>b</button></p></div><button inert>b</button>'],
    ['a <summary> outside <details>', '<summary>not in details</summary>'],
    ['contenteditable="false"', '<div contenteditable="FALSE">text</div>'],
  ])('%s: Tab wraps before them', (_, html) => {
    const { modal, closeBtn } = openModal(html);
    const before = $('#before', modal);

    before.focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);

    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe(before);
  });

  it('Tab on the checked radio wraps past the unchecked ones after it', () => {
    const { modal, closeBtn } = openModal(radio('a', 'checked') + radio('b') + radio('c'));
    $('#a', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });

  it('Shift+Tab on the checked radio wraps past the unchecked ones before it', () => {
    const modal = createModal(`<div slot="header">${radio('a') + radio('b', 'checked')}</div><button id="last">x</button>`);
    modal.open();
    $('#b', modal).focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#last', modal));
  });

  it('Tab never moves within an unchecked group', () => {
    // Focus can be on any of its radios: Ctrl+arrow in Firefox, or a form reset.
    const modal = createModal(`<div slot="header">${radio('a') + radio('b') + radio('c')}</div><button id="last">x</button>`);
    modal.open();
    $('#b', modal).focus();
    expect(pressTab({ shiftKey: true })).toBe(true);
    expect(focused()).toBe($('#last', modal));
  });

  it('a link inside a trailing editor is not a stop', () => {
    const { modal, closeBtn } = openModal('<div id="ed" contenteditable>text <a href="#">link</a></div>');
    $('#ed', modal).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe(closeBtn);
  });
});

describe('base-modal Tab stops', () => {
  it.each([
    ['only the first summary of a <details>', '<details open><summary id="a">a</summary><summary id="b">b</summary></details>', ['a']],
    ['the first legend of a disabled fieldset, and what cannot be disabled',
      '<fieldset disabled><legend><input id="a"></legend><input id="b"><a id="c" href="#">c</a><div id="d" tabindex="0"></div></fieldset>',
      ['a', 'c', 'd']],
    ['every value that makes an element editable',
      '<p id="a" contenteditable="TRUE"></p><p id="b" contenteditable="plaintext-only"></p><p id="c" contenteditable="bogus"></p>',
      ['a', 'b']],
    ['an editor once, and again inside a non-editable part of it',
      '<div id="a" contenteditable><p id="b" contenteditable="true"></p><p contenteditable="false"><b id="c" contenteditable></b></p></div>',
      ['a', 'c']],
    ['buttons and fields inside an editor', '<div id="a" contenteditable><button id="b">b</button><input id="c"></div>', ['a', 'b', 'c']],
    ['the checked radio only', radio('a') + radio('b', 'checked') + radio('c'), ['b']],
    ['the first enabled radio when none is checked', radio('a', 'disabled') + radio('b') + radio('c'), ['b']],
    ['the first enabled radio when the checked one is disabled', radio('a') + radio('b', 'checked disabled'), ['a']],
    ['no radio when the checked one has a negative tabindex', radio('a') + radio('b', 'checked tabindex="-1"'), []],
    ['one radio per form', `<form>${radio('a', 'checked')}</form><form>${radio('b') + radio('c', 'checked')}</form>${radio('d')}`, ['a', 'c', 'd']],
    ['one radio per name', radio('a', 'checked') + radio('b', 'checked').replace('name="r"', 'name="s"'), ['a', 'b']],
    ['a control in a container with a negative tabindex', '<div tabindex="-1"><button id="a">x</button></div>', ['a']],
    ['no control marked aria-disabled', '<button id="a" aria-disabled="true">x</button><button id="b">x</button>', ['b']],
    ['every radio without a name', '<input type="radio" id="a" checked><input type="radio" id="b" name="">', ['a', 'b']],
  ])('counts %s', (_, html, ids) => {
    expect(stopsOf(html)).toEqual(ids);
  });

  it('passes over a checked radio the browser reports as not visible', () => {
    // jsdom has no checkVisibility, so the test supplies the browser's answer.
    const { modal } = openModal(radio('a') + radio('b', 'checked'));
    $('#b', modal).checkVisibility = () => false;
    expect(modal._tabStops()).toContain($('#a', modal));
  });
});
