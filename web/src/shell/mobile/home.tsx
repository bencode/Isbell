// A phone's first tab, Agents: the list a computer's right column has (features/session/agent-list),
// each agent in two lines a finger's size: a role once, under its machine once there is more than
// one, each machine's in a card, each keeping its place whatever it does, each team
// together, the others on a line down from the lead's face, each squad on a ground of its own. Over it,
// how many stand in each state; a tap on one lists those alone. With no machine online, it says what
// brings the agents back. The page itself scrolls.

import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { toggleAgentFold } from '../../core/prefs'
import { useRecordLookup } from '../../core/session-records'
import { useProjects, useSpaceView } from '../../core/space'
import { MachineHeading } from '../../features/machine/machine-heading'
import type { Team } from '../../features/session/agent-line'
import { type Filter, useAgentList } from '../../features/session/agent-list'
import { type ListedBlock, offlineRoles } from '../../model/agent-listing'
import { agentKindName } from '../../model/agent-name'
import { squadsOf } from '../../model/roles'
import { endedHref } from '../../utils/hrefs'
import { since, useNow } from '../../utils/time'
import { AgentFilters } from './agent-filters'
import { PhoneAgentRow } from './agent-row'
import { PhoneBar, TAP } from './bar'
import { MoreMenu } from './more-menu'
import { usePlaceKept } from './page-place'
import { TabBar, TabTitle, UNDER_TABS } from './tab-bar'

type RowOf = { team?: Team | undefined; led?: boolean; squad?: 'lead' | 'member'; rule?: boolean }

/** The filter it was left with, for coming back to it; opened anew, the page lists all. */
let leftFilter: Filter = 'all'

export function Home() {
  usePlaceKept('home')
  const t = useI18n()
  const now = useNow()
  const { loaded, machines: entries } = useSpaceView()
  const projects = useProjects()
  const lookup = useRecordLookup()
  const [filter, setFilter] = useState(leftFilter)
  const list = useAgentList({ filter })
  const { all, named, machines, roles, placedBy, doingOf, asks, works, away } = list
  const [offlineOpen, setOfflineOpen] = useState(false)

  const onlineMachines = useMemo(
    () => entries.filter(m => m.online).map(m => ({ mid: m.state.machine.id, name: m.state.machine.name })),
    [entries],
  )
  const offline = useMemo(
    () => offlineRoles(away, projects, onlineMachines, lookup),
    [away, projects, onlineMachines, lookup],
  )
  const online = onlineMachines.length
  const none = list.countOf('all') === 0
  // With none running there is no filter to take off.
  const offlineShown = (all || none) && offline.length > 0

  const pick = (value: Filter) => {
    leftFilter = value
    setFilter(value)
  }

  // Each row after a card's first draws the line above it; one led is set in under its lead's face.
  const row = (key: string, { team, led = false, squad, rule = true }: RowOf = {}) => {
    const placed = placedBy.get(key)
    if (!placed) return null
    const role = roles.get(key)
    return (
      <PhoneAgentRow
        key={key}
        placed={placed}
        role={role}
        doing={doingOf(placed.session.mid, role)}
        reportsTo={list.reportsTo(key)}
        sharedTo={list.sharedTo.get(key)}
        team={team}
        led={led}
        squad={squad}
        rule={rule}
        now={now}
      />
    )
  }
  const team = (block: ListedBlock, i: number) => {
    const { team, lead, members, shut } = block
    const toggle = list.teamOf(block)
    return (
      <div key={lead ?? members[0] ?? team} className="flex flex-col">
        {lead ? row(lead, { team: toggle, rule: i > 0 }) : null}
        {(shut ? [] : squadsOf(members, list.placings)).map((keys, j) =>
          keys.length === 1 ? (
            keys.map(key => row(key, { led: !!lead, rule: !!lead || i > 0 || j > 0 }))
          ) : (
            <div key={keys[0]} className={`relative pt-0.5 pr-1.5 pb-1.5 ${lead ? 'pl-[34px]' : 'pl-1'}`}>
              {lead ? (
                <span
                  aria-hidden
                  className="absolute top-0 bottom-0 left-[27px] border-l border-line-strong"
                />
              ) : null}
              <div className="overflow-hidden rounded-[10px] bg-raised-2 [--faint:var(--muted)] [--row:var(--raised-2)]">
                {keys.map((key, n) => row(key, { squad: n ? 'member' : 'lead', rule: false }))}
              </div>
            </div>
          ),
        )}
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <TabTitle>{t('workbench.agents')}</TabTitle>
        <Link to="/new" aria-label={t('session.new')} className={TAP}>
          <span className="grid size-[30px] place-items-center rounded-full bg-accent text-accent-ink">
            <Plus size={18} strokeWidth={2.4} />
          </span>
        </Link>
        <MoreMenu />
      </PhoneBar>
      <main className={`flex flex-1 flex-col gap-3 px-3 pt-1 ${UNDER_TABS}`}>
        {!loaded ? (
          <p className="m-0 px-2 py-2 text-muted">{t('board.loading')}</p>
        ) : online ? (
          !none && <AgentFilters filter={filter} countOf={list.countOf} onPick={pick} />
        ) : (
          <p className="m-0 px-2 py-2 text-muted">{t('mobile.noMachine')}</p>
        )}
        {machines.map(({ mid, name, keys, blocks, shut }) => (
          <section key={mid} className="flex flex-col gap-1">
            {named ? (
              <MachineHeading
                name={name}
                count={keys.length}
                asking={keys.filter(asks).length}
                running={keys.filter(works).length}
                open={!shut}
                {...(all ? { onToggle: () => toggleAgentFold(`machine:${mid}`) } : {})}
              />
            ) : null}
            {shut ? null : (
              <div className="flex flex-col overflow-hidden rounded-[14px] bg-raised">{blocks.map(team)}</div>
            )}
          </section>
        ))}
        {online > 0 && !machines.length && !offlineShown ? (
          <p className="m-0 px-2 py-2 text-muted">{t('active.none')}</p>
        ) : null}
        {offlineShown ? (
          <section className="flex flex-col gap-1">
            <MachineHeading
              name={t('active.offline')}
              count={offline.length}
              open={offlineOpen}
              onToggle={() => setOfflineOpen(v => !v)}
            />
            {offlineOpen ? (
              <div className="flex flex-col overflow-hidden rounded-[14px] bg-raised">
                {offline.map((item, i) => {
                  const kind = agentKindName(item.last.agent) ?? item.last.agent
                  const to = endedHref(item.project.key, item.last.agent, item.last.id)
                  const sub = [item.project.name, kind, online > 1 ? item.machine : undefined]
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <div
                      key={item.key}
                      className="relative flex min-h-14 items-center gap-2.5 py-2 pr-3 pl-3 active:bg-press"
                    >
                      {i > 0 ? (
                        <span
                          aria-hidden
                          className="absolute top-0 right-0 left-[52px] border-t border-line"
                        />
                      ) : null}
                      <span className="opacity-60 saturate-50">
                        <RoleAvatar name={item.role.name} />
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-px">
                        <Link
                          to={to}
                          className="min-w-0 truncate text-[15px] leading-[21px] font-medium text-muted no-underline after:absolute after:inset-0 after:content-['']"
                        >
                          {item.role.name}
                        </Link>
                        <span className="truncate text-[12px] leading-[17px] text-faint">{sub}</span>
                      </div>
                      <span className="flex-none font-mono text-[11.5px] text-faint tabular-nums">
                        {since(item.at, now, t.locale)}
                      </span>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </section>
        ) : null}
      </main>
      <TabBar />
    </div>
  )
}
