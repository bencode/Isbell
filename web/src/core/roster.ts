// The agents as a computer's right column and a phone's Agents tab both list them: the agents running
// on the machines online, a role once, placed in teams by the one each reports to. A role no
// agent runs is memory, not listed: kept apart, to name to an agent, which can bring it back
// (isbell-tools).

import { type Doing, doingFor } from '../model/goals'
import { lanes, openedOrder, type Placed, placedKey } from '../model/projects'
import {
  type Away,
  awayRoles,
  LANES,
  type Lane,
  type Member,
  membersOf,
  oneEach,
  openedKeys,
  type Placing,
  roleKey,
  teams,
} from '../model/roles'
import { useRoleOf } from './books'
import { useBooks } from './books-store'
import { useProjects, useSpaceView } from './space'

export type Roster = {
  /** The machines online, by id. */
  mids: string[]
  /** The running agents, a role once, by their lanes. */
  members: Member[]
  /** Their keys, the last opened first on each machine, however they stand. */
  opened: string[]
  /** Where each goes: its team, its lead, and the lane of the team. */
  placings: ReadonlyMap<string, Placing>
  /** The name of the role of each that has one, by its key. */
  roles: ReadonlyMap<string, string>
  /** The lane of each one's team. */
  teamLane: ReadonlyMap<string, Lane>
  /** The running agents, by their keys. */
  placedBy: ReadonlyMap<string, Placed>
  /** The roles no agent runs, to name to an agent: not among the members. */
  away: readonly Away[]
  /** What a role on a machine does, by the tasks it follows. */
  doingOf: (mid: string, role: string | undefined) => Doing | undefined
}

export function useRoster(): Roster {
  const projects = useProjects()
  const live = lanes(projects)
  const roleFor = useRoleOf()
  const books = useBooks()
  const { machines } = useSpaceView()
  const mids = machines.filter(m => m.online).map(m => m.state.machine.id)
  const byLane: Record<Lane, Placed[]> = {
    asking: live.asking,
    running: live.running,
    finished: [...live.finished].reverse(),
    standing: live.standing,
  }
  const members = oneEach(membersOf(byLane, roleFor))
  const running = openedOrder(projects).map((p): Member => {
    const role = roleFor(p)
    return { key: placedKey(p), machine: p.session.mid, lane: 'running', ...(role ? { role } : {}) }
  })
  const held = new Set(members.flatMap(m => (m.role ? [roleKey(m.machine, m.role.name)] : [])))
  const away = mids.flatMap(mid => {
    const book = books[mid]?.roles
    return book ? awayRoles(mid, book, held) : []
  })
  const placings = new Map(teams(members).map(p => [p.key, p]))
  return {
    mids,
    members,
    opened: openedKeys(running, members),
    placings,
    roles: new Map(members.flatMap(m => (m.role ? [[m.key, m.role.name] as const] : []))),
    teamLane: new Map(members.map(m => [m.key, placings.get(m.key)?.lane ?? m.lane])),
    placedBy: new Map(LANES.flatMap(lane => byLane[lane].map(p => [placedKey(p), p] as const))),
    away,
    doingOf: (mid, role) => (role ? doingFor(books[mid]?.goals, role) : undefined),
  }
}
