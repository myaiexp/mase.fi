// The elements a dialog renders, in Tab order, and which of them Tab stops on

import { composedContains } from '../shared/composed-tree.js';

const EDITABLE = ':is([contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i])';
const RADIO = 'input[type="radio" i]';
const CONTROLS = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'details > summary:first-of-type',
  '[tabindex]',
].join(', ');

// Tab moves among the buttons of a player, and the document of an iframe, while the
// element itself stays document.activeElement.
const HOLDS_STOPS = 'iframe, audio[controls], video[controls]';

// `unsure`: not counted as a stop, but the browser may stop on it by rules of its own.
// `mapped`: an image whose map has links, where Firefox puts those links in Tab order.
/** @typedef {{ el: HTMLElement, stop: boolean, unsure: boolean, mapped: boolean }} TabEntry */

// The browser skips every negative tabindex on Tab, not only "-1".
/** @param {Element} el */
function hasNegativeTabindex(el) {
  return parseInt(el.getAttribute('tabindex') ?? '', 10) < 0;
}

// Visibility is read here and not in the walk because a visible child of a
// visibility:hidden parent does show. checkVisibility, where the engine has it,
// also covers content-visibility (the content of a closed <details>).
/** @param {Element} el */
function isVisible(el) {
  const { visibility } = getComputedStyle(el);
  if (visibility === 'hidden' || visibility === 'collapse') return false;
  return el.checkVisibility?.() !== false;
}

// Whether the content of `el` is editable, by the nearest contenteditable that says.
/** @param {Element | null} el */
function isEditable(el) {
  return el?.closest(`${EDITABLE}, [contenteditable="false" i]`)?.matches(EDITABLE) ?? false;
}

// Whether `el` is of a kind Tab stops on. An editor is one stop: an editable element
// inside it is not another. Links in an editor are not stops. Only Firefox skips a link
// in a non-editable part of the editor, but it is not counted either: a stop the
// browser skips lets focus out of the dialog, while a missing one is only passed over.
/** @param {Element} el */
function isTabStopKind(el) {
  if (el.matches('a[href]') && el.parentElement?.closest(EDITABLE)) return false;
  return el.matches(CONTROLS) || (el.matches(EDITABLE) && !isEditable(el.parentElement));
}

// Tab stops on one radio of a group (same name, form and tree): the checked one, or
// when none is checked the focused one, because Tab does not move within a group,
// else the first. A disabled or hidden radio does not count, checked or not.
// The whole tree is searched, since the checked one can be outside the dialog.
/** @param {HTMLInputElement} el */
function isStopOfItsGroup(el) {
  if (!el.name) return true;
  const root = /** @type {Document | ShadowRoot} */ (el.getRootNode());
  const group = [.../** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll(RADIO))]
    .filter((r) => r.name === el.name && r.form === el.form && !r.matches(':disabled') && isVisible(r));
  return el === (group.find((r) => r.checked) ?? group.find((r) => r === root.activeElement) ?? group[0]);
}

// Whether `el` itself is a Tab stop, given that its ancestors are rendered.
/** @param {HTMLElement} el */
function isStop(el) {
  if (!isTabStopKind(el)) return false;
  // :disabled and not el.disabled, which is false for a control in a disabled fieldset.
  if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return false;
  if (hasNegativeTabindex(el)) return false;
  // Such a host hands focus to a control in its shadow root, which is the stop.
  if (el.shadowRoot?.delegatesFocus) return false;
  if (!isVisible(el)) return false;
  return !el.matches(RADIO) || isStopOfItsGroup(/** @type {HTMLInputElement} */ (el));
}

/** @param {Element} el */
function isOverflowing(el) {
  const { overflowX, overflowY } = getComputedStyle(el);
  const scrolls = (/** @type {string} */ overflow) => overflow === 'auto' || overflow === 'scroll';
  return (scrolls(overflowY) && el.scrollHeight > el.clientHeight)
    || (scrolls(overflowX) && el.scrollWidth > el.clientWidth);
}

// Whether the browser may stop on `el` though isStop says no. Chrome, for one, skips a
// scroller that has a stop inside, and an area counts only on a rendered image.
/** @param {Element} el */
function isUnsure(el) {
  if (hasNegativeTabindex(el)) return false;
  if (isArea(el)) return true; // before isVisible: an area is never rendered itself
  if (!isVisible(el)) return false;
  return el.matches(HOLDS_STOPS) || el.matches('details:not(:has(> summary))') || isOverflowing(el);
}

/**
 * Whether `el` is a link of an image map. Firefox 154 does not move focus at all when Tab
 * goes to or from one that is slotted, so the trap has to move it.
 * @param {Element | null} el
 */
export function isArea(el) {
  return el?.matches('area[href]') ?? false;
}

// An image finds its map by name in its own tree, which for a slotted one is the page's.
/** @param {Element} el */
function hasLinkedMap(el) {
  const name = el.matches('img[usemap]') && el.getAttribute('usemap')?.replace(/^[^#]*#/, '');
  if (!name) return false;
  const maps = /** @type {Document | ShadowRoot} */ (el.getRootNode()).querySelectorAll('map');
  return [...maps].find((map) => map.name === name)?.querySelector('area[href]') != null;
}

/** Whether Tab can move inside `el` while it stays the focused element. @param {Element | null} el */
export function holdsStops(el) {
  return el?.matches(HOLDS_STOPS) ?? false;
}

// What `el` renders as its children: its shadow tree if it has one, and for a slot
// the assigned nodes, or its own fallback content when nothing is assigned.
/** @param {Element} el */
function renderedChildren(el) {
  if (el.shadowRoot) return el.shadowRoot.children;
  const slot = /** @type {HTMLSlotElement} */ (el);
  if (el.localName === 'slot' && slot.assignedNodes().length) return slot.assignedElements();
  return el.children;
}

/**
 * Every element under `root` in the order Tab visits them. Elements that are not
 * stops are listed too: focus can sit on one (a menu item with tabindex="-1", even
 * one whose menu has just closed), and its place decides which stops come next.
 * A nested <base-modal> is left out, because it traps Tab itself, and so are the
 * edges of the dialog, which only pass focus on.
 * @param {Element} root
 * @returns {TabEntry[]}
 */
export function tabOrder(root) {
  /** @type {TabEntry[]} */
  const order = [];
  /**
   * @param {Element} parent
   * @param {boolean} reachable
   */
  const walk = (parent, reachable) => {
    for (const child of renderedChildren(parent)) {
      if (child.localName === 'base-modal' || child.matches('[data-focus-edge]')) continue;
      const el = /** @type {HTMLElement} */ (child);
      const shown = reachable && !el.hidden && !el.hasAttribute('inert')
        && (el.localName === 'area' || getComputedStyle(el).display !== 'none');
      const stop = shown && isStop(el);
      order.push({ el, stop, unsure: shown && !stop && isUnsure(el), mapped: shown && hasLinkedMap(el) });
      // A negative tabindex on a shadow host takes everything inside it out too.
      walk(el, shown && !(el.shadowRoot && hasNegativeTabindex(el)));
    }
  };
  walk(root, true);
  return order;
}

/**
 * The entries Tab has yet to pass from index `from` in the direction of travel.
 * @param {TabEntry[]} order
 * @param {number} from
 * @param {boolean} backwards
 * @returns {TabEntry[]}
 */
export function entriesAhead(order, from, backwards) {
  return backwards ? order.slice(0, from) : order.slice(from + 1);
}

/**
 * The Tab stop that travel through `order` meets first: the last one when backwards.
 * @param {TabEntry[]} order
 * @param {boolean} backwards
 * @returns {HTMLElement | undefined}
 */
export function firstStop(order, backwards) {
  const stops = order.filter(({ stop }) => stop);
  return (backwards ? stops.at(-1) : stops[0])?.el;
}

/**
 * The focused element itself. document.activeElement stops at the outermost shadow
 * host, so follow activeElement down through each open shadow root.
 * @returns {Element | null}
 */
export function deepActiveElement() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** @param {TabEntry[]} order @param {boolean} backwards */
function candidates(order, backwards) {
  const found = order.filter(({ stop, unsure }) => stop || unsure);
  return backwards ? found.reverse() : found;
}

/**
 * The entry that travel through `order` meets first where the browser may stop.
 * @param {TabEntry[]} order
 * @param {boolean} backwards
 * @returns {TabEntry | undefined}
 */
export function firstCandidate(order, backwards) {
  return candidates(order, backwards)[0];
}

/**
 * Whether travel through `order` meets an image map first: a mapped image lies before the entry
 * that firstCandidate gives, or that entry is a link of one. Firefox 154 finds the links
 * of a slotted image next, wherever their map is, and then does not move focus at all.
 * @param {TabEntry[]} order
 * @param {boolean} backwards
 * @returns {boolean}
 */
export function meetsImageMap(order, backwards) {
  const travel = backwards ? [...order].reverse() : order;
  const next = travel.findIndex(({ stop, unsure }) => stop || unsure);
  if (next === -1) return false;
  return isArea(travel[next].el) || travel.slice(0, next).some(({ mapped }) => mapped);
}

/**
 * Focus the entry that travel through `order` meets first, trying the unsure ones too:
 * the browser refuses focus to one it does not stop on. Returns whether any took it.
 * @param {TabEntry[]} order
 * @param {boolean} backwards
 * @returns {boolean}
 */
export function focusFirst(order, backwards) {
  return candidates(order, backwards).some(({ el, stop }) => {
    el.focus();
    const active = deepActiveElement();
    // A stop may pass focus on to a part of itself. An unsure one may merely contain it.
    return active === el || (stop && composedContains(el, active));
  });
}
