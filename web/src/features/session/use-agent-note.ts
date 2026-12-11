// What herdr knows of an agent besides its screen: read when first wanted, when the session's status
// changes (and with it when it came to it), when the page comes back into view, and, where asked,
// every so often while the page is in view. What was read under one status is not shown under the
// next.

import { useEffect, useState } from 'react'
import { useSpace } from '../../core/space'
import type { AgentNote } from '../../model/agent-note'
import { agentNote } from '../../model/herdr'
import type { Session } from '../../model/projects'

type NoteTarget = Pick<Session, 'mid' | 'paneId' | 'status' | 'statusSince'>

/** Its note, read only while `wanted`; every `everyMs` too, when given, for what it does as it works. */
export function useAgentNote(
  { mid, paneId, statusSince }: NoteTarget,
  wanted = true,
  everyMs?: number,
): AgentNote | undefined {
  const { call } = useSpace()
  const [read, setRead] = useState<{ since: number; note: AgentNote }>()

  useEffect(() => {
    if (!wanted) return
    // Once the effect is over, a late answer is dropped.
    let live = true
    const fetchNote = () => {
      if (document.visibilityState !== 'visible') return
      agentNote(call, mid, paneId).then(
        note => {
          if (live) setRead({ since: statusSince, note })
        },
        // The note only adds to what is shown: the last one is kept.
        (err: unknown) => console.error(`could not read what herdr knows of ${paneId}`, err),
      )
    }
    fetchNote()
    document.addEventListener('visibilitychange', fetchNote)
    const timer = everyMs ? setInterval(fetchNote, everyMs) : undefined
    return () => {
      live = false
      document.removeEventListener('visibilitychange', fetchNote)
      clearInterval(timer)
    }
  }, [call, mid, paneId, statusSince, wanted, everyMs])

  return wanted && read?.since === statusSince ? read.note : undefined
}

/** What a session is called where it has no role: its terminal's title, else what its turn was asked,
 * else its name. Its note is read only when `wanted` and its terminal has no title. */
export function useSessionTitle(session: NoteTarget & Pick<Session, 'title' | 'name'>, wanted: boolean) {
  const note = useAgentNote(session, wanted && !session.title)
  return session.title ?? note?.asked ?? session.name
}
