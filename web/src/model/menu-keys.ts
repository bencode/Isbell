// Answering a menu an agent has drawn on its screen: seen still to be the one shown here, given its
// keys one at a time, then read again until it shows what came of them. What each key means is the
// caller's, but for Codex's questions, which are opened first, and answered in one go: Codex works on
// meanwhile, and may ask leave to run a command between two keys, which the rest would then give.

import { answerKeySteps, CODEX_OPEN, type TerminalPrompt, writeInKeySteps } from './terminal-prompt'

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

/** An option, by its place, or words of the user's own. */
export type CodexAnswer = { option: number } | { words: string }

/** What came of it, with what the screen has now. `gone`: no longer wanted. `opened`: as asked, with
 * no answer to give. `changed`: another question or something over it, so nothing is confirmed.
 * `stuck`: it did not open, or the answer did not get there. `taken`: the question is answered.
 * `unsure`: sent, but something else covers whether it was taken. */
export type CodexEnd = {
  end: 'gone' | 'opened' | 'changed' | 'stuck' | 'taken' | 'unsure'
  now?: TerminalPrompt
}

const OPEN_WAITS_MS = [150, 350, 700]
const TYPED_WAITS_MS = [80, 120, 200, 400, 800, 1200]
const TAKEN_WAITS_MS = [350, 700]

const squash = (words: string) => words.replace(/\s+/g, '')

/** Whether the row taking words is on, with these in it. */
function hasWords(now: TerminalPrompt, words: string): boolean {
  const row = now.kind === 'menu' ? now.options.find(o => o.writeIn) : undefined
  if (!row?.selected || !row.typed) return false
  const shown = squash(row.typed)
  return row.typedEnd ? squash(words).endsWith(shown) : squash(words) === shown
}

/** Opens Codex's question where it is not, and answers it if it is the one `shown` here. Words are
 * read back before the Enter that sends them. */
export async function answerCodex(
  io: MenuIo,
  parse: (screen: string) => TerminalPrompt | undefined,
  shown: TerminalPrompt,
  answer?: CodexAnswer,
): Promise<CodexEnd> {
  const ended = (end: CodexEnd['end'], now: TerminalPrompt | undefined): CodexEnd =>
    io.live() ? { end, ...(now ? { now } : {}) } : { end: 'gone' }
  /** Read after each of `waits`, until it is as wanted. */
  const until = async (waits: readonly number[], wanted: (now: TerminalPrompt | undefined) => boolean) => {
    let now: TerminalPrompt | undefined
    for (const wait of waits) {
      await io.pause(wait)
      if (!io.live()) break
      now = parse(await io.read())
      if (wanted(now)) break
    }
    return now
  }

  let now = parse(await io.read())
  if (!io.live()) return { end: 'gone' }
  if (now?.closed) {
    await io.send([CODEX_OPEN])
    now = await until(OPEN_WAITS_MS, n => !n?.closed)
    if (!io.live() || now?.closed) return ended('stuck', now)
  }
  if (!answer) return ended('opened', now)
  if (now?.kind !== 'menu' || now.fingerprint !== shown.fingerprint) return ended('changed', now)

  if ('option' in answer) {
    await io.send(answerKeySteps(now.selectedIndex, answer.option))
  } else {
    const row = now.options.findIndex(o => o.writeIn)
    const keys = writeInKeySteps(now.selectedIndex, row, answer.words, !!now.options[row]?.typed)
    await io.send(keys.slice(0, -1))
    now = await until(TYPED_WAITS_MS, n => n?.fingerprint !== shown.fingerprint || hasWords(n, answer.words))
    if (!io.live() || now?.fingerprint !== shown.fingerprint) return ended('changed', now)
    if (!hasWords(now, answer.words)) return ended('stuck', now)
    await io.send(['enter'])
  }

  now = await until(TAKEN_WAITS_MS, n => n?.fingerprint !== shown.fingerprint)
  if (now?.fingerprint === shown.fingerprint) return ended('stuck', now)
  // Asking something else, or back at its input box.
  const next = !now || now.closed !== undefined || (now.kind === 'raw' && now.box)
  return ended(next ? 'taken' : 'unsure', now)
}
