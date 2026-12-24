// The elements a dialog renders, in Tab order, and which of them Tab stops on

const FOCUSABLE_SELECTORS = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
].join(', ');

/** @typedef {{ el: HTMLElement, stop: boolean }} TabEntry */

// The browser skips every negative tabindex on Tab, not only "-1".
/** @param {Element} el */
function hasNegativeTabindex(el) {
  return parseInt(el.getAttribute('tabindex') ?? '', 10) < 0;
}

// Whether `el` itself is a Tab stop, given that its ancestors are rendered.
// Visibility is read here and not in the walk because a visible child of a
// visibility:hidden parent does show. checkVisibility, where the engine has it,
// also covers content-visibility (the content of a closed <details>).
/** @param {HTMLElement & { disabled?: boolean }} el */
function isStop(el) {
  if (!el.matches(FOCUSABLE_SELECTORS)) return false;
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  if (hasNegativeTabindex(el)) return false;
  // Such a host hands focus to a control in its shadow root, which is the stop.
  if (el.shadowRoot?.delegatesFocus) return false;
  const { visibility } = getComputedStyle(el);
  if (visibility === 'hidden' || visibility === 'collapse') return false;
  return el.checkVisibility?.() !== false;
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
 * A nested <base-modal> is left out, because it traps Tab itself.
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
      if (child.localName === 'base-modal') continue;
      const el = /** @type {HTMLElement} */ (child);
      const shown = reachable && !el.hidden && getComputedStyle(el).display !== 'none';
      order.push({ el, stop: shown && isStop(el) });
      // A negative tabindex on a shadow host takes everything inside it out too.
      walk(el, shown && !(el.shadowRoot && hasNegativeTabindex(el)));
    }
  };
  walk(root, true);
  return order;
}

/**
 * The Tab stop that follows index `from` in the direction of travel, without wrapping.
 * @param {TabEntry[]} order
 * @param {number} from
 * @param {boolean} backwards
 * @returns {HTMLElement | undefined}
 */
export function nextStop(order, from, backwards) {
  return firstStop(backwards ? order.slice(0, from) : order.slice(from + 1), backwards);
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
