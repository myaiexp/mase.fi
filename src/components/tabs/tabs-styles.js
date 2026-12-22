// Shadow stylesheet and template for <base-tabs>

import { shadowStyles } from '../shared/shadow-styles.js';
import { token } from '../shared/token-fallbacks.js';

export const tabsStyles = shadowStyles(`
  :host { display: block; }
  [role="tablist"] {
    display: flex;
    flex-direction: row;
    border-bottom: 1px solid ${token.borderColor};
    background: ${token.bgSurface};
    margin: 0;
    padding: 0;
    gap: 0;
  }
  button {
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    color: ${token.textDim};
    font-family: ${token.fontMono};
    font-size: 13px;
    padding: 6px 12px;
    cursor: pointer;
    border-radius: 0;
    outline: none;
    margin-bottom: -1px;
    transition: color 0.1s, border-color 0.1s;
  }
  button:hover:not(:disabled) {
    color: ${token.text};
  }
  button[aria-selected="true"] {
    color: ${token.accent};
    border-bottom-color: ${token.accent};
  }
  button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .panel-container {
    padding: 0;
  }
`);

export const tabsTemplate = document.createElement('template');
tabsTemplate.innerHTML = [
  '<div role="tablist"></div>',
  '<div class="panel-container"><slot></slot></div>',
].join('');
