// The agents as a computer's right column and a phone's Agents tab both list them: every role in the
// books of the machines online, each once, run or not, and every agent there with none, placed in
// teams by the one each reports to, each team by the most urgent of its members.

import { type Doing, doingFor } from '../model/goals'
import { lanes, type Placed, placedKey } from '../model/projects'
import {
  type Away,
  awayRoles,
  LANES,
  type Lane,
  type Member,
  membersOf,
  oneEach,
  type Place,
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
  /** Every role once, run or not, and every agent with none, by their places. */
  members: Member[]
  /** Where each goes: its team, its lead, and the place of the team. */
  placings: ReadonlyMap<string, Placing>
  /** The name of the role of each that has one, by its key. */
  roles: ReadonlyMap<string, string>
  /** The place of each one's team. */
  teamLane: ReadonlyMap<string, Place>
  /** The running agents, by their keys. */
  placedBy: ReadonlyMap<string, Placed>
  /** The roles no agent runs, by their keys. */
  awayBy: ReadonlyMap<string, Away>
  /** What a role on a machine does, by the tasks it follows. */
  doingOf: (mid: string, role: string | undefined) => Doing | undefined
}

export function useRoster(): Roster {
  const live = lanes(useProjects())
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
  const running = oneEach(membersOf(byLane, roleFor))
  const held = new Set(running.flatMap(m => (m.role ? [roleKey(m.machine, m.role.name)] : [])))
  const aways = mids.flatMap(mid => {
    const book = books[mid]?.roles
    return book ? awayRoles(mid, book, held) : []
  })
  const members: Member[] = [
    ...running,
    ...aways.map(({ key, machine, role }) => ({ key, machine, lane: 'away' as const, role })),
  ]
  const placings = new Map(teams(members).map(p => [p.key, p]))
  return {
    mids,
    members,
    placings,
    roles: new Map(members.flatMap(m => (m.role ? [[m.key, m.role.name] as const] : []))),
    teamLane: new Map(members.map(m => [m.key, placings.get(m.key)?.lane ?? m.lane])),
    placedBy: new Map(LANES.flatMap(lane => byLane[lane].map(p => [placedKey(p), p] as const))),
    awayBy: new Map(aways.map(a => [a.key, a])),
    doingOf: (mid, role) => (role ? doingFor(books[mid]?.goals, role) : undefined),
  }
}
