// A task in full, beside the list it was picked from: what it is, where it stands and who handles
// it; what counts as done, its notes and link; what to do next; what happened to it; its messages,
// the files it produced and the sessions that worked on it. Only the next step acts.

import { X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { RoleAvatar } from '../../../components/role-avatar'
import { useMessageFeed, useRunningRoles } from '../../../core/books'
import { useI18n } from '../../../core/i18n'
import { useProjects } from '../../../core/space'
import { useTaskDetail } from '../../../core/task-detail'
import {
  dueState,
  ended,
  type Goal,
  goalChain,
  localDay,
  ownerLabel,
  periodLabel,
  type Task,
  type TaskDetail,
  USER,
} from '../../../model/goals'
import type { MessageKind } from '../../../model/messages'
import type { Project } from '../../../model/projects'
import { roleKey } from '../../../model/roles'
import { handedBy, outputs, took } from '../../../model/task-pane'
import { shortDay, useNow } from '../../../utils/time'
import { usePeek } from '../peek'
import { OwnerFace, StateRing } from '../task-bits'
import { LinkValue } from './link-value'
import { NextStep } from './next-step'
import { Section } from './section'
import { SessionList } from './sessions'
import { Timeline } from './timeline'

/** A project by the name it shows, else the last part of its path. */
export function projectName(projects: Project[], mid: string, path: string) {
  const project = projects.find(p => p.mid === mid && p.path === path)
  return project ? (project.configured ? project.name : project.display) : (path.split('/').pop() ?? path)
}

const BADGE = 'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12.5px]'
const STATE_BADGE: Record<Task['state'], string> = {
  backlog: 'bg-raised-2 text-muted',
  todo: 'bg-raised-2 text-muted',
  doing: 'bg-accent-soft font-semibold text-accent',
  review: 'bg-ask font-semibold text-warn ring-1 ring-ask-line ring-inset',
  done: 'bg-ok/15 font-semibold text-ok',
  dropped: 'bg-raised-2 text-faint',
}
const KIND_MARK: Record<MessageKind, [string, string]> = {
  ask: ['?', 'bg-ask text-warn'],
  warn: ['!', 'bg-danger/15 text-danger'],
  done: ['✓', 'bg-ok/15 text-ok'],
  info: ['·', 'bg-raised-2 text-muted'],
}
const TEXT_LINES = 4
const TEXT_CHARS = 240

export function TaskPane({
  mid,
  machine,
  task,
  goals,
  onClose,
  archived,
  detail: given,
}: {
  mid: string
  /** Shown first in the crumb, where there is more than one machine. */
  machine?: string | undefined
  task: Task
  /** Its machine's goals. */
  goals: Goal[]
  onClose: () => void
  /** Where the task was archived: it is then only to read, with its detail given. */
  archived?: { name: string; at: number } | undefined
  /** The task's detail, when the page has it already, as an archive does. */
  detail?: TaskDetail | undefined
}) {
  const t = useI18n()
  const now = useNow()
  const read = useTaskDetail(mid, given ? undefined : task)
  const detail = given ?? read
  const feed = useMessageFeed()
  const agents = useRunningRoles()
  const projects = useProjects()
  const { open: peekAt } = usePeek()
  const [textOpen, setTextOpen] = useState(false)

  const chain = goalChain(goals, task.goal)
  const goal = chain.at(-1)
  const day = (ms: number) => shortDay(t.locale, ms, now, t('sessions.yesterday'))
  // Archived, a task is only to read: what was said of it stays in Messages.
  const messages = archived
    ? []
    : feed
        .filter(p => p.mid === mid && p.message.task === task.id)
        .map(p => p.message)
        .sort((a, b) => b.time - a.time)
  const files = outputs(detail.link, messages)
  const agent =
    !archived && task.owner && task.owner !== USER ? agents.get(roleKey(mid, task.owner)) : undefined
  const mine = task.owner === USER

  const dueDay = ended(task.state) ? undefined : task.due
  const due = dueDay ? dueState(dueDay, localDay(now)) : undefined
  const dueBadge =
    dueDay && due ? (
      <span
        title={dueDay}
        className={`${BADGE} ${due.kind === 'over' ? 'bg-danger/15 font-semibold text-danger' : due.kind === 'soon' ? 'bg-ask font-semibold text-warn' : 'bg-raised-2 text-muted'}`}
      >
        {due.kind === 'over'
          ? t('tasks.overdue', { n: -due.days })
          : due.days === 0
            ? t('task.dueToday')
            : t('task.dueIn', { d: periodLabel(t.locale, dueDay) ?? dueDay, n: due.days })}
      </span>
    ) : null

  const spent = took(task, now)
  const times = [
    t('goals.added', { d: day(task.createdAt) }),
    task.startedAt && t('goals.started', { d: day(task.startedAt) }),
    task.endedAt && t(task.state === 'done' ? 'goals.doneOn' : 'goals.droppedOn', { d: day(task.endedAt) }),
    spent &&
      t(task.endedAt ? 'task.took.ended' : 'task.took.doing', {
        t: t(`task.unit.${spent.unit}`, { n: spent.n }),
      }),
  ].filter(Boolean)

  const handed = task.owner ? handedBy(detail.activity, task.owner) : undefined
  const ownerCell: ReactNode = !task.owner ? null : mine ? (
    <span className="flex items-center gap-1.5">
      <OwnerFace owner={task.owner} />
      {handed ? (
        <span className="text-[12.5px] text-faint">
          · {t('task.handedBy', { name: ownerLabel(handed, t('tasks.you')) })}
        </span>
      ) : null}
    </span>
  ) : (
    <span className="flex items-center gap-1.5">
      <RoleAvatar name={task.owner} size="sm" {...(agent ? { status: agent.session.status } : {})} />
      <span>{task.owner}</span>
      {agent ? (
        <>
          <span className="text-[12.5px] text-ok">· {t('task.running')}</span>
          <button
            type="button"
            onClick={() => peekAt(agent)}
            className="ml-auto cursor-pointer border-0 bg-transparent p-0 text-[12.5px] text-accent hover:underline"
          >
            {t('task.openSession')}
          </button>
        </>
      ) : null}
    </span>
  )

  const facts: [string, ReactNode][] = [
    [t('goals.owner'), ownerCell],
    [
      t('task.goal'),
      chain.length ? (
        <span key="chain" className="flex flex-col gap-0.5">
          {chain.map((g, i) => (
            <span key={g.id} className="flex gap-1.5" style={{ paddingLeft: i * 14 }}>
              <span className="w-7 flex-none pt-px font-mono text-[12px] text-faint">G{g.id}</span>
              <span className="min-w-0">{g.title}</span>
            </span>
          ))}
        </span>
      ) : null,
    ],
    [t('goals.project'), task.project ? projectName(projects, mid, task.project) : null],
    [
      t('goals.times'),
      <span key="times" className="text-[12.5px] text-muted">
        {times.join(' · ')}
      </span>,
    ],
  ]

  const text = detail.text
  const long = !!text && (text.split('\n').length > TEXT_LINES || text.length > TEXT_CHARS)

  return (
    <div className="flex min-h-0 flex-col">
      <header className="border-b border-line px-[18px] pt-3.5 pb-3">
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-faint">
          {machine ? <span className="flex-none">{machine} ›</span> : null}
          {goal ? (
            <span className="min-w-0 truncate">
              G{goal.id} {goal.title}
            </span>
          ) : null}
          <span className="flex-none">
            {goal ? '› ' : ''}T{task.id}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('task.close')}
            title={t('task.close')}
            className="ml-auto flex flex-none cursor-pointer rounded border-0 bg-transparent p-0.5 text-faint hover:bg-hover hover:text-text"
          >
            <X size={15} />
          </button>
        </div>
        <h2 className="m-0 mt-1.5 text-[18px] leading-[25px] font-semibold [overflow-wrap:anywhere]">
          <span className="mr-1.5 font-mono text-[14px] font-normal text-faint">T{task.id}</span>
          {task.title}
        </h2>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className={`${BADGE} ${STATE_BADGE[task.state]}`}>
            <StateRing state={task.state} size={12} />
            {task.state === 'review' && mine ? t('task.waitingYou') : t(`goals.${task.state}`)}
          </span>
          {dueBadge}
          {task.priority ? (
            <span
              className={`${BADGE} font-mono font-semibold ring-1 ring-inset ${task.priority === 'P0' ? 'text-danger ring-danger' : 'text-warn ring-warn'}`}
            >
              {task.priority}
            </span>
          ) : null}
        </div>
        {archived ? (
          <p
            className="m-0 mt-2.5 truncate rounded-md bg-raised-2 px-2.5 py-1.5 text-[12.5px] text-muted"
            title={archived.name}
          >
            {t('task.archivedAt', { d: day(archived.at), name: archived.name })}
          </p>
        ) : null}
      </header>

      <section className="border-b border-line px-[18px] pt-3 pb-3.5">
        <dl className="m-0 grid grid-cols-[70px_minmax(0,1fr)] gap-x-3 gap-y-[7px] text-[13.5px]">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[13px] text-faint">{label}</dt>
                <dd className="m-0 min-w-0">{value}</dd>
              </div>
            ))}
        </dl>
      </section>

      {detail.outcome || text || detail.link ? (
        <section className="flex flex-col gap-3 border-b border-line px-[18px] pt-3 pb-3.5">
          {detail.outcome ? (
            <div>
              <p className="m-0 mb-1.5 text-[12px] font-semibold text-faint">{t('tasks.outcome')}</p>
              <p className="m-0 rounded-[7px] bg-ok/10 px-[11px] py-[9px] text-[13.5px] leading-5 whitespace-pre-line shadow-[inset_3px_0_0_var(--ok)] [overflow-wrap:anywhere]">
                {detail.outcome}
              </p>
            </div>
          ) : null}
          {text ? (
            <div>
              <p className="m-0 mb-1.5 text-[12px] font-semibold text-faint">{t('tasks.text')}</p>
              <p
                className={`m-0 text-[13.5px] leading-[21px] whitespace-pre-wrap text-muted [overflow-wrap:anywhere] ${long && !textOpen ? 'max-h-[84px] overflow-hidden [mask-image:linear-gradient(#000_60%,transparent)]' : ''}`}
              >
                {text}
              </p>
              {long && !textOpen ? (
                <button
                  type="button"
                  onClick={() => setTextOpen(true)}
                  className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] text-accent hover:underline"
                >
                  {t('task.more')}
                </button>
              ) : null}
            </div>
          ) : null}
          {detail.link ? (
            <div>
              <p className="m-0 mb-1.5 text-[12px] font-semibold text-faint">{t('tasks.link')}</p>
              <p className="m-0 font-mono text-[12px] [overflow-wrap:anywhere]">
                <LinkValue mid={mid} value={detail.link} />
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {!archived && !ended(task.state) ? (
        <Section title={t('task.next')} n={task.choices.length || undefined}>
          <NextStep mid={mid} task={task} onSent={peekAt} />
        </Section>
      ) : null}

      <Timeline mid={mid} detail={detail} now={now} />

      {messages.length ? (
        <Section title={t('task.messages')} n={messages.length}>
          <div className="flex flex-col gap-2">
            {messages.map(m => {
              const [mark, tone] = KIND_MARK[m.kind]
              const line = m.text?.split('\n')[0]
              return (
                <div key={m.id} className="flex gap-2">
                  <span
                    aria-hidden
                    className={`mt-0.5 grid size-4 flex-none place-items-center rounded-full text-[10px] font-bold ${tone}`}
                  >
                    {mark}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 flex gap-2 text-[13px] leading-5">
                      <span className="min-w-0 flex-1 truncate font-medium">{m.title ?? line}</span>
                      <span className="flex-none font-mono text-[11px] text-faint">{day(m.time)}</span>
                    </p>
                    {m.title && line ? <p className="m-0 truncate text-[12.5px] text-muted">{line}</p> : null}
                  </div>
                </div>
              )
            })}
          </div>
        </Section>
      ) : null}

      {files.length ? (
        <Section title={t('task.outputs')} n={files.length}>
          <div className="flex flex-col gap-1">
            {files.map(f => (
              <div key={f.path} className="flex min-w-0 items-baseline gap-2 text-[13px]">
                <span className="flex-none">
                  <LinkValue mid={mid} value={`file:${f.path}`} label={f.path.split('/').pop() ?? f.path} />
                </span>
                <span className="min-w-0 truncate font-mono text-[11.5px] text-faint" title={f.path}>
                  {f.path}
                </span>
                <span className="ml-auto flex-none text-[11.5px] text-faint">
                  {f.from.kind === 'task' ? t('task.fromTask') : t('task.fromMessage', { id: f.from.id })}
                </span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {detail.sessions.length ? (
        <Section title={t('task.sessions')} n={detail.sessions.length}>
          <SessionList mid={mid} sessions={detail.sessions} now={now} faces onPeek={peekAt} />
        </Section>
      ) : null}
    </div>
  )
}
