# Development

- Rust (stable) and Docker for the relay and the CLI; Node 24 and pnpm 10 for the web app.
- Crates: `isbell-proto` (frames and identity, shared), `isbell` (gateway and CLI), `isbell-relay`.
- `web/` is the web app; how its source is layered: [web/ARCHITECTURE.md](../web/ARCHITECTURE.md).

## Relay

```bash
docker compose up -d redis     # Redis without persistence, used by the relay
cargo run -p isbell-relay      # relay on 0.0.0.0:8787 (GET /healthz, WebSocket /v1/ws)
```

- The relay exits when its Redis pub/sub connection is lost; run it under a supervisor that
  restarts it.

| Variable | Default |
|---|---|
| `BIND` | `0.0.0.0:8787` |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `PUBLIC_ORIGIN` | `ws://localhost:8787` |
| `TRUST_PROXY` | unset (`1` to use the last `x-forwarded-for` hop, the one added by the reverse proxy) |
| `LIMIT_IP_CONCURRENT` / `LIMIT_IP_PER_MINUTE` | `20` / `30` |
| `LIMIT_RATE` / `LIMIT_BURST` | `50` / `100` messages per client connection; beyond it clients get `rate_limited` |
| `LIMIT_GATEWAY_BYTES_PER_SEC` / `LIMIT_GATEWAY_BURST_BYTES` | 8 MiB / 16 MiB per gateway connection; beyond it the relay reads more slowly (frames are never dropped) |
| `LIMIT_INBOX_FRAMES` | `1024` messages waiting for one connection; a connection further behind is closed as too slow (code 4008) |

## Gateway and CLI

Against a local relay and this machine's herdr server:

```bash
export ISBELL_RELAY=ws://localhost:8787/v1/ws
cargo run -p isbell -- space init
cargo run -p isbell -- gateway run &          # reports this machine's herdr agents
cargo run -p isbell -- machine list
cargo run -p isbell -- agent list
cargo run -p isbell -- agent prompt <machine>/<agent> "..." --wait
cargo run -p isbell -- watch                  # NDJSON presence and status changes
cargo run -p isbell -- terminal new <machine> --cwd '~/work'           # new shell, ctrl+] detaches
cargo run -p isbell -- terminal attach <machine>/<pane-or-agent>       # read-only
cargo run -p isbell -- terminal attach <machine>/<pane-or-agent> --control
```

| Variable | Purpose |
|---|---|
| `ISBELL_RELAY` | Relay URL (default `wss://isbell.fmap.cn/v1/ws`) |
| `ISBELL_KEY` | Space key, instead of this machine's key file |
| `ISBELL_CONFIG_DIR` | Config directory (default `~/.config/isbell`); a second directory simulates a second machine |
| `ISBELL_HERDR_SOCKET` | Use this herdr socket instead of discovering it with `herdr status` |
| `ISBELL_HERDR_BIN` | herdr executable the gateway runs (default `herdr` on `PATH`) |

- Agents started through herdr inherit the herdr server's environment and the pane's login shell,
  so settings such as `http_proxy` belong in the shell profile (e.g. `~/.zshrc`).

Checks (the relay and isbell integration tests need Redis running):

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
```

## Web

- React, Vite, Tailwind, Base UI. `src/model/` holds the protocol, the space connection, the
  project model and screen reading, with no React.
- The browser keeps the space key, settings and read marks in its own storage; nothing is stored
  on the relay.
- Calls and streams go over a WebRTC direct link to the machine when one can be opened (the
  gateway's `isbell.rtc.offer`, as the CLI uses it), otherwise over the relay. Nothing waits for the
  link: until it opens they take the relay, and a terminal moves over once it does. A frame too long
  for one DataChannel message goes in pieces (`isbell_proto::frame::pieces`, `src/model/pieces.ts`),
  which both ends agree to in the offer. The relay always carries the offer itself and the
  machines' state.
- `crates/isbell-proto/tests/vectors.json` is shared by the Rust and TypeScript tests, so both
  ends encode frames and sign identically.

```bash
cd web
pnpm install
pnpm dev                                               # workbench on http://localhost:5173
VITE_RELAY_URL=ws://localhost:8787/v1/ws pnpm dev      # against a local relay
pnpm typecheck && pnpm test && pnpm lint && pnpm build
```

## The isbell-tools skill

- Agents read `integrations/isbell-tools/SKILL.md` whole, each session: keep it within 100 lines. Before
  adding to it, ask whether `--help` or a refusal says it already, then whether every session needs it;
  what only some need goes in the file beside it.
- The pages and the iPhone app name its sections in what they send an agent ("Work on a task", "Tell the
  user", "Take work from the user", "Name yourself"): keep those headings.

## Releasing

- Release when the gateway or the CLI changed; a change to the web app alone needs none.
- Bump `version` in the root `Cargo.toml` (the patch for fixes, the minor for features), commit,
  then push the tag `v<version>`.
- `.github/workflows/release.yml` builds isbell for Apple silicon, for Linux (x86_64 and arm64,
  static with musl) and for Windows (x64, a zip) and publishes them as a GitHub release, with
  `integrations/isbell-tools` packaged as `isbell-tools.tar.gz`; it fails when the tag and the
  version differ. A pull request that changes the workflow builds them too, without publishing. A
  change to the skill reaches users with the next release: their agents' `update.sh` fetches the
  skill of the isbell installed. A skill linked from a checkout, as on a development Mac, has no
  `VERSION` and follows the checkout instead.
- The workflow signs each macOS and Linux archive (`<archive>.sig`), and `isbell upgrade` and the web
  app's update install nothing that is not signed. The private key is `RELEASE_KEY` in the GitHub
  environment `release`, open to tags `v*` alone; its public half is
  `crates/isbell/src/upgrade/release-key.pub`, built into isbell. The owner makes the pair once, in a
  terminal of their own that no agent reads. The private key is shown nowhere: it goes to GitHub, and
  to the clipboard for the password manager, which is emptied on Enter. Quit any clipboard history
  first (Raycast, Paste and the like): it would keep a copy.

  ```sh
  (set -e; k=$(openssl genpkey -algorithm ed25519)
    printf '%s\n' "$k" | openssl pkey -pubout -outform DER | tail -c 32 | base64 \
      > crates/isbell/src/upgrade/release-key.pub
    printf '%s\n' "$k" | gh secret set RELEASE_KEY --env release
    printf '%s\n' "$k" | pbcopy
    printf 'Paste it into the password manager, then press Enter: '; read -r _; pbcopy </dev/null)
  ```

  It takes OpenSSL 3 (`brew install openssl`). Lost, with no copy, it cannot be replaced from afar:
  everyone has to run the install command again.
- To try an upgrade with a build of your own: `ISBELL_BUILD_RELEASES=<url>` and
  `ISBELL_BUILD_RELEASE_KEY=<public key>`, set as it is built, take the place of ours.
  No automated test goes through a whole upgrade: a change to it is tried by hand, on launchd and on
  systemd, with a version that works, one that crashes and one that cannot connect.
- Isbell runs on machine y at isbell.fmap.cn; isbell.fmap.dev, on machine i, passes everything on
  to it, voice too. isbell-next.fmap.dev is on machine i, with a voice service of its own.
- Mirror the release to machine y, which serves `/root/isbell-releases` at `/releases` of both
  sites: `install.sh` and `install.ps1`, and so `isbell upgrade` and the web app's update, download
  from there, as many networks reach GitHub's downloads too slowly. Leave `latest` where it is until
  the release is tried. Machine i fetches it from GitHub, in seconds, and serves it at
  isbell-next.fmap.dev/releases, where machine y, which GitHub is too slow for, fetches it:

  ```sh
  v=v<version>; ssh i "set -e; d=/root/isbell-releases/$v; mkdir -p \$d; cd \$d
    for f in isbell-aarch64-apple-darwin.tar.gz isbell-aarch64-unknown-linux-musl.tar.gz \
      isbell-x86_64-unknown-linux-musl.tar.gz isbell-x86_64-pc-windows-msvc.zip isbell-tools.tar.gz; do
      for x in '' .sha256 .sig; do
        case \$f\$x in *.zip.sig | isbell-tools*.sig) continue ;; esac
        curl -sSfL --retry 3 -o \$f\$x https://github.com/bencode/Isbell/releases/download/$v/\$f\$x
      done
    done
    sha256sum -c ./*.sha256"
  ssh y "set -e; d=/root/isbell-releases/$v; mkdir -p \$d; cd \$d
    for f in isbell-aarch64-apple-darwin.tar.gz isbell-aarch64-unknown-linux-musl.tar.gz \
      isbell-x86_64-unknown-linux-musl.tar.gz isbell-x86_64-pc-windows-msvc.zip isbell-tools.tar.gz; do
      for x in '' .sha256 .sig; do
        case \$f\$x in *.zip.sig | isbell-tools*.sig) continue ;; esac
        curl -sSfL --retry 3 -o \$f\$x https://isbell-next.fmap.dev/releases/$v/\$f\$x
      done
    done
    sha256sum -c ./*.sha256"
  ```

- Try it at isbell-next.fmap.dev first; everyone else stays on isbell.fmap.cn and isbell.fmap.dev:
  - Deploy the tag's web app there: `/root/repos/Isbell-next`, checked out at the tag, runs
    `deploy/compose.next.yml`. Set up once: clone the repository there, write its
    `deploy/.env` (`VITE_VOICE_URL=/voice`), point isbell-next.fmap.dev and
    isbell-preview-next.fmap.dev (its own preview origin, so a change to `web/preview` is tried
    there too) at machine i, and pull skylab there (`/root/skylab`) and restart its Caddy
    (`docker compose restart caddy` in `machines/i`): the Caddyfile is mounted as a file, which a
    pull replaces, so a reload would read the old one.
  - Each tester installs it, macOS and Linux:
    `curl -fsSL https://isbell.fmap.cn/install.sh | ISBELL_VERSION=v<version> sh`.
    Windows, from isbell-next, whose install.ps1 isbell.fmap.dev may not have yet:
    `$env:ISBELL_VERSION='v<version>'; irm https://isbell-next.fmap.dev/install.ps1 | iex`, then
    its agents' hooks as the next page's machine setup says.
  - A tester using pi installs its hook again once the upgrade is done and the gateway has replaced
    the hook: `sh ~/.isbell/hooks/agent-hook.sh install pi`. install.sh leaves the hook alone for an
    explicit version.
  - The page there is another origin: paste the space key again. Share links made there lead there.
  - Try the new features, and a machine still on the last release through the new page.
  - Meanwhile, the update the page offers a machine on the last release installs `latest`: that
    release again.
- Then move everyone: point `latest` at the release (`ssh y "ln -sfn $v /root/isbell-releases/latest"`),
  then run `isbell upgrade` on a machine of ours still on the last release, as only `latest` can be
  upgraded to that way. Once that holds, deploy the tag's web app on machine y (`/root/repos/Isbell`, on main;
  `docker compose -f deploy/compose.yml up -d --build web`, the relay left running unless it changed). The app is
  built with the version in `Cargo.toml` and tells every machine on an older one to upgrade, so it
  goes after `latest`.
- A release with the web app alone skips the tag and the mirror, not isbell-next.
