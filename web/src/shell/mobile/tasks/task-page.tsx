// A task on a phone, by its machine and number, to read: its state, who follows it, the goal it is
// for, what counts as done and the rest; the files it and its messages link to, opened to read; the
// messages about it; the sessions that worked on it. Agents alone change it.

import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ChoiceList } from '../../../components/choice-list'
import { StatusDot } from '../../../components/status-dot'
import { useGoalShelves, useRunningRoles, useRunningSession } from '../../../core/books'
import { useBooks } from '../../../core/books-store'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../../core/choices'
import { errorText, useI18n } from '../../../core/i18n'
import { useMachineSkills } from '../../../core/skills'
import { useProjects } from '../../../core/space'
import { useTaskDetail } from '../../../core/task-detail'
import { AGENT_NAMES } from '../../../features/session/session-row'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  taskChoicePrompt,
  taskWorkPrompt,
} from '../../../model/choices'
import { projectHolding } from '../../../model/files/worktrees'
import { ended, ownerLabel, periodLabel } from '../../../model/goals'
import { feed, parseLink } from '../../../model/messages'
import { roleKey } from '../../../model/roles'
import { skillsForDispatch } from '../../../model/skills'
import { endedHref, sessionHref } from '../../../utils/hrefs'
import { shortDay, useNow } from '../../../utils/time'
import { BackButton, BarTitle, PhoneBar } from '../bar'
import { MessageRow } from '../inbox/message-row'
import {
  Absent,
  CARD,
  Fact,
  Facts,
  FileChip,
  goalHref,
  Owner,
  Priority,
  Section,
  STATE_NAMES,
  StateRing,
} from './parts'

/** The file a link names, if it names one. */
const fileOf = (link: string | undefined) => {
  const found = link === undefined ? undefined : parseLink(link)
  return found?.kind === 'file' ? found.path : undefined
}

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
  const dispatch = useChoiceDispatch()
  const [pickedTarget, setPickedTarget] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string>()
  const task = shelf?.book.tasks.find(x => String(x.id) === id)
  const scopeKey = task ? choiceScopeKey(mid, 'task', task.id) : undefined
  const fingerprint = choicesFingerprint(task?.choices ?? [])
  const picked = usePickedChoice(scopeKey, fingerprint)
  const { skills, status: skillsStatus } = useMachineSkills(
    mid,
    task?.project ? [task.project] : [],
    Boolean(task && !ended(task.state)),
  )
  const detail = useTaskDetail(mid, task)
  if (!shelf) return <Absent note={t('board.loading')} />
  if (!task) return <Absent note={t('mobile.taskGone')} />

  const goal = shelf.book.goals.find(g => g.id === task.goal)
  const agent = task.owner ? agents.get(roleKey(mid, task.owner)) : undefined
  const targets = dispatch.candidates(mid)
  const defaultTarget = dispatch.defaultForTask(mid, task)
  const activeTarget = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const availableSkills = skillsForDispatch(skills, task.project)
  const onPick = async (choice: Choice | null, note: string, selectedSkills: string[]) => {
    if (!activeTarget || sending) return
    setSending(true)
    setSendError(undefined)
    const text = choice
      ? taskChoicePrompt(task, choice, note, selectedSkills)
      : taskWorkPrompt(task, note, selectedSkills)
    try {
      await dispatch.send(activeTarget, text)
      if (scopeKey) {
        markPicked(scopeKey, {
          fingerprint,
          choiceLabel: choice ? choice.label : t('choices.workOn'),
          targetLabel: activeTarget.label,
        })
      }
      setSending(false)
      navigate(sessionHref(mid, activeTarget.placed.session.paneId))
    } catch (err) {
      setSendError(errorText(t, err))
      setSending(false)
    }
  }
  const messages = feed(posted.filter(m => m.task === task.id).map(message => ({ message }))).map(
    ({ message }) => message,
  )
  const sessions = detail.sessions
  const files = [...new Set([detail.link, ...messages.map(m => m.link)].flatMap(link => fileOf(link) ?? []))]
  const day = (ms: number) => shortDay(t.locale, ms, now, t('sessions.yesterday'))
  const project = task.project ? projectHolding(projects, mid, task.project) : undefined
  const owner = task.owner ? (
    <Owner name={ownerLabel(task.owner, t('tasks.me'))} agent={agent} />
  ) : (
    t('mobile.unowned')
  )
  const times = [
    t('goals.added', { d: day(task.createdAt) }),
    task.startedAt === undefined ? '' : t('goals.started', { d: day(task.startedAt) }),
    task.endedAt === undefined
      ? ''
      : t(task.state === 'dropped' ? 'goals.droppedOn' : 'goals.doneOn', { d: day(task.endedAt) }),
  ]

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <BackButton />
        <BarTitle
          title={`T${task.id}`}
          where={[
            goal && t('mobile.goalOf', { name: goal.title }),
            shelves.length > 1 ? shelf.name : undefined,
          ]
            .filter(Boolean)
            .join(' · ')}
        />
      </PhoneBar>
      <main className="flex-1 pb-[calc(env(safe-area-inset-bottom)+24px)]">
        <h1 className="m-0 px-4 pt-4 text-[19px] leading-snug font-bold [overflow-wrap:anywhere]">
          {task.title}
        </h1>
        <div className="px-3 pt-3">
          <Facts>
            <Fact label={t('goals.state')}>
              <span className="inline-flex items-center gap-1.5">
                <StateRing state={task.state} />
                {t(STATE_NAMES[task.state])}
                {task.priority ? <Priority priority={task.priority} /> : null}
              </span>
            </Fact>
            <Fact label={t('goals.owner')}>
              {agent ? (
                <Link to={sessionHref(agent.session.mid, agent.session.paneId)} className="no-underline">
                  {owner}
                </Link>
              ) : (
                owner
              )}
            </Fact>
            <Fact label={t('mobile.goal')}>
              {goal ? (
                <Link to={goalHref(mid, goal.id)} className="text-accent no-underline">
                  {goal.title}
                </Link>
              ) : undefined}
            </Fact>
            <Fact label={t('goals.project')}>
              {project
                ? project.project.configured
                  ? project.project.name
                  : project.project.display
                : task.project}
            </Fact>
            <Fact label={t('tasks.due')}>{task.due && periodLabel(t.locale, task.due)}</Fact>
            <Fact label={t('tasks.outcome')}>{detail.outcome}</Fact>
            <Fact label={t('tasks.text')}>{detail.text}</Fact>
            <Fact label={t('tasks.link')}>{fileOf(detail.link) ? undefined : detail.link}</Fact>
            <Fact label={t('goals.times')}>{times.filter(Boolean).join('\n')}</Fact>
          </Facts>
        </div>
        {!ended(task.state) ? (
          <Section title={t('choices.next')} {...(task.choices.length ? { count: task.choices.length } : {})}>
            <ChoiceList
              choices={task.choices}
              fallbackLabel={t('choices.workOn')}
              targets={targets}
              selectedKey={activeTarget?.key}
              onSelectTarget={setPickedTarget}
              onPick={(choice, note, pickedSkills) => void onPick(choice, note, pickedSkills)}
              pickedText={
                picked
                  ? t('choices.picked', { choice: picked.choiceLabel, name: picked.targetLabel })
                  : undefined
              }
              onResetPicked={scopeKey ? () => clearPicked(scopeKey) : undefined}
              sending={sending}
              error={sendError}
              showNote
              availableSkills={availableSkills}
              skillsReady={skillsStatus === 'ready'}
              pickerPresentation="sheet"
              skillLabels={{
                add: t('skills.add'),
                search: t('skills.search'),
                project: t('skills.project'),
                global: t('skills.global'),
                noMatch: t('skills.noMatch'),
                remove: name => t('skills.remove', { name }),
                recommended: t('skills.recommended'),
                sheetTitle: t('skills.sheetTitle'),
                done: t('skills.done'),
              }}
              labels={{
                sendTo: t('choices.sendTo'),
                noTarget: t('choices.noTarget'),
                notePlaceholder: t('choices.note'),
                sending: t('choices.sending'),
                lead: t('mobile.lead'),
                chooseAgain: t('choices.chooseAgain'),
                send: t('choices.send'),
                sendAction: (name, choice) => t('choices.sendAction', { name, choice }),
                suggested: t('choices.suggested'),
                skillsHeading: t('choices.skillsHeading'),
                restoreRecommended: t('choices.restoreRecommended'),
                missingSkills: names => t('choices.missingSkills', { names }),
              }}
            />
          </Section>
        ) : null}
        {files.length ? (
          <Section title={t('mobile.output')} count={files.length}>
            <div className="flex flex-col gap-1.5">
              {files.map(path => (
                <FileChip key={path} mid={mid} path={path} />
              ))}
            </div>
          </Section>
        ) : null}
        {messages.length ? (
          <Section title={t('mobile.messages')} count={messages.length}>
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
        {sessions.length ? (
          <Section title={t('mobile.worked')} count={sessions.length}>
            <div className={CARD}>
              {sessions.map(s => {
                const live = running(mid, s.agent, s.id)
                const at = live ? undefined : projectHolding(projects, mid, s.dir)
                const to = live
                  ? sessionHref(mid, live.session.paneId)
                  : at
                    ? endedHref(at.project.key, s.agent, s.id)
                    : undefined
                const text = [s.role, AGENT_NAMES[s.agent] ?? s.agent, day(s.at)].filter(Boolean).join(' · ')
                if (!to)
                  return (
                    <span key={`${s.agent}:${s.id}:${s.at}`} className="px-3 py-2.5 text-[13px] text-muted">
                      {text}
                    </span>
                  )
                return (
                  <Link
                    key={`${s.agent}:${s.id}:${s.at}`}
                    to={to}
                    className="flex min-h-11 items-center gap-2 px-3 py-2.5 text-[13px] text-text no-underline active:bg-press"
                  >
                    {live ? <StatusDot status={live.session.status} /> : null}
                    <span className="min-w-0 flex-1 truncate">{text}</span>
                    <ChevronRight size={15} className="flex-none text-faint" />
                  </Link>
                )
              })}
            </div>
          </Section>
        ) : null}
      </main>
    </div>
  )
}
