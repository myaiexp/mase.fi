#!/usr/bin/env bash
# Reads helm's list of private projects, whose names must not be in the public feed.
#
# Sourced by mase-fi-purge-private, which removes published rows, and by
# mase-fi-projects, which must not publish them again.

PRIVATE_API="${PRIVATE_API:-http://localhost:9754/api/projects/private}"
# Seconds. Below UPDATES_LOCK_WAIT's 30s default: mase-fi-projects asks while it holds the
# updates lock, and a helm that never answers must not make the other writers give up.
PRIVATE_API_TIMEOUT="${PRIVATE_API_TIMEOUT:-20}"

# private_project_rows <error-label>
#
#   Prints the API's array of {name, source} rows. Returns 1, with the reason and
#   <error-label> on stderr, when helm cannot be reached or the reply has no array:
#   an unread list must not pass for one with nothing private in it.
private_project_rows() {
  local label="$1" body
  body="$(curl -fsS --max-time "$PRIVATE_API_TIMEOUT" "$PRIVATE_API" 2>/dev/null)" || {
    echo "private API unreachable — $label" >&2
    return 1
  }
  jq -ce '.private | if type == "array" then . else error("no private array") end' \
    <<< "$body" 2>/dev/null || {
    echo "private API reply has no private array — $label" >&2
    return 1
  }
}

# private_row_names <rows>
#
#   Prints the rows' names as a lowercased JSON array, leaving out any row without a
#   usable one.
private_row_names() {
  jq -c '[.[] | .name? | select(type == "string" and length > 0) | ascii_downcase] | unique' <<< "$1"
}
