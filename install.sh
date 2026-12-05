#!/bin/sh
# Installs isbell on a Mac with Apple silicon or on Linux (x86_64 or arm64), or upgrades it; the same
# command does both:
#
#   curl -fsSL https://isbell.fmap.dev/install.sh | sh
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
url=https://isbell.fmap.dev/releases/${ISBELL_VERSION:-latest}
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

# A gateway service runs the binary it was installed with; restart it when that is this one. The
# service is a launchd agent on a Mac, a systemd user unit on Linux (see `isbell gateway install`).
runs=
if [ "$TARGET" = aarch64-apple-darwin ]; then
  service=$HOME/Library/LaunchAgents/$LABEL.plist
  [ -f "$service" ] && runs=$(/usr/libexec/PlistBuddy -c 'Print :ProgramArguments:0' "$service" 2>/dev/null || true)
  restart() { launchctl kickstart -k "gui/$(id -u)/$LABEL"; }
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
  say "Then open https://isbell.fmap.dev and paste the key."
fi
