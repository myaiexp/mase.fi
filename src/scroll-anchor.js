// Hold a scroll container at its distance from the bottom across a content change

/**
 * Run `change` and put $el back at the distance from the bottom it had before.
 * What sits below the change stays where the reader sees it. `change` must leave
 * the content laid out, because the new scrollHeight is read as soon as it returns.
 * The position is set outright, never added to: the browser's own scroll anchoring
 * may have moved scrollTop during `change`, and adding the growth would count it twice.
 * @param {HTMLElement} $el
 * @param {() => void} change
 */
export function keepFromBottom($el, change) {
  const fromBottom = $el.scrollHeight - $el.scrollTop;
  change();
  $el.scrollTop = $el.scrollHeight - fromBottom;
}
