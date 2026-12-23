// The agents as a computer's right column and a phone's Agents tab both list them: the agents running
// on the machines online, a role once, placed in teams by the one each reports to. A role no
// agent runs is memory, not listed: kept apart, to name to an agent, which can bring it back
// (isbell-tools).

import { type RosterCore, rosterOf } from '../model/agent-listing'
import { type Doing, doingFor } from '../model/goals'
import { type Away, awayRoles, roleKey } from '../model/roles'
import { useRoleOf } from './books'
import { useBooks } from './books-store'
import { useProjects, useSpaceView } from './space'

export type Roster = RosterCore & {
  /** The machines online, by id. */
  mids: string[]
  /** The roles no agent runs, to name to an agent: not among the members. */
  away: readonly Away[]
  /** What a role on a machine does, by the tasks it follows. */
  doingOf: (mid: string, role: string | undefined) => Doing | undefined
}

export function useRoster(): Roster {
  const books = useBooks()
  const { machines } = useSpaceView()
  const mids = machines.filter(m => m.online).map(m => m.state.machine.id)
  const core = rosterOf(useProjects(), useRoleOf())
  const held = new Set(core.members.flatMap(m => (m.role ? [roleKey(m.machine, m.role.name)] : [])))
  const away = mids.flatMap(mid => {
    const book = books[mid]?.roles
    return book ? awayRoles(mid, book, held) : []
  })
  return {
    ...core,
    mids,
    away,
    doingOf: (mid, role) => (role ? doingFor(books[mid]?.goals, role) : undefined),
  }
}
