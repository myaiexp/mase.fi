# Alert + non-fatal compact wrapper sourced by mase-fi-daily-summary
#
# Reads the caller's NOTIFY_CMD, NOTIFY_TIMEOUT, UPDATES_FILE, TODAY, WORK_DIR and SCRIPT_DIR.

# Best-effort alert through `mase-notify` (helm's notify command; delivery, token
# handling and fallbacks live there). Spawned with argv, never a shell string.
# Isolated in a subshell so `set +e` and any failing command here can't propagate
# into the script's `set -e`; a non-zero exit is logged to stderr, never fatal.
# Time-boxed: on_exit calls this from the EXIT trap, so a hung notify would keep
# the run, and the timer that starts the next one, from ever finishing.
notify_send() (
  set +e
  timeout -k 5 "$NOTIFY_TIMEOUT" "$NOTIFY_CMD" "$1" "$2" >/dev/null 2>&1 \
    || echo "notify failed (non-fatal): $1" >&2
  exit 0
)

# Compact after every run, including skips (finding #8804). Non-fatal: a
# degraded or failed compact alerts, because on_exit never sees it. TODAY is
# passed so a midnight-crossing run compacts against the day it summarized.
run_compact() {
  local rc=0 err="$WORK_DIR/compact.err" why
  UPDATES_FILE="$UPDATES_FILE" TODAY="$TODAY" "$SCRIPT_DIR/mase-fi-compact-updates" 2>"$err" || rc=$?
  cat "$err" >&2
  why="$(<"$err")"
  case "$rc" in
    0) ;;
    3) notify_send "mase.fi compact degraded" \
         "${TODAY}: ${why:-log archive cannot be created} — commits stripped but logs kept in updates.json, which will keep growing" ;;
    *) echo "compact failed (non-fatal)" >&2
       notify_send "mase.fi compact FAILED (exit $rc)" \
         "${TODAY}: updates.json not compacted — ${why:-no stderr}. check: journalctl --user -u mase-fi-daily-summary" ;;
  esac
}
