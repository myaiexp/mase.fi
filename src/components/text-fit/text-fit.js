// <base-text-fit> — pretext-based text truncation and optimal line breaking.
// Owns the custom-element lifecycle (observers, reflow, attribute handling) and
// rendering; the pure layout algorithms live in text-fit-layout.js.

/** @import { Prepared } from './text-fit-layout.js' */

import { DEFAULT_FONT, doPrepare, justifyLines, truncate, wrapOptimal } from './text-fit-layout.js';
import { onFontLoad } from '../../font-load.js';
import { mountShadow } from '../shared/mount-shadow.js';
import { shadowStyles } from '../shared/shadow-styles.js';

const styles = shadowStyles([
  '  :host { display: block; min-width: 0; max-width: 100%; overflow: hidden; }',
  '  #text { font: inherit; white-space: pre-wrap; overflow-wrap: break-word; }',
  '  .jl { display: block; white-space: nowrap; }',
].join('\n'));

const template = document.createElement('template');
// Template uses static literal HTML only (no user input)
template.innerHTML = '<span id="text"></span>';

// The width a ResizeObserver reports as contentRect.width, for a reflow it did not
// start. getBoundingClientRect() would be the border box, scaled by any transform.
// A host with no box has no used width: `auto` or a percentage, read as 0.
/** @param {CSSStyleDeclaration} cs */
function contentWidth(cs) {
  if (cs.display === 'none' || !cs.width.endsWith('px')) return 0;
  const width = parseFloat(cs.width);
  if (cs.boxSizing !== 'border-box') return width;
  const edges = [cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth];
  return edges.reduce((left, edge) => left - (parseFloat(edge) || 0), width);
}

let hyphenateWarned = false;
let unmeasurableWarned = false;

class BaseTextFit extends HTMLElement {
  static observedAttributes = ['lines', 'mode', 'hyphenate'];

  #fullText = '';
  /** @type {Prepared | null} */
  #prepared = null;
  #cachedFont = '';
  /** @type {ResizeObserver | null} */
  #resizeObs = null;
  /** @type {MutationObserver | null} */
  #mutationObs = null;
  #textEl;
  /** @type {(() => void) | null} */
  #stopFontLoad = null;
  // The title this element last wrote itself. A title attribute that still
  // equals it is ours to refresh; any other value came from the author.
  /** @type {string | null} */
  #ownTitle = null;

  constructor() {
    super();
    mountShadow(this, styles, template);
    this.#textEl = /** @type {HTMLElement} */ (
      /** @type {ShadowRoot} */ (this.shadowRoot).querySelector('#text'));
  }

  connectedCallback() {
    this.#fullText = this.textContent || '';
    this.#syncTitle();

    this.#resizeObs = new ResizeObserver((entries) => {
      this.#reflow(entries[0]?.contentRect?.width);
    });
    this.#resizeObs.observe(this);

    this.#mutationObs = new MutationObserver(() => {
      this.#fullText = this.textContent || '';
      this.#syncTitle();
      this.#prepared = null;
      this.#reflow();
    });
    this.#mutationObs.observe(this, { characterData: true, childList: true, subtree: true });

    this.#stopFontLoad = onFontLoad(() => {
      this.#prepared = null;
      this.#reflow();
    });

    // Paint synchronously on connect so the element never shows a blank frame
    // waiting for the async ResizeObserver callback. Costs one forced layout
    // (contentWidth); if width is 0 (not yet laid out) #reflow paints
    // the full text and the RO callback corrects it once a real size arrives.
    this.#reflow();
  }

  disconnectedCallback() {
    if (this.#resizeObs) {
      this.#resizeObs.disconnect();
      this.#resizeObs = null;
    }
    if (this.#mutationObs) {
      this.#mutationObs.disconnect();
      this.#mutationObs = null;
    }
    this.#stopFontLoad?.();
    this.#stopFontLoad = null;
    this.#prepared = null;
    this.#cachedFont = '';
  }

  /**
   * @param {string} name
   * @param {string | null} oldVal
   * @param {string | null} newVal
   */
  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (name === 'hyphenate' && newVal !== null && !hyphenateWarned) {
      hyphenateWarned = true;
      console.warn('<base-text-fit>: hyphenate attribute is a no-op stub. Pretext handles pre-existing soft hyphens but cannot insert them.');
    }
    this.#reflow();
  }

  // Mirror the full text into the tooltip, unless the author set their own.
  #syncTitle() {
    const title = this.getAttribute('title');
    if (title === null || title === this.#ownTitle) {
      this.title = this.#fullText;
      this.#ownTitle = this.#fullText;
    }
  }

  // The measured text, or null where pretext throws (no 2D canvas, or Thai and its like without Intl.Segmenter).
  /**
   * @param {string} font
   * @returns {Prepared | null}
   */
  #prepare(font) {
    try {
      return doPrepare(this.#fullText, font);
    } catch (err) {
      if (!unmeasurableWarned) {
        unmeasurableWarned = true;
        console.warn('<base-text-fit>: cannot measure text, showing it in full.', err);
      }
      return null;
    }
  }

  /** @param {number} [width] */
  #reflow(width) {
    if (!this.#fullText) {
      this.#textEl.textContent = '';
      return;
    }

    const cs = getComputedStyle(this);
    const font = cs.font || DEFAULT_FONT;
    let prepared = this.#prepared;
    if (font !== this.#cachedFont || !prepared) {
      this.#cachedFont = font;
      prepared = this.#prepared = this.#prepare(font);
    }

    const parsedLines = parseInt(this.getAttribute('lines') ?? '', 10);
    // 0 is unlimited for all three layout functions; a negative limit means the same.
    const lineLimit = Number.isFinite(parsedLines) ? Math.max(0, parsedLines) : 1;
    const mode = this.getAttribute('mode') || 'fit';
    const isFit = mode !== 'justify' && mode !== 'wrap';

    // A one-line fit must never wrap, even where pretext measures a hair
    // narrower than the browser paints. Any other limit needs the stylesheet's
    // pre-wrap, or the newlines between laid-out lines collapse into one row.
    this.#textEl.style.whiteSpace = isFit && lineLimit === 1 ? 'nowrap' : '';

    const maxWidth = width ?? contentWidth(cs);
    if (!prepared || maxWidth <= 0) {
      // Unmeasurable text stays unfitted, so let the browser collapse the markup's
      // whitespace and wrap: pre-wrap would paint it, and nowrap would cut the text off.
      if (!prepared) this.#textEl.style.whiteSpace = 'normal';
      this.#textEl.textContent = this.#fullText;
      return;
    }

    if (mode === 'justify') {
      this.#renderJustified(prepared, maxWidth, lineLimit);
    } else if (isFit) {
      this.#textEl.textContent = truncate(prepared, maxWidth, lineLimit);
    } else {
      this.#textEl.textContent = wrapOptimal(prepared, maxWidth, lineLimit);
    }
  }

  /**
   * @param {Prepared} prepared
   * @param {number} maxWidth
   * @param {number} lineLimit
   */
  #renderJustified(prepared, maxWidth, lineLimit) {
    const laidOut = justifyLines(prepared, maxWidth, lineLimit);
    this.#textEl.textContent = '';
    for (const line of laidOut) {
      const span = document.createElement('span');
      span.className = 'jl';
      span.textContent = line.text;
      if (line.wordSpacing !== undefined) {
        span.style.setProperty('word-spacing', `${line.wordSpacing}px`);
      }
      this.#textEl.appendChild(span);
    }
  }
}

customElements.define('base-text-fit', BaseTextFit);
