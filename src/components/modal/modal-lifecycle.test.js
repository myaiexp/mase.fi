// @vitest-environment jsdom
// <base-modal> lifecycle: removing or moving an open dialog closes it, and it can be opened again
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createModal } from './modal-test-helpers.js';
import { trackDocumentListeners } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

const pressEscape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

describe('base-modal lifecycle', () => {
  it('disconnect removes the document keydown listener', () => {
    const listeners = trackDocumentListeners();
    const modal = createModal();
    modal.open();
    expect(listeners.live()).toEqual(['keydown']);

    modal.remove();
    const live = listeners.live();
    listeners.restore();
    expect(live).toEqual([]);
  });

  it('removed while open, it comes back closed and open() works with Escape again', () => {
    const modal = createModal();
    modal.open();
    modal.remove();
    expect(modal.isOpen).toBe(false);

    document.body.appendChild(modal);
    expect(modal.isOpen).toBe(false);
    expect(modal.hasAttribute('open')).toBe(false);

    modal.open();
    expect(modal.isOpen).toBe(true);
    pressEscape();
    expect(modal.isOpen).toBe(false);
  });

  it('moved to another parent while open, it closes and tells its owner once', () => {
    const modal = createModal();
    const onClose = vi.fn();
    modal.addEventListener('close', onClose);
    modal.open();

    const parent = document.createElement('div');
    document.body.appendChild(parent);
    parent.appendChild(modal);

    expect(modal.isOpen).toBe(false);
    expect(modal.hasAttribute('open')).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('removing a closed modal fires no close event', () => {
    const modal = createModal();
    const onClose = vi.fn();
    modal.addEventListener('close', onClose);
    modal.remove();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a close handler that removes the modal gets one close event', () => {
    const modal = createModal();
    const onClose = vi.fn(() => modal.remove());
    modal.addEventListener('close', onClose);
    modal.open();
    modal.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
