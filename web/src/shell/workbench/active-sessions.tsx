// The right column's Agents: the agents running on the machines online, a role once, under their
// machine, named once there is more than one. Each machine's agents keep their places, the last opened
// first, whatever each does, which its row shows; a role with the one it reports to on that machine,
// as a team, its members on a line down from the lead. A role no agent runs is not listed: it is
// memory, which an agent brings back. While the column has room each agent takes two lines, else one
// (model/list-fit). A machine or a team folds away, and stays so. Opening one looks at it over the
// workspace, unless it is the tab on screen.

import { useRef } from 'react'
import { useI18n } from '../../core/i18n'
import { markAllSeen, toggleAgentFold, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { MachineHeading } from '../../features/machine/machine-heading'
import { AgentFilters } from '../../features/session/agent-filters'
import type { Team } from '../../features/session/agent-line'
import { FILTER_OF, type ListedBlock, useAgentList } from '../../features/session/agent-list'
import { listFit } from '../../model/list-fit'
import { lanes, placedKey } from '../../model/projects'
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
  const list = useAgentList()
  const { filter, all, named, machines: listed, roles, placedBy, doingOf, asks } = list
  const listRef = useRef<HTMLDivElement>(null)
  const height = useElementHeight(listRef)
  const { compact } = listFit(
    height,
    listed.map(m => ({ heading: named, blocks: m.shut ? [] : m.blocks.map(b => b.rows) })),
  )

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
  // A team: its lead, then the others on a line down from the lead's face.
  const team = (block: ListedBlock) => {
    const { team, lead, members: led, shut } = block
    const toggle = list.teamOf(block)
    return (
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
      {shut ? null : blocks.map(team)}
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
