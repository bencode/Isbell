// A task in the right column, on one line: its state, number, title, priority and the role that
// follows it, with what it is for under it where it stands apart from its goal. Clicked, the rest of
// it floats beside the column, too narrow to hold it; the role's name looks at the agent that runs
// it, if one does.

import { Popover } from '@base-ui/react/popover'
import { useState } from 'react'
import { Link, type To } from 'react-router'
import { ChoiceList } from '../../components/choice-list'
import { StatusDot } from '../../components/status-dot'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../core/choices'
import { errorText, useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import { useTaskDetail } from '../../core/task-detail'
import { AGENT_NAMES } from '../../features/session/session-row'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  taskChoicePrompt,
  taskWorkPrompt,
} from '../../model/choices'
import {
  ended,
  ownerLabel,
  periodLabel,
  type Task,
  type TaskSession,
  type TaskState,
} from '../../model/goals'
import type { Placed } from '../../model/projects'
import { skillsForDispatch } from '../../model/skills'
import { shortDay } from '../../utils/time'

export const STATES: Readonly<Record<TaskState, { glyph: string; tone: string }>> = {
  backlog: { glyph: '◌', tone: 'text-faint' },
  todo: { glyph: '○', tone: 'text-faint' },
  doing: { glyph: '◐', tone: 'text-accent' },
  review: { glyph: '◑', tone: 'text-warn' },
  done: { glyph: '✓', tone: 'text-ok' },
  dropped: { glyph: '✕', tone: 'text-faint' },
}

export const PRIORITIES = { P0: 'text-danger', P1: 'text-warn' }

/** Where a session in `task.sessions` opens: live in peek, or ended in a closed-session tab. */
export type SessionLink = { live?: Placed; to?: To }

type Props = {
  mid: string
  task: Task
  /** Its goal, and machine if need be, where the list is not by goal. */
  under?: string | undefined
  /** Looks at the agent running its owner's role; none runs it without one. */
  onPeek?: (() => void) | undefined
  /** Looks at any running agent (e.g. a session that worked on the task, or the target of a choice). */
  onPeekAgent: (placed: Placed) => void
  /** Resolves a `task.sessions` entry to its live agent or closed-session tab link. */
  sessionLink: (session: TaskSession) => SessionLink
  now: number
}

export function TaskRow({ mid, task, under, onPeek, onPeekAgent, sessionLink, now }: Props) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  const state = STATES[task.state]
  return (
    <div className="flex flex-none flex-col">
      <div className="relative flex flex-none items-center gap-1.5 rounded-[7px] px-1.5 py-1 transition-colors duration-75 hover:bg-hover has-[[data-popup-open]]:bg-selected">
        <span aria-hidden className={`w-3.5 flex-none text-center text-xs leading-none ${state.tone}`}>
          {state.glyph}
        </span>
        <span className="min-w-[26px] flex-none font-mono text-[11px] text-faint">T{task.id}</span>
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger
            className={`min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] leading-5 outline-none after:absolute after:inset-0 after:rounded-[7px] focus-visible:after:outline-2 focus-visible:after:outline-accent ${ended(task.state) ? 'text-faint' : 'text-text'}`}
          >
            {task.title}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner side="left" align="start" sideOffset={10} className="z-50 outline-none">
              <Popover.Popup className="max-h-[70vh] w-[320px] overflow-auto rounded-[10px] border border-line-strong bg-raised px-3 py-2.5 text-xs text-text shadow-[0_8px_28px_rgb(0_0_0/0.2)] outline-none">
                <Detail
                  mid={mid}
                  task={task}
                  now={now}
                  sessionLink={sessionLink}
                  onPeekAgent={placed => {
                    setOpen(false)
                    onPeekAgent(placed)
                  }}
                  onClose={() => setOpen(false)}
                />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        {task.priority ? (
          <span className={`flex-none font-mono text-[10.5px] font-semibold ${PRIORITIES[task.priority]}`}>
            {task.priority}
          </span>
        ) : null}
        {task.due ? (
          <span className="flex-none font-mono text-[10.5px] text-muted" title={t('tasks.due')}>
            {periodLabel(t.locale, task.due)}
          </span>
        ) : null}
        {task.owner && onPeek ? (
          <button
            type="button"
            onClick={onPeek}
            title={t('tasks.peek', { name: ownerLabel(task.owner, t('tasks.me')) })}
            className="relative z-[1] max-w-[72px] flex-none cursor-pointer truncate rounded border-0 bg-transparent px-0.5 text-xs text-text underline decoration-line-strong decoration-dotted underline-offset-[3px] hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            {ownerLabel(task.owner, t('tasks.me'))}
          </button>
        ) : task.owner ? (
          <span className="max-w-[72px] flex-none truncate px-0.5 text-xs text-muted">
            {ownerLabel(task.owner, t('tasks.me'))}
          </span>
        ) : null}
      </div>
      {under ? (
        <span className="-mt-1 truncate pr-1.5 pb-1 pl-[52px] text-[11.5px] leading-4 text-faint">
          {under}
        </span>
      ) : null}
    </div>
  )
}

function Detail({
  mid,
  task,
  now,
  sessionLink,
  onPeekAgent,
  onClose,
}: {
  mid: string
  task: Task
  now: number
  sessionLink: (session: TaskSession) => SessionLink
  onPeekAgent: (placed: Placed) => void
  onClose: () => void
}) {
  const t = useI18n()
  const dispatch = useChoiceDispatch()
  const scopeKey = choiceScopeKey(mid, 'task', task.id)
  const fingerprint = choicesFingerprint(task.choices)
  const picked = usePickedChoice(scopeKey, fingerprint)
  const [pickedTarget, setPickedTarget] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string>()

  const targets = ended(task.state) ? [] : dispatch.candidates(mid)
  const defaultTarget = ended(task.state) ? undefined : dispatch.defaultForTask(mid, task)
  const activeTarget = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const { skills, status: skillsStatus } = useMachineSkills(
    mid,
    task.project ? [task.project] : [],
    !ended(task.state),
  )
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
      markPicked(scopeKey, {
        fingerprint,
        choiceLabel: choice ? choice.label : t('choices.workOn'),
        targetLabel: activeTarget.label,
      })
      setSending(false)
      onPeekAgent(activeTarget.placed)
    } catch (err) {
      setSendError(errorText(t, err))
      setSending(false)
    }
  }

  const detail = useTaskDetail(mid, task)
  const sessions = detail.sessions
  const rows = [
    { label: t('tasks.outcome'), value: detail.outcome },
    { label: t('tasks.text'), value: detail.text },
    { label: t('tasks.link'), value: detail.link },
  ].filter(row => row.value)

  return (
    <>
      <p className="m-0 text-[13px] leading-5 font-semibold [overflow-wrap:anywhere]">
        <span className="mr-1.5 font-mono text-[11px] font-normal text-faint">T{task.id}</span>
        {task.title}
      </p>
      {rows.length || sessions.length ? (
        <dl className="m-0 mt-2 flex flex-col gap-2">
          {rows.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-[11px] text-faint">{label}</dt>
              <dd className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
          {sessions.length ? (
            <div>
              <dt className="text-[11px] text-faint">{t('tasks.sessions')}</dt>
              <dd className="m-0 mt-0.5 flex flex-col gap-1">
                {sessions.map(s => {
                  const link = sessionLink(s)
                  const text = [
                    s.role,
                    AGENT_NAMES[s.agent] ?? s.agent,
                    shortDay(t.locale, s.at, now, t('sessions.yesterday')),
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  const key = `${s.agent}:${s.id}:${s.at}`
                  if (link.live) {
                    const live = link.live
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onPeekAgent(live)}
                        className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-xs text-text underline decoration-line-strong decoration-dotted underline-offset-[3px] hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <StatusDot status={live.session.status} />
                        <span className="min-w-0 truncate">{text}</span>
                      </button>
                    )
                  }
                  if (link.to) {
                    return (
                      <Link
                        key={key}
                        to={link.to}
                        onClick={onClose}
                        title={t('messages.ended')}
                        className="truncate text-xs text-muted underline decoration-line-strong decoration-dotted underline-offset-[3px] hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {text}
                      </Link>
                    )
                  }
                  return (
                    <span key={key} className="truncate text-xs text-faint">
                      {text}
                    </span>
                  )
                })}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {!ended(task.state) ? (
        <div className="mt-2.5 border-t border-line pt-2.5">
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
            onResetPicked={() => clearPicked(scopeKey)}
            sending={sending}
            error={sendError}
            compact
            showNote
            availableSkills={availableSkills}
            skillsReady={skillsStatus === 'ready'}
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
        </div>
      ) : null}
    </>
  )
}
