// A phone's first tab, Agents: the list a computer's right column has (features/session/agent-list),
// each agent in two lines a finger's size: a role once, under its machine once there is more than
// one, each team together where its most urgent goes, the others on a line down from the lead's face.
// The filter stays under the bar; the page itself scrolls.

import { Plus } from 'lucide-react'
import { Link } from 'react-router'
import { useI18n } from '../../core/i18n'
import { toggleAgentFold } from '../../core/prefs'
import { useSpaceView } from '../../core/space'
import { MachineHeading } from '../../features/machine/machine-heading'
import { AgentFilters } from '../../features/session/agent-filters'
import type { Team } from '../../features/session/agent-line'
import { type ListedBlock, useAgentList } from '../../features/session/agent-list'
import { useNow } from '../../utils/time'
import { PhoneAgentRow } from './agent-row'
import { PhoneBar, TAP } from './bar'
import { MoreMenu } from './more-menu'
import { usePlaceKept } from './page-place'
import { TabBar, TabTitle, UNDER_TABS } from './tab-bar'

export function Home() {
  usePlaceKept('home')
  const t = useI18n()
  const now = useNow()
  const { loaded } = useSpaceView()
  const list = useAgentList()
  const { all, named, machines, roles, placedBy, doingOf, asks } = list

  const row = (key: string, team?: Team) => {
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
        now={now}
      />
    )
  }
  const team = (block: ListedBlock) => {
    const { team, lead, members: led, shut } = block
    const toggle = list.teamOf(block)
    return (
      <div key={lead ?? led[0] ?? team} className="flex flex-col gap-0.5">
        {lead ? row(lead, toggle) : null}
        {led.length && !shut ? (
          <div
            className={
              lead ? 'ml-6 flex flex-col gap-0.5 border-l border-line-strong pl-1' : 'flex flex-col gap-0.5'
            }
          >
            {led.map(key => row(key))}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar under={<AgentFilters filter={list.filter} countOf={list.countOf} touch />}>
        <TabTitle>{t('workbench.agents')}</TabTitle>
        <Link to="/new" aria-label={t('session.new')} className={TAP}>
          <span className="grid size-[30px] place-items-center rounded-full bg-accent text-accent-ink">
            <Plus size={18} strokeWidth={2.4} />
          </span>
        </Link>
        <MoreMenu />
      </PhoneBar>
      <main className={`flex flex-1 flex-col gap-3.5 px-2 pt-2 ${UNDER_TABS}`}>
        {machines.map(({ mid, name, keys, blocks, shut }) => (
          <section key={mid} className="flex flex-col gap-1">
            {named ? (
              <MachineHeading
                name={name}
                count={keys.length}
                asking={keys.filter(asks).length}
                open={!shut}
                touch
                {...(all ? { onToggle: () => toggleAgentFold(`machine:${mid}`) } : {})}
              />
            ) : null}
            {shut ? null : blocks.map(team)}
          </section>
        ))}
        {loaded && !machines.length ? <p className="m-0 px-2 py-2 text-muted">{t('active.none')}</p> : null}
      </main>
      <TabBar />
    </div>
  )
}
