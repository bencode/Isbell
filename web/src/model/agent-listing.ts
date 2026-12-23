// The Agents list, as a computer's right column and a phone's Agents tab both show it, worked out of
// the projects: the agents running on the machines online, a role once, under their machine, the last
// opened first; a role with the one it reports to on that machine, as a team, where its lead goes. How
// they stand changes their rows, not their places. As ios/IsbellKit's `agentListing`.

import { toWire, trimSlash } from './files/paths'
import { projectHolding } from './files/worktrees'
import { lanes, openedOrder, type Placed, type Project, placedKey } from './projects'
import {
  type Away,
  LANES,
  type Lane,
  listOrder,
  type Member,
  membersOf,
  oneEach,
  openedKeys,
  type Placing,
  type RoleOf,
  type RoleSession,
  type TeamBlock,
  teamBlocks,
  teams,
} from './roles'
import { lineTime, type SessionLine } from './sessions'

export type RosterCore = {
  /** The running agents, a role once, by their lanes. */
  members: Member[]
  /** Their keys, the last opened first on each machine, however they stand. */
  opened: string[]
  /** Where each goes: its team and its lead. */
  placings: ReadonlyMap<string, Placing>
  /** The name of the role of each that has one, by its key. */
  roles: ReadonlyMap<string, string>
  /** The lane of each. */
  laneOf: ReadonlyMap<string, Lane>
  /** The running agents, by their keys. */
  placedBy: ReadonlyMap<string, Placed>
}

export function rosterOf(projects: Project[], roleFor: (placed: Placed) => RoleOf | undefined): RosterCore {
  const live = lanes(projects)
  const byLane: Record<Lane, Placed[]> = {
    asking: live.asking,
    running: live.running,
    finished: [...live.finished].reverse(),
    standing: live.standing,
  }
  const members = oneEach(membersOf(byLane, roleFor))
  const running = openedOrder(projects).map(p => {
    const role = roleFor(p)
    return { key: placedKey(p), machine: p.session.mid, ...(role ? { role } : {}) }
  })
  const placings = new Map(teams(members).map(p => [p.key, p]))
  return {
    members,
    opened: openedKeys(running, members),
    placings,
    roles: new Map(members.flatMap(m => (m.role ? [[m.key, m.role.name] as const] : []))),
    laneOf: new Map(members.map(m => [m.key, m.lane])),
    placedBy: new Map(LANES.flatMap(lane => byLane[lane].map(p => [placedKey(p), p] as const))),
  }
}

/** A team as listed, with its fold: a folded team shows its lead alone. */
export type ListedBlock = TeamBlock<string> & { foldKey: string | undefined; shut: boolean }

/** A machine's agents as listed: their keys, its teams, and whether it is folded away. */
export type ListedMachine = {
  mid: string
  name: string
  keys: string[]
  blocks: ListedBlock[]
  shut: boolean
}

export type Listing = {
  /** Agents run on more than one machine, so each machine's name is shown, with its fold. */
  named: boolean
  machines: ListedMachine[]
}

const machineFold = (mid: string) => `machine:${mid}`

/** `shows`: whether the agents of a lane are listed. `folds`: the machines (`machine:<mid>`) and teams
 * (`team:<mid>:<lead>`) folded away. */
export function agentListing(
  { members, opened, placings, roles, laneOf, placedBy }: RosterCore,
  online: readonly { mid: string; name: string }[],
  { shows, folds }: { shows: (lane: Lane) => boolean; folds: readonly string[] },
): Listing {
  // With agents on one machine only, as most have, its name says nothing: it is left out, with its fold.
  const named = new Set(members.map(m => m.machine)).size > 1
  const teamFold = (mid: string, lead: string) => {
    const name = roles.get(lead)
    return name ? `team:${mid}:${name.toLowerCase()}` : undefined
  }
  const machines = online.flatMap(({ mid, name }) => {
    const order = listOrder(
      opened.filter(key => placedBy.get(key)?.session.mid === mid),
      placings,
    )
    const keys = order.filter(key => shows(laneOf.get(key) ?? 'standing'))
    if (!keys.length) return []
    const blocks = teamBlocks(keys, key => key, placings).map(block => {
      const foldKey = block.lead ? teamFold(mid, block.lead) : undefined
      return { ...block, foldKey, shut: !!foldKey && folds.includes(foldKey) }
    })
    return [{ mid, name, keys, blocks, shut: named && folds.includes(machineFold(mid)) }]
  })
  return { named, machines }
}

/** An agent that asks, and the folds it is out of sight in, none when its row is there. */
export type Ask = { key: string; folds: string[] }

/** Those listed that ask, in the list's order. */
export const asksIn = ({ machines }: Listing, asks: (key: string) => boolean): Ask[] =>
  machines.flatMap(({ mid, blocks, shut }) =>
    blocks.flatMap(block =>
      [...(block.lead ? [block.lead] : []), ...block.members].filter(asks).map(key => ({
        key,
        folds: [
          ...(shut ? [machineFold(mid)] : []),
          ...(block.shut && block.foldKey && key !== block.lead ? [block.foldKey] : []),
        ],
      })),
    ),
  )

/** From where to where something reaches down the screen, in pixels. */
export type Span = { top: number; bottom: number }

/** Where a row is to someone looking at its list: in it, past one of its ends, or folded away. */
export type Sight = 'shown' | 'above' | 'below' | 'folded'

/** A row cut by no more than this still shows. */
const EDGE = 4

export function sightOf(row: Span | undefined, list: Span): Sight {
  if (!row) return 'folded'
  if (row.top < list.top - EDGE) return 'above'
  return row.bottom > list.bottom + EDGE ? 'below' : 'shown'
}

/** A named role that is not running now, ready for the Offline section of the Agents list. */
export type OfflineRole = {
  key: string
  mid: string
  machine: string
  role: RoleOf
  last: RoleSession
  /** The project holding `last.dir`. */
  project: Project
  /** Last activity time (ms): latest of the loaded session record and `last.at`. */
  at: number
}

/** Offline roles with a recorded session under an existing project, ordered newest activity first. */
export function offlineRoles(
  away: readonly Away[],
  projects: readonly Project[],
  machines: readonly { mid: string; name: string }[],
  lookup: (mid: string, agent: string, id: string) => SessionLine | undefined,
): OfflineRole[] {
  const machineNames = new Map(machines.map(m => [m.mid, m.name]))
  const projectList = [...projects]
  return away
    .flatMap((item): OfflineRole[] => {
      if (!item.last) return []
      const { last } = item
      const cleanDir = trimSlash(toWire(last.dir))
      const project = projectHolding(projectList, item.machine, cleanDir)?.project
      if (!project) return []
      const line = lookup(item.machine, last.agent, last.id)
      return [
        {
          key: item.key,
          mid: item.machine,
          machine: machineNames.get(item.machine) ?? item.machine,
          role: item.role,
          last: cleanDir === last.dir ? last : { ...last, dir: cleanDir },
          project,
          at: line ? Math.max(lineTime(line), last.at) : last.at,
        },
      ]
    })
    .sort((a, b) => b.at - a.at || a.role.name.localeCompare(b.role.name))
}
