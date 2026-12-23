// Shared arrow-key index stepping for the overlay menus and base-tabs (wrap + skip disabled)

// Steps `idx` by `direction` (+1/-1) and wraps around the ends of a list of
// `len` items. Called by base-select, base-dropdown and nextEnabledIndex below,
// so the off-by-one edge handling lives in one tested place. Callers guarantee len > 0; an
// initial idx of -1 (nothing highlighted) lands on the first/last item.
/**
 * @param {number} idx
 * @param {number} direction
 * @param {number} len
 * @returns {number}
 */
export function wrapIndex(idx, direction, len) {
  let next = idx + direction;
  if (next < 0) next = len - 1;
  if (next >= len) next = 0;
  return next;
}

// Steps from `current` by `direction` (+1/-1), wrapping at the ends and skipping
// any index where `isDisabledAt(idx)` is truthy, returning the first enabled
// index reached. Bounded to a single lap so an all-disabled list terminates and
// returns -1 instead of spinning forever. Shared by base-context-menu (skip
// separators/disabled items) and base-tabs (skip disabled tabs) so the
// termination guarantee lives in one tested place. Callers pass len > 0.
/**
 * @param {number} current
 * @param {number} direction
 * @param {number} len
 * @param {(idx: number) => unknown} isDisabledAt
 * @returns {number}
 */
export function nextEnabledIndex(current, direction, len, isDisabledAt) {
  let idx = current;
  for (let step = 0; step < len; step++) {
    idx = wrapIndex(idx, direction, len);
    if (!isDisabledAt(idx)) return idx;
  }
  return -1;
}
