// What was sent to an agent, until its record has it.

import { splitUploads } from '../files/uploads'
import type { ChatTurn } from './types'

/** What was sent and when, whether it is still on its way to the agent, and the record's last turn then
 * (null: none yet; undefined: not read yet). */
export type Sent = { text: string; at: number; sending: boolean; after: string | null | undefined }

/** What was sent that the record does not have yet, in order. Each takes a turn asking after the one
 * last when it was sent, the one asking the same first; without a turn to tell by, only that one.
 * Sent while the agent was not taking it, it went in with what was sent next, as one question
 * holding both. */
export function unrecorded(sent: Sent[], turns: ChatTurn[] | undefined): Sent[] {
  const used = new Set<string>()
  return sent.filter(({ text, after }) => {
    const from = after ? (turns ?? []).findIndex(turn => turn.id === after) + 1 : 0
    const asked = (turns ?? []).slice(from).filter(turn => turn.you)
    const free = asked.filter(turn => !used.has(turn.id))
    const said = splitUploads(text).text
    const it =
      free.find(turn => turn.you?.text.trim() === said) ?? (after === undefined ? undefined : free[0])
    if (it) used.add(it.id)
    return !it && !(said && asked.some(turn => turn.you?.text.includes(said)))
  })
}
