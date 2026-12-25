// @vitest-environment jsdom
// overlay-utils tests: outside-click and Escape close, deferred click attach, extra listeners, cleanup
import { describe, it, expect, afterEach, vi } from 'vitest';
import { addOverlayListeners, removeOverlayListeners } from './overlay-utils.js';
import { nextTask, press } from '../../dom-test-helpers.js';
/** @import { OverlayListener } from './overlay-utils.js' */
/** @typedef {{ close: import('vitest').Mock<() => void>, _overlayListeners?: OverlayListener[] | null }} FakeOverlay */

// A stand-in for an overlay component: the helper only ever touches `.close()`
// and the `._overlayListeners` storage slot.
/** @returns {FakeOverlay} */
function makeComponent() {
  return { close: vi.fn() };
}

function makeHost() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return host;
}

/** @type {FakeOverlay[]} */
let active = [];
/** @param {FakeOverlay} component */
function track(component) {
  active.push(component);
  return component;
}

afterEach(() => {
  // Detach anything still registered so listeners don't leak across tests.
  for (const c of active) removeOverlayListeners(c);
  active = [];
  document.body.textContent = '';
  vi.restoreAllMocks();
});

/** @param {EventTarget} target */
function clickOn(target) {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/** @param {string} key */
function keydown(key) {
  press(document, key);
}

describe('overlay-utils', () => {
  // --- Registration ---

  it('registers pointerdown + click + keydown on document and stores the descriptors', () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);

    expect(Array.isArray(c._overlayListeners)).toBe(true);
    const docListeners = (c._overlayListeners ?? []).filter((l) => l.target === document);
    const types = docListeners.map((l) => l.type);
    expect(types).toEqual(['pointerdown', 'click', 'keydown']);
  });

  // --- onClickOutside predicate drives close() ---

  it('calls component.close() on document click when onClickOutside returns true', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => true);
    await nextTask();

    clickOn(document.body);
    expect(c.close).toHaveBeenCalledTimes(1);
  });

  it('does NOT call component.close() on document click when onClickOutside returns false', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);
    await nextTask();

    clickOn(document.body);
    expect(c.close).not.toHaveBeenCalled();
  });

  it('closes on a click outside the component element but not on a click inside it', async () => {
    const host = makeHost();
    const inside = document.createElement('button');
    host.appendChild(inside);

    const c = track(makeComponent());
    addOverlayListeners(c, (e) => !host.contains(/** @type {Node} */ (e.target)));
    await nextTask();

    // Inside click — predicate false, stays open.
    clickOn(inside);
    expect(c.close).not.toHaveBeenCalled();

    // Outside click — predicate true, closes.
    clickOn(document.body);
    expect(c.close).toHaveBeenCalledTimes(1);
  });

  it('passes the click event to the onClickOutside predicate', async () => {
    const c = track(makeComponent());
    const predicate = vi.fn(/** @type {(e: Event) => boolean} */ (() => false));
    addOverlayListeners(c, predicate);
    await nextTask();

    clickOn(document.body);
    expect(predicate).toHaveBeenCalledTimes(1);
    expect(predicate.mock.calls[0][0]).toBeInstanceOf(Event);
  });

  it('defers the document click listener so the opening click cannot self-close', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => true);
    // A user's click runs microtasks between its listeners, so the click that
    // called open() reaches document after them. jsdom's click() does not.
    await Promise.resolve();

    clickOn(document.body);
    expect(c.close).not.toHaveBeenCalled();
  });

  it('does not attach the deferred click listener if closed before it runs', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => true);
    removeOverlayListeners(c); // close before the queued attach runs
    await nextTask();

    clickOn(document.body);
    expect(c.close).not.toHaveBeenCalled();
  });

  // --- A drag's click lands on the nearest common ancestor of press and release ---

  describe('a press inside the overlay', () => {
    /** @returns {Promise<{ c: FakeOverlay, inside: HTMLElement }>} */
    async function openOverlay() {
      const inside = makeHost();
      const c = track(makeComponent());
      addOverlayListeners(c, (e) => !e.composedPath().includes(inside));
      await nextTask();
      return { c, inside };
    }

    /** @param {EventTarget} target */
    const pressOn = (target) => target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    /** A click the pointer made: `detail` counts the presses. @param {EventTarget} target */
    const release = (target) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    it('released outside does not close', async () => {
      const { c, inside } = await openOverlay();
      pressOn(inside);
      release(document.body);
      expect(c.close).not.toHaveBeenCalled();
    });

    it('is seen even when its target stops the pointerdown', async () => {
      const { c, inside } = await openOverlay();
      inside.addEventListener('pointerdown', (e) => e.stopPropagation());
      pressOn(inside);
      release(document.body);
      expect(c.close).not.toHaveBeenCalled();
    });

    it('does not shield the next press, which is outside', async () => {
      const { c, inside } = await openOverlay();
      pressOn(inside);
      release(document.body);
      pressOn(document.body);
      release(document.body);
      expect(c.close).toHaveBeenCalledTimes(1);
    });

    it('that made no click does not shield a later keyboard or script click', async () => {
      const { c, inside } = await openOverlay();
      pressOn(inside); // a right-button press, or a drag out of the window
      clickOn(document.body); // detail 0
      expect(c.close).toHaveBeenCalledTimes(1);
    });
  });

  // --- Escape routes through the same lifecycle ---

  it('calls component.close() on Escape keydown', () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);

    keydown('Escape');
    expect(c.close).toHaveBeenCalledTimes(1);
  });

  it('does NOT close on non-Escape keys', () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);

    keydown('ArrowDown');
    keydown('Enter');
    keydown('a');
    expect(c.close).not.toHaveBeenCalled();
  });

  // --- extraListeners ---

  it('attaches extraListeners to their own targets and fires them', () => {
    const c = track(makeComponent());
    const onScroll = vi.fn();
    addOverlayListeners(c, () => false, [
      { target: window, type: 'scroll', handler: onScroll, options: { passive: true, capture: true } },
    ]);

    window.dispatchEvent(new Event('scroll'));
    expect(onScroll).toHaveBeenCalledTimes(1);
    // And the extra is recorded in the registry alongside the doc listeners.
    expect((c._overlayListeners ?? []).some((l) => l.target === window && l.type === 'scroll')).toBe(true);
  });

  it('detaches extraListeners with their original options on removal', () => {
    const c = track(makeComponent());
    const onScroll = vi.fn();
    const options = { passive: true, capture: true };
    const spy = vi.spyOn(window, 'removeEventListener');

    addOverlayListeners(c, () => false, [
      { target: window, type: 'scroll', handler: onScroll, options },
    ]);
    removeOverlayListeners(c);

    expect(spy).toHaveBeenCalledWith('scroll', onScroll, options);

    // After removal the extra no longer fires.
    onScroll.mockClear();
    window.dispatchEvent(new Event('scroll'));
    expect(onScroll).not.toHaveBeenCalled();
  });

  // --- Cleanup ---

  it('removeOverlayListeners detaches the click listener (no close after remove)', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => true);
    await nextTask(); // let the deferred click listener actually attach
    removeOverlayListeners(c);

    clickOn(document.body);
    expect(c.close).not.toHaveBeenCalled();
  });

  it('removeOverlayListeners detaches the keydown listener (no close after remove)', () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);
    removeOverlayListeners(c);

    keydown('Escape');
    expect(c.close).not.toHaveBeenCalled();
  });

  it('a second add detaches the previous batch instead of leaking it', async () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => true);
    await nextTask();
    addOverlayListeners(c, () => true);
    await nextTask();

    keydown('Escape');
    clickOn(document.body);
    // One live batch: one close per event, not two.
    expect(c.close).toHaveBeenCalledTimes(2);
  });

  it('removeOverlayListeners nulls the storage slot', () => {
    const c = track(makeComponent());
    addOverlayListeners(c, () => false);
    expect(c._overlayListeners).not.toBeNull();

    removeOverlayListeners(c);
    expect(c._overlayListeners).toBeNull();
  });

  it('removeOverlayListeners is a no-op when nothing was registered', () => {
    const c = makeComponent();
    expect(() => removeOverlayListeners(c)).not.toThrow();
    expect(c.close).not.toHaveBeenCalled();
  });
});
