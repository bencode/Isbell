// A phone's first tab, Agents: the list a computer's right column has (features/session/agent-list),
// each agent in two lines a finger's size: a role once, under its machine once there is more than
// one, each machine's in a card, each keeping its place whatever it does, each team
// together, the others on a line down from the lead's face. All of them, always: no filter, but a
// line saying how many machines are online, how many agents ask, which goes to the first of them, and
// which machines are away. With none online, it says what brings the agents back. The page itself
// scrolls.

import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { openAgentFolds, toggleAgentFold } from '../../core/prefs'
import { useRecordLookup } from '../../core/session-records'
import { useProjects, useSpaceView } from '../../core/space'
import { MachineHeading } from '../../features/machine/machine-heading'
import type { Team } from '../../features/session/agent-line'
import { useAgentList } from '../../features/session/agent-list'
import { type ListedBlock, offlineRoles } from '../../model/agent-listing'
import { agentKindName } from '../../model/agent-name'
import { sharedWithMe } from '../../model/agent-share'
import { endedHref } from '../../utils/hrefs'
import { since, useNow } from '../../utils/time'
import { PhoneAgentRow } from './agent-row'
import { PhoneBar, TAP } from './bar'
import { MoreMenu } from './more-menu'
import { usePlaceKept } from './page-place'
import { TabBar, TabTitle, UNDER_TABS } from './tab-bar'

type RowOf = { team?: Team | undefined; lead?: boolean; led?: boolean; rule?: boolean }

export function Home() {
  usePlaceKept('home')
  const t = useI18n()
  const now = useNow()
  const { loaded, machines: entries } = useSpaceView()
  const projects = useProjects()
  const lookup = useRecordLookup()
  const list = useAgentList({ all: true })
  const { named, machines, roles, placedBy, doingOf, asks, away } = list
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
  // The relay names a machine for a while after it goes; another user's is not theirs to bring back.
  const gone = entries
    .filter(m => !m.online && !sharedWithMe(m))
    .map(m => m.state.machine.name)
    .join(', ')
  const asking = machines.flatMap(m => m.keys).filter(asks).length

  // Unfolded first, for its row to be there.
  const goToFirstAsking = () => {
    const [first] = list.waiting
    if (!first) return
    flushSync(() => openAgentFolds(first.folds))
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const row = document.querySelector(`[data-agent="${CSS.escape(first.key)}"]`)
    row?.querySelector('a')?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  }

  // Each row after a card's first draws the line above it; one led is set in under its lead's face.
  const row = (key: string, { team, lead = false, led = false, rule = true }: RowOf = {}) => {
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
        lead={lead}
        led={led}
        rule={rule}
        anchor={key}
        now={now}
      />
    )
  }
  const team = (block: ListedBlock, i: number) => {
    const { team, lead, members, shut } = block
    const toggle = list.teamOf(block)
    return (
      <div key={lead ?? members[0] ?? team} className="flex flex-col">
        {lead ? row(lead, { team: toggle, lead: members.length > 0, rule: i > 0 }) : null}
        {shut ? null : members.map((key, j) => row(key, { led: !!lead, rule: !!lead || i > 0 || j > 0 }))}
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
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 px-2 text-[13px] text-muted">
            <span aria-hidden className="size-2 flex-none rounded-full bg-ok" />
            {t('mobile.machinesOnline', { n: online })}
            {asking ? (
              <button
                type="button"
                onClick={goToFirstAsking}
                className="-my-2 h-9 cursor-pointer border-0 bg-transparent py-0 pr-3 pl-0 text-[13px] font-semibold text-warn active:opacity-60"
              >
                · {t('mobile.askingYou', { n: asking })}
              </button>
            ) : null}
            {gone ? (
              <span className="min-w-0 break-words text-faint">· {t('mobile.awayToo', { names: gone })}</span>
            ) : null}
          </p>
        ) : (
          <p className="m-0 px-2 py-2 break-words text-muted">
            {gone ? t('mobile.machinesAway', { names: gone }) : t('mobile.noMachine')}
          </p>
        )}
        {machines.map(({ mid, name, keys, blocks, shut }) => (
          <section key={mid} className="flex flex-col gap-1">
            {named ? (
              <MachineHeading
                name={name}
                count={keys.length}
                asking={keys.filter(asks).length}
                open={!shut}
                onToggle={() => toggleAgentFold(`machine:${mid}`)}
              />
            ) : null}
            {shut ? null : (
              <div className="flex flex-col overflow-hidden rounded-[14px] bg-raised">{blocks.map(team)}</div>
            )}
          </section>
        ))}
        {online > 0 && !machines.length && !offline.length ? (
          <p className="m-0 px-2 py-2 text-muted">{t('active.none')}</p>
        ) : null}
        {offline.length ? (
          <section className="flex flex-col gap-1">
            <MachineHeading
              name={t('active.offline')}
              count={offline.length}
              asking={0}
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
