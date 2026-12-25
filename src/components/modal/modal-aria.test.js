// @vitest-environment jsdom
// What <base-modal> tells a screen reader: the dialog role, that the page behind is
// unavailable, and the dialog's name
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createModal, focused, pressTab } from './modal-test-helpers.js';
import { $, $shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

/** @param {HTMLElement} modal */
const dialogOf = (modal) => $shadow('[role="dialog"]', modal);

/** The slot aria-labelledby points at. @param {HTMLElement} modal */
function namingSlot(modal) {
  const id = dialogOf(modal).getAttribute('aria-labelledby');
  return id && $shadow(`#${id}`, modal);
}

describe('base-modal dialog semantics', () => {
  it('the dialog box, not the backdrop, is a modal dialog', () => {
    const dialog = dialogOf(createModal());
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.matches('[data-content]')).toBe(true);
  });

  it('is named by the header slot, without the close button', () => {
    const modal = createModal('<h2 slot="header">Delete it?</h2>');
    const slot = /** @type {HTMLSlotElement} */ (namingSlot(modal));
    expect(slot.assignedElements()).toEqual([$('h2', modal)]);
    expect(slot.contains($shadow('[data-close]', modal))).toBe(false);
    expect(dialogOf(modal).hasAttribute('aria-label')).toBe(false);
  });

  it('a label attribute names it instead', () => {
    const modal = createModal('<h2 slot="header">Delete it?</h2>');
    modal.setAttribute('label', 'Delete the file');
    expect(dialogOf(modal).getAttribute('aria-label')).toBe('Delete the file');
    // aria-labelledby would win over aria-label
    expect(namingSlot(modal)).toBeNull();
  });

  it.each([
    ['removed', (/** @type {HTMLElement} */ modal) => modal.removeAttribute('label')],
    ['emptied', (/** @type {HTMLElement} */ modal) => modal.setAttribute('label', ' ')],
  ])('goes back to the header slot when the label is %s', (_how, clear) => {
    const modal = createModal();
    modal.setAttribute('label', 'Settings');
    clear(modal);
    expect(dialogOf(modal).hasAttribute('aria-label')).toBe(false);
    expect(namingSlot(modal)).not.toBeNull();
  });

  // The role makes a modal look like a dialog of the host page, which keeps its focus.
  it.each([
    ['a slotted control', (/** @type {HTMLElement} */ modal) => $('button', modal)],
    ['the [x] button', (/** @type {HTMLElement} */ modal) => $shadow('[data-close]', modal)],
  ])('the last opened modal still takes focus back from %s of one behind it', (_what, find) => {
    const behind = createModal('<button>behind</button><button>last</button>');
    const front = createModal('<button>front</button>');
    behind.open();
    front.open();
    find(behind).focus();
    expect(pressTab()).toBe(true);
    expect(focused()).toBe($shadow('[data-close]', front));
  });

  it('a dialog of the host page inside a modal behind it keeps focus', () => {
    const behind = createModal('<div role="dialog"><button>inner</button><button>last</button></div>');
    const front = createModal('<button>front</button>');
    behind.open();
    front.open();
    $('button', behind).focus();
    expect(pressTab()).toBe(false);
    expect(focused()).toBe($('button', behind));
  });
});
