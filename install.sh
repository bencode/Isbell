#!/bin/sh
# Installs isbell on a Mac with Apple silicon or on Linux (x86_64 or arm64), or upgrades it; the same
# command does both:
#
#   curl -fsSL https://isbell.fmap.cn/install.sh | sh
#
# ISBELL_VERSION=v0.1.0 installs that release instead of the latest, to go back to it.
set -eu

REPO=bencode/Isbell
LABEL=dev.fmap.isbell.gateway
UNIT=isbell-gateway.service
BIN_DIR=$HOME/.local/bin
BIN=$BIN_DIR/isbell

say() { printf '%s\n' "$*"; }
fail() {
  printf 'isbell install: %s\n' "$*" >&2
  exit 1
}

# Linux's builds are static (musl), for any distribution.
case "$(uname -s) $(uname -m)" in
"Darwin arm64") TARGET=aarch64-apple-darwin ;;
"Linux x86_64") TARGET=x86_64-unknown-linux-musl ;;
"Linux aarch64" | "Linux arm64") TARGET=aarch64-unknown-linux-musl ;;
*) fail "there is no ready-made isbell for $(uname -sm); build it from source (see https://github.com/$REPO/blob/main/docs/install.md#from-source)" ;;
esac
ASSET=isbell-$TARGET.tar.gz

# The releases, mirrored here from GitHub's, which many networks reach too slowly to download from.
url=https://isbell.fmap.cn/releases/${ISBELL_VERSION:-latest}
# Fails rather than hangs where the network does not get through: no connection in 15 s, or under
# 1 KB/s for 30 s.
fetch() { curl -fsSL --connect-timeout 15 --speed-limit 1024 --speed-time 30 "$1" -o "$2"; }
# Linux has sha256sum; a Mac, and many Linux systems too, shasum.
sha256_check() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum -c "$1"; else shasum -a 256 -c "$1"; fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fetch "$url/$ASSET" "$tmp/$ASSET" || fail "cannot download $url/$ASSET"
fetch "$url/$ASSET.sha256" "$tmp/$ASSET.sha256" || fail "cannot download $url/$ASSET.sha256"
(cd "$tmp" && sha256_check "$ASSET.sha256" >/dev/null 2>&1) || fail "the download does not match its checksum"
tar -xzf "$tmp/$ASSET" -C "$tmp"

# Copied beside the old one first, so the move that replaces it is atomic.
before=$("$BIN" --version 2>/dev/null || true)
mkdir -p "$BIN_DIR"
cp "$tmp/isbell" "$BIN_DIR/.isbell.new"
chmod 755 "$BIN_DIR/.isbell.new"
mv -f "$BIN_DIR/.isbell.new" "$BIN"
after=$("$BIN" --version)
if [ -z "$before" ]; then
  say "Installed $after at $BIN"
elif [ "$before" = "$after" ]; then
  say "$after is already the newest; reinstalled it at $BIN"
else
  say "Upgraded $before -> $after at $BIN"
fi

# Keep already-installed agent hooks and registrations current, without registering agents the user
# has not opted into. Skipped for symlinks (local checkouts) or explicit ISBELL_VERSION rollbacks;
# errors warn only and never abort the isbell upgrade.
hook_path=$HOME/.isbell/hooks/agent-hook.sh
if [ -z "${ISBELL_VERSION:-}" ] && [ -f "$hook_path" ] && [ ! -L "$hook_path" ] && [ -r "$hook_path" ]; then
  if fetch "https://isbell.fmap.cn/agent-hook.sh" "$tmp/agent-hook.sh" 2>/dev/null; then
    hook_head=$(sed -n '1p' "$tmp/agent-hook.sh" 2>/dev/null || true)
    hook_want=$(sed -n 's/^ISBELL_HOOK_VERSION=\([0-9][0-9]*\)$/\1/p' "$tmp/agent-hook.sh" 2>/dev/null | sed -n '1p' || true)
    hook_have=$(sed -n 's/^ISBELL_HOOK_VERSION=\([0-9][0-9]*\)$/\1/p' "$hook_path" 2>/dev/null | sed -n '1p' || true)
    case $hook_head in
    '#!/bin/sh'*)
      if [ -n "$hook_want" ] && [ -n "$hook_have" ]; then
        if [ "$hook_have" -lt "$hook_want" ]; then
          if cp -p "$hook_path" "$hook_path.isbell-tmp" &&
            chmod u+w "$hook_path.isbell-tmp" &&
            cat "$tmp/agent-hook.sh" >"$hook_path.isbell-tmp" &&
            mv -f "$hook_path.isbell-tmp" "$hook_path"; then
            say "Updated agent hook (v$hook_have -> v$hook_want)"
          else
            rm -f "$hook_path.isbell-tmp"
            say "Could not update $hook_path; keeping existing hook"
          fi
        fi
        if command -v python3 >/dev/null 2>&1; then
          for agent in claude codex pi agy; do
            case $agent in
            claude) cfg=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json ;;
            codex) cfg=${CODEX_HOME:-$HOME/.codex}/hooks.json ;;
            pi) cfg=${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/extensions/isbell-agent-hook.ts ;;
            agy) cfg=${AGY_CONFIG_DIR:-$HOME/.gemini/config}/hooks.json ;;
            esac
            [ -f "$cfg" ] || continue
            if [ "$agent" = pi ]; then
              if cp "$cfg" "$tmp/pi-before.ts" 2>/dev/null && sh "$hook_path" install pi >/dev/null 2>&1; then
                cmp -s "$tmp/pi-before.ts" "$cfg" || say "Updated pi hook"
              else
                say "Could not update pi hook; run: sh $hook_path install pi"
              fi
              continue
            fi
            grep -q '/.isbell/hooks/agent-hook.sh' "$cfg" 2>/dev/null || continue
            sh "$hook_path" status "$agent" >/dev/null 2>&1 && continue
            if sh "$hook_path" install "$agent" >/dev/null 2>&1; then
              say "Updated $agent hook"
            else
              say "Could not update $agent hook; run: sh $hook_path install $agent"
            fi
          done
        fi
      fi
      ;;
    *)
      say "Could not fetch agent-hook.sh; keeping existing hooks"
      ;;
    esac
  else
    say "Could not fetch agent-hook.sh; keeping existing hooks"
  fi
fi

# Keep an already-installed isbell-tools skill in step with the installed isbell (checkouts have no
# VERSION and update.sh leaves them untouched).
skill_update=$HOME/.isbell/skills/isbell-tools/update.sh
if [ -f "$skill_update" ]; then
  if skill_out=$(PATH="$BIN_DIR:$PATH" sh "$skill_update" 2>&1); then
    case $skill_out in
    updated*) say "isbell-tools: $skill_out" ;;
    esac
  else
    say "Could not update isbell-tools skill: ${skill_out:-run sh $skill_update}"
  fi
fi

# A gateway service runs the binary it was installed with; restart it when that is this one. The
# service is a launchd agent on a Mac, a systemd user unit on Linux (see `isbell gateway install`).
runs=
if [ "$TARGET" = aarch64-apple-darwin ]; then
  service=$HOME/Library/LaunchAgents/$LABEL.plist
  [ -f "$service" ] && runs=$(/usr/libexec/PlistBuddy -c 'Print :ProgramArguments:0' "$service" 2>/dev/null || true)
  # Unload and load it again rather than kickstart it: launchd can hold the old binary's code hash
  # for the agent, and then refuses to start the new binary, at times until the agent is reloaded.
  # bootout returns before the old gateway is gone, and to load it again by then fails ("Bootstrap
  # failed: 5"), which would leave the machine without one. launchd kills it after 5 s at the latest.
  restart() {
    launchctl bootout "gui/$(id -u)/$LABEL" || return
    waited=0
    while launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && [ "$waited" -lt 30 ]; do
      sleep 1
      waited=$((waited + 1))
    done
    launchctl bootstrap "gui/$(id -u)" "$service"
  }
else
  service=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$UNIT
  # ExecStart="<binary>" gateway run
  [ -f "$service" ] && runs=$(sed -n 's/^ExecStart="\(.*\)" gateway run$/\1/p' "$service")
  restart() { systemctl --user restart "$UNIT"; }
fi
if [ -f "$service" ]; then
  if [ "$runs" = "$BIN" ]; then
    if restart; then
      say "Restarted the gateway"
    else
      say "Could not restart the gateway; run: $BIN gateway install"
    fi
  else
    say "The gateway service runs ${runs:-another binary}. To have it run this one:"
    say "  $BIN gateway install"
  fi
fi

if ! command -v herdr >/dev/null 2>&1; then
  say ""
  say "isbell works with herdr (https://herdr.dev), which is not installed."
  answer=
  if { printf 'Install it now with its official installer? [y/N] ' >/dev/tty; } 2>/dev/null; then
    read -r answer </dev/tty || answer=
  fi
  if [ "$answer" = y ] || [ "$answer" = Y ]; then
    curl -fsSL https://herdr.dev/install.sh | sh
  else
    say "Install it with:"
    say "  curl -fsSL https://herdr.dev/install.sh | sh"
  fi
fi

case ":$PATH:" in
*":$BIN_DIR:"*) ;;
*)
  case ${SHELL:-} in
  */zsh) rc='~/.zshrc' ;;
  */bash) rc='~/.bashrc' ;;
  *) rc='~/.profile' ;;
  esac
  say ""
  say "$BIN_DIR is not on your PATH. To add it, then open a new terminal:"
  say "  echo 'export PATH=\"$BIN_DIR:\$PATH\"' >> $rc"
  ;;
esac

if ! "$BIN" space show >/dev/null 2>&1; then
  say ""
  say "Next, on your first machine:"
  say "  isbell space init && isbell gateway install"
  say "or on another machine, with the key from your first:"
  say "  isbell space join <key> && isbell gateway install"
  say "Then open https://isbell.fmap.cn and paste the key."
fi
