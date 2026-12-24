// Hold a scroll container at its distance from the bottom across a content change

/**
 * Run `change` and put $el back at the distance from the bottom it had before.
 * What sits below the change stays where the reader sees it. `change` must leave
 * the content laid out, because the new scrollHeight is read as soon as it returns.
 * The position is set outright, never added to: the browser's own scroll anchoring
 * may have moved scrollTop during `change`, and adding the growth would count it twice.
 *
 * Pass `heightBefore` when $el's own height has just changed too. A resize keeps
 * scrollTop, so a shorter $el has lost rows at its bottom edge and a taller one has
 * gained some; the row that was at that edge before is put back there.
 * @param {HTMLElement} $el
 * @param {() => void} change
 * @param {number} [heightBefore] $el's clientHeight before it was resized
 */
export function keepFromBottom($el, change, heightBefore = $el.clientHeight) {
  const fromBottom = $el.scrollHeight - $el.scrollTop;
  // At the end there is no row to put back: growing $el there lowers scrollTop to the
  // new end. 1px of slack, because scrollTop can be fractional and the heights are not.
  const atEnd = fromBottom <= $el.clientHeight + 1;
  const heightLost = atEnd ? 0 : heightBefore - $el.clientHeight;
  change();
  $el.scrollTop = $el.scrollHeight - fromBottom + heightLost;
}
