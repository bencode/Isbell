// The Agents list (model/agent-listing) as this browser has it: with a filter, the left column's or a
// phone's own, which shows the agents of one lane, and the machines and teams folded away, which stay
// so, while all are shown.

import { useAgentShares } from '../../core/agent-shares'
import type { Key } from '../../core/i18n'
import { type Layout, toggleAgentFold, useLocal } from '../../core/prefs'
import { type Roster, useRoster } from '../../core/roster'
import { useSpaceView } from '../../core/space'
import { type Ask, agentListing, asksIn, type ListedBlock, type Listing } from '../../model/agent-listing'
import { sharedTo } from '../../model/agent-share'
import type { Lane } from '../../model/roles'
import type { Team } from './agent-line'

export type Filter = Layout['activeFilter']

/** The filter that shows an agent, by its lane. */
export const FILTER_OF: Readonly<Record<Lane, Exclude<Filter, 'all'>>> = {
  asking: 'blocked',
  running: 'working',
  finished: 'finished',
  standing: 'idle',
}

/** The filters, in the order both lists have them. */
export const FILTERS: readonly { value: Filter; label: Key }[] = [
  { value: 'all', label: 'active.all' },
  { value: 'blocked', label: 'active.waiting' },
  { value: 'working', label: 'active.running' },
  { value: 'finished', label: 'active.finished' },
  { value: 'idle', label: 'active.idle' },
]

/** Each state's dot, as its agents' rows have it, without the ring a working one's has there. */
export const FILTER_DOTS: Readonly<Record<Exclude<Filter, 'all'>, string>> = {
  blocked: 'bg-warn',
  working: 'bg-accent',
  finished: 'bg-ok',
  idle: 'shadow-[inset_0_0_0_1.5px_var(--faint)]',
}

export type AgentList = Roster &
  Listing & {
    filter: Filter
    all: boolean
    /** The notes of the shares each agent is in, by its key. */
    sharedTo: ReadonlyMap<string, string[]>
    /** How many the filter shows. */
    countOf: (filter: Filter) => number
    /** As its row has it, but for one with neither role nor title, which goes by what it was asked
     * there: only a row reads that. One out of sight, or a face in the folded column, goes by its
     * session's name instead. */
    nameOf: (key: string) => string
    asks: (key: string) => boolean
    works: (key: string) => boolean
    /** Those listed that ask, with the folds they are in. */
    waiting: Ask[]
    /** The role an agent reports to, unless that one is listed and shown as its lead: by the line down
     * from it, or as the first of their squad. */
    reportsTo: (key: string) => string | undefined
    /** The fold its lead's row has, while all are shown and it has others in it. */
    teamOf: (block: ListedBlock) => Team | undefined
  }

/** The list. `filter`: a phone's own; without one, the left column's. */
export function useAgentList({ filter: own }: { filter?: Filter } = {}): AgentList {
  const { activeFilter, agentFolds } = useLocal().layout
  const filter: Filter = own ?? activeFilter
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
  const works = (key: string) => laneOf.get(key) === 'running'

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
    nameOf: key =>
      roles.get(key) ?? placedBy.get(key)?.session.title ?? placedBy.get(key)?.session.name ?? '',
    asks,
    works,
    waiting: asksIn(listing, asks),
    reportsTo: key => {
      const placing = placings.get(key)
      if (!placing?.under) return undefined
      const { under, team, squad } = placing
      const drawn = shown.has(under) && (under === team || under === squad)
      return drawn ? undefined : roles.get(under)
    },
    teamOf: ({ lead, members: led, foldKey, shut }) =>
      all && foldKey && led.length
        ? {
            count: led.length,
            open: !shut,
            asking: shut && led.some(asks),
            // Not beside a lead that asks: its row has no room to spare.
            running: shut && !(lead && asks(lead)) ? led.filter(works).length : 0,
            onToggle: () => toggleAgentFold(foldKey),
          }
        : undefined,
  }
}
