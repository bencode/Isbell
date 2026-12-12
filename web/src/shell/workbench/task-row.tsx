// A task in the right column, on one line: its state, number, title, priority, due day and who
// handles it, with its goal's number where it stands apart from its goal. Clicked, the rest of it
// floats beside the column, too narrow to hold it, with the last things that happened to it; the
// owner's face looks at the agent that runs its role, if one does.

import { Popover } from '@base-ui/react/popover'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useI18n } from '../../core/i18n'
import { setTaskPick } from '../../core/prefs'
import { useTaskDetail } from '../../core/task-detail'
import { NextStep } from '../../features/task/next-step'
import { ActivityLine, DueTag, OwnerFace, StateRing } from '../../features/task/task-bits'
import { ended, type Goal, ownerLabel, type Task } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { withTab } from '../../model/tabs'
import { GOALS_TAB } from './tab-kinds'
import { SessionList } from './task-detail/sessions'

export const PRIORITIES = { P0: 'text-danger', P1: 'text-warn' }

type Props = {
  mid: string
  task: Task
  /** Its goal's number, where the list is not by goal. */
  goalTag?: string | undefined
  /** Its goal, for the detail. */
  goal?: Goal | undefined
  /** The agent running its owner's role, if one does. */
  agent?: Placed | undefined
  /** Looks at the agent running its owner's role; none runs it without one. */
  onPeek?: (() => void) | undefined
  /** Looks at any running agent (e.g. a session that worked on the task, or the target of a choice). */
  onPeekAgent: (placed: Placed) => void
  now: number
  /** Today, as YYYY-MM-DD in local time. */
  today: string
}

export function TaskRow(props: Props) {
  const { mid, task, goalTag, goal, agent, onPeek, onPeekAgent, now, today } = props
  const t = useI18n()
  const [open, setOpen] = useState(false)
  const owner = task.owner ? ownerLabel(task.owner, t('tasks.me')) : undefined
  return (
    <div className="flex flex-none flex-col">
      <div className="relative flex flex-none items-center gap-1.5 rounded-[7px] px-1.5 py-1 transition-colors duration-75 hover:bg-hover has-[[data-popup-open]]:bg-selected">
        <StateRing state={task.state} />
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
                  goal={goal}
                  now={now}
                  today={today}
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
        {goalTag ? (
          <span className="flex-none rounded bg-raised-2 px-1 font-mono text-[10px] text-muted">
            {goalTag}
          </span>
        ) : null}
        {task.priority ? (
          <span className={`flex-none font-mono text-[10.5px] font-semibold ${PRIORITIES[task.priority]}`}>
            {task.priority}
          </span>
        ) : null}
        {task.due && !ended(task.state) ? (
          <span className="relative z-[1] flex flex-none">
            <DueTag due={task.due} today={today} />
          </span>
        ) : null}
        {task.owner && onPeek ? (
          <button
            type="button"
            onClick={onPeek}
            title={t('tasks.peek', { name: owner ?? '' })}
            className="relative z-[1] flex flex-none cursor-pointer rounded-full border-0 bg-transparent p-0 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <OwnerFace owner={task.owner} agent={agent} />
          </button>
        ) : task.owner ? (
          <span title={owner} className="relative z-[1] flex flex-none">
            <OwnerFace owner={task.owner} />
            <span className="sr-only">{owner}</span>
          </span>
        ) : null}
      </div>
    </div>
  )
}

function Detail({
  mid,
  task,
  goal,
  now,
  today,
  onPeekAgent,
  onClose,
}: {
  mid: string
  task: Task
  goal: Goal | undefined
  now: number
  today: string
  onPeekAgent: (placed: Placed) => void
  onClose: () => void
}) {
  const t = useI18n()
  const { pathname } = useLocation()
  const detail = useTaskDetail(mid, task)
  const sessions = detail.sessions
  const recent = detail.activity.slice(-3).reverse()
  const rows = [
    { label: t('tasks.outcome'), value: detail.outcome },
    { label: t('tasks.text'), value: detail.text },
    { label: t('tasks.link'), value: detail.link },
  ].filter(row => row.value)

  return (
    <>
      <div className="flex items-start gap-2">
        <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 font-semibold [overflow-wrap:anywhere]">
          <span className="mr-1.5 font-mono text-[11px] font-normal text-faint">T{task.id}</span>
          {task.title}
        </p>
        {/* Opened again, the All tasks tab is shown where it stands, with this task picked. */}
        <Link
          to={{ pathname, search: withTab('', GOALS_TAB) }}
          onClick={() => {
            setTaskPick({ mid, id: task.id })
            onClose()
          }}
          className="flex-none pt-0.5 text-[11.5px] whitespace-nowrap text-accent no-underline hover:underline"
        >
          {t('tasks.openDetail')}
        </Link>
      </div>
      <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1">
          <StateRing state={task.state} size={11} />
          {t(`goals.${task.state}`)}
        </span>
        {task.due && !ended(task.state) ? <DueTag due={task.due} today={today} /> : null}
        {task.owner ? <span>{ownerLabel(task.owner, t('tasks.me'))}</span> : null}
        {goal ? (
          <span className="min-w-0 truncate">
            <span className="font-mono text-[10.5px] text-faint">G{goal.id}</span> {goal.title}
          </span>
        ) : null}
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
              <dd className="m-0 mt-0.5">
                <SessionList
                  mid={mid}
                  sessions={sessions}
                  now={now}
                  onPeek={onPeekAgent}
                  onNavigate={onClose}
                />
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {recent.length ? (
        <div className="mt-2">
          <p className="m-0 text-[11px] text-faint">{t('tasks.recent')}</p>
          {recent.map((a, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two things can happen at the same moment
            <ActivityLine key={`${a.at}:${i}`} a={a} now={now} />
          ))}
        </div>
      ) : null}
      {!ended(task.state) ? (
        <div className="mt-2.5 border-t border-line pt-2.5">
          <NextStep mid={mid} task={task} onSent={onPeekAgent} compact />
        </div>
      ) : null}
    </>
  )
}
