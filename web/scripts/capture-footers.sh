#!/bin/sh
# Records what each agent shows under its input box, in each mode its ⇧Tab steps through, as test
# screens for src/model/agent-footer. Run it after an agent updates, then `pnpm test`: a screen the
# reader no longer understands fails there, before the chat silently stops showing it.
#
#   sh web/scripts/capture-footers.sh [claude] [codex] [pi] [agy]     (all four by default)
#
# Needs herdr running and the agents installed and signed in. Each starts in an empty directory of
# its own, in a herdr workspace that is closed afterwards; nothing is sent to it but ⇧Tab, and Enter
# where it asks to trust the directory, which the agent remembers. CLAUDE_CMD, CODEX_CMD, PI_CMD
# and AGY_CMD start them (by default by their names), for one started another way, such as
# `cc_glm && claude`. Screens go to src/model/agent-footer/screens/<agent>-<version>-<step>.txt:
# only the lines the reader reads, paths taken out. Look them over before committing them.
#
# Claude Code's cycle is recorded with auto mode on and bypassing permissions not allowed: four
# modes. Elsewhere it stops where the cycle comes round again.

set -eu

out="$(cd "$(dirname "$0")/.." && pwd)/src/model/agent-footer/screens"
ws=''
dir=''

# The agent's command, the lines of its screen the reader reads, and the steps of its ⇧Tab cycle;
# pi's ⇧Tab changes its thinking level, not a mode, so it is read once.
command_of() {
  case "$1" in
    claude) echo "${CLAUDE_CMD:-claude}" ;;
    codex) echo "${CODEX_CMD:-codex}" ;;
    pi) echo "${PI_CMD:-pi}" ;;
    agy) echo "${AGY_CMD:-agy}" ;;
  esac
}
lines_of() {
  case "$1" in
    claude | agy) echo 1 ;;
    codex | pi) echo 2 ;;
  esac
}
steps_of() {
  case "$1" in
    claude | agy) echo 4 ;;
    codex) echo 2 ;;
    pi) echo 1 ;;
  esac
}

cleanup() {
  [ -n "$ws" ] && herdr workspace close "$ws" >/dev/null 2>&1 || true
  [ -n "$dir" ] && rm -rf "$dir"
  ws=''
  dir=''
}
trap cleanup EXIT
trap 'exit 130' INT TERM

screen() { herdr pane read "$ws:p1" --source visible; }
# Whether herdr sees the agent in the pane, rather than the shell it was started from.
running() { [ "$(herdr pane get "$ws:p1" | jq -r '.result.pane.agent // empty')" = "$1" ]; }

capture() {
  agent=$1
  version=$("$agent" --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -1) || true
  [ -n "$version" ] || { echo "$agent: no version found, skipped" >&2; return; }
  # As the agents show it, links resolved.
  dir=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/footer-capture.XXXXXX")" && pwd -P)
  ws=$(herdr workspace create --cwd "$dir" --label "footer-$agent" --no-focus | jq -r '.result.workspace.workspace_id // empty')
  [ -n "$ws" ] || { echo "$agent: herdr made no workspace" >&2; exit 1; }
  herdr pane run "$ws:p1" "$(command_of "$agent")"
  waited=0
  until running "$agent"; do
    [ "$waited" -lt 30 ] || { echo "$agent: did not start, skipped" >&2; cleanup; return; }
    sleep 1
    waited=$((waited + 1))
  done
  sleep 6
  # Trusting the directory: Codex offers it first, Claude Code second, after "No, exit".
  tries=0
  while [ "$tries" -lt 3 ] && screen | grep -qi 'trust'; do
    if screen | grep -q '❯ No, exit'; then
      herdr pane send-keys "$ws:p1" down
      sleep 1
    fi
    herdr pane send-keys "$ws:p1" enter
    sleep 6
    tries=$((tries + 1))
  done
  # A version recorded again is recorded whole: its cycle may be shorter this time.
  rm -f "$out/$agent-$version-"*.txt
  step=1
  first=''
  while [ "$step" -le "$(steps_of "$agent")" ]; do
    running "$agent" || { echo "$agent: quit at step $step" >&2; break; }
    shown=$(screen | sed -e 's/[[:space:]]*$//' -e "s#$dir#/tmp/footer-capture#g" \
      -e "s#$(basename "$dir")#footer-capture#g" -e "s#$HOME#~#g" | grep -v '^$' | tail -n "$(lines_of "$agent")")
    [ "$shown" != "$first" ] || break
    [ -n "$first" ] || first=$shown
    printf '%s\n' "$shown" >"$out/$agent-$version-$step.txt"
    herdr pane send-keys "$ws:p1" shift+tab
    sleep 2
    step=$((step + 1))
  done
  cleanup
  echo "$agent $version: $((step - 1)) screens"
}

for agent in ${*:-claude codex pi agy}; do
  [ -n "$(command_of "$agent")" ] || { echo "unknown agent: $agent" >&2; exit 2; }
done
mkdir -p "$out"
for agent in ${*:-claude codex pi agy}; do
  capture "$agent"
done
