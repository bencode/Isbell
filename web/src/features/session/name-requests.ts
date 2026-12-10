// Names asked of agents from the page. A name is a role, which an agent takes itself: the page asks
// it to (`nameYourself`), once it has stopped, so as not to cut into its turn or answer a question
// it put to the user, then waits for its machine's book to show the role. A request outlives the
// view that made it, until the role shows, the agent goes, or it is given up on.

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useSpace } from '../../core/space'
import { prompt } from '../../model/herdr'
import { type Project, paneKey } from '../../model/projects'
import { nameYourself } from '../../model/roles'

/** Waiting for the agent to stop; being sent; sent, waiting for the role to show; or given up on. */
export type NameRequest = { name: string; phase: 'waiting' | 'sending' | 'sent' | 'failed'; at: number }

/** How long a role may take to show once asked: a turn, and the book's next pull. */
const SHOW_WITHIN_MS = 3 * 60_000
const CHECK_EVERY_MS = 10_000

let requests: Readonly<Record<string, NameRequest>> = {}
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function put(key: string, request: NameRequest | undefined) {
  const { [key]: _, ...rest } = requests
  requests = request ? { ...rest, [key]: request } : rest
  for (const listener of listeners) listener()
}

/** Asks the agent in the pane to take the role `name`, once it has stopped. */
export const requestName = (mid: string, paneId: string, name: string) =>
  put(paneKey(mid, paneId), { name, phase: 'waiting', at: Date.now() })

/** Forgets what was asked of the agent in the pane. */
export const dropNameRequest = (mid: string, paneId: string) => put(paneKey(mid, paneId), undefined)

/** What was asked of the agent in the pane, if anything. */
export function useNameRequest(mid: string, paneId: string): NameRequest | undefined {
  const all = useSyncExternalStore(subscribe, () => requests)
  return all[paneKey(mid, paneId)]
}

/** Moves each request on as the agents go; mounted once. */
export function useNameRequests(projects: Project[]) {
  const { call } = useSpace()
  const latest = useRef(projects)
  latest.current = projects

  const advance = useCallback(() => {
    const sessions = new Map(
      latest.current.flatMap(p => p.sessions).map(s => [paneKey(s.mid, s.paneId), s] as const),
    )
    for (const [key, request] of Object.entries(requests)) {
      const session = sessions.get(key)
      if (!session) {
        put(key, undefined)
        continue
      }
      // One given up on goes too once the role shows, as it may after the page was hidden.
      if (session.role?.name.toLowerCase() === request.name.toLowerCase()) {
        put(key, undefined)
      } else if (request.phase === 'waiting' && (session.status === 'idle' || session.status === 'done')) {
        const sending: NameRequest = { ...request, phase: 'sending' }
        put(key, sending)
        // Only the request sent is moved on: one made again meanwhile, or dropped, stays as it is.
        const settle = (phase: 'sent' | 'failed') => {
          if (requests[key] === sending) put(key, { ...request, phase, at: Date.now() })
        }
        prompt(call, session.mid, session.paneId, nameYourself(request.name)).then(
          () => settle('sent'),
          (err: unknown) => {
            console.warn('could not ask', key, 'to take its name', err)
            settle('failed')
          },
        )
      } else if (request.phase === 'sent' && Date.now() - request.at > SHOW_WITHIN_MS) {
        put(key, { ...request, phase: 'failed', at: Date.now() })
      }
    }
  }, [call])

  // On a request made, and while any waits.
  useEffect(() => {
    const unsubscribe = subscribe(() => queueMicrotask(advance))
    const timer = setInterval(advance, CHECK_EVERY_MS)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [advance])

  // On the agents changing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new list of projects moves them on
  useEffect(advance, [advance, projects])
}
