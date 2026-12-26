#!/usr/bin/env bash
# Shared lock + install for mase.fi's updates.json store, and the feed-embargo gate.
#
# Sourced by the mase.fi writers — mase-fi-update, mase-fi-daily-summary,
# mase-fi-projects, mase-fi-compact-updates, mase-fi-purge-private,
# mase-fi-withhold-commits. run_under_updates_lock owns the
# lock steps (open, flock, in-lock is_updates_json gate) and is the only place
# they are written; with_updates_lock adds the single-file read-modify-write on top;
# write_updates_json is the final validate + install step; sync_projects_json
# publishes the channel list as its own small file. Compaction's transform and
# two-file install live in updates-compact.sh, which mase-fi-compact-updates,
# mase-fi-purge-private and mase-fi-withhold-commits source after this file.
#
# Lock path is shared with helm/scripts/deploy's commit-logger. It stays at the
# well-known /tmp name so sudo -u mase (no XDG_RUNTIME_DIR) and a session deploy
# still serialize against each other; moving it to HOME/XDG would split the lock
# across invocation contexts. Defense is how we OPEN it: ensure_updates_lock
# uses O_NOFOLLOW so a co-tenant symlink is refused, then the subshell uses
# 9>> (O_APPEND, no truncate) rather than 9> (O_TRUNC). UPDATES_LOCK overrides
# the path for tests.

# showcase_extras, resolve_project_ref, with_channel_aliases.
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/showcase-extra.sh"

UPDATES_JSON_LOCK="${UPDATES_LOCK:-/tmp/mase-updates-json.lock}"
# Seconds run_under_updates_lock waits for a busy lock before it refuses.
UPDATES_LOCK_WAIT="${UPDATES_LOCK_WAIT:-30}"

# The store lives in a mase-owned dir outside the webroot, served at /updates.json,
# /updates-archive.json and /projects.json by nginx `alias` locations (sites-available/default). The
# webroot is www-data-owned, so a file there could only be rewritten in place;
# here replace_file's sibling-rename branch applies and readers never see a
# torn file (idea #2487). helm's scripts/log-commits-to-updates and deploy carry the
# same path.
UPDATES_FILE_DEFAULT=/var/lib/mase-fi/updates.json

# The helm CLI that answers the feed-embargo question. Absolute, like CLAUDE_BIN in
# mase-fi-daily-summary: a systemd user unit and `sudo -u mase` both run without
# ~/.local/bin on PATH. HELM_BIN overrides it for tests.
HELM_BIN="${HELM_BIN:-/home/mase/.local/bin/helm}"
# Seconds feed_embargo_gate waits for helm. A helm that accepts the call and never
# answers would otherwise hang the nightly writer, and on_exit's alert with it.
HELM_TIMEOUT="${HELM_TIMEOUT:-20}"

# feed_embargo_gate <project>
#
#   Nothing is written to the feed for a project that is private or whose repo root holds
#   a `.embargo` file still in force (docs/content-pipeline.md § Feed visibility and
#   embargo). helm owns the decision — it knows each project's visibility and where its
#   repo is — and answers through `helm project embargo <project>`'s exit code. Every
#   writer that takes a project name calls this before it writes. A channel alias is
#   resolved to its helm name first, because helm answers "clear" for a name it does
#   not know. A writer of entries asks again under the updates lock, right before the
#   write: a project made private after that has its purge wait for the lock and remove
#   the row, while a row written on an older answer would land after the purge.
#
#   Returns 0 ONLY when helm says the project is clear. 3 when it is embargoed or
#   private, with helm's line (which names the reason) on stderr. 1 when the question
#   could not be answered — helm down, missing, too old to know the verb, or silent
#   past HELM_TIMEOUT (timeout's 124/137) — because an unanswered question must not
#   publish.
#   timeout signals helm's whole process group, so a child still holding the
#   $(...) pipe cannot keep the substitution open.
feed_embargo_gate() {
  local project out rc=0
  project="$(resolve_project_ref "$1")" || {
    echo "cannot check the feed embargo for '$1' — not written" >&2
    return 1
  }
  out="$(timeout -k 5 "$HELM_TIMEOUT" "$HELM_BIN" project embargo "$project" 2>&1)" || rc=$?
  case "$rc" in
    0) return 0 ;;
    3) echo "Feed embargo — not written: $out" >&2
       return 3 ;;
    *) echo "cannot check the feed embargo for '$project' — not written ($out)" >&2
       return 1 ;;
  esac
}

# Create/open $UPDATES_JSON_LOCK with O_NOFOLLOW|O_APPEND|O_CREAT. Bash redirects
# cannot set O_NOFOLLOW, so a tiny python helper does the open;
# run_under_updates_lock then flocks the regular file via `) 9>>`. Fails loud if
# the path is a symlink, not owned by us, or otherwise unusable.
ensure_updates_lock() {
  python3 -c '
import os, stat, sys
path = sys.argv[1]
flags = os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW
try:
    fd = os.open(path, flags, 0o600)
except OSError as e:
    sys.stderr.write("updates.json lock open failed (%s): %s\n" % (path, e))
    sys.exit(1)
try:
    st = os.fstat(fd)
    if st.st_uid != os.geteuid():
        sys.stderr.write("updates.json lock not owned by this user (%s)\n" % path)
        sys.exit(1)
    if stat.S_IMODE(st.st_mode) & 0o077:
        os.fchmod(fd, 0o600)
except OSError as e:
    sys.stderr.write("updates.json lock open failed (%s): %s\n" % (path, e))
    sys.exit(1)
finally:
    os.close(fd)
' "$UPDATES_JSON_LOCK"
}

# is_updates_json <file>
#
#   True when <file> holds exactly one JSON document that is an object with an
#   `entries` array — the store's minimum shape. `jq empty` is not enough: it
#   exits 0 on a 0-byte file and on several concatenated documents, so a
#   transform that silently produced nothing would pass it and blank the store.
#   Slurping (-s) makes both cases fail the length check.
is_updates_json() {
  jq -se 'length == 1 and (.[0] | type == "object" and (.entries | type) == "array")' \
    "$1" >/dev/null 2>&1
}

# run_under_updates_lock <target> <error-label> <fn> [args...]
#
#   Runs `<fn> [args...]` while holding the updates.json flock, after checking
#   <target> is well-formed JSON. The one owner of ensure_updates_lock,
#   flock -w $UPDATES_LOCK_WAIT on fd 9, the in-lock is_updates_json gate, and the
#   9>> redirect (O_APPEND, never O_TRUNC) — every writer goes through here so the timeout,
#   the open flags, and the gate cannot drift between them.
#
#   Returns 1 with "<reason> — <error-label>" on stderr if the lock is
#   unusable, busy past UPDATES_LOCK_WAIT, or <target> is malformed (<fn> is not
#   called); otherwise returns <fn>'s status. <fn> runs in the locked subshell, so
#   variables it sets do not reach the caller.
run_under_updates_lock() {
  local target="$1" label="$2" fn="$3"
  shift 3
  if ! declare -F "$fn" >/dev/null 2>&1; then
    echo "run_under_updates_lock: '$fn' is not a function" >&2
    return 1
  fi
  ensure_updates_lock || {
    echo "updates.json lock unusable — $label" >&2
    return 1
  }
  (
    flock -w "$UPDATES_LOCK_WAIT" 9 || {
      echo "updates.json lock busy >${UPDATES_LOCK_WAIT}s — $label" >&2
      exit 1
    }
    if ! is_updates_json "$target"; then
      echo "$target is malformed JSON — $label" >&2
      exit 1
    fi
    "$fn" "$@"
  ) 9>>"$UPDATES_JSON_LOCK"
}

# with_updates_lock <target> <error-label> <transform-fn>
#
#   Locked read-modify-write of <target>. <transform-fn> is a bash function
#   invoked as `<transform-fn> <src> <dest>` and must write a JSON candidate
#   to <dest>. Return codes from the transform:
#     0  install dest via write_updates_json
#     2  skip (no write; success) — daily-summary's in-lock re-checks
#     3  refused (no write), returned to the caller as 3 — mase-fi-update's in-lock
#        feed_embargo_gate, whose own line on stderr already says why
#     *  fail (no write)
#
#   Locking and the validity gate come from run_under_updates_lock; this adds
#   mktemp/rm of the candidate and write_updates_json, so callers supply only
#   the transform.
with_updates_lock() {
  local target="$1" label="$2" transform="$3"
  if ! declare -F "$transform" >/dev/null 2>&1; then
    echo "with_updates_lock: '$transform' is not a function" >&2
    return 1
  fi
  run_under_updates_lock "$target" "$label" _updates_rmw "$target" "$label" "$transform"
}

# The body with_updates_lock runs under the lock: transform into a temp
# candidate, install it, remove it. Both calls sit in `||` so a failure is
# reported with the label instead of tripping a caller's set -e mid-cleanup.
_updates_rmw() {
  local target="$1" label="$2" transform="$3" tmp rc=0
  tmp="$(mktemp)" || return 1
  "$transform" "$target" "$tmp" || rc=$?
  if [[ $rc -eq 0 ]]; then
    write_updates_json "$tmp" "$target" || rc=1
  fi
  rm -f "$tmp"
  if [[ $rc -eq 0 || $rc -eq 2 ]]; then
    return 0
  fi
  [[ $rc -eq 3 ]] && return 3
  echo "failed to write $target — $label" >&2
  return 1
}

# write_updates_json <candidate_file> <target_file>
#
#   Validates <candidate_file> is well-formed JSON, then installs it over
#   <target_file> with replace_file. Returns non-zero WITHOUT touching the target
#   if the candidate is invalid, so a caller's `&&` chain / set -e aborts loudly
#   instead of shipping garbage.
write_updates_json() {
  local candidate="$1" target="$2"
  if ! is_updates_json "$candidate"; then
    echo "write_updates_json: candidate is malformed JSON — refusing to write $target" >&2
    return 1
  fi
  replace_file "$candidate" "$target"
}

# replace_file <candidate_file> <target_file>
#
#   Replaces <target_file> with the candidate's bytes as atomically as the target
#   directory's permissions allow. Keeps the target's mode; a new file gets 644, so
#   nginx can read it. The caller validates the content.
#
#     - dir writable  -> sibling mktemp + mv (rename(2)): tearless for readers,
#                        an nginx GET always sees the whole old or whole new file.
#                        -T, so a directory at the target path is an error and not
#                        a place to move the file into.
#     - dir read-only -> in-place cp (needs only file-write). nginx can briefly
#                        read a partial file during the copy. Production's store
#                        dir (UPDATES_FILE_DEFAULT) is writable, so prod takes the
#                        rename branch; this one runs only for a target pointed at
#                        a read-only dir.
replace_file() {
  local candidate="$1" target="$2" dir
  dir="$(dirname "$target")"
  if [[ -w "$dir" ]]; then
    local sib mode
    mode="$(stat -c '%a' "$target" 2>/dev/null || echo 644)"
    sib="$(mktemp "$dir/.updates.XXXXXX")" || return 1
    if cp "$candidate" "$sib" && chmod "$mode" "$sib" && mv -fT "$sib" "$target"; then
      return 0
    fi
    rm -f "$sib"
    return 1
  fi
  cp "$candidate" "$target"
}

# sync_projects_json <updates_file>
#
#   Rewrites projects.json beside <updates_file> as {"projects": <its .projects>},
#   served at /projects.json. The 404 page needs only the channel list, and the
#   feed is megabytes. Every script that changes .projects calls this once its own
#   install succeeded. It takes the lock and re-reads the installed file, so the
#   list cannot be older than the feed it came from, and a call with nothing
#   changed repairs a copy an earlier failed run left stale.
sync_projects_json() {
  run_under_updates_lock "$1" "projects.json not refreshed" _install_projects_json "$1"
}

_install_projects_json() {
  local src="$1" target tmp rc=0
  target="$(dirname "$src")/projects.json"
  tmp="$(mktemp)" || return 1
  { jq -c '{projects: (.projects // [])}' "$src" > "$tmp" && replace_file "$tmp" "$target"; } || rc=1
  rm -f "$tmp"
  [[ "$rc" -eq 0 ]] || echo "failed to write $target" >&2
  return "$rc"
}
