// Answering a menu an agent has drawn on its screen: seen still to be the one shown here, given its
// keys one at a time, then read again until it shows what came of them. What each key means is the
// caller's.

export type MenuIo = {
  /** The agent's visible screen. */
  read: () => Promise<string>
  send: (keys: string[]) => Promise<unknown>
  pause: (ms: number) => Promise<void>
  /** Still wanted: the menu is shown here, and this answer is the latest. */
  live: () => boolean
}

type Shown = { fingerprint: string }

const KEY_GAP_MS = 40

/** Whether the screen still has the menu shown here, and what it has now. */
export async function stillUp<T extends Shown>(
  io: MenuIo,
  parse: (screen: string) => T | undefined,
  shown: Shown,
): Promise<{ same: boolean; now?: T }> {
  const now = parse(await io.read())
  return { same: now?.fingerprint === shown.fingerprint, ...(now ? { now } : {}) }
}

/** Presses the keys one after another; false once they are no longer wanted. */
export async function pressEach(io: MenuIo, keys: readonly string[]): Promise<boolean> {
  for (const [i, key] of keys.entries()) {
    if (i) await io.pause(KEY_GAP_MS)
    await io.send([key])
    if (!io.live()) return false
  }
  return true
}

/** The menu once it is another than the one shown, read after each of `waits`; or none, once two
 * readings in a row find none and the screen is one a menu is `over` on: it is away for a moment as
 * the next is drawn. The last reading where nothing changed. */
export async function nextShown<T extends Shown>(
  io: MenuIo,
  parse: (screen: string) => T | undefined,
  shown: Shown,
  waits: readonly number[],
  over: (screen: string) => boolean = () => true,
): Promise<{ live: boolean; now?: T; over?: boolean }> {
  let now: T | undefined
  let away = false
  for (const wait of waits) {
    await io.pause(wait)
    if (!io.live()) return { live: false }
    const screen = await io.read()
    if (!io.live()) return { live: false }
    now = parse(screen)
    const gone = !now && over(screen)
    if (now ? now.fingerprint !== shown.fingerprint : gone && away) break
    away = gone
  }
  return { live: true, over: away, ...(now ? { now } : {}) }
}
