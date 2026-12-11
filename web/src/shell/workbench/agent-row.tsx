// An agent in the right column, in two lines while the column has room, else in one. Two lines: its
// face with where it stands at its corner, its name (its role, else its title) and the task it does,
// over where it runs (project and agent), the role it reports to when that is not its team's lead,
// the tool it runs while it works, its scheduled message and its shares. One line: where it stands as
// a dot, its name and its task (else the tool it runs), marks for its schedule and shares, and its
// project as a tile; the rest on pointing. On the right, how long it has stood as it does; one that
// asks stands out and can be answered in its terminal; a lead folds its team. The one looked at, and
// the tab on screen, stand out, the one looked at with a bar. Opening it looks at it.

import { ChevronDown, ChevronRight, Clock, Share2, SquareTerminal } from 'lucide-react'
import { hueOf, RoleAvatar } from '../../components/role-avatar'
import { StatusDot } from '../../components/status-dot'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { useLoops } from '../../core/loops'
import { AGENT_NAMES } from '../../features/session/session-row'
import { StateTime } from '../../features/session/session-time'
import { useAgentNote } from '../../features/session/use-agent-note'
import { toolLine } from '../../model/agent-note'
import type { Doing } from '../../model/goals'
import { loopOf, scheduleText } from '../../model/loops'
import { laneStatus, type Placed } from '../../model/projects'
import { clock } from '../../utils/time'

/** The team a lead leads: how many are in it, whether they show, and whether one hidden asks. */
export type Team = { count: number; open: boolean; asking: boolean; onToggle: () => void }

type Props = {
  placed: Placed
  /** The role it took. */
  role?: string | undefined
  /** What the role does, by the tasks it follows. */
  doing?: Doing | undefined
  /** The role it reports to, when that is not its team's lead, which the line down from it shows. */
  reportsTo?: string | undefined
  now: number
  /** In one line, for want of room. */
  compact?: boolean
  /** How often what it works with is read again while it works and shows; when not given, only as
   * its status changes. */
  toolsEvery?: number | undefined
  /** It is the one looked at. */
  peeking: boolean
  /** It is the tab on screen. */
  current?: boolean
  team?: Team | undefined
  /** The notes of the shares it is in. */
  sharedTo?: string[] | undefined
  /** Opens it in its terminal, or else as it was last viewed. */
  onOpen: (terminal?: boolean) => void
}

/** Its project and agent; its machine is the list's heading, and named again on pointing. */
function whereOf({ project, session }: Placed) {
  const shown = project.configured ? project.name : project.display
  const agent = AGENT_NAMES[session.kind ?? ''] ?? session.kind
  const text = [shown, agent].filter(Boolean).join(' · ')
  return { name: project.name, agent, text, title: [text, project.machine].filter(Boolean).join(' · ') }
}

export const OPEN =
  'min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] leading-5 text-text outline-none after:absolute after:inset-0 after:rounded-[7px] focus-visible:after:outline-2 focus-visible:after:outline-accent'

export function AgentRow(props: Props) {
  const {
    placed,
    role,
    doing,
    reportsTo,
    now,
    compact = false,
    toolsEvery,
    peeking,
    current,
    team,
    sharedTo,
    onOpen,
  } = props
  const t = useI18n()
  const { session } = placed
  const status = laneStatus(session)
  const working = session.status === 'working'
  // The tool shows while it works, in one line only where no task takes its place.
  const toolShown = working && (!compact || !doing)
  // One read of its note: for its title when it has no name, and for the tool it runs.
  const untitled = !role && !session.title
  const note = useAgentNote(session, untitled || toolShown, toolShown ? toolsEvery : undefined)
  const tool = toolShown && note?.doing ? toolLine(note.doing) : undefined
  const { loops, runs } = useLoops(session.mid)
  const loop = loopOf(loops, session.paneId)
  // Its next run, while to come; a daily one's schedule says when already.
  const next = loop?.enabled && 'everyMinutes' in loop.schedule ? runs[loop.id]?.nextRunAt : undefined
  const schedule =
    loop &&
    [scheduleText(loop.schedule), next && next > now ? clock(t.locale, next) : ''].filter(Boolean).join(' · ')
  const blocked = session.status === 'blocked'
  const where = whereOf(placed)
  const name = role ?? session.title ?? note?.asked ?? session.name
  const shared = sharedTo?.length
    ? t('agentShare.to', { names: sharedTo.join(t('agentShare.and')) })
    : undefined
  const scheduleTip =
    schedule && `${t('loop.title')} · ${schedule}${loop?.enabled ? '' : ` · ${t('loop.paused')}`}`

  const nameLook = `truncate ${role ? 'font-semibold' : 'font-medium'}`
  const task = blocked ? (
    <span className="font-medium text-warn">{t('active.waits')}</span>
  ) : doing ? (
    <TaskText doing={doing} />
  ) : null
  const look = `relative flex flex-none items-center gap-2 rounded-[7px] px-2 transition-colors duration-75 ${blocked ? 'bg-ask shadow-[inset_0_0_0_1px_var(--ask-line)]' : peeking || current ? 'bg-selected' : 'hover:bg-hover'} ${peeking ? "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent before:content-['']" : ''}`
  const tail = <Tail session={session} now={now} team={team} onOpen={onOpen} />

  if (compact) {
    const tip = [where.title, reportsTo && `↳ ${reportsTo}`, scheduleTip, shared].filter(Boolean).join('\n')
    return (
      <div className={`${look} h-7`} title={tip}>
        <span className="grid w-3 flex-none place-items-center">
          <StatusDot status={status} />
        </span>
        <button
          type="button"
          onClick={() => onOpen()}
          className={`${OPEN} flex-none ${nameLook} max-w-[45%]`}
        >
          {name}
        </button>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
          {task ?? (tool ? <span className="font-mono text-[11px] text-faint">{tool}</span> : null)}
        </span>
        {loop ? (
          <Clock
            size={11}
            aria-hidden
            className={`flex-none ${loop.enabled ? 'text-faint' : 'text-line-strong'}`}
          />
        ) : null}
        {shared ? <Share2 size={11} aria-hidden className="flex-none text-accent" /> : null}
        <span className="flex flex-none items-center gap-1.5">{tail}</span>
        <ProjectTile name={where.name} />
      </div>
    )
  }

  const meta = (
    <>
      <span className="flex-none">{where.text}</span>
      {reportsTo ? <span className="flex-none">↳ {reportsTo}</span> : null}
      {tool ? <span className="min-w-0 truncate font-mono text-[10.5px]">{tool}</span> : null}
      {loop && schedule ? (
        <Tip label={scheduleTip ?? ''} side="top">
          <span
            className={`relative z-[1] inline-flex flex-none items-center gap-[3px] ${loop.enabled ? '' : 'opacity-50'}`}
          >
            <Clock size={11} aria-hidden />
            {schedule}
          </span>
        </Tip>
      ) : null}
      {shared ? (
        <Tip label={shared} side="top">
          <span className="relative z-[1] inline-flex flex-none items-center gap-[3px] text-accent">
            <Share2 size={11} aria-hidden />
            {sharedTo?.join(t('agentShare.and'))}
          </span>
        </Tip>
      ) : null}
    </>
  )
  return (
    <div className={`${look} h-11`}>
      {role ? (
        <RoleAvatar name={role} size="sm" status={status} />
      ) : (
        <RoleAvatar name={where.agent ?? '·'} size="sm" status={status} muted />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <button
            type="button"
            title={where.title}
            onClick={() => onOpen()}
            className={`${OPEN} ${nameLook}`}
          >
            {name}
          </button>
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">{task}</span>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[11.5px] leading-4 whitespace-nowrap text-faint">
          {meta}
        </div>
      </div>
      <span className="flex flex-none items-center gap-1.5">{tail}</span>
    </div>
  )
}

/** Its project, as a tile of its first letters on the hue its name always gets. */
function ProjectTile({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className={`grid h-4 w-[22px] flex-none place-items-center rounded font-mono text-[10px] font-semibold ${hueOf(name)}`}
    >
      {[...name.replace(/^[~/.]+/, '')].slice(0, 2).join('')}
    </span>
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

/** Its time, the way to answer it while it asks, and the fold of the team it leads. */
function Tail({
  session,
  now,
  team,
  onOpen,
}: Pick<Props, 'now' | 'team' | 'onOpen'> & { session: Placed['session'] }) {
  const t = useI18n()
  return (
    <>
      <StateTime session={session} now={now} />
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
