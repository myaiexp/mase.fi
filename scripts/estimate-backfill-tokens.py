#!/usr/bin/env python3
# Estimate the token count + cost of (re)backfilling mase.fi daily summaries.
#
# The daily-summary pipeline summarizes each multi-commit project-day with one
# `claude -p --model sonnet` call. `claude -p` is the full Claude Code CLI, so
# even trimmed (see generate_summary in daily-summary-generate.sh) each call carries
# some ambient context of its own beyond the summary prompt, plus cache
# write/read behaviour that depends on run spacing. So this tool measures both:
#
#   1. content-only (free): count_tokens on the actual summary prompts — the
#      raw-API lower bound, i.e. what the payload WE control costs.
#   2. claude -p actual (spends a little): run a stratified sample of real days
#      through `claude -p --output-format json` with the pipeline's own flags,
#      read the reported usage + total_cost_usd, then extrapolate across every
#      multi-commit day.
#
# Days come from the `log` entries (hot updates.json, the archive, the private commit store), grouped by
# date and project the way the pipeline groups them. The prompt is read from
# daily-summary-prompt.txt, the file generate_summary (daily-summary-generate.sh) reads.
#
# Usage: estimate-backfill-tokens.py [--sample N] [--calib N] [--no-empirical]

import argparse
import http.client
import json
import os
import subprocess
import tempfile
import urllib.request

UPDATES = os.environ.get("UPDATES_FILE", "/var/lib/mase-fi/updates.json")  # UPDATES_FILE_DEFAULT in updates-write.sh
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "/home/mase/.local/bin/claude")
CREDS = os.path.expanduser("~/.claude/.credentials.json")
# What `--model sonnet` resolves to (for count_tokens): modelUsage in a real reply, 2026-12-25.
MODEL = "claude-sonnet-5-6"
MAX_LINES = 3
# Its input price, USD per 1M tokens (platform.claude.com pricing page, 2026-12-25). The
# paid sample needs no price table: claude reports each call's cost.
PRICE_IN = 2.00

SCRIPT_DIR = os.path.dirname(os.path.realpath(__file__))
ARCHIVE = os.environ.get(
    "ARCHIVE_FILE", os.path.join(os.path.dirname(UPDATES), "updates-archive.json")
)
# Subjects of projects without a public repo; the feed has only their daily count.
COMMITS = os.environ.get("COMMITS_FILE", os.path.join(os.path.dirname(UPDATES), "commits.json"))
# Same trimming flags as generate_summary in daily-summary-generate.sh — keep in step.
CLAUDE_FLAGS = ["--model", "sonnet", "--tools", "", "--setting-sources", "",
                "--strict-mcp-config", "--effort", "low"]


def system_prompt():
    with open(os.path.join(SCRIPT_DIR, "daily-summary-prompt.txt")) as f:
        return f.read().rstrip("\n").replace("@MAX_LINES@", str(MAX_LINES))


def build_prompt(commits):
    return "<commits>\n" + "\n".join(commits) + "\n</commits>"


def load_logs(path):
    try:
        with open(path) as f:
            return [e for e in json.load(f).get("entries", []) if e.get("category") == "log" and not e.get("count")]
    except FileNotFoundError:
        return []


def load_days():
    groups = {}
    for e in load_logs(UPDATES) + load_logs(ARCHIVE) + load_logs(COMMITS):
        groups.setdefault((e["date"], e.get("project", "?")), []).append(e["text"])
    return sorted((d, p, c) for (d, p), c in groups.items() if len(c) > 1)


class TokenApiUnavailable(Exception):
    """No usable credentials, or count_tokens could not be reached or gave no count."""

    def __init__(self, cause):
        super().__init__(f"{type(cause).__name__}: {cause}")


def oauth_token():
    try:
        with open(CREDS) as f:
            return json.load(f)["claudeAiOauth"]["accessToken"]
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise TokenApiUnavailable(e) from e


def count_tokens(text, token, system=None):
    req_body = {"model": MODEL, "messages": [{"role": "user", "content": text}]}
    if system:
        req_body["system"] = system
    body = json.dumps(req_body).encode()
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages/count_tokens",
        data=body,
        headers={
            "authorization": f"Bearer {token}",
            "anthropic-version": "2023-06-01",
            "anthropic-beta": "oauth-2025-04-20",
            "content-type": "application/json",
        },
    )
    try:
        # URLError, HTTPError and timeouts are all OSError.
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)["input_tokens"]
    except (OSError, http.client.HTTPException, ValueError, KeyError) as e:
        raise TokenApiUnavailable(e) from e


BUCKETS = [(2, 4), (5, 9), (10, 19), (20, 39), (40, 10**9)]


def bucket_of(n):
    for i, (lo, hi) in enumerate(BUCKETS):
        if lo <= n <= hi:
            return i
    return len(BUCKETS) - 1


def stratified(days, per_bucket):
    # Deterministic even spread within each commit-count bucket (no RNG).
    picks = []
    for i in range(len(BUCKETS)):
        members = [d for d in days if bucket_of(len(d[2])) == i]
        if not members:
            continue
        k = min(per_bucket, len(members))
        step = max(1, len(members) // k)
        picks += members[::step][:k]
    return picks


def run_claude(commits):
    """One paid call's usage, or None when it failed or timed out."""
    prompt = build_prompt(commits)
    with tempfile.TemporaryDirectory() as neutral:
        try:
            p = subprocess.run(
                [CLAUDE_BIN, "-p", "--system-prompt", system_prompt(),
                 *CLAUDE_FLAGS, "--output-format", "json"],
                cwd=neutral,
                input=prompt,  # not an argument, which other accounts could read
                capture_output=True,
                text=True,
                timeout=180,
            )
        except subprocess.TimeoutExpired:
            return None
    if p.returncode != 0:
        return None
    try:
        arr = json.loads(p.stdout)
    except json.JSONDecodeError:
        return None
    result = next((x for x in arr if isinstance(x, dict) and x.get("type") == "result"), None)
    if not result:
        return None
    u = result.get("usage", {})
    return {
        "in": u.get("input_tokens", 0),
        "cache_read": u.get("cache_read_input_tokens", 0),
        "cache_write": u.get("cache_creation_input_tokens", 0),
        "out": u.get("output_tokens", 0),
        "cost": result.get("total_cost_usd", 0.0),
    }


def estimate_content(days, calib_per):
    """Input tokens of the prompts we control, from a tok/char ratio measured on a sample."""
    token = oauth_token()
    system = system_prompt()
    preamble = count_tokens("<commits>\n</commits>", token, system)
    ratios = []
    for _, _, commits in stratified(days, calib_per):
        prompt = build_prompt(commits)
        ratios.append((count_tokens(prompt, token, system) - preamble) / len(prompt))
    ratio = sum(ratios) / len(ratios)
    prompts_in = sum(int(len(build_prompt(c)) * ratio) for _, _, c in days)
    return {
        "preamble": preamble,
        "ratio": ratio,
        "sampled": len(ratios),
        "total_in": preamble * len(days) + prompts_in,
    }


def sample_calls(days, sample_per):
    """Run the stratified sample through `claude -p`; returns {bucket: [usage, ...]}."""
    per_bucket = {i: [] for i in range(len(BUCKETS))}
    for date, project, commits in stratified(days, sample_per):
        usage = run_claude(commits)
        print_sample(date, project, len(commits), usage)
        if usage:
            per_bucket[bucket_of(len(commits))].append(usage)
    return per_bucket


def extrapolate(days, per_bucket):
    """Each bucket's average call times its day count, summed.

    Returns (totals, covered): covered is how many days sit in a sampled bucket;
    the other days add nothing to the totals.
    """
    totals = {k: 0.0 for k in ["in", "cache_read", "cache_write", "out", "cost"]}
    covered = 0
    for bucket, samples in per_bucket.items():
        day_count = sum(1 for _, _, c in days if bucket_of(len(c)) == bucket)
        if not samples or day_count == 0:
            continue
        covered += day_count
        for k in totals:
            totals[k] += sum(s[k] for s in samples) / len(samples) * day_count
    return totals, covered


def print_content(estimate, n):
    preamble, total_in = estimate["preamble"], estimate["total_in"]
    print("── Content-only (raw-API lower bound, the payload we control) ──")
    print(f"  fixed preamble: {preamble} tokens/call  ({preamble * n:,} total)")
    print(f"  calibrated ratio: {estimate['ratio']:.3f} tok/char over {estimate['sampled']} sampled prompts")
    print(f"  total input tokens (prompt content): {total_in:,}")
    print(f"  → raw-API input cost @ ${PRICE_IN:.2f}/1M: ${total_in / 1e6 * PRICE_IN:.2f}\n")


def print_sample(date, project, commit_count, usage):
    label = f"  {date} {project:<18} {commit_count:>3}c  "
    if not usage:
        print(f"{label}(call failed — skipped)")
        return
    print(f"{label}in={usage['in']:>5} cw={usage['cache_write']:>6} cr={usage['cache_read']:>6} "
          f"out={usage['out']:>4}  ${usage['cost']:.4f}")


def print_totals(totals, covered, n):
    if covered == 0:
        print("\n  No successful samples — cannot extrapolate.")
        return
    grand = totals["in"] + totals["cache_read"] + totals["cache_write"] + totals["out"]
    print(f"\n── Estimated TOTAL for backfilling {n} days (extrapolated from samples) ──")
    print(f"  variable input (our prompts):   {int(totals['in']):>12,} tok")
    print(f"  cache reads (ambient context):  {int(totals['cache_read']):>12,} tok")
    print(f"  cache writes (ambient context): {int(totals['cache_write']):>12,} tok")
    print(f"  output (summaries + thinking):  {int(totals['out']):>12,} tok")
    print(f"  grand total tokens:             {int(grand):>12,} tok")
    print(f"  estimated cost (API-equivalent): ${totals['cost']:.2f}")
    if covered < n:
        print(f"  note: {covered}/{n} days had a sampled bucket; rest assumed 0 "
              f"(widen --sample for full coverage)")
    print("\n  Caveats: total_cost_usd is API-equivalent (a Max/subscription plan isn't")
    print("  billed per-token). Cache write/read split depends on run spacing — a tight")
    print("  sequential re-backfill warms the cache and costs less per call than cold/")
    print("  concurrent calls. Thinking output varies per call.")


def positive_int(text):
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError(f"must be at least 1, got {value}")
    return value


def parse_args():
    parser = argparse.ArgumentParser(
        description="Estimate the token count and cost of backfilling mase.fi daily summaries.")
    parser.add_argument("--sample", type=positive_int, default=3, metavar="N",
                        help="paid `claude -p` calls per commit-count bucket (default 3)")
    parser.add_argument("--calib", type=positive_int, default=3, metavar="N",
                        help="free count_tokens calls per commit-count bucket (default 3)")
    parser.add_argument("--no-empirical", action="store_true",
                        help="skip the paid `claude -p` sample")
    return parser.parse_args()


def main():
    args = parse_args()
    days = load_days()
    n = len(days)
    print(f"Backfill population: {n} multi-commit project-days, "
          f"{sum(len(c) for _, _, c in days)} commits total")
    print("(single-commit days are verbatim — no model call — and excluded)\n")
    if not days:
        print("Nothing to estimate.")
        return

    try:
        print_content(estimate_content(days, args.calib), n)
    except TokenApiUnavailable as e:
        print(f"  content estimate skipped ({e})\n")

    if args.no_empirical:
        return

    print(f"── Empirical: sampling real `claude -p` calls ({args.sample}/bucket) ──")
    print("  (each carries Claude Code's own ambient context; cache warms as we go)")
    totals, covered = extrapolate(days, sample_calls(days, args.sample))
    print_totals(totals, covered, n)


if __name__ == "__main__":
    main()
