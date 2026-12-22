// <base-badge> — status/tag chip per design system (Recipes A & B)

import { mountShadow } from '../shared/mount-shadow.js';
import { shadowStyles } from '../shared/shadow-styles.js';
import { token } from '../shared/token-fallbacks.js';

const STATUS_VARIANTS = {
  running: { color: 'var(--green)',    tint: 8 },
  idle:    { color: 'var(--text-dim)', tint: 4 },
  queued:  { color: 'var(--orange)',   tint: 8 },
  error:   { color: 'var(--red)',      tint: 8 },
};

const TAG_VARIANTS = {
  feature:  { color: 'var(--blue)',     tint: 8 },
  security: { color: 'var(--red)',      tint: 8 },
  chore:    { color: 'var(--text-dim)', tint: 4 },
};

const styles = shadowStyles(`
  :host { display: inline-flex; vertical-align: middle; }
  span {
    display: inline-flex;
    align-items: center;
    gap: ${token.space2};
    height: 16px;
    padding: 0 6px;
    font-family: ${token.fontMono};
    font-size: ${token.textSm};
    font-weight: 500;
    line-height: 1;
    color: var(--bb-color, var(--text-dim, inherit));
    background: color-mix(in srgb, var(--bb-color, transparent) var(--bb-tint, 0%), transparent);
  }
  span.sm {
    height: 14px;
    font-size: ${token.textXs};
  }
  span.dot::before {
    content: "";
    width: 6px;
    height: 6px;
    background: currentColor;
    display: inline-block;
    flex-shrink: 0;
  }
`);

const template = document.createElement('template');
template.innerHTML = '<span><slot></slot></span>';

class BaseBadge extends HTMLElement {
  static observedAttributes = ['type', 'variant', 'color', 'size'];

  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. This component has no friend module, so every member is #.
  /** @type {HTMLSpanElement} */
  #span;

  constructor() {
    super();
    mountShadow(this, styles, template);
    this.#span = /** @type {HTMLSpanElement} */ (/** @type {ShadowRoot} */ (this.shadowRoot).querySelector('span'));
  }

  attributeChangedCallback() {
    this.#update();
  }

  #update() {
    const type = this.getAttribute('type') || 'tag';
    const variant = this.getAttribute('variant');
    const colorOverride = this.getAttribute('color');
    const size = this.getAttribute('size');

    /** @type {string | null} */
    let color = null;
    let tint = 8;

    if (colorOverride) {
      color = colorOverride;
    } else if (variant) {
      /** @type {Record<string, { color: string, tint: number } | undefined>} */
      const map = type === 'status' ? STATUS_VARIANTS : TAG_VARIANTS;
      const entry = map[variant];
      if (entry) {
        color = entry.color;
        tint = entry.tint;
      }
    }

    if (color) {
      this.style.setProperty('--bb-color', color);
      this.style.setProperty('--bb-tint', `${tint}%`);
    } else {
      this.style.removeProperty('--bb-color');
      this.style.removeProperty('--bb-tint');
    }

    this.#span.classList.toggle('dot', type === 'status');
    this.#span.classList.toggle('sm', size === 'sm');
  }
}

customElements.define('base-badge', BaseBadge);
