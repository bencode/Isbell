// What a row of the Agents list says of an agent, on a computer and on a phone: its name (its role,
// else its title) and its label, else the task it does, over where it runs (project and agent), the
// role it reports to when that is not its team's lead, the tool it runs while it works, its scheduled
// message and its shares. Each list lays these out its own way.

import { ChevronDown, ChevronRight, Clock, Share2 } from 'lucide-react'
import type { ReactElement } from 'react'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { useLoops } from '../../core/loops'
import { toolLine } from '../../model/agent-note'
import type { Doing } from '../../model/goals'
import { type Loop, loopOf, scheduleText } from '../../model/loops'
import { laneStatus, type Placed } from '../../model/projects'
import type { AgentStatus } from '../../model/state'
import { clock } from '../../utils/time'
import { AGENT_NAMES } from './session-row'
import { useAgentNote } from './use-agent-note'

/** The team a lead leads: how many are in it, whether they show, whether one hidden asks, and how many
 * hidden work, 0 where that is not said. */
export type Team = { count: number; open: boolean; asking: boolean; running: number; onToggle: () => void }

/** Its project and agent; its machine is the list's heading, and named again on pointing. */
export type Where = { name: string; agent: string | undefined; title: string }

export type AgentLine = {
  status: AgentStatus
  blocked: boolean
  name: string
  where: Where
  /** The tool it runs, while it works. */
  tool?: string | undefined
  loop?: Loop | undefined
  /** Its loop's schedule, with its next run while to come. */
  schedule?: string | undefined
  scheduleTip?: string | undefined
  /** Who it is shared with, as a sentence. */
  shared?: string | undefined
}

type LineOf = {
  placed: Placed
  /** The role it took. */
  role?: string | undefined
  /** The notes of the shares it is in. */
  sharedTo?: string[] | undefined
  now: number
  /** How often what it works with is read again while it works and shows; when not given, only as
   * its status changes. */
  toolsEvery?: number | undefined
}

function whereOf({ project, session }: Placed): Where {
  const shown = project.configured ? project.name : project.display
  const agent = AGENT_NAMES[session.kind ?? ''] ?? session.kind
  return { name: project.name, agent, title: [shown, agent, project.machine].filter(Boolean).join(' · ') }
}

export function useAgentLine({ placed, role, sharedTo, now, toolsEvery }: LineOf) {
  const t = useI18n()
  const { session } = placed
  const toolShown = session.status === 'working'
  // One read of its note: for its title when it has no name, and for the tool it runs.
  const untitled = !role && !session.title
  const note = useAgentNote(session, untitled || toolShown, toolShown ? toolsEvery : undefined)
  const { loops, runs } = useLoops(session.mid)
  const loop = loopOf(loops, session)
  // Its next run, while to come; a daily one's schedule says when already.
  const next = loop?.enabled && 'everyMinutes' in loop.schedule ? runs[loop.id]?.nextRunAt : undefined
  const schedule =
    loop &&
    [scheduleText(loop.schedule), next && next > now ? clock(t.locale, next) : ''].filter(Boolean).join(' · ')
  const line: AgentLine = {
    status: laneStatus(session),
    blocked: session.status === 'blocked',
    name: role ?? session.title ?? note?.asked ?? session.name,
    where: whereOf(placed),
    tool: toolShown && note?.doing ? toolLine(note.doing) : undefined,
    loop,
    schedule,
    scheduleTip:
      schedule && `${t('loop.title')} · ${schedule}${loop?.enabled ? '' : ` · ${t('loop.paused')}`}`,
    shared: sharedTo?.length ? t('agentShare.to', { names: sharedTo.join(t('agentShare.and')) }) : undefined,
  }
  return line
}

/** That a role leads others, where a role is picked. */
export function LeadBadge() {
  const t = useI18n()
  return (
    <span className="flex-none self-center rounded-[5px] bg-accent-soft px-[5px] text-[10px] leading-4 font-semibold tracking-wide text-accent uppercase">
      {t('mobile.lead')}
    </span>
  )
}

/** What it does beside its name: that it waits for you, in fewer words in a narrow list, else its
 * label, else its task. */
export function AgentTask({
  blocked,
  label,
  doing,
}: {
  blocked: boolean
  label?: string | undefined
  doing?: Doing | undefined
}) {
  const t = useI18n()
  if (blocked)
    return (
      <span className="font-medium text-warn">
        <span className="@max-[340px]:hidden">{t('active.waits')}</span>
        <span className="hidden @max-[340px]:inline">{t('active.waiting')}</span>
      </span>
    )
  if (label) return label
  return doing ? <TaskText doing={doing} /> : null
}

/** A row's second line, after where it runs, which each list says its own way: who it reports to, its
 * tool, its schedule and its shares, the last two named in full on pointing; on a phone, which cannot
 * point, they stay out of the way of the row's tap. */
export function AgentMeta({
  line,
  reportsTo,
  sharedTo,
  tips = true,
}: {
  line: AgentLine
  reportsTo?: string | undefined
  sharedTo?: string[] | undefined
  tips?: boolean
}) {
  const t = useI18n()
  const { tool, loop, schedule, scheduleTip, shared } = line
  const tipped = (label: string, mark: ReactElement) =>
    tips ? (
      <Tip label={label} side="top">
        {mark}
      </Tip>
    ) : (
      mark
    )
  return (
    <>
      {reportsTo ? <span className="flex-none">↳ {reportsTo}</span> : null}
      {/* It takes only the room the rest leave. */}
      {tool ? (
        <span className={`max-w-max min-w-0 flex-1 truncate font-mono ${tips ? '' : 'text-[0.92em]'}`}>
          {tool}
        </span>
      ) : null}
      {loop && schedule
        ? tipped(
            scheduleTip ?? '',
            <span
              className={`inline-flex flex-none items-center gap-[3px] ${tips ? 'relative z-[1]' : ''} ${loop.enabled ? '' : 'opacity-50'}`}
            >
              <Clock size={11} aria-hidden />
              {schedule}
            </span>,
          )
        : null}
      {shared
        ? tipped(
            shared,
            <span
              className={`inline-flex flex-none items-center gap-[3px] text-accent ${tips ? 'relative z-[1]' : ''}`}
            >
              <Share2 size={11} aria-hidden />
              {sharedTo?.join(t('agentShare.and'))}
            </span>,
          )
        : null}
    </>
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

/** The fold of the team a lead leads, saying how many are in it; on a phone, a finger's size,
 * and how many of those hidden work. */
export function TeamToggle({ team, touch = false }: { team: Team; touch?: boolean }) {
  const t = useI18n()
  const label = t('active.team', { n: team.count })
  const running = touch ? team.running : 0
  return (
    <button
      type="button"
      aria-expanded={team.open}
      aria-label={running ? `${label} · ${t('active.running')} ${running}` : label}
      title={label}
      onClick={team.onToggle}
      className={`relative z-[1] inline-flex cursor-pointer items-center gap-px border-0 bg-transparent font-mono hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${touch ? 'h-8 rounded-md px-1.5 text-[12.5px] active:bg-press' : 'h-7 min-w-6 justify-center rounded-[5px] px-1 text-xs'} ${team.asking ? 'font-semibold text-warn' : 'text-faint'}`}
    >
      {running ? (
        <span className="mr-1.5 inline-flex items-center gap-[3px] font-semibold text-accent">
          <span aria-hidden className="size-1.5 rounded-full bg-accent" />
          {running}
        </span>
      ) : null}
      {team.open ? <ChevronDown size={touch ? 13 : 11} /> : <ChevronRight size={touch ? 13 : 11} />}
      {team.count}
    </button>
  )
}
