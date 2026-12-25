// Shadow stylesheet and template for <base-modal>

import { shadowStyles } from '../shared/shadow-styles.js';
import { token } from '../shared/token-fallbacks.js';

export const modalStyles = shadowStyles(`
  :host {
    display: contents;
  }

  [data-backdrop] {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.6);
    z-index: 1000;
    align-items: center;
    justify-content: center;
    font-family: ${token.fontMono};
    font-size: 13px;
  }

  :host([open]) [data-backdrop] {
    display: flex;
  }

  [data-content] {
    position: relative;
    background: ${token.bgRaised};
    color: ${token.text};
    border: 1px solid ${token.borderColor};
    border-radius: 0;
    width: 100%;
    max-width: 500px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Focus only passes through an edge, so it takes no space and shows no ring. */
  [data-focus-edge] {
    position: absolute;
    outline: none;
  }

  [data-header] {
    padding: 12px 16px;
    border-bottom: 1px solid ${token.borderColor};
    background: ${token.bgSurface};
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  [data-body] {
    padding: 16px;
    overflow-y: auto;
    flex: 1;
  }

  [data-footer] {
    padding: 12px 16px;
    border-top: 1px solid ${token.borderColor};
    background: ${token.bgSurface};
    flex-shrink: 0;
  }

  button[data-close] {
    background: none;
    border: none;
    color: ${token.textMuted};
    cursor: pointer;
    font-family: ${token.fontMono};
    font-size: 13px;
    padding: 2px 6px;
    line-height: 1;
  }

  button[data-close]:hover {
    color: ${token.text};
  }
`);

export const modalTemplate = document.createElement('template');
modalTemplate.innerHTML = `
<div data-backdrop>
  <div data-content role="dialog" aria-modal="true" aria-labelledby="title">
    <span data-focus-edge="start" tabindex="0"></span>
    <div data-header>
      <slot name="header" id="title"></slot>
      <button data-close aria-label="Close">[x]</button>
    </div>
    <div data-body>
      <slot></slot>
    </div>
    <div data-footer>
      <slot name="footer"></slot>
    </div>
    <span data-focus-edge="end" tabindex="0"></span>
  </div>
</div>
`;
