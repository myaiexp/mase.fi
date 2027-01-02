# Daily summary generation (claude -p) and reply cleaning, sourced by the writer
#
# Reads the caller's MAX_LINES, CLAUDE_BIN, CLAUDE_MODEL, CLAUDE_TIMEOUT, CLAUDE_CWD
# and SCRIPT_DIR (for daily-summary-prompt.txt).

# Keep the model's real summary lines and drop the noise. The prompt asks for one
# line per notable thread with nothing else, so per line: strip CR + a leading
# bullet/number marker + a wrapping pair of quotes/backticks, then drop blanks,
# obvious preamble/meta ("here are…", "N characters", trailing-colon lead-ins).
# Emit up to MAX_LINES survivors, in order. (Sonnet needs little scrubbing; this
# is a light net, not the heavy Hermes-era filter — no `<`/`>` rule, which used
# to wrongly nuke summaries containing an arrow like `a -> b`.)
clean_lines() {
    awk -v max="$MAX_LINES" '
    function trim(s) { sub(/^[[:space:]]+/, "", s); sub(/[[:space:]]+$/, "", s); return s }
    {
        line = $0
        gsub(/\r/, "", line); line = trim(line)
        sub(/^([0-9]+[.)]|[-*•—])[[:space:]]+/, "", line); line = trim(line)  # list marker
        if (line ~ /^".*"$/ || line ~ /^`.*`$/ || line ~ /^'\''.*'\''$/) line = trim(substr(line, 2, length(line) - 2))
        if (line == "") next
        low = tolower(line)
        if (low ~ /^(here (are|is)|these |output:|summary:|changes:|note:)/) next  # preamble
        # self-check meta: a count that stands alone or before punctuation. One that
        # goes on with a word is a change ("12 characters rebalanced").
        if (low ~ /^[0-9]+ (characters|lines?)[[:space:]]*([^[:alnum:][:space:]]|$)/) next
        if (line ~ /:[[:space:]]*$/) next              # trailing-colon lead-in
        # drop narration about the commits, the day, or the model itself, which
        # Sonnet occasionally prepends (two-lines-one-per-project, commits-are-
        # all-from-one-day, let-me-write-the-changelog) — the real changelog
        # lines that follow it survive.
        # Word edges use gawk \< \> — NOT \b (gawk \b is the backspace char).
        if (low ~ /^(one|two|three|four|five|six|seven|eight|nine|ten) lines?\>/) next
        if (low ~ /\<(all |the )?commits (are|were|show|span|look|appear)\>/) next
        if (low ~ /^today.?s (git )?(logs?|commits|work)\>/) next
        if (low ~ /^let me\>/) next
        if (low ~ /\<one per project\>/) next
        if (low ~ /\<from a single day\>/) next
        if (low ~ /\<appear to be\>/) next
        if (low ~ /\<distinct threads\>/) next
        # Asides that reached the public log: "Looking at the commits", "two
        # commits, no diffs shown — going by messages alone", "based on the two
        # most notable threads: …". Narrow on purpose: real lines mention diffs.
        if (low ~ /^looking at\>/) next
        if (low ~ /\<no diffs?\>/) next
        if (low ~ /\<going by (the )?(commit )?messages\>/) next
        if (low ~ /^based on (the )?([a-z0-9]+ )?(most notable|notable|commit|commits|messages|threads)\>/) next
        # drop conversational refusals / no-input replies: Claude Code sometimes
        # tries to read a repo instead of the provided commits and then bails.
        # The prompt makes these rare; this is the safety net.
        if (low ~ /\<no (commits?|work|git|changes?|actual)\>/) next
        if (low ~ /\<(in|from) your message\>/) next
        if (low ~ /^i (don.?t|do not|only|need|can.?t|cannot|see|notice|am )/) next
        if (low ~ /(could|can) you (paste|provide|share|clarify)/) next
        if (low ~ /^(please|paste|provide)\>/) next
        if (low ~ /^wait\>/) next
        if (low ~ /working director/) next
        if (low ~ /the user (only )?(supplied|provided|gave)/) next
        print line
        if (++n >= max) exit
    }
    '
}

# Drop every trailing " (fragment" that is still open, so a cut line does not end
# inside a parenthetical. A "(" before the last ")" counts as closed.
drop_open_paren() {
    local s="$1"
    while [[ "${s##*)}" == *" ("* ]]; do s="${s% (*}"; done
    printf '%s' "$s"
}

# A highlight list is short by design; clamp a rambling reply to 110 characters
# rather than dumping an over-long line on the homepage. Preferred cut: after the
# last whole list item, which reads as complete and gets no ellipsis. The separator
# is ", " so the comma in "1,200" is not one. When that keeps under half the limit
# (no comma, or only an early one), cut at a word and mark it with an ellipsis.
# Either cut drops a parenthetical it left open, under the same half-limit rule.
truncate_summary() {
    local s="$1" max=110
    if (( ${#s} <= max )); then printf '%s' "$s"; return; fi
    local min=$((max / 2)) head="${s:0:$max}" cut="" word
    if [[ "$head" == *", "* ]]; then cut="$(drop_open_paren "${head%, *}")"; fi
    if (( ${#cut} < min )); then
        word="${head% *}…"
        cut="$(drop_open_paren "$word")"
        if (( ${#cut} < min )); then cut="$word"; fi
    fi
    printf '%s' "$cut"
}

# drop_subject_echoes <project> <subjects> — drop each stdin line that is one of the
# newline-separated subjects, for commits the feed withholds. The prompt forbids a whole
# subject but asks for lowercase, so the comparison ignores case, punctuation, a leading
# "project:" and the "type(scope):" prefix. The prompt's fixed "maintenance" gives nothing
# away and always passes. ascii_downcase leaves letters outside A-Z alone, so the keys are
# compared by a case-insensitive regex, which folds them all; a key holds only letters,
# digits and spaces, so it needs no escaping. The subjects go to jq through a file
# descriptor: any account can read a process's arguments.
drop_subject_echoes() {
    jq -Rrn --arg project "$1" --rawfile subjects <(printf '%s' "$2") '
      def key: ascii_downcase | sub("^\\s+"; "") | ltrimstr(($project | ascii_downcase) + ":")
        | sub("^\\s*[a-z]+(\\([^)]*\\))?!?:"; "")
        | gsub("[^\\p{L}\\p{N}]+"; " ") | ltrimstr(" ") | rtrimstr(" ");
      ($subjects | split("\n") | map(key | select(. != "" and . != "maintenance"))) as $withheld
      | inputs | select(key as $line | any($withheld[]; . as $subject | $line | test("^(?:\($subject))$"; "i")) | not)
    '
}

# Summarize a project's day into 1..MAX_LINES legible lines via the Claude Code
# CLI (`claude -p`, Sonnet) in headless print mode. The model judges how many
# distinct notable threads the day held — most days are one line; a day that
# ships several separate things earns a line each. No tools are needed for pure
# text generation: `--tools ""` disables the default tool set (the `timeout`
# wrapper is only a duration backstop). Prints one cleaned+truncated summary
# per line. A non-zero exit, a timeout, or a reply that cleans to nothing is
# retried once, which absorbs most transient failures; after the second it
# prints nothing and returns 1: a commit count is not a changelog line, so the
# main loop posts no daily for that project and counts it for the alert.
# <withheld> is true when the commits' text must not be published: lines that repeat a
# subject are then dropped, before truncation could hide the match.
generate_summary() {
    local project="$1"
    local commits_text="$2"
    local withheld="$3"

    # "What did the developer do today" for a semi-technical reader — terse and
    # technical is fine, just legible. Output is one line per genuinely distinct
    # notable thread (default ONE line); internal churn rides as a trailing
    # mention or drops, since the raw commits live in the activity feed. The two
    # examples anchor the split: a maintenance day → one line; a two-feature day
    # → two lines. Char target is soft (Sonnet doesn't need Hermes-era clamping).
    # Instructions live in daily-summary-prompt.txt, shared with
    # estimate-backfill-tokens.py so the two can't drift.
    local system_prompt
    system_prompt="$(<"$SCRIPT_DIR/daily-summary-prompt.txt")"
    system_prompt="${system_prompt//@MAX_LINES@/$MAX_LINES}"
    local prompt="<commits>
${commits_text}
</commits>"

    # Strip Claude Code's ambient context down to the summarizer job:
    # --system-prompt replaces its default coding-agent prompt with ours,
    # --setting-sources "" skips user settings (SessionStart hooks) and
    # ~/.claude/CLAUDE.md, --strict-mcp-config drops claude.ai connector
    # instructions, --effort low stops multi-thousand-token thinking on a 3-line
    # job. (--bare would strip more but refuses OAuth, the only auth here.) Run
    # from the neutral CLAUDE_CWD so no repo CLAUDE.md leaks in either.
    # The prompt goes in on stdin: any account can read a process's arguments, and these
    # subjects may come from the owner-only commit store. `< <(…)` and not a pipe, where
    # pipefail would turn a printf that claude stopped reading into a failed call.
    # A failed or timed-out call counts as an empty reply whatever it printed: at its
    # usage limit claude says so on stdout. The `||` also keeps `set -e` from aborting
    # the whole run — this project gets no daily, the rest still get summarized.
    local attempt response lines=""
    for attempt in 1 2; do
        response=$(cd "$CLAUDE_CWD" && timeout -k 5 "$CLAUDE_TIMEOUT" "$CLAUDE_BIN" -p \
            --system-prompt "$system_prompt" --model "$CLAUDE_MODEL" --tools "" \
            --setting-sources "" --strict-mcp-config --effort low < <(printf '%s' "$prompt") 2>/dev/null) || response=""
        lines=$(printf '%s' "$response" | clean_lines)
        if [[ "$withheld" == true && -n "$lines" ]]; then
            # A failed check drops the whole reply; it must not publish an unchecked line.
            lines=$(printf '%s\n' "$lines" | drop_subject_echoes "$project" "$commits_text") || lines=""
        fi
        [[ -n "$lines" ]] && break
        # Journal each failure, so a day that needed the retry is visible too.
        echo "generate_summary: no usable claude reply for '${project}' (attempt ${attempt}/2)" >&2
    done

    if [[ -n "$lines" ]]; then
        local l
        while IFS= read -r l; do
            l="${l#"$project": }"   # drop a redundant leading "project:" the model sometimes adds
            truncate_summary "$l"; echo
        done <<< "$lines"
    else
        echo "generate_summary: no daily entry for '${project}'" >&2
        return 1
    fi
}
