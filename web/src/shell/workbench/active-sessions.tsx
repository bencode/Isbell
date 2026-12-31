// The left column's Agents: the agents running on the machines online, a role once, under their
// machine, named once there is more than one. Each machine's agents keep their places, the last opened
// first, whatever each does, which its row shows; a role with the one it reports to on that machine,
// as a team, its members on a line down from the lead, those of a lead among them with it. Named roles
// that are not running appear in a collapsed Offline section at the bottom under the All filter. A
// machine or a team folds away, and stays so. Those that ask out of sight are said at the foot.
// Opening one looks at it over the workspace, unless it is the tab on screen.

import { CheckCheck } from 'lucide-react'
import { Fragment, useMemo } from 'react'
import { SMALL_ICON } from '../../components/icon-button'
import { useI18n } from '../../core/i18n'
import { markAllSeen, toggleAgentFold, useLocal } from '../../core/prefs'
import { useRecordLookup } from '../../core/session-records'
import { useProjects, useSpaceView } from '../../core/space'
import type { Team } from '../../features/session/agent-line'
import { FILTER_OF, useAgentList } from '../../features/session/agent-list'
import { type ListedBlock, offlineRoles } from '../../model/agent-listing'
import { lanes, placedKey } from '../../model/projects'
import { squadsOf } from '../../model/roles'
import { sessionTabId, tabOf } from '../../model/tabs'
import { useKeptScroll } from '../../utils/kept-scroll'
import { useNow } from '../../utils/time'
import { AgentFilters } from './agent-filters'
import { AgentRow } from './agent-row'
import { SharePanel, ShareToggle } from './agent-share/share-panel'
import { AskingStrip } from './asking-strip'
import { GroupHeading, HEADING } from './column'
import { OfflineAgents } from './offline-agents'
import { usePeek } from './peek'
import { SharedWithMe } from './shared-with-me'
import { isTab } from './tab-kinds'

/** What a working agent works with is read again this often, while shown. */
const TOOLS_EVERY_MS = 5000

type RowOf = { team?: Team | undefined; led?: 'middle' | 'last'; squad?: 'lead' | 'member' }

/** A squad's ground: what its rows take for the column's own, and their colors on that, go by it. */
const SQUAD =
  'overflow-hidden rounded-lg bg-(--bg) [--bg:var(--raised-2)] [--faint:var(--muted)] [--row-hover:color-mix(in_srgb,var(--text)_6%,var(--raised-2))] [--row-selected:color-mix(in_srgb,var(--text)_10%,var(--raised-2))]'

export function ActiveSessions() {
  const t = useI18n()
  const now = useNow()
  const { agentSharesOpen } = useLocal().layout
  const { peek: peeked, open, openTab, search } = usePeek()
  const onScreen = tabOf(search, isTab)
  // One looked at in a share is shown with the share's agents.
  const peek = peeked?.space ? null : peeked
  const projects = useProjects()
  const { machines: machineEntries } = useSpaceView()
  const lookup = useRecordLookup()
  const list = useAgentList()
  const { filter, all, named, machines: listed, roles, placedBy, doingOf, asks, away } = list
  const onlineMachines = useMemo(
    () =>
      machineEntries
        .filter(m => m.online)
        .map(m => ({ mid: m.state.machine.id, name: m.state.machine.name })),
    [machineEntries],
  )
  const offline = useMemo(
    () => offlineRoles(away, projects, onlineMachines, lookup),
    [away, projects, onlineMachines, lookup],
  )
  const scroll = useKeptScroll<HTMLDivElement>()

  const row = (key: string, { team, led, squad }: RowOf = {}) => {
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
        sharedTo={list.sharedTo.get(key)}
        toolsEvery={TOOLS_EVERY_MS}
        now={now}
        team={team}
        led={led}
        squad={squad}
        anchor={key}
        peeking={peek?.mid === mid && peek.paneId === paneId}
        current={onScreen === sessionTabId(mid, paneId)}
        onOpen={(terminal, tab) => (tab ? openTab : open)(placed, terminal)}
      />
    )
  }
  // A team: its lead, then the others on a line down from the lead's face, each squad on a ground of
  // its own.
  const team = (block: ListedBlock) => {
    const { team, lead, members: led, shut } = block
    const squads = shut ? [] : squadsOf(led, list.placings)
    return (
      <Fragment key={lead ?? led[0] ?? team}>
        {lead ? row(lead, { team: list.teamOf(block) }) : null}
        {squads.map((keys, i) => {
          const last = i === squads.length - 1
          if (keys.length === 1)
            return keys.map(key => row(key, lead ? { led: last ? 'last' : 'middle' } : {}))
          return (
            <div
              key={keys[0]}
              className={`relative flex-none pt-0.5 pr-1.5 pb-1 ${lead ? 'pl-[30px]' : 'pl-1.5'}`}
            >
              {lead ? (
                <span
                  aria-hidden
                  className={`absolute top-0 left-[26px] border-l border-line ${last ? 'h-6' : 'bottom-0'}`}
                />
              ) : null}
              <div className={SQUAD}>{keys.map((key, j) => row(key, { squad: j ? 'member' : 'lead' }))}</div>
            </div>
          )
        })}
      </Fragment>
    )
  }

  const groups = listed.map(({ mid, name, keys, blocks, shut }) => (
    <section key={mid} className="flex flex-none flex-col border-b border-line">
      {named ? (
        <GroupHeading
          label={name}
          count={keys.length}
          asking={keys.filter(asks).length}
          sticky
          fold={all ? { open: !shut, onToggle: () => toggleAgentFold(`machine:${mid}`) } : undefined}
        />
      ) : null}
      {shut ? null : blocks.map(team)}
    </section>
  ))
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <AgentFilters filter={filter} countOf={list.countOf} />
      <div {...scroll} className="@container flex min-h-0 flex-1 flex-col overflow-auto pb-[52px]">
        {groups.length ? (
          groups
        ) : (
          <p className="m-0 px-3.5 py-2.5 text-[13px] text-muted">{t('active.none')}</p>
        )}
        <SharedWithMe shows={lane => all || FILTER_OF[lane] === filter} now={now} />
        {all ? (
          <OfflineAgents
            items={offline}
            named={onlineMachines.length > 1}
            now={now}
            shown={peeked ? null : onScreen}
          />
        ) : null}
      </div>
      <AskingStrip
        asks={list.waiting}
        nameOf={list.nameOf}
        listRef={scroll.ref}
        covered={named ? HEADING : 0}
      />
      {agentSharesOpen ? <SharePanel /> : null}
    </div>
  )
}

/** The column's bar: marking the finished seen, and the shares. */
export function AgentsTools() {
  return (
    <span className="flex min-w-0 items-center gap-0.5">
      <MarkAllSeen />
      <ShareToggle />
    </span>
  )
}

/** Marks every agent that finished as seen, in the column's bar, by a mark alone where that is
 * narrow; nothing while none has. */
export function MarkAllSeen() {
  const t = useI18n()
  const { finished } = lanes(useProjects())
  if (!finished.length) return null
  const seeAll = () => markAllSeen(finished.map(p => ({ key: placedKey(p), since: p.session.statusSince })))
  return (
    <button
      type="button"
      onClick={seeAll}
      aria-label={t('active.markAllSeen')}
      title={t('active.markAllSeen')}
      className="h-6 min-w-0 truncate cursor-pointer rounded-md border-0 bg-transparent px-1 @min-[270px]:px-1.5 text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
    >
      <CheckCheck {...SMALL_ICON} className="@min-[270px]:hidden" />
      <span className="hidden @min-[270px]:inline">{t('active.markAllSeen')}</span>
    </button>
  )
}
