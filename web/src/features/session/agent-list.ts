// The Agents list (model/agent-listing) as this browser has it: with the filter the right column has,
// which shows the teams of one lane, and the machines and teams folded away, which stay so, while all
// are shown.

import { useAgentShares } from '../../core/agent-shares'
import { type Layout, toggleAgentFold, useLocal } from '../../core/prefs'
import { type Roster, useRoster } from '../../core/roster'
import { useSpaceView } from '../../core/space'
import { type Ask, agentListing, asksIn, type ListedBlock, type Listing } from '../../model/agent-listing'
import { sharedTo } from '../../model/agent-share'
import type { Lane } from '../../model/roles'
import type { Team } from './agent-line'

export type Filter = Layout['activeFilter']

/** The filter that shows a team, by the lane the team is in. */
export const FILTER_OF: Readonly<Record<Lane, Exclude<Filter, 'all'>>> = {
  asking: 'blocked',
  running: 'working',
  finished: 'finished',
  standing: 'idle',
}

export type AgentList = Roster &
  Listing & {
    filter: Filter
    all: boolean
    /** The notes of the shares each agent is in, by its key. */
    sharedTo: ReadonlyMap<string, string[]>
    /** How many the filter shows, counted by the lanes of their teams. */
    countOf: (filter: Filter) => number
    asks: (key: string) => boolean
    /** Those listed that ask, with the folds they are in. */
    waiting: Ask[]
    /** The role an agent reports to, when that is not its team's lead, which the line down from the
     * lead shows. */
    reportsTo: (key: string) => string | undefined
    /** The fold its lead's row has, while all are shown and it has others in it. */
    teamOf: (block: ListedBlock) => Team | undefined
  }

/** The list. `all`: every agent, whatever filter the right column has, for a phone, which has none. */
export function useAgentList({ all: everyone = false }: { all?: boolean } = {}): AgentList {
  const { activeFilter, agentFolds } = useLocal().layout
  const filter: Filter = everyone ? 'all' : activeFilter
  const all = filter === 'all'
  const roster = useRoster()
  const { mids, members, placings, roles, laneOf, placedBy } = roster
  const { machines } = useSpaceView()
  const shares = sharedTo(useAgentShares())
  const online = mids.map(mid => ({
    mid,
    name: machines.find(m => m.state.machine.id === mid)?.state.machine.name ?? mid,
  }))
  const listing = agentListing(roster, online, {
    shows: lane => all || FILTER_OF[lane] === filter,
    // Folds hold for all of them: a filter shows each it picks.
    folds: all ? agentFolds : [],
  })
  const shown = new Set(listing.machines.flatMap(m => m.keys))
  const asks = (key: string) => placedBy.get(key)?.session.status === 'blocked'

  return {
    ...roster,
    ...listing,
    filter,
    all,
    sharedTo: shares,
    countOf: value =>
      value === 'all'
        ? members.length
        : members.filter(m => FILTER_OF[laneOf.get(m.key) ?? 'standing'] === value).length,
    asks,
    waiting: asksIn(listing, asks),
    reportsTo: key => {
      const placing = placings.get(key)
      // A line down from the team's lead shows that one, unless the filter leaves the lead out.
      const drawn = placing?.under === placing?.team && !!placing && shown.has(placing.team)
      return placing?.under && !drawn ? roles.get(placing.under) : undefined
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
