// On-demand, cached machine skill discovery (`isbell.skills.list`). No background polling: fetches
// only when a view needs skills, caches per (machine, boot, projects) for 60 s, and exposes an
// explicit `refresh` trigger.

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { listSkills, type SkillEntry, supportsSkills } from '../model/skills'
import type { Space } from '../model/space'
import { useSpace, useSpaceView } from './space'

export type MachineSkillsStatus = 'idle' | 'loading' | 'ready' | 'unsupported' | 'error'

export type MachineSkillsState = {
  skills: SkillEntry[]
  status: MachineSkillsStatus
  error?: unknown
  refresh: () => void
}

type CacheEntry = {
  skills: SkillEntry[]
  status: 'loading' | 'ready' | 'error'
  error?: unknown
  fetchedAt: number
  inflight?: Promise<void>
}

const TTL_MS = 60_000
const EMPTY: SkillEntry[] = []
const EMPTY_PROJECTS: readonly string[] = []

let cache = new Map<string, CacheEntry>()
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const notify = () => {
  for (const listener of listeners) listener()
}

function setEntry(key: string, next: CacheEntry) {
  const copy = new Map(cache)
  copy.set(key, next)
  cache = copy
  notify()
}

function ensureLoaded(
  call: Space['call'],
  key: string,
  mid: string,
  projects: readonly string[],
  force: boolean,
) {
  const existing = cache.get(key)
  if (existing?.inflight) return
  if (!force && existing?.status === 'ready' && Date.now() - existing.fetchedAt < TTL_MS) return

  const prevSkills = existing?.skills ?? EMPTY
  const promise = (async () => {
    try {
      const skills = await listSkills(call, mid, projects)
      setEntry(key, { skills, status: 'ready', fetchedAt: Date.now() })
    } catch (error) {
      setEntry(key, { skills: prevSkills, status: 'error', error, fetchedAt: Date.now() })
    }
  })()

  setEntry(key, {
    skills: prevSkills,
    status: 'loading',
    fetchedAt: existing?.fetchedAt ?? 0,
    inflight: promise,
  })
}

/** Reads skills on machine `mid` for `projects` (project-first) plus `~/.agents/skills`. */
export function useMachineSkills(
  mid: string | undefined,
  projects: readonly string[] = EMPTY_PROJECTS,
  enabled = true,
): MachineSkillsState {
  const space = useSpace()
  const { machines } = useSpaceView()
  const entry = mid ? machines.find(m => m.state.machine.id === mid) : undefined
  const online = entry?.online ?? false
  const boot = entry?.state.boot ?? 0
  const supported = entry ? supportsSkills(entry.state.caps.methods) : false

  const rawKey = projects.filter(Boolean).join('\0')
  const normalizedProjects = useMemo(
    () => (rawKey ? [...new Set(rawKey.split('\0'))] : EMPTY_PROJECTS),
    [rawKey],
  )
  const projectsKey = normalizedProjects.join('\0')
  const key = mid && online && supported ? `${mid}\0${boot}\0${projectsKey}` : undefined

  const snapshot = useSyncExternalStore(subscribe, () => cache)
  const cached = key ? snapshot.get(key) : undefined

  useEffect(() => {
    if (!enabled || !key || !mid) return
    ensureLoaded(space.call, key, mid, normalizedProjects, false)
  }, [enabled, key, mid, normalizedProjects, space.call])

  const refresh = useCallback(() => {
    if (!key || !mid) return
    ensureLoaded(space.call, key, mid, normalizedProjects, true)
  }, [key, mid, normalizedProjects, space.call])

  if (!enabled || !mid || !entry || !online) {
    return { skills: EMPTY, status: 'idle', refresh }
  }
  if (!supported) {
    return { skills: EMPTY, status: 'unsupported', refresh }
  }
  if (!cached) {
    return { skills: EMPTY, status: 'loading', refresh }
  }
  return {
    skills: cached.skills,
    status: cached.status,
    ...(cached.error !== undefined ? { error: cached.error } : {}),
    refresh,
  }
}
