# Set up Isbell on this machine

For the agent doing the setup. Isbell lets its user reach the agents on their machines from a
browser: `isbell` runs a gateway on each machine, beside [herdr](https://herdr.dev), where the agents
run.

## Rules

- Never print, read or repeat the space key. Never put it in a command line. `space init` and
  `space show` print it, so send their output to `/dev/null`.
- Ask the user before installing herdr.

## Checklist

- [ ] `uname -sm` is `Darwin arm64`, `Linux x86_64` or `Linux aarch64`. On Windows, follow
      [On Windows](#on-windows) instead. Otherwise stop: the installer is for Macs with Apple
      silicon, Linux and Windows; [install.md](https://github.com/bencode/Isbell/blob/main/docs/install.md#from-source) says how to build from source.
- [ ] Install or upgrade: `curl -fsSL https://isbell.fmap.cn/install.sh | sh`. Make sure
      `~/.local/bin` is on the user's `PATH`.
- [ ] herdr is installed: `command -v herdr` in a login shell. If not, with the user's yes:
      `curl -fsSL https://herdr.dev/install.sh | sh`.
- [ ] The space: if `isbell space show >/dev/null 2>&1` succeeds, there is one already. If not, ask
      the user whether this is their first machine:
  - first machine: `isbell space init >/dev/null`;
  - another machine: the user runs `isbell space join <key>` themselves.
- [ ] Gateway service, from the user's login shell, so it finds herdr and the agents:
      `$SHELL -lc 'isbell gateway install'`. On Linux, if it says the service runs only while the
      user is logged in, ask whether it should keep running after they log out and start at boot;
      if so, the user runs `sudo loginctl enable-linger $USER` themselves.
- [ ] Optional, if the user runs Claude Code, Codex, pi or agy: with their yes, the hook that lets the board
      show what each agent is asked and doing, and records each session in `~/.isbell/sessions` so
      a project's Sessions can resume it after its pane is closed. A machine with an older hook
      gets this by installing again. Fetch it once:
      `curl -fsSL https://isbell.fmap.cn/agent-hook.sh -o /tmp/agent-hook.sh`, then for each agent
      the user runs:
  - Claude Code: `sh /tmp/agent-hook.sh install claude`. It registers itself in
    `$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json`; for another config
    directory (a wrapper such as reclaude keeps its own), add `--config-dir DIR`. Sessions already
    running take it once restarted. Claude Code deletes a session's transcript after
    `cleanupPeriodDays` (30 by default), and a deleted one cannot be resumed: ask the user whether
    to raise it in that `settings.json`.
  - Codex: `sh /tmp/agent-hook.sh install codex`, into `$CODEX_HOME/hooks.json`, else
    `~/.codex/hooks.json`. Tell the user that Codex asks to trust the new hooks when it next
    starts (choose Trust all), and that they report only from Codex started with `--no-daemon`:
    Isbell starts it so. A session's chat is read from the agent's own record, so for Codex
    started by hand in herdr suggest `alias codex='codex --no-daemon'` in their shell's startup file
    (`~/.zshrc`, `~/.bashrc`). Without it,
    the chat finds the record by the pane's directory and when its Codex started, as long as no
    other Codex works in that directory.
  - pi: `sh /tmp/agent-hook.sh install pi`. It writes an extension to
    `$PI_CODING_AGENT_DIR/extensions/`, else `~/.pi/agent/extensions/`, which pi loads when it
    starts: sessions already running take it once restarted. For pi's status on the board, herdr
    needs its own integration too: `herdr integration install pi`.
  - agy: `sh /tmp/agent-hook.sh install agy`. It registers an `"isbell"` hook in
    `$AGY_CONFIG_DIR/hooks.json`, else `~/.gemini/config/hooks.json`, which agy loads when it
    starts: sessions already running take it once restarted. For agy's status on the board, herdr
    needs its own integration too: `herdr integration install antigravity-cli`.
- [ ] Optional, with the user's yes: [the isbell-tools skill](#the-isbell-tools-skill), for their
      agents to name themselves, talk to each other and keep the user's goals, tasks and messages.
- [ ] Check:
  - `isbell gateway status` says `running`;
  - `isbell machine list` shows this machine `online`.

  If either check fails, look at the end of the gateway's log: `~/Library/Logs/isbell/gateway.log`
  on a Mac, `~/.local/state/isbell/gateway.log` on Linux.
- [ ] Tell the user:
  1. Run `isbell space show` in your own terminal and copy the key.
  2. Open <https://isbell.fmap.cn> and paste it.
  3. Start agents inside herdr (run `herdr`); Isbell sees what runs there.
  4. For another machine, give its agent this same file.

## On Windows

In PowerShell. The rules above hold: send `space init`'s and `space show`'s output to `$null`.

- [ ] Install or upgrade: `irm https://isbell.fmap.cn/install.ps1 | iex`. It adds isbell to the
      user's `PATH`; read it again in this shell, here and after installing herdr:
      `$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')`.
- [ ] If it says PowerShell will not run scripts, ask the user, then
      `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`: without it, agents installed with npm
      cannot start in herdr.
- [ ] herdr is installed: `Get-Command herdr`. If not, with the user's yes:
      `irm https://herdr.dev/install.ps1 | iex`, then read `PATH` again.
- [ ] The space, as above: `isbell space show *> $null` succeeds, or `isbell space init *> $null`
      on a first machine, or the user runs `isbell space join <key>` themselves.
- [ ] Gateway: run the install command again; it says `The gateway runs`.
- [ ] Optional, with the user's yes, the agent hook, as above but in PowerShell. Fetch it once:
      `irm https://isbell.fmap.cn/agent-hook.ps1 -OutFile $env:TEMP\agent-hook.ps1`, then for each
      agent the user runs (`claude`, `codex`, `pi`, `agy`):
      `powershell -ExecutionPolicy Bypass -File $env:TEMP\agent-hook.ps1 install claude`
      (`-ConfigDir DIR` for another config directory). What each agent then needs is as above.
- [ ] The isbell-tools skill does not run on Windows yet: skip it.
- [ ] Check: `isbell machine list` shows this machine `online`. If not, look at the end of
      `%LOCALAPPDATA%\isbell\logs\gateway.log`, or `gateway.2.log` if that is newer. The task runs
      only while the user is logged on: for a machine no one logs on to, see
      [install.md](https://github.com/bencode/Isbell/blob/main/docs/install.md#windows). After an upgrade from a page, the gateway runs outside its
      task until the next login or boot, so the task may say `Ready`.
- [ ] Tell the user the same as above.

## The isbell-tools skill

It teaches the agents on this machine to use `isbell` and to talk to each other. Each release of isbell
carries its own version: install the one of the isbell installed, which needs isbell 0.9.2 or later.

```sh
v=$(isbell --version | awk '{print $2}'); d=$(mktemp -d)
curl -fsSL "https://isbell.fmap.cn/releases/v$v/isbell-tools.tar.gz" -o "$d/isbell-tools.tar.gz"
curl -fsSL "https://isbell.fmap.cn/releases/v$v/isbell-tools.tar.gz.sha256" -o "$d/isbell-tools.tar.gz.sha256"
(cd "$d" && shasum -a 256 -c isbell-tools.tar.gz.sha256)
mkdir -p ~/.isbell/skills && tar -xzf "$d/isbell-tools.tar.gz" -C ~/.isbell/skills
```

Then link it into the skills of each agent the user runs, all to this one copy:

- pi, Codex and agy: `mkdir -p ~/.agents/skills && ln -sfn ~/.isbell/skills/isbell-tools ~/.agents/skills/isbell-tools`.
- Claude Code: the same link in `$CLAUDE_CONFIG_DIR/skills`, else `~/.claude/skills`; for another
  config directory (a wrapper such as reclaude keeps its own), in its `skills`.

Sessions already running take it once restarted. From then on the agents keep it current: when
isbell is upgraded, the skill's `update.sh` replaces it with the new version's. A skill linked from
a checkout of this repository is left as it is.

## Uninstall

`isbell gateway uninstall`, `isbell space leave`, then delete `~/.local/bin/isbell`. With the agent
hook installed, first `sh ~/.isbell/hooks/agent-hook.sh uninstall claude` (with the same
`--config-dir`), `… uninstall codex`, `… uninstall pi` and `… uninstall agy` for each agent it was installed for, then delete
`~/.isbell/hooks`, and `~/.isbell/sessions` unless the user keeps the sessions' records. With the
skill installed, delete its links, `isbell-tools` in each agent's skills, then `~/.isbell/skills`.

On Windows, in PowerShell: `Unregister-ScheduledTask isbell-gateway -Confirm:$false`, stop the
gateway (`Stop-Process -Name isbell`), `isbell space leave`, then delete `%LOCALAPPDATA%\isbell`
and remove its `bin` from the user's `PATH`. With the agent hook installed, first
`powershell -ExecutionPolicy Bypass -File $HOME\.isbell\hooks\agent-hook.ps1 uninstall claude`
(and `codex`, `pi`, `agy`), then delete `$HOME\.isbell\hooks`, and `$HOME\.isbell\sessions` unless
the user keeps the sessions' records.
