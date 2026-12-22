// A task in the right column: its state, its whole title, and at the right whether it waits to be
// accepted, its priority, due day and number, and who handles it. In the part that waits for the user,
// its goal instead of who, and the choices it offers. Clicked, the rest of it floats beside the column,
// too narrow to hold it, with the last things that happened to it; the owner's face looks at the agent
// that runs its role, if one does.

import { Popover } from '@base-ui/react/popover'
import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useI18n } from '../../core/i18n'
import { setTaskPick } from '../../core/prefs'
import { useTaskDetail } from '../../core/task-detail'
import { NextStep } from '../../features/task/next-step'
import { ActivityLine, DueTag, OwnerFace, StateRing } from '../../features/task/task-bits'
import { ended, type Goal, ownerLabel, type Task } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { withTab } from '../../model/tabs'
import { ChoicePicker } from './choice-picker'
import { GOALS_TAB } from './tab-kinds'
import { SessionList } from './task-detail/sessions'

export const PRIORITIES = { P0: 'text-danger', P1: 'text-warn' }

type Props = {
  mid: string
  task: Task
  /** In the part that waits for the user: its goal's number stands where the others have who. */
  mine?: boolean
  /** Its machine's name, where nothing over the row says it. */
  machine?: string | undefined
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

// Its face's dot is ringed with the row's ground.
const GROUND =
  '[--row:var(--bg)] hover:[--row:var(--row-hover)] hover:[--faint:var(--muted)] has-[[data-popup-open]]:[--row:var(--row-selected)] has-[[data-popup-open]]:[--faint:var(--muted)]'

export function TaskRow(props: Props) {
  const { mid, task, mine, machine, goal, agent, onPeek, onPeekAgent, now, today } = props
  const t = useI18n()
  const row = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const owner = task.owner ? ownerLabel(task.owner, t('tasks.me')) : undefined
  const quiet = ended(task.state) || task.state === 'backlog'
  const who = mine ? (
    <span className="font-mono text-faint">G{task.goal}</span>
  ) : task.owner && onPeek ? (
    <button
      type="button"
      onClick={onPeek}
      title={t('tasks.peek', { name: owner ?? '' })}
      className="relative z-[1] flex flex-none cursor-pointer rounded-full border-0 bg-transparent p-0 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <OwnerFace owner={task.owner} agent={agent} size="xs" />
    </button>
  ) : task.owner ? (
    <span title={owner} className="relative z-[1] flex flex-none">
      <OwnerFace owner={task.owner} size="xs" />
      <span className="sr-only">{owner}</span>
    </span>
  ) : null
  return (
    <div className="flex-none text-[13px] leading-5">
      <div
        ref={row}
        className={`relative bg-(--row) py-1 pr-3.5 pl-12 transition-colors duration-75 ${GROUND}`}
      >
        <span className="absolute top-[7.5px] left-[19.5px] flex">
          <StateRing state={task.state} />
        </span>
        {/* Floated, for the title to run under it from its second line. */}
        <span className="float-right ml-2.5 flex min-h-5 max-w-full flex-wrap items-center justify-end gap-x-2 text-xs whitespace-nowrap">
          {task.state === 'review' ? (
            <span className="font-medium text-warn">{t('goals.review')}</span>
          ) : null}
          {task.priority ? (
            <span className={`font-mono font-semibold ${PRIORITIES[task.priority]}`}>{task.priority}</span>
          ) : null}
          {task.due && !ended(task.state) ? (
            <span className="relative z-[1] flex">
              <DueTag due={task.due} today={today} look="text-xs" />
            </span>
          ) : null}
          <span className="font-mono text-faint">T{task.id}</span>
          {/* Kept when no one handles it, for the numbers to line up. */}
          <span className="flex min-w-[18px] justify-end">{who}</span>
        </span>
        <Popover.Root open={open} onOpenChange={setOpen}>
          {/* A button would not run around the float. */}
          <Popover.Trigger
            nativeButton={false}
            render={<span />}
            className={`cursor-pointer outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent ${quiet ? 'text-muted' : 'text-text'}`}
          >
            {task.title}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              anchor={row}
              side="left"
              align="start"
              sideOffset={10}
              className="z-50 outline-none"
            >
              <Popover.Popup className="flex max-h-[min(70vh,var(--available-height))] w-[400px] max-w-(--available-width) flex-col rounded-[10px] border border-line-strong bg-raised text-xs text-text shadow-[0_8px_28px_rgb(0_0_0/0.2)] outline-none">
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
        {machine ? <div className="truncate text-xs leading-[18px] text-faint">{machine}</div> : null}
      </div>
      {mine && task.choices.length ? (
        <div className="-mt-1 pr-3.5 pb-1 pl-12">
          <ChoicePicker
            mid={mid}
            eff={{ source: 'task', task, choices: task.choices }}
            onPeekAgent={onPeekAgent}
          />
        </div>
      ) : null}
    </div>
  )
}

/** However much is written on it, its title stays at the top and the next step at the foot. */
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
      <div className="flex flex-none items-start gap-2 px-3 pt-2.5">
        <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 font-semibold [overflow-wrap:anywhere]">
          <span className="mr-1.5 font-mono text-xs font-normal text-faint">T{task.id}</span>
          {task.title}
        </p>
        {/* Opened again, the All tasks tab is shown where it stands, with this task picked. */}
        <Link
          to={{ pathname, search: withTab('', GOALS_TAB) }}
          onClick={() => {
            setTaskPick({ mid, id: task.id })
            onClose()
          }}
          className="flex-none pt-0.5 text-xs whitespace-nowrap text-accent no-underline hover:underline"
        >
          {t('tasks.openDetail')}
        </Link>
      </div>
      <p className="m-0 mt-1 flex flex-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 pb-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1">
          <StateRing state={task.state} size={11} />
          {t(`goals.${task.state}`)}
        </span>
        {task.due && !ended(task.state) ? <DueTag due={task.due} today={today} look="text-xs" /> : null}
        {task.owner ? <span>{ownerLabel(task.owner, t('tasks.me'))}</span> : null}
        {goal ? (
          <span className="min-w-0 truncate">
            <span className="font-mono text-faint">G{goal.id}</span> {goal.title}
          </span>
        ) : null}
      </p>
      {rows.length || sessions.length || recent.length ? (
        <div className="min-h-0 overflow-auto px-3 pb-2.5">
          {rows.length || sessions.length ? (
            <dl className="m-0 flex flex-col gap-2">
              {rows.map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs text-faint">{label}</dt>
                  <dd className="m-0 text-[13px] leading-5 whitespace-pre-line [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
              {sessions.length ? (
                <div>
                  <dt className="text-xs text-faint">{t('tasks.sessions')}</dt>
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
            <div className="not-first:mt-2">
              <p className="m-0 text-xs text-faint">{t('tasks.recent')}</p>
              {recent.map((a, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: two things can happen at the same moment
                <ActivityLine key={`${a.at}:${i}`} a={a} now={now} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {!ended(task.state) ? (
        <div className="max-h-[42vh] flex-none overflow-auto border-t border-line px-3 py-2.5">
          <NextStep mid={mid} task={task} onSent={onPeekAgent} compact />
        </div>
      ) : null}
    </>
  )
}
