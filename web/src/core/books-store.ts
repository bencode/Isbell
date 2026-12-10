// The books read from each machine, as the page holds them: kept apart from their pull (core/books)
// so the projects (core/space) can read the roles without the pull's own reach into the space.

import { useSyncExternalStore } from 'react'
import type { Goals } from '../model/goals'
import type { Messages } from '../model/messages'
import type { Roles } from '../model/roles'

/** A machine's books; one it has none of is left out, as on a machine whose isbell predates it. */
export type Books = { roles?: Roles; goals?: Goals; messages?: Messages }

let books: Readonly<Record<string, Books>> = {}
// Each machine's roles alone, so what reads them moves on only when they change.
let roleBooks: Readonly<Record<string, Roles | undefined>> = {}
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The books held now, by machine id. */
export const heldBooks = () => books

/** Holds machine `mid`'s book of `kind`, or none. */
export function settle<K extends keyof Books>(mid: string, kind: K, book: Books[K] | undefined) {
  const { [kind]: _, ...rest } = books[mid] ?? {}
  books = { ...books, [mid]: book === undefined ? rest : { ...rest, [kind]: book } }
  if (kind === 'roles') roleBooks = { ...roleBooks, [mid]: book as Roles | undefined }
  for (const listener of listeners) listener()
}

/** Every machine's roles, by machine id. */
export const useRoleBooks = (): Readonly<Record<string, Roles | undefined>> =>
  useSyncExternalStore(subscribe, () => roleBooks)

/** Every machine's books, by machine id. */
export const useBooks = (): Readonly<Record<string, Books>> => useSyncExternalStore(subscribe, heldBooks)
