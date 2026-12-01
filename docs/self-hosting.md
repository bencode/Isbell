# Self-hosting

`deploy/compose.yml` runs the relay with its own Redis, and the web app as static files. It is set up
for `isbell.fmap.dev`, so point it at your own domain:

1. In `deploy/compose.yml`, set `PUBLIC_ORIGIN` to `wss://your.domain` and adjust the published ports.
2. Create `web/.env.production`:

   ```bash
   VITE_RELAY_URL=wss://your.domain/v1/ws
   VITE_PREVIEW_ORIGIN=https://preview.your.domain
   ```

3. From the repository root: `docker compose -f deploy/compose.yml up -d --build`.
4. Put a TLS reverse proxy in front:

   | Site, path | Upstream |
   |---|---|
   | `your.domain` `/v1/*`, `/healthz` | relay, port 5800 |
   | `your.domain`, everything else | web app, port 5801 |
   | `preview.your.domain` | preview origin, port 5802 |

5. On each machine, before creating or joining a space, add `relay = "wss://your.domain/v1/ws"` to
   `~/.config/isbell/config.toml`, or set `ISBELL_RELAY`.
