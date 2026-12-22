// Reads custom-property declarations out of a stylesheet, for the CSS invariant tests

/**
 * Every `--name: value;` declaration in the source, last-wins like the cascade.
 * @param {string} source
 * @returns {Map<string, string>}
 */
export function declarations(source) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const m of source.matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gim)) {
    out.set(m[1], m[2].trim());
  }
  return out;
}
