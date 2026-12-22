#!/usr/bin/env bash
# Reads showcase-extra.json, the one place a project's mase.fi channel name differs
# from its helm name, and resolves those channel aliases for the feed scripts.
#
# The client accepts either name in entry.project (buildRefToChannel in
# src/data-normalize.js), but helm knows only its own. It calls a name it has never
# heard of public and clear, so a script that asks helm about a project, or matches
# rows against helm's lists, has to translate the alias first. Sourced by
# updates-write.sh, so every writer has these functions.

# Beside this script, so a checkout uses its own copy. Overridable for tests.
SHOWCASE_EXTRA="${SHOWCASE_EXTRA:-$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/showcase-extra.json}"

# showcase_extras
#
#   Prints the extras array. A missing file means there are none. Anything other than
#   an array of rows with a slug and a channel returns 1: a list that cannot be read
#   must not pass for one without aliases.
showcase_extras() {
  if [[ ! -e "$SHOWCASE_EXTRA" ]]; then
    echo '[]'
    return 0
  fi
  jq -ces '
    def name: type == "string" and length > 0;
    if length == 1 and (.[0] | type == "array"
        and all(.[]; type == "object" and (.slug | name) and (.channel | name)))
    then .[0] else error("not an array of {slug, channel, ...} rows") end
  ' "$SHOWCASE_EXTRA" 2>/dev/null || {
    echo "cannot read the channel aliases in $SHOWCASE_EXTRA" >&2
    return 1
  }
}

# resolve_project_ref <name>
#
#   Prints the slug of the extra whose slug or channel is <name>, ignoring case, or
#   <name> unchanged when none matches. A slug match wins over a channel match, as in
#   the client. Returns 1 when the extras cannot be read.
resolve_project_ref() {
  local extras
  extras="$(showcase_extras)" || return 1
  jq -nr --arg name "$1" --argjson extras "$extras" '
    ($name | ascii_downcase) as $key
    | first(
        ($extras[] | select((.slug | ascii_downcase) == $key)),
        ($extras[] | select((.channel | ascii_downcase) == $key))
        | .slug
      ) // $name'
}

# with_channel_aliases <names>
#
#   <names> is a JSON array of lowercased project names. Prints it with both names of
#   every extra that has either one in it. Returns 1 when the extras cannot be read.
with_channel_aliases() {
  local extras
  extras="$(showcase_extras)" || return 1
  jq -nc --argjson names "$1" --argjson extras "$extras" '
    $names + [$extras[] | [.slug, .channel] | map(ascii_downcase)
              | select(any(.[]; IN($names[]))) | .[]]
    | unique'
}
