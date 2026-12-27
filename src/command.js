// Command input — slash-jump, ?-help, plain-text search; global / ? g-leader shortcuts.
import { navigate } from './channels.js';
import { entriesFor } from './data.js';
import { entryNow, parseEntryDate } from './dates.js';
import { buildCommands } from './slash-commands.js';
import { applySearch } from './command-search.js';
import { noticeLine } from './sys-notice.js';
import { createAutocomplete } from './command-complete.js';
/** @import { AppData } from './types.js' */
/** @import { Command, Match } from './command-complete.js' */

// Module state — everything below is set by initCommand, except the search.
/** @type {AppData} */
let data;
/** @type {Command[]} */
let commands = [];
/** @type {ReturnType<typeof createAutocomplete>} */
let autocomplete;
let searchTerm = '';
let searchMatches = 0;
/** @type {HTMLElement} */
let $cmd;
/** @type {HTMLInputElement} */
let $cmdInput;
/** @type {HTMLElement} */
let $cmdPrompt;
/** @type {HTMLElement} */
let $cmdHint;
/** @type {HTMLElement} */
let $feed;

// Run a feed search and remember the term so feed:relayout can re-apply it.
/** @param {string} term */
function search(term) {
  searchTerm = term.toLowerCase();
  searchMatches = applySearch($feed, searchTerm);
}

// What to say when no row matches. Only the rows in the feed are searched, so "no
// matches" is a claim about the channel only once the feed has them all: its top
// sentinel is there while older rows remain, a load notice when some could not load.
function noMatchesText() {
  if ($feed.querySelector('.feed-top-sentinel')) return 'no matches yet · scroll up for older';
  if ($feed.querySelector('.load-notice')) return 'no matches in loaded rows';
  return 'no matches';
}

// Say in the hint when the active search matches nothing: a dimmed feed with only
// "esc clear" reads as a broken channel.
function renderSearchHint() {
  const clear = `<kbd>esc</kbd> clear`;
  $cmdHint.innerHTML = searchMatches ? clear : `${noMatchesText()} · ${clear}`;
}

function updateMode() {
  const v = $cmdInput.value;
  $cmd.classList.remove('mode-slash', 'mode-search', 'mode-help');
  // A "/" jump or "?" help replaces the query in the input, so the search it
  // was showing ends here: otherwise the feed stays marked and dimmed under the
  // popup, and feed:relayout keeps re-applying a term nothing displays.
  if (searchTerm && /^[/?]/.test(v)) search('');
  if (v.startsWith('/')) {
    $cmd.classList.add('mode-slash');
    $cmdPrompt.textContent = '/';
    autocomplete.render(v.slice(1));
    $cmdHint.innerHTML = `<kbd>↑↓</kbd> pick <kbd>↵</kbd> jump <kbd>esc</kbd> cancel`;
  } else if (v.startsWith('?')) {
    $cmd.classList.add('mode-help');
    $cmdPrompt.textContent = '?';
    autocomplete.showHelp();
    $cmdHint.innerHTML = '';
  } else {
    $cmdPrompt.textContent = '>';
    autocomplete.hide();
    if (v.trim()) {
      $cmd.classList.add('mode-search');
      search(v.trim());
      renderSearchHint();
    } else {
      $cmdHint.innerHTML = '';
      search('');
    }
  }
}

// Empty the input, which also closes the popup and ends any search.
function clearInput() {
  $cmdInput.value = '';
  updateMode();
}

// Empty the input and leave it.
function resetInput() {
  clearInput();
  $cmdInput.blur();
}

// Focus the input with a mode character typed into it: "/" or "?".
/** @param {string} prefix */
function openWith(prefix) {
  $cmdInput.value = prefix;
  $cmdInput.focus();
  updateMode();
}

/** @param {Match} m */
function onChooseMatch(m) {
  if (m.kind === 'cmd') { runCommand(m.cmd); return; }
  // Not resetInput(): the channel switch starts before the input loses focus.
  clearInput();
  navigate(m.id);
  $cmdInput.blur();
}

// Append ephemeral IRC-style server-notice line(s) to the feed; the next
// channel render wipes them via replaceChildren.
/** @param {string | string[] | null | undefined} lines */
function notice(lines) {
  const arr = Array.isArray(lines) ? lines : [lines];
  for (const text of arr) {
    if (text == null) continue;
    $feed.appendChild(noticeLine(text));
  }
  $feed.scrollTop = $feed.scrollHeight;
}

function clearNotices() {
  $feed.querySelectorAll('.sys-notice').forEach(el => el.remove());
}

// Run a slash-command: print its returned line(s) as notices, then reset input.
/** @param {Command} cmd */
function runCommand(cmd) {
  const out = cmd.run();
  if (out != null) notice(out);
  resetInput();
}

// Relative label ('3m'/'2h'/'1d') for the autocomplete's last-seen column.
// Not project.lastActivity (an epoch-ms timestamp used for recency sort) —
// this walks entriesFor, which for project channels also excludes log entries.
/** @param {string} id */
function formatRelativeActivity(id) {
  const es = entriesFor(id, data);
  if (!es.length) return '—';
  const t = parseEntryDate(es[es.length - 1].date);
  const mins = Math.max(0, Math.round((entryNow() - t.getTime()) / 60000));
  if (mins < 60) return mins + 'm';
  if (mins < 1440) return Math.round(mins / 60) + 'h';
  return Math.round(mins / 1440) + 'd';
}

// Keys typed in the input: Escape leaves it; the rest act on an open popup.
/** @param {KeyboardEvent} e */
function onInputKeydown(e) {
  if (e.key === 'Escape') { resetInput(); return; }
  if (!autocomplete.isOpen()) return;
  // Arrow keys only move the highlight — moveSelection toggles classes + ARIA
  // without rebuilding the popup. Tab rewrites the input (a genuine mode change),
  // so it still re-renders via updateMode.
  if (e.key === 'ArrowDown') { e.preventDefault(); autocomplete.moveSelection(1); return; }
  if (e.key === 'ArrowUp')   { e.preventDefault(); autocomplete.moveSelection(-1); return; }
  if (e.key === 'Enter')     { e.preventDefault(); autocomplete.choose(); return; }
  if (e.key === 'Tab') {
    e.preventDefault();
    const m = autocomplete.selected();
    if (!m) return;
    $cmdInput.value = '/' + m.token;
    updateMode();
  }
}

// Page-wide keys: "/" to focus, "?" for help, "g h" / "g a" quick jumps.
function wireGlobalShortcuts() {
  // One timer owns the g window. Re-arming g or resolving the chord clears it,
  // so an earlier timeout cannot null `leader` inside a later window.
  /** @type {string | null} */
  let leader = null;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let leaderTimer = 0;
  const clearLeader = () => {
    leader = null;
    clearTimeout(leaderTimer);
    leaderTimer = 0;
  };
  window.addEventListener('keydown', e => {
    if (e.target === $cmdInput) return;
    if (e.target instanceof Element && e.target.matches('input, textarea')) return;
    // Browser shortcuts (Ctrl+A, Ctrl+G). Shift stays: "/" and "?" need it on many layouts.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/' || e.key === '?') {
      e.preventDefault();
      openWith(e.key);
      return;
    }
    if (e.key === 'g') {
      clearTimeout(leaderTimer);
      leader = 'g';
      leaderTimer = setTimeout(clearLeader, 900);
      return;
    }
    if (leader === 'g') {
      if (e.key === 'h') navigate('home');
      else if (e.key === 'a') navigate('activity');
      clearLeader();
    }
  });
}

/**
 * Wire the command input with mode switching, autocomplete popup, search, and global shortcuts.
 * @param {AppData} loadedData
 */
export function initCommand(loadedData) {
  data = loadedData;

  $cmd       = /** @type {HTMLElement} */ (document.getElementById('cmd'));
  $cmdInput  = /** @type {HTMLInputElement} */ (document.getElementById('cmd-input'));
  $cmdPrompt = /** @type {HTMLElement} */ (document.getElementById('cmd-prompt'));
  $cmdHint   = /** @type {HTMLElement} */ (document.getElementById('cmd-hint'));
  $feed      = /** @type {HTMLElement} */ (document.getElementById('feed'));

  autocomplete = createAutocomplete({
    getCommands: () => commands,
    formatRelativeActivity,
    onChoose: onChooseMatch,
  });
  autocomplete.bind($cmdInput, /** @type {HTMLElement} */ (document.getElementById('cmd-complete')));

  // Build the slash-command registry, wiring the side-effect hooks commands
  // need (search reset + notice teardown) without slash-commands.js touching the DOM.
  commands = buildCommands({
    data,
    clearSearch: () => { $cmdInput.value = ''; search(''); },
    clearNotices,
  });

  // Fires after a resize, a channel switch, or older rows being revealed. The
  // freshly laid rows carry no highlights and may match differently, so an
  // active search is re-applied and its hint recounted.
  $feed.addEventListener('feed:relayout', () => {
    if (!searchTerm) return;
    search(searchTerm);
    renderSearchHint();
  });
  // Fires when the feed has no older rows left to reveal. The rows are the same, so
  // only the hint changes.
  $feed.addEventListener('feed:end', () => {
    if (searchTerm) renderSearchHint();
  });

  $cmdInput.addEventListener('input', updateMode);
  $cmdInput.addEventListener('keydown', onInputKeydown);
  wireGlobalShortcuts();
}
