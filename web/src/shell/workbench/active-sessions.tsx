// The right column's Agents: every role in the books of the machines online, and every agent there
// with none, under its machine, named once there is more than one. The roles come first, each once,
// run or not: each with the one it reports to on that machine, as a team, its members on a line down
// from the lead; each machine's teams go by the most urgent of them: asking, then working, then
// finished unseen, then standing by, then run by no agent. The agents with no role follow, as one
// group, but one asking you goes before the roles. A machine,
// a team or that group folds away, and stays so. Opening one looks at it over the workspace, unless
// it is the tab on screen.

import { useAgentShares } from '../../core/agent-shares'
import { useBooks, useRoleOf } from '../../core/books'
import { type Key, useI18n } from '../../core/i18n'
import { type Layout, markAllSeen, setActiveFilter, toggleAgentFold, useLocal } from '../../core/prefs'
import { useProjects, useSpaceView } from '../../core/space'
import { sharedTo } from '../../model/agent-share'
import { doingFor } from '../../model/goals'
import { lanes, type Placed, paneKey } from '../../model/projects'
import {
  awayRoles,
  clustered,
  LANES,
  type Lane,
  type Member,
  membersOf,
  oneEach,
  PLACES,
  type Place,
  type Placing,
  roleKey,
  teamBlocks,
  teams,
} from '../../model/roles'
import { sessionTabId, tabOf } from '../../model/tabs'
import { keysIn, usePinned } from '../../utils/held-order'
import { useNow } from '../../utils/time'
import { AgentRow, type Team } from './agent-row'
import { SharePanel, ShareToggle } from './agent-share/share-panel'
import { AwayRow } from './away-row'
import { MachineHeading } from './machine-heading'
import { usePeek } from './peek'
import { SharedWithMe } from './shared-with-me'
import { isTab } from './tab-kinds'

type Filter = Layout['activeFilter']

const FILTERS: { value: Filter; label: Key }[] = [
  { value: 'all', label: 'active.all' },
  { value: 'blocked', label: 'active.waiting' },
  { value: 'working', label: 'active.running' },
  { value: 'finished', label: 'active.finished' },
  { value: 'idle', label: 'active.idle' },
  { value: 'away', label: 'active.away' },
]

/** Each state's dot, as its agents' rows have it, without the ring a working one's has there. */
const FILTER_DOTS: Readonly<Record<Exclude<Filter, 'all'>, string>> = {
  blocked: 'bg-warn',
  working: 'bg-accent',
  finished: 'bg-ok',
  idle: 'bg-line-strong',
  away: 'shadow-[inset_0_0_0_1.5px_var(--faint)]',
}

/** The filter that shows a team, by the place the team is in. */
const FILTER_OF: Readonly<Record<Place, Filter>> = {
  asking: 'blocked',
  running: 'working',
  finished: 'finished',
  standing: 'idle',
  away: 'away',
}

const keyOf = ({ session }: Placed) => paneKey(session.mid, session.paneId)

export function ActiveSessions() {
  const t = useI18n()
  const now = useNow()
  const { activeFilter: filter, agentFolds, agentSharesOpen } = useLocal().layout
  const live = lanes(useProjects())
  const { peek: peeked, open, search } = usePeek()
  const onScreen = tabOf(search, isTab)
  // One looked at in a share is shown with the share's agents.
  const peek = peeked?.space ? null : peeked
  const roleFor = useRoleOf()
  const books = useBooks()
  const { machines } = useSpaceView()
  const shares = sharedTo(useAgentShares())
  const mids = machines.filter(m => m.online).map(m => m.state.machine.id)

  const lanesNow: Record<Lane, Placed[]> = {
    asking: live.asking,
    running: live.running,
    finished: [...live.finished].reverse(),
    standing: live.standing,
  }
  const running = oneEach(membersOf(lanesNow, roleFor))
  const held = new Set(running.flatMap(m => (m.role ? [roleKey(m.machine, m.role.name)] : [])))
  const aways = mids.flatMap(mid => {
    const book = books[mid]?.roles
    return book ? awayRoles(mid, book, held) : []
  })
  // Every role once, run or not, and every agent with none.
  const members: Member[] = [
    ...running,
    ...aways.map(({ key, machine, role }) => ({ key, machine, lane: 'away' as const, role })),
  ]
  const placings = new Map<string, Placing>(teams(members).map(p => [p.key, p]))
  const roles = new Map(members.flatMap(m => (m.role ? [[m.key, m.role.name] as const] : [])))
  const teamLane = new Map(members.map(m => [m.key, placings.get(m.key)?.lane ?? m.lane]))
  // With agents on one machine only, as most have, its name says nothing: it is left out, with its fold.
  const named = new Set(members.map(m => m.machine)).size > 1
  // On each machine, the teams by their place, each one together.
  const ordered = mids.flatMap(mid =>
    PLACES.flatMap(place =>
      clustered(
        members.filter(m => m.machine === mid && teamLane.get(m.key) === place).map(m => m.key),
        placings,
      ).map(key => ({ key, group: mid })),
    ),
  )
  // The one looked at stays in its place on its machine, as looking marks it seen.
  const slots = usePinned(ordered, peek ? paneKey(peek.mid, peek.paneId) : undefined)
  const placedBy = new Map(LANES.flatMap(lane => lanesNow[lane].map(p => [keyOf(p), p] as const)))
  const awayBy = new Map(aways.map(a => [a.key, a]))
  const asks = (key: string) => placedBy.get(key)?.session.status === 'blocked'

  const all = filter === 'all'
  const filterOf = (key: string) => FILTER_OF[teamLane.get(key) ?? 'standing']
  const countOf = (value: Filter) =>
    value === 'all' ? members.length : members.filter(m => filterOf(m.key) === value).length
  // Folds hold for all of them: a filter shows each it picks.
  const folded = (key: string) => all && agentFolds.includes(key)
  const doingOf = (mid: string, role: string | undefined) =>
    role ? doingFor(books[mid]?.goals, role) : undefined

  const row = (key: string, team?: Team) => {
    const placed = placedBy.get(key)
    const away = awayBy.get(key)
    if (away)
      return <AwayRow key={key} away={away} doing={doingOf(away.machine, away.role.name)} team={team} />
    if (!placed) return null
    const { mid, paneId } = placed.session
    const role = roles.get(key)
    return (
      <AgentRow
        key={key}
        placed={placed}
        role={role}
        doing={doingOf(mid, role)}
        team={team}
        sharedTo={shares.get(key)}
        now={now}
        peeking={peek?.mid === mid && peek.paneId === paneId}
        current={onScreen === sessionTabId(mid, paneId)}
        onOpen={terminal => open(placed, terminal)}
      />
    )
  }
  // Each team as one block: its lead, then the others on a line down from the lead's face.
  const teamRows = (mid: string, keys: string[]) =>
    teamBlocks(keys, key => key, placings).map(({ team, lead, members }) => {
      const name = lead && roles.get(lead)
      const foldKey = name ? `team:${mid}:${name.toLowerCase()}` : undefined
      const shut = foldKey ? folded(foldKey) : false
      const toggle =
        all && foldKey && members.length
          ? {
              count: members.length,
              open: !shut,
              asking: shut && members.some(asks),
              onToggle: () => toggleAgentFold(foldKey),
            }
          : undefined
      return (
        <div key={team} className="flex flex-none flex-col">
          {lead ? row(lead, toggle) : null}
          {members.length && !shut ? (
            <div className="ml-[19px] flex flex-col border-l border-line-strong pl-[3px]">
              {members.map(key => row(key))}
            </div>
          ) : null}
        </div>
      )
    })

  // The roles, with any agent without one that asks before them, and the others after them, as a group.
  const machineAgents = (mid: string, keys: string[]) => {
    const loose = keys.filter(key => !roles.has(key))
    const rest = loose.filter(key => !asks(key))
    const foldKey = `loose:${mid}`
    const shut = folded(foldKey)
    return (
      <>
        {loose.filter(asks).map(key => row(key))}
        {teamRows(
          mid,
          keys.filter(key => roles.has(key)),
        )}
        {rest.length ? (
          // A line apart from the roles over it, as not one of them.
          <div className={rest.length < keys.length ? 'border-t border-line pt-1' : ''}>
            <MachineHeading
              name={t('active.loose')}
              count={rest.length}
              asking={0}
              running={rest.filter(key => placedBy.get(key)?.session.status === 'working').length}
              open={!shut}
              {...(all ? { onToggle: () => toggleAgentFold(foldKey) } : {})}
            />
          </div>
        ) : null}
        {shut ? null : rest.map(key => row(key))}
      </>
    )
  }

  const groups = mids.flatMap(mid => {
    const keys = keysIn(slots, mid).filter(
      key => (placedBy.has(key) || awayBy.has(key)) && (all || filterOf(key) === filter),
    )
    if (!keys.length) return []
    const foldKey = `machine:${mid}`
    const shut = named && folded(foldKey)
    const name = machines.find(m => m.state.machine.id === mid)?.state.machine.name ?? mid
    return [
      <section key={mid} className="flex flex-none flex-col gap-1.5">
        {named ? (
          <MachineHeading
            name={name}
            count={keys.length}
            asking={keys.filter(asks).length}
            open={!shut}
            {...(all ? { onToggle: () => toggleAgentFold(foldKey) } : {})}
          />
        ) : null}
        {shut ? null : machineAgents(mid, keys)}
      </section>,
    ]
  })
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* One line: narrower than the names need, each state keeps its dot and count, named on pointing. */}
      <div className="@container flex-none px-2 pt-1.5 pb-1">
        <div className="flex items-center gap-0.5 overflow-hidden">
          {FILTERS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              aria-label={`${t(label)} ${countOf(value)}`}
              title={t(label)}
              onClick={() => setActiveFilter(value)}
              className={`inline-flex h-6 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 px-2 text-xs whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${filter === value ? 'bg-selected font-medium text-text' : 'bg-transparent text-muted hover:bg-hover'}`}
            >
              {value === 'all' ? (
                t(label)
              ) : (
                <>
                  <span aria-hidden className={`size-1.5 flex-none rounded-full ${FILTER_DOTS[value]}`} />
                  <span className="hidden @[440px]:inline">{t(label)}</span>
                </>
              )}
              <span className="font-normal text-faint">{countOf(value)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-2 pt-0.5 pb-3.5">
        {groups.length ? (
          groups
        ) : (
          <p className="m-0 px-2 py-2.5 text-[13px] text-muted">{t('active.none')}</p>
        )}
        <SharedWithMe shows={lane => all || FILTER_OF[lane] === filter} now={now} />
      </div>
      {agentSharesOpen ? <SharePanel /> : null}
    </div>
  )
}

/** The column's bar: marking the finished seen, and the shares. */
export function AgentsTools() {
  return (
    <span className="flex items-center gap-0.5">
      <MarkAllSeen />
      <ShareToggle />
    </span>
  )
}

/** Marks every agent that finished as seen, in the column's bar; nothing while none has. */
export function MarkAllSeen() {
  const t = useI18n()
  const { finished } = lanes(useProjects())
  if (!finished.length) return null
  const seeAll = () => markAllSeen(finished.map(p => ({ key: keyOf(p), since: p.session.statusSince })))
  return (
    <button
      type="button"
      onClick={seeAll}
      className="h-6 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
    >
      {t('active.markAllSeen')}
    </button>
  )
}
