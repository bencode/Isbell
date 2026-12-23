/** The version of isbell this app was built with (vite.config.ts). */
declare const __ISBELL_VERSION__: string

/** The current agent hook version and event lists (vite.config.ts -> integrations/agent-hook.sh). */
declare const __ISBELL_HOOK__: {
  readonly version: number
  readonly events: readonly string[]
  readonly agyEvents: readonly string[]
}

interface ImportMetaEnv {
  /** The speech service voice input goes to (`POST {url}/v1/transcribe`); without it, there is none. */
  readonly VITE_VOICE_URL?: string
  /** The relay; without it, the site's own (model/site.ts). */
  readonly VITE_RELAY_URL?: string
  /** Where pages and files played run apart from the app; without it, the site's own (model/site.ts). */
  readonly VITE_PREVIEW_ORIGIN?: string
  /** The site's ICP filing number, shown at the foot of the landing page. */
  readonly VITE_ICP_NUMBER?: string
}
