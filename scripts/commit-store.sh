#!/usr/bin/env bash
# The private commit store: full commit subjects of projects whose repo is not public.
#
# Sourced after updates-write.sh by mase-fi-withhold-commits, which fills it, and
# mase-fi-daily-summary, which reads it. helm's scripts/log-commits-to-updates writes the
# same file and the same count rows with its own copy of COMMIT_STORE_JQ's rules: a
# change to a rule here is a change there. Contract: docs/content-pipeline.md
# § Withheld commit text.

# commit_store_settings — call after UPDATES_FILE is set. Beside the feed files, but not
# among nginx's exact-match locations, so it is not served.
commit_store_settings() {
  : "${UPDATES_FILE:?commit_store_settings: UPDATES_FILE must be set first}"
  COMMITS_FILE="${COMMITS_FILE:-$(dirname "$UPDATES_FILE")/commits.json}"
}

# commit_store_ready <file>
#
#   Creates the store owner-only when missing; replace_file keeps that mode afterwards.
#   Fails on one that exists but does not parse: it is the only copy of its text.
commit_store_ready() {
  if [[ ! -e "$1" ]]; then
    (umask 077 && printf '{"entries":[]}\n' > "$1") || return 1
  fi
  is_updates_json "$1" || {
    echo "$1 is not a valid {entries:[...]} commit store — nothing written" >&2
    return 1
  }
}

# repo_is_public <project>
#
#   0 when helm says a stranger can read the project's repo, 3 when not, 1 when it could
#   not tell. A channel alias is resolved first, as in feed_embargo_gate.
repo_is_public() {
  local project rc=0
  project="$(resolve_project_ref "$1")" || return 1
  timeout -k 5 "$HELM_TIMEOUT" "$HELM_BIN" project repo-public "$project" >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0|3) return "$rc" ;;
    *) return 1 ;;
  esac
}

# day_key       one string per project and day
# unique_commits a day's repeated subject counts once, as in the feed's compact
# day_counts    {day_key: number of commits} over deduplicated rows
# count_row(n)  the public stand-in for a day's n commits
# subject_keys  {key: true} per stored subject, for repeats_subject
# repeats_subject(keys) true for a daily row that is one of its project-day's subjects verbatim
# shellcheck disable=SC2034  # read by the scripts that source this file
COMMIT_STORE_JQ='
  def day_key: [.project, ((.date // "") | split("T")[0] // "")] | tojson;
  def unique_commits: unique_by([day_key, .text]);
  def day_counts: group_by(day_key) | map({key: (.[0] | day_key), value: length}) | from_entries;
  def count_row($n): {date, project, text: "\($n) commit\(if $n == 1 then "" else "s" end)", category: "log", count: $n};
  def subject_keys: map({key: ([day_key, .text] | tojson), value: true}) | from_entries;
  def repeats_subject($keys): .category == "daily" and $keys[[day_key, .summary] | tojson] == true;
'
