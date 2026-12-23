# Elevation

On AMOLED-black bg (`#09090b`), a single-step surface bump is invisible. Elevation is
**structural** — each layer has a named role, and modals jump two steps plus a stronger
rim. `box-shadow` is not an elevation tool here: it doesn't render on pure black. The one
drop shadow in the system is on popup menus (§ Menu surface).

This card owns the **overlay contract** — which surface sits on which rung, the rim
escalation, the menu surface, and the backdrop scrim. The underlying token *values* are
owned by the **tokens** card (already on `:root` in `base.css`); the themeability of
surfaces is owned by the **themes** card. This card codifies how those tokens compose into
an overlay.

## The layers

The five surface tokens + hover all ship on `:root` in `base.css` (tokens card):

| Token | Value | Role |
|---|---|---|
| `--bg` | `#09090b` | Page background (AMOLED-true-black) |
| `--bg-surface` | `#131316` | Sticky headers, topbar, inline cards |
| `--bg-raised` | `#18181c` | Inputs, buttons, raised cards, popup menus, toasts |
| `--bg-hover` | `#27272a` | Any hover state (doesn't replace a surface; sits on top) |
| `--bg-overlay` | `#1f1f24` | **Modal body** — two steps above `--bg-raised` |
| `--bg-overlay-rim` | `#26262c` | Modal header/footer — one tick brighter than the body |

## Border escalation

Modals get a stronger perimeter so they don't bleed into the black. Popup menus
keep the default `--border`; a toast's perimeter is its type color at 40%. All three tokens
ship on `:root` (tokens card):

```css
--border:          #27272a;   /* default — 1px row dividers, menu perimeter */
--border-hover:    #3f3f46;   /* hover/focus */
--border-overlay:  #3f3f46;   /* modal perimeter */
```

## Modal contract (shipped in base.css)

The `<base-modal>` web component's shadow DOM reads `--bg-raised` (body), `--bg-surface`
(header/footer) and `--border-color` (perimeter + dividers). Left alone, that renders the
body at `--bg-raised` and the header/footer at the *darker* `--bg-surface` — inverted, and
a full step too dim for an overlay on pure black. `base.css` now re-points those three
tokens on the `base-modal` host so custom-property inheritance lifts the whole shadow tree
to the overlay rung:

```css
base-modal {
  --bg-raised:    var(--bg-overlay);       /* [data-content] body          */
  --bg-surface:   var(--bg-overlay-rim);   /* [data-header], [data-footer]  */
  --border-color: var(--border-overlay);   /* perimeter + dividers          */
}
```

Header/footer end up **one tick above** the body (`--bg-overlay-rim` over `--bg-overlay`),
not below it. The plain-CSS `.modal` box (no component) gets the same lift directly: body
on `--bg-overlay`, perimeter on `--border-overlay`.

This contract was proven in helm's `web/helm.css` first; this card lifts it into `base.css`
so **every** project that loads the sheet inherits an overlay-lifted modal, not just helm.

## Menu surface (shipped in base-components.js)

The popup menus of `<base-select>`, `<base-dropdown>` and `<base-context-menu>` share one
surface, `MENU_SURFACE_CSS` in `src/components/shared/menu-styles.js`. They do not take the
modal lift:

| Property | Value |
|---|---|
| Background | `--bg-raised` |
| Perimeter | 1px `--border-color` (→ `--border`) |
| Shadow | `0 4px 12px rgba(0,0,0,0.4)` |

A menu opens over app content with no scrim behind it, so the shadow darkens the rows it
covers around its edge. Over bare `--bg` the shadow is invisible and the border alone marks
the edge.

A menu placed inside a `<base-modal>` inherits the three tokens the modal re-points, so
there it renders on `--bg-overlay` with a `--border-overlay` perimeter.

## Backdrop

The overlay scrim (`.modal-backdrop`, and the component's `[data-backdrop]`) is a neutral
pure-black `rgba(0, 0, 0, 0.6)` — deliberately **not** a token. It darkens the whole app
uniformly and is theme-independent; a theme re-tints surfaces, never the scrim. It's the
second separation signal after the rim: on AMOLED, the rim defines the overlay's edge and
the scrim pushes the app behind it back.

## Theme interaction

The three overlay tokens are frozen hex on `:root`, so — like every un-re-declared token —
they **anchor to the AMOLED identity** under any `[data-theme]`. helm's `themes.css`
re-tints `--border`/`--border-hover` but not the overlay tokens, so a themed app still gets
true-AMOLED overlays. That's a defensible default (overlays read as the system's own
surface floating over a re-tinted app), consistent with the themes card holding `--bg`
constant as identity. A theme that *wants* themed modals re-declares the three overlay
tokens in its own sheet — the themes contract's "declare only the overridden subset."
Filed as an idea for helm's `themes.css` if Mase wants theme-tracking overlays.

## Rules

- **No drop shadows for elevation.** They don't render on pure-black and they're not our
  aesthetic. No rule in `base.css` sets `box-shadow`; keep it that way. The menu surface's
  shadow is the only exception, and a new popup menu interpolates `MENU_SURFACE_CSS`
  instead of writing its own.
- **Elevation is not a ramp.** There are exactly three app-level surfaces (`bg`,
  `bg-surface`, `bg-raised`) plus two overlay surfaces. Don't add intermediates.
- **Hover is additive**, not a replacement. `--bg-hover` sits on top of whatever the row's
  background is — it's one token, visibly the same in every layer. Don't invent per-surface
  hover tints.
- **The rim matters.** On pure-black, a surface with no perimeter bleeds into the void.
  Every overlay has a 1px one: `--border-overlay` on modals, `--border-color` on menus,
  the type color at 40% on toasts.
- **The backdrop is a scrim, not a surface.** Pure-black luminance, theme-independent, never
  tokenized.
