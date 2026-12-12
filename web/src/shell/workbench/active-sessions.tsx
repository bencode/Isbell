// The right column's Agents: the agents running on the machines online, a role once, under their
// machine, named once there is more than one. Each machine's agents go by how they stand, which each
// row shows: asking, then working, then finished unseen, then standing by; a role with the one it
// reports to on that machine, as a team, its members on a line down from the lead, where the most
// urgent of the team goes. A role no agent runs is not listed: it is memory, which an agent brings
// back. While the column has room each agent takes two lines, else one, else those standing by fold
// into a line (model/list-fit). A machine or a team folds away, and stays so. Opening one looks at it
// over the workspace, unless it is the tab on screen.

import { useRef, useState } from 'react'
import { useI18n } from '../../core/i18n'
import { markAllSeen, toggleAgentFold, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { MachineHeading } from '../../features/machine/machine-heading'
import { AgentFilters } from '../../features/session/agent-filters'
import type { Team } from '../../features/session/agent-line'
import { FILTER_OF, type ListedBlock, useAgentList } from '../../features/session/agent-list'
import { foldedIdle, listFit } from '../../model/list-fit'
import { lanes, paneKey, placedKey } from '../../model/projects'
import { sessionTabId, tabOf } from '../../model/tabs'
import { useElementHeight } from '../../utils/element-height'
import { useNow } from '../../utils/time'
import { AgentRow } from './agent-row'
import { SharePanel, ShareToggle } from './agent-share/share-panel'
import { usePeek } from './peek'
import { SharedWithMe } from './shared-with-me'
import { isTab } from './tab-kinds'

/** What a working agent works with is read again this often, while shown. */
const TOOLS_EVERY_MS = 5000

export function ActiveSessions() {
  const t = useI18n()
  const now = useNow()
  const { agentSharesOpen } = useLocal().layout
  const { peek: peeked, open, search } = usePeek()
  const onScreen = tabOf(search, isTab)
  // One looked at in a share is shown with the share's agents.
  const peek = peeked?.space ? null : peeked
  const peekKey = peek ? paneKey(peek.mid, peek.paneId) : undefined
  // The one looked at stays in its place, as looking marks it seen.
  const list = useAgentList(peekKey)
  const { filter, all, named, machines: listed, roles, placedBy, doingOf, laneOf, asks } = list
  const listRef = useRef<HTMLDivElement>(null)
  const height = useElementHeight(listRef)
  // The machines whose agents standing by, folded for want of room, were shown: until the page goes.
  const [idleShown, setIdleShown] = useState<ReadonlySet<string>>(new Set())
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
    return (
      <AgentRow
        key={key}
        placed={placed}
        role={role}
        doing={doingOf(mid, role)}
        reportsTo={list.reportsTo(key)}
        compact={compact}
        toolsEvery={TOOLS_EVERY_MS}
        team={team}
        sharedTo={list.sharedTo.get(key)}
        now={now}
        peeking={peek?.mid === mid && peek.paneId === paneId}
        current={onScreen === sessionTabId(mid, paneId)}
        onOpen={terminal => open(placed, terminal)}
      />
    )
  }
  // A team: its lead, then the others on a line down from the lead's face. One whose lead stays
  // elsewhere for now, as the one looked at does, comes without it, set in as no member.
  const team = (block: ListedBlock) => {
    const { team, lead, members: led, shut } = block
    const toggle = list.teamOf(block)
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
  const machineRows = (mid: string, blocks: ListedBlock[]) => {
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

  const groups = listed.map(({ mid, name, keys, blocks, shut }) => (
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
  ))
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <AgentFilters filter={filter} countOf={list.countOf} />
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
