# Self-hosting

`deploy/compose.yml` runs the relay with its own Redis, and the web app as static files. Point it
at your own domain:

1. Create `deploy/.env` with `PUBLIC_ORIGIN=wss://your.domain`, exactly as machines will reach it: they
   refuse a relay that announces another. Adjust the published ports in `deploy/compose.yml`. A site
   served from mainland China sets `VITE_ICP_NUMBER` too, for the landing page to show.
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
