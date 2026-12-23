# Tokens — CSS variables

Every custom property in the design system, defined once on `:root` in `src/base/tokens.css`,
which the build inlines into the published `base.css` that every project links
(`<link rel="stylesheet" href="https://mase.fi/base.css">`). This is the canonical inventory;
components consume these — they never hardcode the underlying values. Override `--accent` (or
add project-local vars) after the link if a project needs it.

Aesthetic in one line: **AMOLED-true-black, zinc greys, one amber accent, monospace, square.**

## Surfaces

AMOLED-black page with three app-level surfaces plus a shared hover tint. Elevation is
structural, not shadow — see the **elevation** card for the overlay contract.

| Token | Value | Role |
|---|---|---|
| `--bg` | `#09090b` | Page background (AMOLED-true-black) |
| `--bg-surface` | `#131316` | Sticky headers, topbar, inline cards |
| `--bg-raised` | `#18181c` | Inputs, buttons, raised cards, popup menus, toasts |
| `--bg-hover` | `#27272a` | Any hover state — sits **on top of** whatever surface it's over |
| `--bg-overlay` | `#1f1f24` | Modal body — two steps above `--bg-raised` |
| `--bg-overlay-rim` | `#26262c` | Modal header/footer — one tick brighter than the body |

## Borders

1px dividers, not shadows; the one drop shadow is on popup menus (**elevation** card § Menu
surface). Modals escalate to `--border-overlay` so they don't bleed into the black.

| Token | Value | Role |
|---|---|---|
| `--border` | `#27272a` | Default 1px dividers, control borders, popup-menu perimeter |
| `--border-hover` | `#3f3f46` | Hover / focus border |
| `--border-overlay` | `#3f3f46` | Modal perimeter against pure black |
| `--border-color` | → `--border` | Alias consumed by `base-components.js` — don't redefine |

## Accent outlines

The focus ring and the `.flagged` edge are both `--accent` outlines, told apart by width
and side only — so `--ring-focus` stays wider than `--ring-flag` (`src/base-rings.test.js`
fails otherwise). See the **flagged** card.

| Token | Value | Role |
|---|---|---|
| `--ring-focus` | `2px` | Global `:focus-visible` outline, drawn 1px outside the edge |
| `--ring-flag` | `1px` | `.flagged` outline, drawn inset on the element's own edge |

## Foreground text

`--fg-*` is canonical. `--text*` are back-compat aliases pointing at the same values — both
are live and both appear across the fleet; prefer `--fg-*` in new code, but never assume a
consumer isn't using the alias.

| Token | Alias | Value | Role |
|---|---|---|---|
| `--fg-1` | `--text` | `#fafafa` | Primary — headings, key content |
| `--fg-2` | `--text-dim` | `#a1a1aa` | Secondary — body, dim labels |
| `--fg-3` | `--text-muted` | `#52525b` | Muted — timestamps, meta, placeholders |

## Accent (amber)

One accent for the whole system. `--accent-glow` is the accent's tint surface (used for
`.btn-primary`, `.label-accent`, active-row fills); it's the amber analog of a `--*-bg`.

| Token | Value | Role |
|---|---|---|
| `--accent` | `#e8a308` | Accent fills, focus ring, active state |
| `--accent-text` | `#e8a308` | Accent-colored text (same hue, separate token so text vs fill can diverge later) |
| `--accent-glow` | `color-mix(in srgb, var(--accent) 12%, transparent)` | Accent tint surface — primary-button bg, glow fills. Resolves to `rgba(232,163,8,0.12)` on the default amber and follows an `--accent` override on the root |

## Semantic palette

Roles, not decoration. `--green` means "success/working" — don't reach for it because you
want a green. Each maps to a fixed meaning across every project.

| Token | Value | Role |
|---|---|---|
| `--green` | `#22c55e` | Success, working, user prompts |
| `--red` | `#ef4444` | Error, danger, destructive |
| `--blue` | `#58a6ff` | Tools, info, links |
| `--cyan` | `#06b6d4` | Results, tokens, counts |
| `--orange` | `#d29922` | Warnings, pending, landmarks |
| `--purple` | `#bc8cff` | Agents, thinking, Kelo |

### Semantic surfaces (15% tint)

Pre-mixed fill tints for banners/badges. Each is `color-mix(in srgb, var(--x) 15%, transparent)`,
so a root override of `--green` (or any other source color) re-tints its surface. If you need a
tint that isn't listed, mix it at the point of use with the same expression rather than adding
a one-off token.

| Token | Value | Default resolved |
|---|---|---|
| `--green-bg` | `color-mix(in srgb, var(--green) 15%, transparent)` | `rgba(34,197,94,0.15)` |
| `--red-bg` | `color-mix(in srgb, var(--red) 15%, transparent)` | `rgba(239,68,68,0.15)` |
| `--orange-bg` | `color-mix(in srgb, var(--orange) 15%, transparent)` | `rgba(210,153,34,0.15)` |
| `--blue-bg` | `color-mix(in srgb, var(--blue) 15%, transparent)` | `rgba(88,166,255,0.15)` |
| `--purple-bg` | `color-mix(in srgb, var(--purple) 15%, transparent)` | `rgba(188,140,255,0.15)` |
| `--cyan-bg` | `color-mix(in srgb, var(--cyan) 15%, transparent)` | `rgba(6,182,212,0.15)` |

## Type

Monospace-only system. One family, five sizes, two line-heights.

| Token | Value | Role |
|---|---|---|
| `--font` | `'JetBrains Mono', 'Consolas', monospace` | The single system family |
| `--font-mono` | → `--font` | Alias — same stack, kept so the two can't drift |
| `--text-xs` | `10px` | Micro-caps, form labels, section headers |
| `--text-sm` | `11px` | Meta, badges, helper text, buttons |
| `--text-base` | `12px` | Body (the `body` default) |
| `--text-md` | `13px` | Subheads (`h2`) |
| `--text-lg` | `15px` | Headings (`h1`) |
| `--leading` | `1.4` | Default line-height |
| `--leading-tight` | `1.2` | Headings, dense rows |

One variable woff2 ships (`@font-face` `font-weight: 400 700`). 400, 500, 600, and 700 each
render from their own wght instance of that axis, with no synthesis (see **type-family**).

## Spacing (2 / 4 / 8 / 12 / 16 / 24)

Six steps. Roughly doubling, tuned for a dense monospace UI. Use these for padding, gap, and
margin — no raw pixel values.

| Token | Value |
|---|---|
| `--space-1` | `2px` |
| `--space-2` | `4px` |
| `--space-3` | `8px` |
| `--space-4` | `12px` |
| `--space-5` | `16px` |
| `--space-6` | `24px` |

## Motion & radii

| Token | Value | Role |
|---|---|---|
| `--transition` | `0.15s ease` | The one transition timing — hover, focus, color shifts |
| `--radius` | `0` | Corner radius — **intentionally zero. The system is square.** |

## Rules

- **Never use raw hex.** Every color resolves through a token. If the color you need isn't
  here, add it to `src/base/tokens.css` first — don't inline it.
- **Semantic tokens describe roles, not colors.** `--green` = success/working; don't use it
  for a decorative green. Same for the rest.
- **`--radius` is zero.** The system is square. Rounding in a component is a divergence —
  question it before shipping it.
- **`--bg-hover` is one value, additive.** Don't invent per-surface hover tints; this one
  sits on top of every layer and reads the same everywhere.
- **Prefer `--fg-*` in new code**, but treat `--text*` as live — consumers use both.
- **One-off tints mix at the call site.** Reach for `color-mix(...)` on an existing color
  var before adding a new `--*-bg` token.
