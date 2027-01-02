// Which tab <base-tabs> selects when its tabs or their attributes change

/** @param {HTMLElement} tabEl */
const isEnabled = (tabEl) => !tabEl.hasAttribute('disabled');
/** @param {HTMLElement} tabEl */
const isMarked = (tabEl) => tabEl.hasAttribute('active');

// The index to select: a tab marked `active` that is not on show yet (the tab on show
// carries the mark too once it was selected), else the one on show (or, if it is gone,
// the tab now at its index), else the first enabled tab. A disabled tab is passed over
// because its button cannot take focus, and as the only Tab stop it would make the
// tablist unreachable by keyboard. It is picked only when every tab is disabled.
/**
 * @param {HTMLElement[]} tabs
 * @param {HTMLElement | undefined} shownTab
 * @param {number} shownIndex the index `shownTab` had when it was selected
 * @returns {number}
 */
export function pickTabIndex(tabs, shownTab, shownIndex) {
  const shown = shownTab ? tabs.indexOf(shownTab) : -1;
  const current = shown !== -1 ? shown : Math.max(0, Math.min(shownIndex, tabs.length - 1));

  const newlyMarked = tabs.findIndex((el) => el !== shownTab && isMarked(el) && isEnabled(el));
  if (newlyMarked !== -1) return newlyMarked;
  if (tabs[current] && isEnabled(tabs[current])) return current;
  const firstEnabled = tabs.findIndex(isEnabled);
  if (firstEnabled !== -1) return firstEnabled;
  const markedDisabled = tabs.findIndex(isMarked);
  return markedDisabled !== -1 ? markedDisabled : current;
}

// The tabs that must lose `active` once the tab at `index` is selected, or the next update
// would take a leftover mark for a new one. A disabled tab keeps its mark, so enabling it
// selects it.
/**
 * @param {HTMLElement[]} tabs
 * @param {number} index
 * @returns {HTMLElement[]}
 */
export function staleMarks(tabs, index) {
  return tabs.filter((el, i) => i !== index && isMarked(el) && isEnabled(el));
}
