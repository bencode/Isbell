// The questions Codex asks while it works on: they wait over its input box, and a plain reply in it
// answers them, though herdr takes no prompt meanwhile. All that is Codex's own about them is here;
// for any other agent, each of these does as if there were none.

import { agentScreenVisible, type Caller, prompt, sendKeys } from './herdr'
import type { AgentStatus } from './state'
import { CallError } from './streams'

/** Its input box, with what is typed there, under blank lines where that has an image. A dialog of its
 * own, as to run a command, takes its place. */
const BOX = /^─{8,} *\n(?:(?: *\n)+(?=›.*\[Image #))?[›!]([\s\S]*?)\n─{8,} *$/m
/** The same, its questions waiting over it. */
const WAITING = new RegExp(`^ *\\? \\d+ questions?\\b.*\\n *⇧← to answer *$[\\s\\S]*${BOX.source}`, 'm')

/** What Codex waits on, herdr seeing it wait: a reply, or a dialog of its own. The questions may be
 * gone from its screen a moment before herdr sees it work again. `rereadMs`: when to read again
 * while a reply does, herdr not telling of a dialog that comes over the questions. */
export type CodexAsked = { reply: boolean; rereadMs?: number }

export const codexAsked = (
  kind: string | undefined,
  status: AgentStatus,
  screen: string,
): CodexAsked | undefined =>
  kind !== 'codex' || status !== 'blocked'
    ? undefined
    : BOX.test(screen)
      ? { reply: true, rereadMs: 2_000 }
      : { reply: false }

/** Whether the reply box answers it. So until its screen is read, not to show a card for a moment. */
export const codexTakesReply = (
  kind: string | undefined,
  status: AgentStatus,
  asked: CodexAsked | undefined,
) => kind === 'codex' && status === 'blocked' && asked?.reply !== false

const TYPED_WAITS_MS = [100, 150, 250, 500, 1_000, 1_000]
const squash = (text: string) => text.replace(/\s+/g, '')

/** What the box shows in place of the words last typed: how many it folded, or the image their last
 * line is the path of. */
const FOLDED = /\[(?:PastedContent(\d+)chars\](?:#\d+)?|Image#\d+\])$/

/** Whether the words are all in the box: their end is, with what comes before any it folded. Codex may
 * take off the start, as a `?`. */
function arrived(box: string, words: string[]): boolean {
  const text = squash(words.join(''))
  const folded = FOLDED.exec(box)
  if (folded) {
    const from = folded[1] ? words.length - Number(folded[1]) : words.lastIndexOf('\n') + 1
    const rest = words.slice(0, Math.max(0, from))
    return from >= 0 && (/^\??$/.test(squash(rest.join(''))) || arrived(box.slice(0, folded.index), rest))
  }
  const n = Math.min(10, box.length, text.length)
  return n > 0 && box.slice(-n) === text.slice(-n)
}

/** Types the reply at once, and sends it once it is seen there, for its keys not to answer a dialog
 * come up meanwhile. */
async function replyCodex(call: Caller, mid: string, paneId: string, text: string): Promise<unknown> {
  try {
    return await prompt(call, mid, paneId, text)
  } catch (refused) {
    if (!(refused instanceof CallError) || refused.code !== 'agent_blocked') throw refused
    const box = async () => WAITING.exec(await agentScreenVisible(call, mid, paneId))?.[1]
    const before = await box()
    if (before === undefined) throw refused
    let last: string | undefined = before
    const keys = [...text].map(c => (c === '\n' ? 'shift+enter' : /\s/.test(c) ? 'space' : c))
    await sendKeys(call, mid, paneId, keys)
    for (const wait of TYPED_WAITS_MS) {
      await new Promise(done => setTimeout(done, wait))
      const typed = await box()
      // None while a dialog is up, or it is half drawn. Still as it was read last: words said over and
      // over end alike half way.
      const still = typed !== undefined && typed === last && typed !== before
      last = typed
      if (still && arrived(squash(typed), [...text])) return sendKeys(call, mid, paneId, ['enter'])
    }
    throw refused
  }
}

/** How a reply is sent to an agent of this kind. */
export const replyTo = (kind: string | undefined) => (kind === 'codex' ? replyCodex : prompt)
