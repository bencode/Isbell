// The right column's Agents: the agents running on the machines online, a role once, under their
// machine, named once there is more than one. Each machine's agents go by how they stand, which each
// row shows: asking, then working, then finished unseen, then standing by; a role with the one it
// reports to on that machine, as a team, its members on a line down from the lead, where the most
// urgent of the team goes. A role no agent runs is not listed: it is memory, which an agent brings
// back. While the column has room each agent takes two lines, else one, else those standing by fold
// into a line (model/list-fit). A machine or a team folds away, and stays so. Opening one looks at it
// over the workspace, unless it is the tab on screen.

import { useRef, useState } from 'react'
import { useAgentShares } from '../../core/agent-shares'
import { type Key, useI18n } from '../../core/i18n'
import { type Layout, markAllSeen, setActiveFilter, toggleAgentFold, useLocal } from '../../core/prefs'
import { useRoster } from '../../core/roster'
import { useProjects, useSpaceView } from '../../core/space'
import { sharedTo } from '../../model/agent-share'
import { foldedIdle, listFit } from '../../model/list-fit'
import { lanes, paneKey, placedKey } from '../../model/projects'
import { type Lane, listOrder, teamBlocks } from '../../model/roles'
import { sessionTabId, tabOf } from '../../model/tabs'
import { useElementHeight } from '../../utils/element-height'
import { keysIn, usePinned } from '../../utils/held-order'
import { useNow } from '../../utils/time'
import { AgentRow, type Team } from './agent-row'
import { SharePanel, ShareToggle } from './agent-share/share-panel'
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
]

/** Each state's dot, as its agents' rows have it, without the ring a working one's has there. */
const FILTER_DOTS: Readonly<Record<Exclude<Filter, 'all'>, string>> = {
  blocked: 'bg-warn',
  working: 'bg-accent',
  finished: 'bg-ok',
  idle: 'bg-line-strong',
}

/** The filter that shows a team, by the lane the team is in. */
const FILTER_OF: Readonly<Record<Lane, Filter>> = {
  asking: 'blocked',
  running: 'working',
  finished: 'finished',
  standing: 'idle',
}

/** What a working agent works with is read again this often, while shown. */
const TOOLS_EVERY_MS = 5000

export function ActiveSessions() {
  const t = useI18n()
  const now = useNow()
  const { activeFilter: filter, agentFolds, agentSharesOpen } = useLocal().layout
  const { peek: peeked, open, search } = usePeek()
  const onScreen = tabOf(search, isTab)
  // One looked at in a share is shown with the share's agents.
  const peek = peeked?.space ? null : peeked
  const { mids, members, placings, roles, teamLane, placedBy, doingOf } = useRoster()
  const { machines } = useSpaceView()
  const shares = sharedTo(useAgentShares())
  const listRef = useRef<HTMLDivElement>(null)
  const height = useElementHeight(listRef)
  // The machines whose agents standing by, folded for want of room, were shown: until the page goes.
  const [idleShown, setIdleShown] = useState<ReadonlySet<string>>(new Set())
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
  const peekKey = peek ? paneKey(peek.mid, peek.paneId) : undefined
  // The one looked at stays in its place, as looking marks it seen.
  const slots = usePinned(ordered, peekKey)
  const asks = (key: string) => placedBy.get(key)?.session.status === 'blocked'

  const all = filter === 'all'
  const countOf = (value: Filter) =>
    value === 'all' ? members.length : members.filter(m => FILTER_OF[laneOf(m.key)] === value).length
  // Folds hold for all of them: a filter shows each it picks.
  const folded = (key: string) => all && agentFolds.includes(key)
  const teamFold = (mid: string, lead: string) => {
    const name = roles.get(lead)
    return name ? `team:${mid}:${name.toLowerCase()}` : undefined
  }

  // Each machine's teams, as blocks, with what each shows of itself: a folded team its lead alone.
  const listed = mids.flatMap(mid => {
    const keys = keysIn(slots, mid).filter(key => all || FILTER_OF[laneOf(key)] === filter)
    if (!keys.length) return []
    const blocks = teamBlocks(keys, key => key, placings).map(block => {
      const foldKey = block.lead ? teamFold(mid, block.lead) : undefined
      const shut = !!foldKey && folded(foldKey)
      return { ...block, foldKey, shut, rows: (block.lead ? 1 : 0) + (shut ? 0 : block.members.length) }
    })
    return [{ mid, keys, blocks, shut: named && folded(`machine:${mid}`) }]
  })
  const fit = listFit(
    height,
    listed.map(m => ({ heading: named, blocks: m.shut ? [] : m.blocks.map(b => b.rows) })),
  )
  const { compact } = fit

  const row = (key: string, team?: Team) => {
    const placed = placedBy.get(key)
    if (!placed) return null
    const { mid, paneId } = placed.session
    const role = roles.get(key)
    const placing = placings.get(key)
    const reportsTo = placing?.under && placing.under !== placing.team ? roles.get(placing.under) : undefined
    return (
      <AgentRow
        key={key}
        placed={placed}
        role={role}
        doing={doingOf(mid, role)}
        reportsTo={reportsTo}
        compact={compact}
        toolsEvery={TOOLS_EVERY_MS}
        team={team}
        sharedTo={shares.get(key)}
        now={now}
        peeking={peek?.mid === mid && peek.paneId === paneId}
        current={onScreen === sessionTabId(mid, paneId)}
        onOpen={terminal => open(placed, terminal)}
      />
    )
  }
  // A team: its lead, then the others on a line down from the lead's face. One whose lead stays
  // elsewhere for now, as the one looked at does, comes without it, set in as no member.
  type Block = (typeof listed)[number]['blocks'][number]
  const team = ({ team, lead, members: led, foldKey, shut }: Block) => {
    const toggle =
      all && foldKey && led.length
        ? {
            count: led.length,
            open: !shut,
            asking: shut && led.some(asks),
            onToggle: () => toggleAgentFold(foldKey),
          }
        : undefined
    return (
      // By the first of it: a team split for now, as by the one looked at, is two blocks.
      <div key={lead ?? led[0] ?? team} className="flex flex-none flex-col gap-0.5">
        {lead ? row(lead, toggle) : null}
        {led.length && !shut ? (
          <div
            className={
              lead
                ? `flex flex-col gap-0.5 border-l border-line-strong pl-[3px] ${compact ? 'ml-[13px]' : 'ml-[19px]'}`
                : 'flex flex-col gap-0.5'
            }
          >
            {led.map(key => row(key))}
          </div>
        ) : null}
      </div>
    )
  }

  // How each stands is on its row. The teams standing by, the last, fold into a line for want of
  // room (model/list-fit); unfolded is what the fold keeps.
  const machineRows = (mid: string, blocks: Block[]) => {
    const idle = idleShown.has(mid)
      ? []
      : foldedIdle(blocks, {
          fit,
          all,
          standing: b => laneOf(b.team) === 'standing',
          looked: b => !!peekKey && (b.lead === peekKey || b.members.includes(peekKey)),
        })
    if (!idle.length) return blocks.map(team)
    const keys = idle.flatMap(b => [...(b.lead ? [b.lead] : []), ...b.members])
    const names = keys.slice(0, 4).map(key => roles.get(key) ?? placedBy.get(key)?.session.name ?? '')
    return [
      ...blocks.filter(b => !idle.includes(b)).map(team),
      <button
        key="idle"
        type="button"
        aria-expanded={false}
        onClick={() => setIdleShown(shown => new Set([...shown, mid]))}
        className="flex h-7 flex-none cursor-pointer items-center gap-2 rounded-[7px] border-0 bg-transparent px-2 text-left text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden className="grid w-3 flex-none place-items-center">
          <span className="size-2 rounded-full shadow-[inset_0_0_0_1.5px_var(--faint)]" />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {t('active.idleCount', { n: keys.length })} · {names.filter(Boolean).join(t('agentShare.and'))}
          {keys.length > 4 ? '…' : ''}
        </span>
      </button>,
    ]
  }

  const groups = listed.map(({ mid, keys, blocks, shut }) => {
    const name = machines.find(m => m.state.machine.id === mid)?.state.machine.name ?? mid
    return (
      <section key={mid} className="flex flex-none flex-col gap-1">
        {named ? (
          <MachineHeading
            name={name}
            count={keys.length}
            asking={keys.filter(asks).length}
            open={!shut}
            {...(all ? { onToggle: () => toggleAgentFold(`machine:${mid}`) } : {})}
          />
        ) : null}
        {shut ? null : machineRows(mid, blocks)}
      </section>
    )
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
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-2 pt-0.5 pb-3.5">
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
  const seeAll = () => markAllSeen(finished.map(p => ({ key: placedKey(p), since: p.session.statusSince })))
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
