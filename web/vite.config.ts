import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { extname, join } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const PREVIEW_TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript' }

/** In development, pages preview from preview/ on a second port: they must run on an origin that is
 * not the app's. Its two files are served as they are, as in production; no second Vite, whose
 * optimizer would share and spoil the app's. */
const previewOrigin = (): Plugin => ({
  name: 'isbell-preview-origin',
  // Not under Vitest, which serves too.
  apply: (_, { command, mode }) => command === 'serve' && mode !== 'test',
  configureServer() {
    // Once per process: a restart builds the new app server before closing the old one.
    const held = globalThis as { isbellPreview?: Server }
    held.isbellPreview ??= createServer(async (req, res) => {
      const path = new URL(req.url ?? '/', 'http://preview').pathname
      const type = PREVIEW_TYPES[extname(path)]
      const file =
        type && !path.includes('..')
          ? await readFile(join('preview', path)).catch((err: NodeJS.ErrnoException) => {
              if (err.code !== 'ENOENT') console.error('the preview origin could not read', path, err)
              return null
            })
          : null
      res.writeHead(file ? 200 : 404, { 'content-type': type ?? 'text/plain', 'cache-control': 'no-cache' })
      res.end(file ?? 'Not found')
    }).listen(5174)
  },
})

/** The version of isbell in the repository's Cargo.toml, which the app tells machines to upgrade to. */
function isbellVersion(): string {
  const cargo = readFileSync(new URL('../Cargo.toml', import.meta.url), 'utf8')
  const version = /\[workspace\.package\][^[]*?\nversion = "([^"]+)"/.exec(cargo)?.[1]
  if (!version) throw new Error('no [workspace.package] version in ../Cargo.toml')
  return version
}

type HookSpec = { version: number; events: string[]; agyEvents: string[] }

/** The hook version and registered event lists in ../integrations/`name`. */
function hookSpecOf(name: string, version: RegExp, events: RegExp, agyEvents: RegExp): HookSpec {
  const hook = readFileSync(new URL(`../integrations/${name}`, import.meta.url), 'utf8')
  const spec = {
    version: Number(version.exec(hook)?.[1]),
    events: events.exec(hook)?.[1]?.trim().split(/\s+/) ?? [],
    agyEvents: agyEvents.exec(hook)?.[1]?.trim().split(/\s+/) ?? [],
  }
  if (!Number.isInteger(spec.version) || !spec.events.length || !spec.agyEvents.length)
    throw new Error(`could not read ISBELL_HOOK_VERSION, EVENTS, and AGY_EVENTS from ../integrations/${name}`)
  return spec
}

/** The current hook version and registered event lists in ../integrations/agent-hook.sh, which
 * agent-hook.ps1, Windows' hook, must hold too. */
function agentHookSpec(): HookSpec {
  const sh = hookSpecOf(
    'agent-hook.sh',
    /^ISBELL_HOOK_VERSION=(\d+)\s*$/m,
    /^EVENTS="([^"]+)"\s*$/m,
    /^AGY_EVENTS="([^"]+)"\s*$/m,
  )
  const ps = hookSpecOf(
    'agent-hook.ps1',
    /^\$ISBELL_HOOK_VERSION = (\d+)\s*$/m,
    /^\$EVENTS = '([^']+)'\s*$/m,
    /^\$AGY_EVENTS = '([^']+)'\s*$/m,
  )
  if (JSON.stringify(ps) !== JSON.stringify(sh))
    throw new Error(
      '../integrations/agent-hook.ps1 holds another hook version or other events than agent-hook.sh',
    )
  return sh
}

// biome-ignore lint/style/noDefaultExport: Vite reads the default export.
export default defineConfig({
  plugins: [react(), tailwindcss(), previewOrigin()],
  define: {
    __ISBELL_VERSION__: JSON.stringify(isbellVersion()),
    __ISBELL_HOOK__: JSON.stringify(agentHookSpec()),
  },
  // A speech service run locally (isbell-voice on :8080), at /voice as the host's proxy serves it: a
  // dev server built with VITE_VOICE_URL=/voice records as the site does.
  server: {
    proxy: { '/voice': { target: 'http://localhost:8080', rewrite: path => path.replace(/^\/voice/, '') } },
  },
})
