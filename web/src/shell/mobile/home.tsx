// A phone's first tab, Agents: every role in the books of the machines online, each once, run or not,
// as on a computer's right column. The roles that ask you come first, with any agent with no role that
// does, then those working, then those just finished; a role comes with those reporting to it, as a
// team on one card, under the most urgent lane of any in it. Those standing by, the roles no agent
// runs and the agents with no role each fold into a line, the ones standing still for a day last.
// The page itself scrolls.

import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { type Key, useI18n } from '../../core/i18n'
import { toggleAway, toggleIdle, toggleLoose, useLocal } from '../../core/prefs'
import { useRoster } from '../../core/roster'
import { useSpaceView } from '../../core/space'
import { type Placed, placedKey, splitStale } from '../../model/projects'
import { clustered, type Lane, type Place, teamBlocks } from '../../model/roles'
import { useNow } from '../../utils/time'
import { type Entry, GoneRow, IN_FOLD, LooseRow, RoleRow } from './agent-rows'
import { PhoneBar, TAP } from './bar'
import { AgentCard } from './card'
import { MoreMenu } from './more-menu'
import { usePlaceKept } from './page-place'
import { TabBar, TabTitle, UNDER_TABS } from './tab-bar'

const TITLES: Readonly<Record<Exclude<Lane, 'standing'>, Key>> = {
  asking: 'sessions.asking',
  running: 'active.running',
  finished: 'active.finished',
}

export function Home() {
  usePlaceKept('home')
  const t = useI18n()
  const now = useNow()
  const { loaded } = useSpaceView()
  const { members, placings, roles, teamLane, placedBy, awayBy, doingOf } = useRoster()
  const { idleOpen, awayOpen, looseOpen } = useLocal().layout

  const entry = (key: string): Entry | undefined => {
    const away = awayBy.get(key)
    if (away) return { away, doing: doingOf(away.machine, away.role.name) }
    const placed = placedBy.get(key)
    const role = roles.get(key)
    return placed && { placed, role, doing: doingOf(placed.session.mid, role) }
  }
  // Each place's keys, each team together.
  const keysAt = (keep: (key: string, place: Place) => boolean) =>
    clustered(
      members.filter(m => keep(m.key, teamLane.get(m.key) ?? m.lane)).map(m => m.key),
      placings,
    )
  const placedAt = (keys: string[]) => keys.flatMap(key => placedBy.get(key) ?? [])

  const sections = (['asking', 'running', 'finished'] as const).flatMap(lane => {
    // An agent with no role is a card only while it asks; else it is in its fold.
    const keys = keysAt((key, place) => place === lane && (roles.has(key) || lane === 'asking'))
    if (!keys.length) return []
    return [
      <section key={lane} className="flex flex-col gap-2 px-3 pt-3.5">
        <h2
          className={`m-0 flex items-baseline gap-1.5 px-1 text-[12.5px] font-semibold ${lane === 'asking' ? 'text-warn' : 'text-muted'}`}
        >
          {t(TITLES[lane])}
          <span className="font-mono text-[11.5px] font-normal text-faint">{keys.length}</span>
        </h2>
        {teamBlocks(keys, key => key, placings).flatMap(({ team, lead, members: led }) => {
          const head = lead && entry(lead)
          // A team keeps to one lane, so its lead is here; were it not, each of the others stands alone.
          if (!head)
            return led.flatMap(key => {
              const alone = entry(key)
              return alone ? [<AgentCard key={key} agent={alone} now={now} />] : []
            })
          return [
            <AgentCard key={team} agent={head} now={now} members={led.flatMap(key => entry(key) ?? [])} />,
          ]
        })}
      </section>,
    ]
  })

  const standing = splitStale(placedAt(keysAt((key, place) => place === 'standing' && roles.has(key))), now)
  const standingCount = standing.recent.length + standing.stale.length
  // Those in no card: by themselves, or in a team standing by.
  const aways = keysAt((key, place) => awayBy.has(key) && (place === 'away' || place === 'standing')).flatMap(
    key => {
      const away = awayBy.get(key)
      return away ? [{ away, doing: doingOf(away.machine, away.role.name) }] : []
    },
  )
  const loose = placedAt(keysAt((key, place) => !roles.has(key) && place !== 'asking'))
  const looseRunning = loose.filter(p => p.session.status === 'working').length
  const roleRow = (p: Placed) => {
    const role = roles.get(placedKey(p))
    return (
      <RoleRow
        key={placedKey(p)}
        member={{ placed: p, role, doing: doingOf(p.session.mid, role) }}
        now={now}
        look={IN_FOLD}
      />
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
      <main className={`flex-1 ${UNDER_TABS}`}>
        {sections}
        {standingCount ? (
          <Fold
            open={idleOpen}
            onToggle={toggleIdle}
            label={[
              standing.recent.length ? t('active.idleCount', { n: standing.recent.length }) : '',
              standing.stale.length ? t('mobile.stale', { n: standing.stale.length }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            {[...standing.recent, ...standing.stale].map(roleRow)}
          </Fold>
        ) : null}
        {aways.length ? (
          <Fold
            open={awayOpen}
            onToggle={toggleAway}
            label={<Counted name={t('active.away')} n={aways.length} />}
          >
            {aways.map(gone => (
              <GoneRow key={gone.away.key} gone={gone} look={IN_FOLD} />
            ))}
          </Fold>
        ) : null}
        {loose.length ? (
          <Fold
            open={looseOpen}
            onToggle={toggleLoose}
            label={
              <>
                <Counted name={t('active.loose')} n={loose.length} />
                {looseRunning ? (
                  <span className="ml-1.5 text-accent">{t('active.looseRunning', { n: looseRunning })}</span>
                ) : null}
              </>
            }
          >
            {loose.map(p => (
              <LooseRow key={placedKey(p)} placed={p} now={now} />
            ))}
          </Fold>
        ) : null}
        {loaded && !members.length ? <p className="m-0 px-4 py-4 text-muted">{t('active.none')}</p> : null}
      </main>
      <TabBar />
    </div>
  )
}

function Counted({ name, n }: { name: string; n: number }) {
  return (
    <>
      {name} <span className="font-mono text-[12px] text-faint">{n}</span>
    </>
  )
}

/** A line that unfolds what it counts under it, and stays as it was left. */
function Fold({
  open,
  onToggle,
  label,
  children,
}: {
  open: boolean
  onToggle: () => void
  label: ReactNode
  children: ReactNode
}) {
  return (
    <section className="px-3 pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-11 w-full cursor-pointer items-center gap-2 rounded-xl border-0 bg-raised-2 px-3 text-left text-[13.5px] text-muted active:bg-press"
      >
        <span className="flex-1">{label}</span>
        {open ? (
          <ChevronDown size={16} className="text-faint" />
        ) : (
          <ChevronRight size={16} className="text-faint" />
        )}
      </button>
      {open ? children : null}
    </section>
  )
}
