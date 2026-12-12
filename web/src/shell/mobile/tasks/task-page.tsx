// A task on a phone, by its machine and number, in the order a computer's task pane has it: what it
// is, where it stands and who handles it; what counts as done, its notes and link; what to do next;
// what happened to it; its messages, the files it produced and the sessions that worked on it. Only
// the next step acts: agents alone change a task.

import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { RoleAvatar } from '../../../components/role-avatar'
import { useGoalShelves, useRunningRoles, useRunningSession } from '../../../core/books'
import { useBooks } from '../../../core/books-store'
import { useI18n } from '../../../core/i18n'
import { useProjects } from '../../../core/space'
import { useTaskDetail } from '../../../core/task-detail'
import { AGENT_NAMES } from '../../../features/session/session-row'
import { NextStep } from '../../../features/task/next-step'
import { OwnerFace, TaskBadges } from '../../../features/task/task-bits'
import { type SessionAction, Timeline, type TimelineFrame } from '../../../features/task/timeline'
import { projectHolding } from '../../../model/files/worktrees'
import { ended, goalChain, ownerLabel, type TaskSession, USER } from '../../../model/goals'
import { feed, parseLink } from '../../../model/messages'
import { roleKey } from '../../../model/roles'
import { handedBy, outputs, took } from '../../../model/task-pane'
import { endedHref, sessionHref } from '../../../utils/hrefs'
import { shortDay, useNow } from '../../../utils/time'
import { BackButton, BarTitle, PhoneBar } from '../bar'
import { MessageRow } from '../inbox/message-row'
import { Absent, CARD, Fact, Facts, FileChip, goalHref, Section } from './parts'

const TEXT_LINES = 4
const TEXT_CHARS = 240

/** The part of the page the timeline is drawn in: a section, its entries in a card. */
const TimelineSection: TimelineFrame = ({ title, n, right, children }) => (
  <Section title={title} count={n} right={right}>
    <div className="rounded-2xl border border-line bg-raised px-3 py-2.5">{children}</div>
  </Section>
)

export function PhoneTask() {
  const { mid = '', id = '' } = useParams()
  return <PhoneTaskView key={`${mid}:${id}`} mid={mid} id={id} />
}

function PhoneTaskView({ mid, id }: { mid: string; id: string }) {
  const t = useI18n()
  const now = useNow()
  const navigate = useNavigate()
  const shelves = useGoalShelves()
  const shelf = shelves.find(s => s.mid === mid)
  const posted = useBooks()[mid]?.messages?.messages ?? []
  const agents = useRunningRoles()
  const running = useRunningSession()
  const projects = useProjects()
  const [textOpen, setTextOpen] = useState(false)
  const task = shelf?.book.tasks.find(x => String(x.id) === id)
  const detail = useTaskDetail(mid, task)
  if (!shelf) return <Absent note={t('board.loading')} />
  if (!task) return <Absent note={t('mobile.taskGone')} />

  const chain = goalChain(shelf.book.goals, task.goal)
  const goal = chain.at(-1)
  const agent = task.owner && task.owner !== USER ? agents.get(roleKey(mid, task.owner)) : undefined
  const day = (ms: number) => shortDay(t.locale, ms, now, t('sessions.yesterday'))
  const messages = feed(posted.filter(m => m.task === task.id).map(message => ({ message }))).map(
    ({ message }) => message,
  )
  const files = outputs(detail.link, messages)
  const project = task.project ? projectHolding(projects, mid, task.project) : undefined

  /** Where a session that worked on the task opens: its chat while it runs, its record once ended. */
  const sessionTo = (s: TaskSession): string | undefined => {
    const live = running(mid, s.agent, s.id)
    if (live) return sessionHref(mid, live.session.paneId)
    const at = projectHolding(projects, mid, s.dir)
    return at ? endedHref(at.project.key, s.agent, s.id) : undefined
  }
  const sessionAction = (s: TaskSession): SessionAction | undefined => {
    const to = sessionTo(s)
    return to ? { to } : undefined
  }

  const handed = task.owner ? handedBy(detail.activity, task.owner) : undefined
  const owner = !task.owner ? (
    t('mobile.unowned')
  ) : task.owner === USER ? (
    <span className="inline-flex items-center gap-1.5">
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
      <span className="min-w-0 truncate">{task.owner}</span>
      {agent ? (
        <Link
          to={sessionHref(agent.session.mid, agent.session.paneId)}
          className="ml-auto flex-none text-[12.5px] text-accent no-underline"
        >
          {t('task.openSession')} ›
        </Link>
      ) : null}
    </span>
  )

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

  const text = detail.text
  const long = !!text && (text.split('\n').length > TEXT_LINES || text.length > TEXT_CHARS)
  const link = detail.link ? parseLink(detail.link) : undefined

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <BackButton />
        <BarTitle
          title={`T${task.id}`}
          where={[goal && `G${goal.id} ${goal.title}`, shelves.length > 1 ? shelf.name : undefined]
            .filter(Boolean)
            .join(' · ')}
        />
      </PhoneBar>
      <main className="flex-1 pb-[calc(env(safe-area-inset-bottom)+24px)]">
        <h1 className="m-0 px-4 pt-4 text-[19px] leading-snug font-bold [overflow-wrap:anywhere]">
          {task.title}
        </h1>
        <div className="px-4 pt-2.5">
          <TaskBadges task={task} now={now} />
        </div>
        <div className="px-3 pt-3">
          <Facts>
            <Fact label={t('goals.owner')}>{owner}</Fact>
            <Fact label={t('task.goal')}>
              {chain.length ? (
                <span className="flex flex-col gap-0.5">
                  {chain.map((g, i) => (
                    <Link
                      key={g.id}
                      to={goalHref(mid, g.id)}
                      className="flex gap-1.5 text-accent no-underline"
                      style={{ paddingLeft: i * 12 }}
                    >
                      <span className="flex-none pt-px font-mono text-[12px] text-faint">G{g.id}</span>
                      <span className="min-w-0">{g.title}</span>
                    </Link>
                  ))}
                </span>
              ) : undefined}
            </Fact>
            <Fact label={t('goals.project')}>
              {project
                ? project.project.configured
                  ? project.project.name
                  : project.project.display
                : task.project}
            </Fact>
            <Fact label={t('goals.times')}>{times.join(' · ')}</Fact>
          </Facts>
        </div>

        {detail.outcome ? (
          <Section title={t('tasks.outcome')}>
            <p className="m-0 rounded-[10px] bg-ok/10 px-3 py-2.5 text-[13.5px] leading-5 whitespace-pre-line shadow-[inset_3px_0_0_var(--ok)] [overflow-wrap:anywhere]">
              {detail.outcome}
            </p>
          </Section>
        ) : null}
        {text ? (
          <Section title={t('tasks.text')}>
            <div className="rounded-2xl border border-line bg-raised px-3 py-2.5">
              <p
                className={`m-0 text-[13.5px] leading-[21px] whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !textOpen ? 'max-h-[84px] overflow-hidden [mask-image:linear-gradient(#000_60%,transparent)]' : ''}`}
              >
                {text}
              </p>
              {long && !textOpen ? (
                <button
                  type="button"
                  onClick={() => setTextOpen(true)}
                  className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] text-accent"
                >
                  {t('task.more')}
                </button>
              ) : null}
            </div>
          </Section>
        ) : null}
        {detail.link ? (
          <Section title={t('tasks.link')}>
            {link?.kind === 'file' ? (
              <FileChip mid={mid} path={link.path} />
            ) : (
              <p className="m-0 px-1 font-mono text-[12px] [overflow-wrap:anywhere]">{detail.link}</p>
            )}
          </Section>
        ) : null}

        {!ended(task.state) ? (
          <Section title={t('task.next')} count={task.choices.length || undefined}>
            <NextStep
              mid={mid}
              task={task}
              sheet
              onSent={placed => navigate(sessionHref(mid, placed.session.paneId))}
            />
          </Section>
        ) : null}

        <Timeline detail={detail} now={now} sessionAction={sessionAction} Frame={TimelineSection} />

        {messages.length ? (
          <Section title={t('task.messages')} count={messages.length}>
            <div className={CARD}>
              {messages.map(message => (
                <MessageRow
                  key={message.id}
                  posted={{ mid, name: shelf.name, message }}
                  named={false}
                  now={now}
                  onTask
                />
              ))}
            </div>
          </Section>
        ) : null}

        {files.length ? (
          <Section title={t('task.outputs')} count={files.length}>
            <div className="flex flex-col gap-1.5">
              {files.map(f => (
                <div key={f.path} className="flex flex-col gap-0.5">
                  <FileChip mid={mid} path={f.path} />
                  <span className="px-1 text-[11.5px] text-faint">
                    {f.from.kind === 'task' ? t('task.fromTask') : t('task.fromMessage', { id: f.from.id })}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {detail.sessions.length ? (
          <Section title={t('task.sessions')} count={detail.sessions.length}>
            <div className={CARD}>
              {detail.sessions.map(s => {
                const live = running(mid, s.agent, s.id)
                const to = sessionTo(s)
                const text = [s.role, AGENT_NAMES[s.agent] ?? s.agent].filter(Boolean).join(' · ')
                const body = (
                  <>
                    <RoleAvatar
                      name={s.role ?? AGENT_NAMES[s.agent] ?? s.agent}
                      size="sm"
                      muted={!s.role}
                      {...(live ? { status: live.session.status } : {})}
                    />
                    <span className="min-w-0 flex-1 truncate">{text}</span>
                    {live ? (
                      <span className="flex-none text-[11.5px] text-ok">{t('task.running')}</span>
                    ) : (
                      <span className="flex-none text-[11.5px] text-faint">{day(s.at)}</span>
                    )}
                  </>
                )
                const key = `${s.agent}:${s.id}:${s.at}`
                const row = 'flex min-h-11 items-center gap-2 px-3 py-2.5 text-[13.5px]'
                return to ? (
                  <Link key={key} to={to} className={`${row} text-text no-underline active:bg-press`}>
                    {body}
                    <ChevronRight aria-hidden size={15} className="flex-none text-line-strong" />
                  </Link>
                ) : (
                  <div key={key} className={`${row} text-muted`}>
                    {body}
                  </div>
                )
              })}
            </div>
          </Section>
        ) : null}
      </main>
    </div>
  )
}
