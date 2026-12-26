#!/usr/bin/env bash
# Compaction transform for updates.json: strip commits[], archive old logs.
#
# Sourced by mase-fi-compact-updates, mase-fi-purge-private and
# mase-fi-withhold-commits after updates-write.sh, whose is_updates_json and
# write_updates_json this file calls.
# Compaction writes two files — the hot updates.json and updates-archive.json —
# so it runs compact_and_install under run_under_updates_lock rather than
# with_updates_lock's single-candidate read-modify-write.

# The archive a missing updates-archive.json stands for.
EMPTY_ARCHIVE_JSON='{"entries":[]}'

# compact_settings — call after UPDATES_FILE is set.
#
# Sets ARCHIVE_FILE (default: updates-archive.json beside UPDATES_FILE),
# LOG_HOT_DAYS (default 90; heat's 30d and the 28d sparkbar stay in-window) and
# TODAY (default: the Helsinki date), each overridable from the environment, and
# COMPACT_CUTOFF, the first day a log stays hot. mase-fi-purge-private and
# mase-fi-withhold-commits re-age logs as part of their compact, so all three
# writers read the window from here: separate copies of the 90 could drift and
# age logs at a different cutoff than the nightly compact.
compact_settings() {
  : "${UPDATES_FILE:?compact_settings: UPDATES_FILE must be set first}"
  ARCHIVE_FILE="${ARCHIVE_FILE:-$(dirname "$UPDATES_FILE")/updates-archive.json}"
  LOG_HOT_DAYS="${LOG_HOT_DAYS:-90}"
  TODAY="${TODAY:-$(TZ="Europe/Helsinki" date +%Y-%m-%d)}"
  COMPACT_CUTOFF="$(hot_cutoff "$TODAY" "$LOG_HOT_DAYS")" || return 1
}

# hot_cutoff <today YYYY-MM-DD> <days>
# First day that stays in the hot file. compact_settings calls this for
# every writer, so they all age logs on the same Helsinki date.
hot_cutoff() {
  TZ="Europe/Helsinki" date -d "${1:?hot_cutoff: today} - ${2:?hot_cutoff: days} days" +%Y-%m-%d
}

# compact_updates_json <hot_src> <archive_src> <hot_dst> <archive_dst> <cutoff>
#
# Pure transform (no lock, no install). Strips the unused `commits` array from
# every entry, moves `log` entries older than <cutoff> (YYYY-MM-DD) into the
# archive, and writes precomputed stats onto the hot object so the client can
# keep all-history totals after the retention cut (finding #8804).
# Logs with the same day, project, text and category are one commit here
# (log_key): the archive keeps one row and stats count one. Rows carry no commit
# hash, so a commit logged twice and two commits sharing a subject look alike;
# helm's log-commits-to-updates skips such a repeat before writing it, so in
# practice this only merges rows an interrupted run left in both files.
# An empty <cutoff> archives nothing: no string sorts below "", so every log —
# undated ones included — stays in the hot file.
# <archive_src> that is "" or missing is treated as {entries:[]}. One that exists
# but is not {entries:[...]} (is_updates_json) fails the compact: a torn or
# hand-edited archive (replace_file's in-place fallback for a read-only dir,
# an interrupted manual copy) still holds history, and treating it as empty would
# overwrite every archived log with only tonight's newly aged ones.
compact_updates_json() {
  local hot_src="$1" arch_src="$2" hot_dst="$3" arch_dst="$4" cutoff="$5"
  local arch_for_jq empty_arch="" combined=""
  if [[ -n "$arch_src" && -e "$arch_src" ]]; then
    if ! is_updates_json "$arch_src"; then
      echo "compact: $arch_src is not a valid {entries:[...]} archive — refusing to compact (it may hold archived history)" >&2
      return 1
    fi
    arch_for_jq="$arch_src"
  else
    empty_arch="$(mktemp)" || return 1
    printf '%s\n' "$EMPTY_ARCHIVE_JSON" > "$empty_arch"
    arch_for_jq="$empty_arch"
  fi
  combined="$(mktemp)" || { rm -f "$empty_arch"; return 1; }
  if ! jq --arg cutoff "$cutoff" --slurpfile arch "$arch_for_jq" '
    # "" | split("T") is [], so an undated entry must default back to "" — a
    # null day sorts below every cutoff and would age out even when cutoff is "".
    def entry_day: ((.date // "") | split("T")[0]) // "";
    # Stats key for a row. Object keys must be strings, so a missing or non-string
    # project counts under "" instead of failing the compact and the purge.
    def project_key: if (.project | type) == "string" then .project else "" end;
    # A count row ("12 commits", docs/content-pipeline.md § Withheld commit text) stands
    # for that many logs, and one project-day has one: its text is not part of its key,
    # and the largest wins if an interrupted run left two.
    def weight: if (.count | type) == "number" and .count > 0 then .count else 1 end;
    def commits: map(weight) | add // 0;
    def log_key: [(.date // ""), (.project // ""),
                  (if .count then 0 else (.text // .summary // "") end), (.category // "")];
    def merge_logs: sort_by(- weight) | unique_by(log_key);

    . as $root
    | ($arch[0].entries // []) as $prev_arch
    | (($root.entries // []) | map(del(.commits))) as $stripped
    | ($stripped | map(select(.category != "log" or (entry_day >= $cutoff)))) as $hot_entries
    | ($stripped | map(select(.category == "log" and (entry_day < $cutoff)))) as $aged
    | ($prev_arch + $aged | merge_logs) as $arch_entries
    | (($hot_entries | map(select(.category == "log"))) + $arch_entries | merge_logs) as $all_logs
    | {
        hot: (
          $root
          | .entries = $hot_entries
          | .stats = {
              totalCommits: ($all_logs | commits),
              totalEntries: (
                ($hot_entries | map(select(.category != "log")) | length)
                + ($all_logs | commits)
              ),
              logFirst: (($all_logs | map(entry_day) | map(select(length > 0)) | min) // null),
              logLast:  (($all_logs | map(entry_day) | map(select(length > 0)) | max) // null),
              commitsByProject: (
                $all_logs
                | group_by(project_key)
                | map({key: (.[0] | project_key), value: commits})
                | from_entries
              ),
              archive: (($arch_entries | length) > 0),
              archivedLogs: ($arch_entries | commits),
              archivedByProject: (
                $arch_entries
                | group_by(project_key)
                | map({key: (.[0] | project_key), value: commits})
                | from_entries
              )
            }
        ),
        archive: { entries: $arch_entries }
      }
  ' "$hot_src" > "$combined"; then
    rm -f "$empty_arch" "$combined"
    return 1
  fi
  if ! jq '.hot' "$combined" > "$hot_dst" || ! jq '.archive' "$combined" > "$arch_dst"; then
    rm -f "$empty_arch" "$combined"
    return 1
  fi
  rm -f "$empty_arch" "$combined"
}

# compact_and_install <hot> <archive> <cutoff> — caller holds the updates.json flock.
#
# Returns:
#   0  compacted: aged logs moved to the archive, hot file rewritten
#   3  degraded: <archive> is missing and cannot be created, so commits were
#      stripped and stats written but every log stays in the hot file
#   *  failed: see stderr. A failed run loses no log (install order below); any
#      run keeps one of several identical same-day rows (compact_updates_json).
#
# Installs through install_compacted (archive first, then hot; see there).
# An existing archive that cannot be parsed or written is a failure, not the
# degraded path: it may hold history that a hot-only rewrite would stop counting.
compact_and_install() {
  local hot="${1:?compact_and_install: hot file is required}"
  local arch="${2:?compact_and_install: archive file is required}"
  local cutoff="${3:?compact_and_install: cutoff is required}"
  local hot_tmp arch_tmp
  hot_tmp="$(mktemp)" || return 1
  arch_tmp="$(mktemp)" || { rm -f "$hot_tmp"; return 1; }

  local split=1
  if [[ ! -f "$arch" ]]; then
    if ! printf '%s\n' "$EMPTY_ARCHIVE_JSON" > "$arch" 2>/dev/null; then
      echo "compact: cannot create $arch — stripping commits, leaving logs in the hot file" >&2
      split=0
    fi
  fi

  if [[ "$split" -eq 0 ]]; then
    # No archive source and an empty cutoff: nothing ages out, so the archive
    # rows are empty and stats.archive comes out false — the client never
    # fetches the file we could not create.
    if ! compact_updates_json "$hot" "" "$hot_tmp" "$arch_tmp" ""; then
      rm -f "$hot_tmp" "$arch_tmp"
      return 1
    fi
    if ! write_updates_json "$hot_tmp" "$hot"; then
      rm -f "$hot_tmp" "$arch_tmp"
      return 1
    fi
    rm -f "$hot_tmp" "$arch_tmp"
    return 3
  fi

  local rc=0
  if ! compact_updates_json "$hot" "$arch" "$hot_tmp" "$arch_tmp" "$cutoff"; then
    rc=1
  elif ! install_compacted compact "$hot_tmp" "$arch_tmp" "$hot" "$arch"; then
    rc=1
  fi
  rm -f "$hot_tmp" "$arch_tmp"
  return "$rc"
}

# install_compacted <label> <hot_tmp> <arch_tmp> <hot> <arch>
#
# Installs a compact_updates_json output pair, archive first, then hot. The one
# place that order is written; compact_and_install, mase-fi-purge-private
# and mase-fi-withhold-commits install through here. <label> prefixes the stderr lines.
#
# Why archive first: a compact's archive write only adds rows and is idempotent
# (unique_by(log_key)), so if the hot install fails after it the aged logs sit
# in both files until the next run, and the client's loadArchive dedupes them.
# Hot first would strip them from updates.json before the archive held them,
# losing them for good if the archive install then failed. A purge's archive
# write only removes rows, so the same failure leaves the purged rows in the
# hot file until the next run, which removes them again. A withhold's text is in
# the commit store before this runs, so the same failure leaves that text in the
# hot file until the next run, which withholds it again. A missing <arch> is
# created; one that cannot be written fails, never a hot-only install.
install_compacted() {
  local label="$1" hot_tmp="$2" arch_tmp="$3" hot="$4" arch="$5"
  if ! write_updates_json "$arch_tmp" "$arch"; then
    echo "$label: archive install failed ($arch) — $hot left untouched" >&2
    return 1
  fi
  if ! write_updates_json "$hot_tmp" "$hot"; then
    echo "$label: archive updated but hot install failed ($hot) — rows this run moved or removed are still in the hot file until the next run" >&2
    return 1
  fi
}
