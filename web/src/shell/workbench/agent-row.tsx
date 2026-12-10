// An agent in the right column. One with a role is the role, on one line: its face, its name and the
// task it does, and on the right how it stands: a spinner while it works, a dot while what it
// finished is unseen, with its time; one without is its title, over its project and agent. What it runs is left to its
// view. One that asks for you stands out and can be answered in its terminal; a lead folds its team.
// Opening it looks at it.

import { ChevronDown, ChevronRight, Share2, SquareTerminal } from 'lucide-react'
import type { ReactNode } from 'react'
import { RoleAvatar } from '../../components/role-avatar'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { AGENT_NAMES, STATUS_DOTS } from '../../features/session/session-row'
import { SessionTime } from '../../features/session/session-time'
import { useCardNote } from '../../features/session/use-agent-note'
import type { Doing } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { since } from '../../utils/time'

/** The team a lead leads: how many are in it, whether they show, and whether one hidden asks. */
export type Team = { count: number; open: boolean; asking: boolean; onToggle: () => void }

type Props = {
  placed: Placed
  /** The role it took. */
  role?: string | undefined
  /** What the role does, by the tasks it follows. */
  doing?: Doing | undefined
  now: number
  /** It is the one looked at. */
  peeking: boolean
  team?: Team | undefined
  /** The notes of the shares it is in. */
  sharedTo?: string[] | undefined
  /** Opens it in its terminal, or else as it was last viewed. */
  onOpen: (terminal?: boolean) => void
}

/** Its project and agent; its machine is the list's heading, and named again on pointing. */
function whereOf({ project, session }: Placed) {
  const name = project.configured ? project.name : project.display
  const agent = AGENT_NAMES[session.kind ?? ''] ?? session.kind
  const text = [name, agent].filter(Boolean).join(' · ')
  return { text, title: [text, project.machine].filter(Boolean).join(' · ') }
}

export const OPEN =
  'min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] leading-5 text-text outline-none after:absolute after:inset-0 after:rounded-[7px] focus-visible:after:outline-2 focus-visible:after:outline-accent'

export function AgentRow({ placed, role, doing, now, peeking, team, sharedTo, onOpen }: Props) {
  const t = useI18n()
  const { session } = placed
  const { topic } = useCardNote(session)
  const blocked = session.status === 'blocked'
  // A finished one looked at stands by, as far as its dot goes.
  const seen = session.status === 'done' && !session.unread
  const where = whereOf(placed)
  const waits = <span className="truncate font-medium text-warn">{t('active.waits')}</span>
  const shared = sharedTo?.length ? (
    <Tip label={t('agentShare.to', { names: sharedTo.join(t('agentShare.and')) })} side="top">
      <span className="relative z-[1] inline-flex flex-none text-accent">
        <Share2 size={11} />
      </span>
    </Tip>
  ) : null
  const tail = { session, team, onOpen }
  return (
    <div
      className={`relative flex flex-none gap-2 rounded-[7px] px-2 py-[5px] transition-colors duration-75 ${role ? 'items-center' : ''} ${blocked ? 'bg-ask shadow-[inset_0_0_0_1px_var(--ask-line)]' : peeking ? 'bg-selected' : 'hover:bg-hover'} ${peeking ? "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent before:content-['']" : ''}`}
    >
      {role ? (
        <>
          <RoleAvatar name={role} size="sm" />
          <button
            type="button"
            title={where.title}
            onClick={() => onOpen()}
            className={`${OPEN} flex flex-1 items-baseline gap-1.5`}
          >
            <span className="flex-none font-semibold">{role}</span>
            <span className="min-w-0 truncate text-[12.5px] text-muted">
              {blocked ? waits : doing ? <TaskText doing={doing} /> : null}
            </span>
          </button>
          {shared}
          <span className="flex flex-none items-center gap-1.5">
            <Tail {...tail} time={<RoleTime session={session} now={now} />} />
          </span>
        </>
      ) : (
        <>
          <span
            aria-hidden
            className={`relative mt-[7px] size-1.5 flex-none rounded-full ${(!seen && STATUS_DOTS[session.status]) || 'bg-line-strong'}`}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-w-0 items-center gap-1">
              <button type="button" onClick={() => onOpen()} className={`${OPEN} truncate`}>
                {session.title ?? topic ?? session.name}
              </button>
              {shared}
            </div>
            <span className="truncate text-[11.5px] leading-4 text-faint" title={where.title}>
              {blocked ? waits : where.text}
            </span>
          </div>
          <span className="flex flex-none flex-col items-end gap-1">
            <Tail
              {...tail}
              time={<SessionTime status={session.status} at={session.statusSince} now={now} />}
            />
          </span>
        </>
      )}
    </div>
  )
}

export function TaskText({ doing: { task, more } }: { doing: Doing }) {
  return (
    <>
      <span className="mr-1 font-mono text-[11px] text-faint">T{task.id}</span>
      {task.title}
      {more ? <span className="ml-1 font-mono text-[11px] text-faint">+{more}</span> : null}
    </>
  )
}

const TIME = 'font-mono text-[11.5px] tabular-nums'

/** How long a role has stood as it does: a spinner by it while it works, a dot while what it
 * finished is unseen; while it asks, as every list says it. */
function RoleTime({ session, now }: { session: Placed['session']; now: number }) {
  const t = useI18n()
  const d = since(session.statusSince, now)
  if (session.status === 'working')
    return (
      <span title={t('time.working', { d })} className="inline-flex items-center gap-[5px]">
        <span
          aria-hidden
          className="size-2.5 animate-spin rounded-full border-[1.5px] border-accent/25 border-t-accent motion-reduce:animate-none"
        />
        <span className={`${TIME} text-accent`}>{d}</span>
      </span>
    )
  if (session.status === 'done' && session.unread)
    return (
      <span title={t('active.finished')} className="inline-flex items-center gap-[5px]">
        <span aria-hidden className="size-[7px] rounded-full bg-ok" />
        <span className={`${TIME} text-text`}>{d}</span>
      </span>
    )
  return <SessionTime status={session.status} at={session.statusSince} now={now} />
}

/** Its time, the way to answer it while it asks, and the fold of the team it leads. */
function Tail({
  session,
  time,
  team,
  onOpen,
}: Pick<Props, 'team' | 'onOpen'> & { session: Placed['session']; time: ReactNode }) {
  const t = useI18n()
  return (
    <>
      {time}
      {session.status === 'blocked' ? (
        <button
          type="button"
          onClick={() => onOpen(true)}
          className="relative z-[1] inline-flex h-5 cursor-pointer items-center gap-1 rounded-[5px] border border-ask-line bg-raised px-1.5 text-[11px] text-text hover:border-warn focus-visible:outline-2 focus-visible:outline-accent"
        >
          <SquareTerminal size={11} />
          {t('active.answer')}
        </button>
      ) : null}
      {team ? <TeamToggle team={team} /> : null}
    </>
  )
}

/** The fold of the team a lead leads, saying how many are in it. */
export function TeamToggle({ team }: { team: Team }) {
  const t = useI18n()
  return (
    <button
      type="button"
      aria-expanded={team.open}
      aria-label={t('active.team', { n: team.count })}
      title={t('active.team', { n: team.count })}
      onClick={team.onToggle}
      className={`relative z-[1] inline-flex h-[18px] cursor-pointer items-center gap-px rounded-[5px] border-0 bg-transparent px-1 font-mono text-[11px] hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${team.asking ? 'font-semibold text-warn' : 'text-faint'}`}
    >
      {team.open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
      {team.count}
    </button>
  )
}
