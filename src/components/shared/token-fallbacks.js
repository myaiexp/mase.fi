// The base.css tokens component stylesheets use, each with its fallback for pages without base.css

// Interpolate these instead of writing `var(--x, #hex)` in a component: the
// fallback only shows where a consumer never defines the token, so a drifted copy
// goes unseen. token-fallbacks.test.js pins each one to src/base/tokens.css and
// rejects a hand-written fallback in any other component file.
export const token = Object.freeze({
  bgSurface: 'var(--bg-surface, #131316)',
  bgRaised: 'var(--bg-raised, #18181c)',
  bgHover: 'var(--bg-hover, #27272a)',
  borderColor: 'var(--border-color, #27272a)',
  text: 'var(--text, #fafafa)',
  textDim: 'var(--text-dim, #a1a1aa)',
  textMuted: 'var(--text-muted, #52525b)',
  accent: 'var(--accent, #e8a308)',
  red: 'var(--red, #ef4444)',
  fontMono: "var(--font-mono, 'JetBrains Mono', 'Consolas', monospace)",
  textXs: 'var(--text-xs, 10px)',
  textSm: 'var(--text-sm, 11px)',
  space2: 'var(--space-2, 4px)',
});
