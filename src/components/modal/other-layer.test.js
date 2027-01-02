// @vitest-environment jsdom
// inOtherLayer: which dialogs count as a layer of the host page that keeps its own focus
import { describe, it, expect, afterEach } from 'vitest';
import { inOtherLayer } from './other-layer.js';

afterEach(() => document.body.replaceChildren());

/** @param {string} tag @param {ParentNode & Node} [parent] */
function add(tag, parent = document.body) {
  const el = document.createElement(tag);
  parent.appendChild(el);
  return el;
}

/** A button in a role=dialog box in the shadow root of a new `tag` element. @param {string} tag */
function buttonInShadowDialog(tag) {
  const host = add(tag);
  const box = add('div', host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
  box.setAttribute('role', 'dialog');
  return add('button', box);
}

describe('inOtherLayer', () => {
  it("counts a dialog in another component's shadow root, but not a base-modal's own box", () => {
    const modal = add('div');
    expect(inOtherLayer(buttonInShadowDialog('other-dialog'), modal)).toBe(true);
    expect(inOtherLayer(buttonInShadowDialog('base-modal'), modal)).toBe(false);
  });

  it('does not count a dialog that the modal is in too', () => {
    const dialog = add('dialog');
    expect(inOtherLayer(add('button', dialog), add('div', dialog))).toBe(false);
  });

  it('is false when nothing has focus', () => {
    expect(inOtherLayer(null, add('div'))).toBe(false);
  });
});
