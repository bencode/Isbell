// Same-machine running agent discovery, single-select dispatch lock, and prompt dispatch for
// task/message choices.

import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { buildCandidates, pickTarget, type TargetCandidate } from '../model/choices'
import type { Task } from '../model/goals'
import { prompt } from '../model/herdr'
import type { Message } from '../model/messages'
import { useBooks } from './books-store'
import { useProjects, useSpace, useSpaceView } from './space'

export type PickedChoice = { fingerprint: string; choiceLabel: string; targetLabel: string }

let pickedMap: Readonly<Record<string, PickedChoice>> = {}
const pickedListeners = new Set<() => void>()

const subscribePicked = (listener: () => void) => {
  pickedListeners.add(listener)
  return () => {
    pickedListeners.delete(listener)
  }
}

const notifyPicked = () => {
  for (const listener of pickedListeners) listener()
}

/** Records a dispatched choice for `scopeKey` so sibling choices lock immediately across Tasks and
 * Messages until the agent clears or refreshes them. */
export function markPicked(scopeKey: string, picked: PickedChoice) {
  pickedMap = { ...pickedMap, [scopeKey]: picked }
  notifyPicked()
}

/** Releases the client-side lock for `scopeKey` (e.g. if the user wants to pick again). */
export function clearPicked(scopeKey: string) {
  if (!(scopeKey in pickedMap)) return
  const { [scopeKey]: _, ...rest } = pickedMap
  pickedMap = rest
  notifyPicked()
}

/** Returns the locked pick for `scopeKey` while the rendered choices still match `fingerprint`. */
export function usePickedChoice(scopeKey: string | undefined, fingerprint: string): PickedChoice | undefined {
  const all = useSyncExternalStore(subscribePicked, () => pickedMap)
  if (!scopeKey) return undefined
  const entry = all[scopeKey]
  return entry && entry.fingerprint === fingerprint ? entry : undefined
}

/** Builds same-machine target candidates (leads first, then named roles, then unnamed panes),
 * resolves default targets for tasks/messages, and sends choice prompts via `herdr`. */
export function useChoiceDispatch() {
  const space = useSpace()
  const projects = useProjects()
  const { runs } = useSpaceView()
  const books = useBooks()

  const allCandidates = useMemo(() => buildCandidates(projects, runs, books), [projects, runs, books])

  const candidates = useCallback(
    (mid: string) => allCandidates.filter(c => c.placed.session.mid === mid),
    [allCandidates],
  )

  const defaultForTask = useCallback(
    (mid: string, task: Task) => pickTarget(mid, allCandidates, { kind: 'task', task }),
    [allCandidates],
  )

  const defaultForMessage = useCallback(
    (mid: string, message: Message) => pickTarget(mid, allCandidates, { kind: 'message', message }),
    [allCandidates],
  )

  const send = useCallback(
    async (target: TargetCandidate, text: string) => {
      const { mid, paneId } = target.placed.session
      await prompt(space.call, mid, paneId, text)
    },
    [space.call],
  )

  return { allCandidates, candidates, defaultForTask, defaultForMessage, send }
}
