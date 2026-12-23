// Working the menu an agent's /model opens, a key at a time: each is pressed only once the screen
// shows the one before it taken, so that a key dropped cannot choose another model than the one
// tapped.

import { readFooter } from '../agent-footer'
import { type MenuIo, nextShown, pressEach, stillUp } from '../menu-keys'
import { commitKey, type ModelMenu, type Row, readModelMenu, tapOf } from '.'

/** The menu as it is now; or how it ended: `done`, gone as it was answered; `lost`, not as expected,
 * to be finished in the terminal; `gone`, no longer wanted here. */
export type End = { menu: ModelMenu } | { end: 'done' | 'lost' | 'gone' }

const STEP = Array<number>(10).fill(120)
// Choosing may load a model's details, or save something.
const SLOW = Array<number>(25).fill(200)
const TRIES = 3
const MOVES = 60

const reader = (kind: string) => (screen: string) => readModelMenu(kind, screen)

// The agent's input box is back, with what it shows under it.
const idle = (kind: string) => (screen: string) => !!readFooter(kind, screen)

/** The menu once a key has changed it, or how it ended. */
async function after(io: MenuIo, kind: string, was: ModelMenu, waits: readonly number[]): Promise<End> {
  const next = await nextShown(io, reader(kind), was, waits, idle(kind))
  if (!next.live) return { end: 'gone' }
  return next.now ? { menu: next.now } : { end: next.over ? 'done' : 'lost' }
}

/** Waits for the menu that `ask`, sending /model, opens. One already up is taken as it is.
 * `lost` where the agent shows no input box for /model to be typed in. */
export async function openMenu(io: MenuIo, kind: string, ask: () => Promise<unknown>): Promise<End> {
  const before = await io.read()
  const up = readModelMenu(kind, before)
  if (up) return { menu: up }
  if (!idle(kind)(before)) return { end: 'lost' }
  // What is sent may be answered only once the agent has settled, long after the menu is up.
  let failed: { err: unknown } | undefined
  ask().catch((err: unknown) => {
    console.warn('/model was not sent, or not seen to be', err)
    failed = { err }
  })
  for (const wait of SLOW) {
    await io.pause(wait)
    const menu = readModelMenu(kind, await io.read())
    if (menu) return { menu }
    if (failed) throw failed.err
  }
  return { end: 'lost' }
}

/** Moves the cursor to the row `key`. */
async function moveTo(io: MenuIo, kind: string, from: ModelMenu, key: string): Promise<End> {
  let menu = from
  let missed = 0
  for (let moves = 0; moves < MOVES && missed < TRIES; moves += 1) {
    const to = menu.rows.findIndex(r => r.key === key)
    const at = menu.rows.findIndex(r => r.at)
    if (to < 0 || at < 0) return { end: 'lost' }
    if (to === at) return { menu }
    await io.send([to > at ? 'down' : 'up'])
    const next = await after(io, kind, menu, STEP)
    if ('end' in next) return next
    missed = next.menu.fingerprint === menu.fingerprint ? missed + 1 : 0
    menu = next.menu
  }
  return { end: 'lost' }
}

/** Runs `work` on the menu shown, unless the screen has another by now, which is then what to show. */
async function onShown(
  io: MenuIo,
  kind: string,
  shown: ModelMenu,
  work: (menu: ModelMenu) => Promise<End>,
): Promise<End> {
  const { same, now } = await stillUp(io, reader(kind), shown)
  if (!io.live()) return { end: 'gone' }
  if (same && now) return work(now)
  // Answered in the terminal meanwhile, or gone on from there.
  return now ? { menu: now } : after(io, kind, shown, STEP)
}

/** Takes the row under the cursor, with the key that does so for this session. */
export const commit = (io: MenuIo, kind: string, shown: ModelMenu): Promise<End> =>
  onShown(io, kind, shown, async menu => {
    const key = commitKey(menu)
    if (!key) return { end: 'lost' }
    await io.send([key])
    const next = await after(io, kind, menu, SLOW)
    return 'menu' in next && next.menu.fingerprint === menu.fingerprint ? { end: 'lost' } : next
  })

/** What a tap on a row does: moves to it, and takes it where nothing more is set in this menu. The
 * keys are read again once there: Codex's differ by the row. */
export const pickRow = (io: MenuIo, kind: string, shown: ModelMenu, row: Row): Promise<End> =>
  onShown(io, kind, shown, async menu => {
    const there = await moveTo(io, kind, menu, row.key)
    return 'menu' in there && tapOf(kind, menu) === 'commit' ? commit(io, kind, there.menu) : there
  })

/** Steps how hard the model under the cursor is to think; at either end it stays. */
export const adjust = (io: MenuIo, kind: string, shown: ModelMenu, way: 'left' | 'right'): Promise<End> =>
  onShown(io, kind, shown, async menu => {
    await io.send([way])
    return after(io, kind, menu, STEP)
  })

/** Scrolls to the rows past those shown, by about as many as fit. */
export const more = (io: MenuIo, kind: string, shown: ModelMenu, way: 'up' | 'down'): Promise<End> =>
  onShown(io, kind, shown, async menu => {
    const at = menu.rows.findIndex(r => r.at)
    const [edge, past] = way === 'down' ? [menu.rows.length - 1 - at, menu.below] : [at, menu.above]
    const keys = Array<string>(edge + Math.min(past, menu.rows.length)).fill(way)
    if (!(await pressEach(io, keys))) return { end: 'gone' }
    return after(io, kind, menu, STEP)
  })

/** Narrows the list by `words`, in place of those there. */
export const search = (io: MenuIo, kind: string, shown: ModelMenu, words: string): Promise<End> =>
  onShown(io, kind, shown, async menu => {
    const wanted = words.replace(/\s+/g, ' ').trim()
    const keys = [...wanted].map(c => (c === ' ' ? 'space' : c))
    await io.send(menu.search ? ['ctrl+u', ...keys] : keys)
    let now: ModelMenu = menu
    for (const wait of STEP) {
      await io.pause(wait)
      if (!io.live()) return { end: 'gone' }
      const next = readModelMenu(kind, await io.read())
      if (!next) return { end: 'lost' }
      now = next
      if (now.search === wanted) break
    }
    return { menu: now }
  })

// Codex has three menus, one over another.
const LEVELS = 4

/** Backs out of the menu, a level at a time; nothing is pressed where none is up. */
export async function leave(io: MenuIo, kind: string): Promise<{ end: 'done' | 'lost' | 'gone' }> {
  const up = readModelMenu(kind, await io.read())
  let now: End = up ? { menu: up } : { end: 'done' }
  for (let level = 0; 'menu' in now && level < LEVELS; level += 1) {
    await io.send(['esc'])
    now = await after(io, kind, now.menu, SLOW)
  }
  return 'menu' in now ? { end: 'lost' } : now
}
