// The Agents list as a computer's right column and a phone's Agents tab both show it: the agents
// running on the machines online, a role once, under their machine. Each machine's agents go by how
// they stand: asking, then working, then finished unseen, then standing by; a role with the one it
// reports to on that machine, as a team, where the most urgent of the team goes. A filter shows the
// teams of one lane; a machine or a team folds away, and stays so, while all are shown.

import { useAgentShares } from '../../core/agent-shares'
import { type Layout, toggleAgentFold, useLocal } from '../../core/prefs'
import { type Roster, useRoster } from '../../core/roster'
import { useSpaceView } from '../../core/space'
import { sharedTo } from '../../model/agent-share'
import { type Lane, listOrder, type TeamBlock, teamBlocks } from '../../model/roles'
import { keysIn, usePinned } from '../../utils/held-order'
import type { Team } from './agent-line'

export type Filter = Layout['activeFilter']

/** The filter that shows a team, by the lane the team is in. */
export const FILTER_OF: Readonly<Record<Lane, Exclude<Filter, 'all'>>> = {
  asking: 'blocked',
  running: 'working',
  finished: 'finished',
  standing: 'idle',
}

/** A team as listed, with its fold and how many rows it shows: a folded team its lead alone. */
export type ListedBlock = TeamBlock<string> & { foldKey: string | undefined; shut: boolean; rows: number }

/** A machine's agents as listed: their keys, its teams, and whether it is folded away. */
export type ListedMachine = {
  mid: string
  name: string
  keys: string[]
  blocks: ListedBlock[]
  shut: boolean
}

export type AgentList = Roster & {
  filter: Filter
  all: boolean
  /** Agents run on more than one machine, so each machine's name is shown, with its fold. */
  named: boolean
  machines: ListedMachine[]
  /** The notes of the shares each agent is in, by its key. */
  sharedTo: ReadonlyMap<string, string[]>
  /** How many the filter shows, counted by the lanes of their teams. */
  countOf: (filter: Filter) => number
  laneOf: (key: string) => Lane
  asks: (key: string) => boolean
  /** The role an agent reports to, when that is not its team's lead, which the line down from the
   * lead shows. */
  reportsTo: (key: string) => string | undefined
  /** The fold its lead's row has, while all are shown and it has others in it. */
  teamOf: (block: ListedBlock) => Team | undefined
}

/** The list, with the agent `pinned` kept in its place, as looking at it marks it seen. `all`: every
 * agent, whatever filter the right column has, for a phone, which has none. */
export function useAgentList(pinned?: string, { all: everyone = false }: { all?: boolean } = {}): AgentList {
  const { activeFilter, agentFolds } = useLocal().layout
  const filter: Filter = everyone ? 'all' : activeFilter
  const roster = useRoster()
  const { mids, members, placings, roles, teamLane, placedBy } = roster
  const { machines } = useSpaceView()
  const shares = sharedTo(useAgentShares())
  // With agents on one machine only, as most have, its name says nothing: it is left out, with its fold.
  const named = new Set(members.map(m => m.machine)).size > 1
  const laneOf = (key: string) => teamLane.get(key) ?? 'standing'
  // Each machine's agents in their order: each team together, where its most urgent goes.
  const ordered = mids.flatMap(mid =>
    listOrder(
      members.filter(m => m.machine === mid),
      placings,
    ).map(key => ({ key, group: mid })),
  )
  const slots = usePinned(ordered, pinned)
  const all = filter === 'all'
  const asks = (key: string) => placedBy.get(key)?.session.status === 'blocked'
  // Folds hold for all of them: a filter shows each it picks.
  const folded = (key: string) => all && agentFolds.includes(key)
  const teamFold = (mid: string, lead: string) => {
    const name = roles.get(lead)
    return name ? `team:${mid}:${name.toLowerCase()}` : undefined
  }

  const listed = mids.flatMap(mid => {
    const keys = keysIn(slots, mid).filter(key => all || FILTER_OF[laneOf(key)] === filter)
    if (!keys.length) return []
    const blocks = teamBlocks(keys, key => key, placings).map(block => {
      const foldKey = block.lead ? teamFold(mid, block.lead) : undefined
      const shut = !!foldKey && folded(foldKey)
      return { ...block, foldKey, shut, rows: (block.lead ? 1 : 0) + (shut ? 0 : block.members.length) }
    })
    const name = machines.find(m => m.state.machine.id === mid)?.state.machine.name ?? mid
    return [{ mid, name, keys, blocks, shut: named && folded(`machine:${mid}`) }]
  })

  return {
    ...roster,
    filter,
    all,
    named,
    machines: listed,
    sharedTo: shares,
    countOf: value =>
      value === 'all' ? members.length : members.filter(m => FILTER_OF[laneOf(m.key)] === value).length,
    laneOf,
    asks,
    reportsTo: key => {
      const placing = placings.get(key)
      return placing?.under && placing.under !== placing.team ? roles.get(placing.under) : undefined
    },
    teamOf: ({ members: led, foldKey, shut }) =>
      all && foldKey && led.length
        ? {
            count: led.length,
            open: !shut,
            asking: shut && led.some(asks),
            onToggle: () => toggleAgentFold(foldKey),
          }
        : undefined,
  }
}
