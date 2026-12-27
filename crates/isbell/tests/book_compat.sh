#!/usr/bin/env bash
# Whether the last release still works with what this isbell writes, for a machine to go back to it:
# this isbell writes every book and config.toml, the last release reads and changes them, and this
# one reads them again, with nothing lost.
#
#   book_compat.sh <the last release's isbell> <this isbell>
#
# A release that adds to the books, or a command that fills them, adds it to `fill`. When the last
# release refuses a file: it cannot read a value it does not know (a state, a kind, a version), nor
# a text or list longer than it allows. Release what reads it first, and what writes it after that.
set -euo pipefail

[ $# = 2 ] || { sed -n '2,12s/^# \{0,1\}//p' "$0" >&2; exit 2; }
old=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
new=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")

cmp -s "$old" "$new" && { echo "FAIL: the two are the same isbell" >&2; exit 1; }

# A home of its own, and nothing of this machine's: no herdr, no agent, no relay.
root=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$root"' EXIT
books=$root/.isbell
config=$root/config/config.toml
mkdir "$root/config" "$root/work"
cd "$root/work"
# Session s2 is pi's, the only one with a file of its own; the others are Claude's.
# A command refused ends the (sub)shell: `set -e` would not, inside `if` and `||`.
as() { # <session> <isbell> <argument>…
  local session=$1
  shift
  local caller=()
  case $session in
    '') ;;
    s2) caller=(PI_SESSION_ID=s2 PI_SESSION_FILE="$root/s2.jsonl" HERDR_PANE_ID=w1:p2) ;;
    *) caller=(CLAUDE_CODE_SESSION_ID="$session" CLAUDE_CONFIG_DIR="$root/claude" HERDR_PANE_ID=w1:p1) ;;
  esac
  env -i HOME="$root" PATH=/usr/bin:/bin ISBELL_CONFIG_DIR="$root/config" RUST_LOG=off \
    ISBELL_HERDR_BIN=/nonexistent ${caller[@]+"${caller[@]}"} "$@" ||
    { echo "refused: isbell ${*:2}" >&2; exit 1; }
}

fail() { echo "FAIL: $*" >&2; exit 1; }

fill() { # <isbell>
  as s1 "$1" role name Ada
  as s2 "$1" role name Bob
  as s2 "$1" role join Ada
  as s1 "$1" goal add Ship --outcome Shipped --text Why --link "project:$root/work" \
    --due 2026-11-28 --period 2026-W48
  as s1 "$1" goal add Try --outcome Tried --parent 1
  as s1 "$1" goal update 2 --title "Try it" --state "done"
  # T1 has every kind of activity, T1 and T3 every field; the others the other states.
  as s1 "$1" task add Build --goal 1 --state backlog --outcome Built --text How \
    --link "file:$root/work" --owner Ada --priority P0 --due 2026-11-28 \
    --choice "Go :: Go on" --choice Stop
  as s1 "$1" task claim 1
  as s2 "$1" task note 1 "Half way"
  as '' "$1" task update 1 --owner Bob --title "Build it" --priority P1 --due ''
  as s1 "$1" task add Later --goal 1 --state backlog
  as s1 "$1" task add Next --goal 1 --owner @user --due 2026-11-28
  as s1 "$1" task add Look --goal 1
  as s1 "$1" task update 4 --state review
  as s1 "$1" task add Over --goal 1
  as s1 "$1" task update 5 --state "done"
  as s1 "$1" task add "Not so" --goal 2
  as s1 "$1" task update 6 --state dropped
  as s1 "$1" task archive 5
  as s1 "$1" goal archive 2
  as s1 "$1" message send "It is ready" --title "Merge?" --kind ask \
    --link "file:$root/work" --choice "Merge :: Merge it" --choice Wait
  as s1 "$1" message send --title Failed --kind warn --task 1
  as s1 "$1" message send --title Released --kind "done"
  as '' "$1" message send --title Hi --kind info
  as s2 "$1" message update 1 Yes
}

# Every file, by the commands that read it.
read_all() { # <isbell>
  as s1 "$1" goal list --all
  as s1 "$1" goal show 1
  as s1 "$1" task list --all
  for id in $(jq -r '.tasks[].id' "$books/goals.json"); do as s1 "$1" task show "$id"; done
  as s1 "$1" archive list
  as s1 "$1" message list
  as s1 "$1" role list
}

change_all() { # <isbell>; only adds, so that all there was must still be there
  as s3 "$1" role name Cy
  as s3 "$1" role join Bob
  as s3 "$1" goal add More --outcome "More of it"
  as s3 "$1" task add Extra --goal 1
  for id in 1 2 3 4; do as s3 "$1" task note "$id" "Seen"; done
  # The message on top already, for the order to stay.
  as s3 "$1" message update 1 "Seen"
  as s3 "$1" message send --title "Went back" --kind info
  as s3 "$1" archive restore "$restored"
}

# Whether `is` has all `was` had: each field with its value, each item of a list in its order, more
# beside them or not.
kept='def kept($was; $is):
  if ($was | type) == "object" and ($is | type) == "object" then
    all($was | keys[]; . as $k | ($is | has($k)) and kept($was[$k]; $is[$k]))
  elif ($was | type) == "array" and ($is | type) == "array" then
    reduce $is[] as $x (0; . as $n
      | if $n < ($was | length) and kept($was[$n]; $x) then $n + 1 else $n end) == ($was | length)
  else $was == $is end;'

# The gateway starts on config.toml and says which machine it is; it writes the machine the first
# time. It is stopped at once, before it reaches anything: nothing listens at the relay it is given.
start() { # <isbell>; prints the machine's id
  local log=$root/gateway.log pid id=
  env -i HOME="$root" PATH=/usr/bin:/bin ISBELL_CONFIG_DIR="$root/config" NO_COLOR=1 \
    ISBELL_HERDR_BIN=/nonexistent "$1" gateway run >"$log" 2>&1 &
  pid=$!
  for _ in $(seq 100); do
    id=$(sed -n 's/.*starting gateway.* id=\([0-9a-f]*\).*/\1/p' "$log")
    if [ -n "$id" ] || ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.1
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  [ -n "$id" ] || { cat "$log" >&2; return 1; }
  echo "$id"
}

echo "== this isbell writes: $("$new" --version)"
printf 'relay = "ws://127.0.0.1:9/v1/ws"\nstun = []\nuploads = "%s"\n' "$root/uploads" >"$config"
as '' "$new" space init >/dev/null
machine=$(start "$new") || fail "this isbell's gateway does not start"
grep -q "$machine" "$config" || fail "config.toml has no machine: $(cat "$config")"
fill "$new" >/dev/null
restored=$(basename "$(ls "$books"/archive/*-T5.json)")
cp -R "$books" "$root/before"
cp "$config" "$root/config.before"

echo "== the last release reads it: $("$old" --version)"
(read_all "$old") >/dev/null || fail "the last release cannot read what this isbell writes"
[ "$(start "$old")" = "$machine" ] || fail "the last release does not start on config.toml"
cmp "$root/config.before" "$config" || fail "the last release changed config.toml"

echo "== the last release changes it, and nothing is lost"
(change_all "$old") >/dev/null || fail "the last release cannot change what this isbell writes"
(cd "$root/before" && find . -name '*.json') | while read -r file; do
  [ "$file" != "./archive/$restored" ] || continue
  # The ids last given go on; all else is there as it was, with more beside it.
  jq -en --slurpfile was "$root/before/$file" --slurpfile is "$books/$file" \
    "$kept"' kept($was[0] | del(.last, .lastGoal, .lastTask); $is[0])' >/dev/null ||
    { diff "$root/before/$file" "$books/$file" >&2 || true; fail "$file lost something"; }
done
jq -en --slurpfile was "$root/before/archive/$restored" --slurpfile is "$books/goals.json" \
  "$kept"' kept([$was[0].tasks[].task]; $is[0].tasks)' >/dev/null || fail "T5 did not come back whole"

echo "== this isbell reads it again"
(read_all "$new") >/dev/null || fail "this isbell cannot read what the last release wrote"
[ "$(start "$new")" = "$machine" ] || fail "this isbell does not start on config.toml"

# So that a pass means something: each file, given a value the last release cannot know, must fail.
echo "== the check sees a file the last release cannot read"
spoiled() { # <file> <jq filter>
  cp "$1" "$root/kept"
  jq "$2" "$root/kept" >"$1"
  if (read_all "$old") >/dev/null 2>&1; then fail "$1 was not read"; fi
  cp "$root/kept" "$1"
}
spoiled "$books/goals.json" '.goals[0].state = "later"'
spoiled "$books/tasks/T1.json" '.activity[0].kind = "later"'
spoiled "$(ls "$books"/archive/*.json)" '.version = 99'
spoiled "$books/messages.json" '.messages[0].kind = "later"'
spoiled "$books/roles.json" '.version = 99'
echo 'stun = "later"' >"$config"
if start "$old" >/dev/null 2>&1; then fail "config.toml was not read"; fi
echo "== ok"
