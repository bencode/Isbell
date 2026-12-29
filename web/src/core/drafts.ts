// Replies written and not sent, one for each agent's pane: kept in this browser, apart from the
// boxes they are written in, so each is there when its session is shown again, wherever that is.

import { useSyncExternalStore } from 'react'

export type Attachment = {
  id: number
  name: string
  size: number
  sent: number
  path?: string
  error?: string
  /** An image's own file, to show it by: held by this page alone, never written down. */
  image?: File
}

/** A list of files, as `useState` holds one. */
export type Held = readonly [Attachment[], (change: (all: Attachment[]) => Attachment[]) => void]

export type Draft = { text: string; files: Attachment[] }

/** What is written down of a draft: its words, and its files that are on the machine. */
type Saved = { text: string; files: { name: string; size: number; path: string }[]; at: number }

const PREFIX = 'isbell.draft.'
/** How long a draft is kept unused: its pane is most likely gone, and its files with it. */
const KEEP = 30 * 24 * 60 * 60 * 1000
const NONE: Draft = { text: '', files: [] }

/** The drafts read or written since the page opened; what is still being uploaded is here alone. */
const drafts = new Map<string, Draft>()
const listeners = new Set<() => void>()

let ids = 0
export const nextId = () => {
  ids += 1
  return ids
}

function parse(raw: string | null): Saved | undefined {
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<Saved> | null
    const ok = typeof saved?.text === 'string' && Array.isArray(saved.files) && typeof saved.at === 'number'
    return ok ? (saved as Saved) : undefined
  } catch {
    return undefined
  }
}

function read(key: string): Draft {
  try {
    const saved = parse(localStorage.getItem(PREFIX + key))
    if (!saved) return NONE
    return { text: saved.text, files: saved.files.map(f => ({ ...f, id: nextId(), sent: f.size })) }
  } catch (err) {
    console.warn('could not read a draft', err)
    return NONE
  }
}

function write(key: string, { text, files }: Draft) {
  const landed = files.flatMap(({ name, size, path }) => (path ? [{ name, size, path }] : []))
  try {
    if (!text && !landed.length) localStorage.removeItem(PREFIX + key)
    else
      localStorage.setItem(
        PREFIX + key,
        JSON.stringify({ text, files: landed, at: Date.now() } satisfies Saved),
      )
  } catch (err) {
    console.warn('could not keep a draft', err)
  }
}

export function draftOf(key: string): Draft {
  const held = drafts.get(key)
  if (held) return held
  const draft = read(key)
  drafts.set(key, draft)
  return draft
}

export function changeDraft(key: string, change: (d: Draft) => Partial<Draft>) {
  const was = draftOf(key)
  const draft = { ...was, ...change(was) }
  drafts.set(key, draft)
  write(key, draft)
  for (const listener of listeners) listener()
}

/** Clears the draft once a send starts. */
export const clearDraft = (key: string) => changeDraft(key, () => ({ text: '', files: [] }))

/** Puts a failed send back ahead of anything written or attached since. */
export const restoreDraft = (key: string, sent: Draft) =>
  changeDraft(key, d => ({
    text: !sent.text.trim() ? d.text : !d.text.trim() ? sent.text : `${sent.text.trimEnd()}\n${d.text}`,
    files: [...sent.files.filter(s => !d.files.some(f => f.id === s.id)), ...d.files],
  }))

/** Drops the drafts left unused for long. */
export function dropOldDrafts(now = Date.now()) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX)) continue
      const saved = parse(localStorage.getItem(key))
      if (!saved || now - saved.at > KEEP) localStorage.removeItem(key)
    }
  } catch (err) {
    console.warn('could not drop old drafts', err)
  }
}

/** Forgets those held here; `clearLocal` removes what is written down. */
export function forgetDrafts() {
  drafts.clear()
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The draft of the pane named by `key` (`paneKey`). */
export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => draftOf(key))
