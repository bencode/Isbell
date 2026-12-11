// The books read from each machine, held for every view: apart from their reading (`books.ts`), so
// what reads the space's projects can read them too.

import { useSyncExternalStore } from 'react'
import type { Goals } from '../model/goals'
import type { Messages } from '../model/messages'
import type { Roles } from '../model/roles'

/** A machine's books; one it has none of is left out, as on a machine whose isbell predates it. */
export type Books = { roles?: Roles; goals?: Goals; messages?: Messages }

let books: Readonly<Record<string, Books>> = {}
// Each machine's roles alone, kept apart, so what reads only them changes only with them.
let roles: Readonly<Record<string, Roles>> = {}
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Every machine's books as they are now, by machine id. */
export const booksNow = (): Readonly<Record<string, Books>> => books

/** Holds a machine's book of `kind`, or drops it. */
export function settle<K extends keyof Books>(mid: string, kind: K, book: Books[K] | undefined) {
  const { [kind]: _, ...rest } = books[mid] ?? {}
  books = { ...books, [mid]: book === undefined ? rest : { ...rest, [kind]: book } }
  if (kind === 'roles') {
    const { [mid]: _, ...others } = roles
    roles = book === undefined ? others : { ...others, [mid]: book as Roles }
  }
  for (const listener of listeners) listener()
}

/** Every machine's books, by machine id. */
export const useBooks = (): Readonly<Record<string, Books>> => useSyncExternalStore(subscribe, booksNow)

/** Every machine's roles, by machine id: changes with them alone. */
export const useRoleBooks = (): Readonly<Record<string, Roles>> =>
  useSyncExternalStore(subscribe, () => roles)
