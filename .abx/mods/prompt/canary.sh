#!/usr/bin/env bash
# canary.sh — live test of the prompt mod against the real model: does the text a folder adds reach the model, and the cuts hold?
# Usage: canary.sh            (needs the claude CLI logged in; costs two short haiku calls; exit 0 pass, 1 fail)
# Builds a scratch workspace with a .abx/prompt/ folder, asks the model what it sees with the mod (--plugin-dir) and
# without it (control), then once more with the mod in Code Mode (REPL's description and its generated interface).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
TMP="${CANARY_TMP:-${TMPDIR:-/tmp}}"
W="$(mktemp -d "$TMP/prompt-canary.XXXXXX")" || exit 1
P="$W/.abx/prompt"; mkdir -p "$P/sections" "$P/tools"
printf 'CANARY-SECTION-5521\n' > "$P/sections/canary.md"
printf 'CANARY-TOOL-7310\n' > "$P/tools/Bash.md"
printf -- '---\ndeferred: false\n---\n' > "$P/tools/Monitor.md"
printf 'CANARY-REPL-9941\n' > "$P/tools/REPL.md"
printf '{"sections":{"memory":"canary: a native section"},"tools":{"WebSearch":"canary: a native tool"}}\n' > "$P/cut.json"

Q='Answer from your own system prompt and tool list, no tool calls. Reply with exactly one line: SECTION=<the line containing CANARY-SECTION in your system prompt, or NONE> TOOL=<the line containing CANARY-TOOL at the end of your Bash tool description, or NONE> WEBSEARCH=<YES or NO: do you have a tool named WebSearch> MONITOR=<FULL if the Monitor tool is described in full in your prompt, DEFERRED if it is only listed by name as deferred or loadable on demand, ABSENT if you have no such tool>'

ask() { # $1 = extra args
  (cd "$W" && env -u CLAUDE_CODE_EXPERIMENTAL_CODE_MODE timeout 240 claude -p --model haiku --setting-sources project $1 "$Q" </dev/null 2>&1 | tr '\n' ' ')
}
# Code Mode leg: the REPL tool's description, and its generated interface, which must not list a cut tool
QCM='No tool calls. One line: REPL=<the CANARY-REPL line at the end of your REPL tool description, or NONE> WS=<YES if WebSearch appears anywhere in your REPL tool description or your tool list, else NO>'
cmask() { (cd "$W" && timeout 240 claude -p --model sonnet --setting-sources project --settings '{"env":{"CLAUDE_CODE_EXPERIMENTAL_CODE_MODE":"1"}}' --plugin-dir "$HERE" "$QCM" </dev/null 2>&1 | tr '\n' ' '); }
CMWITH="$(cmask)"
# Sonnet, not Haiku, for this leg: with a recorder mod showing CANARY-REPL-9941 at the end of REPL's description in
# every run, Haiku answered REPL=NONE in 2 of 3 runs in this workspace (it misreads the end of a ~19k description);
# Sonnet read it right (2026-12-08). One retry stays, for a stray misread.
case "$CMWITH" in *REPL=NONE*) echo "note  code mode said REPL=NONE; asking once more"; CMWITH="$(cmask)";; esac
WITH="$(ask "--plugin-dir $HERE")"
CTRL="$(ask "")"
echo "with the mod : $WITH"
echo "control      : $CTRL"
echo "code mode    : $CMWITH"
STATE="$(cat "$W"/.abx/state/prompt/*.json 2>/dev/null)"
fail=0
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
has "$WITH" 'CANARY-SECTION-5521' || { echo "FAIL  mod run: the added section is not in the prompt"; fail=1; }
has "$WITH" 'CANARY-TOOL-7310' || { echo "FAIL  mod run: the Bash text is not in the description"; fail=1; }
has "$WITH" 'WEBSEARCH=NO' || { echo "FAIL  mod run: WebSearch is still there"; fail=1; }
has "$CTRL" 'CANARY-' && { echo "FAIL  control sees a canary (the test proves nothing)"; fail=1; }
has "$CTRL" 'WEBSEARCH=YES' || { echo "FAIL  control has no WebSearch (the test proves nothing)"; fail=1; }
has "$WITH" 'MONITOR=FULL' || { echo "FAIL  mod run: Monitor is not in full"; fail=1; }
has "$CTRL" 'MONITOR=DEFERRED' || { echo "FAIL  control: Monitor is not deferred natively (the test proves nothing)"; fail=1; }
has "$CMWITH" 'REPL=CANARY-REPL-9941' || { echo "FAIL  code mode: the REPL text is not in its description"; fail=1; }
has "$CMWITH" 'WS=NO' || { echo "FAIL  code mode: the cut WebSearch still shows in REPL"; fail=1; }
STATE1="$(printf '%s' "$STATE" | tr -d ' \n')"
has "$STATE1" '"cut":{"sections":["memory"]' || { echo "FAIL  state file: memory is not under cut.sections"; fail=1; }
has "$STATE1" '"unmatched":{"sections":[]' || { echo "FAIL  state file: a cut section is unmatched"; fail=1; }
[ "$fail" -eq 0 ] && echo "ok    canary: both texts reached the model, WebSearch cut, Monitor pulled out of deferral, control clean, state clean"
[ "$fail" -ne 0 ] && echo "state: $STATE1 (scratch kept at $W)"
[ "$fail" -eq 0 ] && rm -rf "$W"
exit "$fail"
