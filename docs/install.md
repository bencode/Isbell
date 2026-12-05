# Install by hand

```bash
curl -fsSL https://isbell.fmap.dev/install.sh | sh
```

This installs the latest release to `~/.local/bin/isbell` after checking its checksum, and offers
herdr's own installer when herdr is missing. Then:

1. On your first machine: `isbell space init`, which creates your space and prints its key.
2. `isbell gateway install`, which keeps the gateway running on this machine.
3. Open <https://isbell.fmap.dev> and paste the key.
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

## Upgrade and uninstall

- `isbell upgrade` installs the latest release and restarts the gateway. The web app marks a machine
  on an older version in the sidebar.
- `ISBELL_VERSION=v0.1.0` before `sh` in the install command installs that release instead.
- To remove Isbell, see [Uninstall](setup.md#uninstall).

## From source

On other systems, such as an Intel Mac or Windows through WSL, or to run `main`, with Rust
(<https://rustup.rs>) and herdr installed:

```bash
cargo install --git https://github.com/bencode/Isbell --locked isbell
```

Where `gateway install` is not available, run `isbell gateway run` under a supervisor of your own.
