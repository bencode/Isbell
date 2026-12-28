# Install by hand

```bash
curl -fsSL https://isbell.fmap.cn/install.sh | sh
```

This installs the latest release to `~/.local/bin/isbell` after checking its checksum, and offers
herdr's own installer when herdr is missing. Then:

1. On your first machine: `isbell space init`, which creates your space and prints its key.
2. `isbell gateway install`, which keeps the gateway running on this machine.
3. Open <https://isbell.fmap.cn> and paste the key.
4. On each other machine: `isbell space join <key>`, then `isbell gateway install`.

- `isbell space show` prints the key again on any machine in the space.
- `gateway install` makes a service that is started at login and restarted after a failure. It
  keeps the `PATH` of the shell it ran in, so herdr and the agents are found; run it again after
  changing `PATH`.
  - On a Mac, a launchd user agent, logging to `~/Library/Logs/isbell/gateway.log`.
  - On Linux, a systemd user unit, `~/.config/systemd/user/isbell-gateway.service`, logging to
    `~/.local/state/isbell/gateway.log`. Like any user unit, it stops when you log out and waits for
    you to log in after a boot, unless you linger: `sudo loginctl enable-linger $USER`.
- `gateway status` and `gateway uninstall` check and remove it.

## Windows

In PowerShell:

```powershell
irm https://isbell.fmap.cn/install.ps1 | iex
```

- Installs the latest release to `%LOCALAPPDATA%\isbell\bin\isbell.exe` after checking its
  checksum, and adds that directory to the user's `PATH` (open a new terminal).
- Says how to install herdr when it is missing: `irm https://herdr.dev/install.ps1 | iex`.
- Says how to let PowerShell run scripts (`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`)
  when it may not: npm's agents (`claude.ps1`) cannot start in herdr without it.
- No `isbell gateway install` here: once the machine is in a space (`isbell space init` or
  `isbell space join <key>`), run the install command again. It registers and starts the scheduled
  task `isbell-gateway`: started at login with no window, it runs the gateway again 10 s after a
  failure, logging to `%LOCALAPPDATA%\isbell\logs\gateway.log` (`gateway.2.log` while a herdr
  server an older gateway started holds that; none if both are held). It fails if the gateway
  does not come up.
- An existing task keeps who it runs as and when. To run it at boot with no one logged on, as an
  administrator: `Set-ScheduledTask isbell-gateway -Principal (New-ScheduledTaskPrincipal -UserId
  $env:USERNAME -LogonType S4U) -Trigger (New-ScheduledTaskTrigger -AtStartup)`.
- Check: `isbell machine list`. After an upgrade from a page the gateway runs outside its task until
  the next login or boot, so the task may say `Ready`.
- Not yet on Windows: `isbell terminal attach` (the web app's terminal works) and the isbell-tools
  skill.

## Upgrade and uninstall

- `isbell upgrade`, or Update in the web app, which marks a machine on an older version in the
  sidebar, has the gateway try the latest release out for a minute. It takes the old one's place only
  if it stays connected; else the old one goes on.
- `ISBELL_VERSION=v0.1.0` before `sh` in the install command installs that release instead; on
  Windows, `$env:ISBELL_VERSION = 'v<version>'` before it, for a release with a Windows build.
- The install command upgrades too; on Windows it restarts the gateway's task.
- To remove Isbell, see [Uninstall](setup.md#uninstall).

## From source

On other systems, such as an Intel Mac, or to run `main`, with Rust
(<https://rustup.rs>) and herdr installed:

```bash
cargo install --git https://github.com/bencode/Isbell --locked isbell
```

Where `gateway install` is not available, run `isbell gateway run` under a supervisor of your own.
