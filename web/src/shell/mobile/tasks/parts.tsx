// The pieces of the phone's Tasks: tasks in a card, each its state, number and title, then who
// handles it, its due day and priority; the same under the goal they serve; goals as a tree with
// their tasks not ended, or in a list, with how far they are; a file a task gave, opened to read.
// Each goes where it says.

import { ChevronRight, FileText, Target } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { RoleAvatar } from '../../../components/role-avatar'
import { type Shelf, useRunningRoles } from '../../../core/books'
import { type Key, useI18n } from '../../../core/i18n'
import { useProjects } from '../../../core/space'
import { DueTag, OwnerFace, StateRing } from '../../../features/task/task-bits'
import { projectHolding } from '../../../model/files/worktrees'
import {
  ended,
  type Goal,
  type GoalNode,
  type Progress,
  periodLabel,
  progressOf,
  type Task,
  type TaskState,
  USER,
} from '../../../model/goals'
import type { Placed } from '../../../model/projects'
import { roleKey } from '../../../model/roles'
import { projectFilesHref } from '../../../utils/hrefs'
import { BackButton, PhoneBar } from '../bar'

export const taskHref = (mid: string, id: number) => `/tasks/${encodeURIComponent(mid)}/${id}`
export const goalHref = (mid: string, id: number) => `/goals/${encodeURIComponent(mid)}/${id}`

/** A task, with the machine it is on. */
export type Item = { shelf: Shelf; task: Task }

export const STATE_NAMES: Readonly<Record<TaskState, Key>> = {
  backlog: 'goals.backlog',
  todo: 'goals.todo',
  doing: 'goals.doing',
  review: 'goals.review',
  done: 'goals.done',
  dropped: 'goals.dropped',
}

const PRIORITIES = { P0: 'bg-danger/15 text-danger', P1: 'bg-warn/15 text-warn' }

export function Priority({ priority }: { priority: keyof typeof PRIORITIES }) {
  return (
    <span
      className={`flex-none rounded px-1 font-mono text-[10px] leading-4 font-semibold ${PRIORITIES[priority]}`}
    >
      {priority}
    </span>
  )
}

/** A role by its face and name, its status that of the agent running it, if one does. */
export function Owner({ name, agent }: { name: string; agent: Placed | undefined }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 font-medium text-muted">
      <RoleAvatar name={name} size="sm" {...(agent ? { status: agent.session.status } : {})} />
      <span className="truncate">{name}</span>
    </span>
  )
}

const PANEL = 'rounded-2xl border border-line bg-raised'
const ROWS = 'flex flex-col divide-y divide-line overflow-hidden'
export const CARD = `${PANEL} ${ROWS}`
const ASK_CARD = `rounded-2xl border border-ask-line bg-ask ${ROWS}`

/** A part of a page: its name, how many it holds, and them. */
export function Section({
  title,
  count,
  right,
  tone = 'text-muted',
  children,
}: {
  title: ReactNode
  count?: number | undefined
  /** What the part offers, on the right of its name. */
  right?: ReactNode
  tone?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2 px-3 pt-3.5">
      <h2 className={`m-0 flex items-baseline gap-1.5 px-1 text-[12.5px] font-semibold ${tone}`}>
        {title}
        {count === undefined ? null : (
          <span className="font-mono text-[11.5px] font-normal text-faint">{count}</span>
        )}
        {right ? <span className="ml-auto text-[12.5px] font-normal">{right}</span> : null}
      </h2>
      {children}
    </section>
  )
}

type RowsProps = {
  items: Item[]
  /** The user's own: each says its state and goal rather than who handles it. */
  mine?: boolean | undefined
  /** Each says its machine too. */
  named?: boolean | undefined
  /** How far in the rows start, under a goal of a tree. */
  indent?: number | undefined
  /** The local day, for each row's due day. */
  today: string
}

/** Tasks, a row each: its state, number and title; then who handles it, or its state and goal when
 * it is the user's own, its due day unless ended, and its priority. */
function TaskRows({ items, mine = false, named = false, indent = 0, today }: RowsProps) {
  const t = useI18n()
  const agents = useRunningRoles()
  return items.map(({ shelf, task }) => {
    const over = ended(task.state)
    const who = task.owner ? (
      <span className="inline-flex min-w-0 items-center gap-1 text-muted">
        <OwnerFace owner={task.owner} agent={agents.get(roleKey(shelf.mid, task.owner))} />
        {task.owner === USER ? null : <span className="truncate">{task.owner}</span>}
      </span>
    ) : (
      <span className="flex-none">{t('mobile.unowned')}</span>
    )
    const where = [named ? shelf.name : undefined, `G${task.goal}`].filter(Boolean).join(' · ')
    return (
      <Link
        key={`${shelf.mid}:${task.id}`}
        to={taskHref(shelf.mid, task.id)}
        style={indent ? { paddingLeft: 12 + indent } : undefined}
        className="flex items-start gap-2.5 px-3 py-2.5 text-text no-underline active:bg-press"
      >
        <span className="pt-[3px]">
          <StateRing state={task.state} size={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="flex-none font-mono text-[11.5px] text-faint">T{task.id}</span>
            <span
              className={`line-clamp-2 min-w-0 flex-1 text-[14.5px] leading-[19px] [overflow-wrap:anywhere] ${over ? 'text-muted' : ''}`}
            >
              {task.title}
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] whitespace-nowrap text-faint">
            {mine ? (
              <>
                <span className={task.state === 'review' ? 'text-warn' : ''}>
                  {t(STATE_NAMES[task.state])}
                </span>
                <span className="opacity-50">·</span>
                <span className="min-w-0 truncate">{where}</span>
              </>
            ) : (
              <>
                {task.state === 'review' ? (
                  <>
                    <span className="flex-none text-warn">{t(STATE_NAMES.review)}</span>
                    <span className="opacity-50">·</span>
                  </>
                ) : null}
                {who}
              </>
            )}
            {task.due && !over ? <DueTag due={task.due} today={today} /> : null}
            {task.priority ? <Priority priority={task.priority} /> : null}
          </span>
        </span>
        <ChevronRight aria-hidden size={15} className="flex-none self-center text-line-strong" />
      </Link>
    )
  })
}

/** Tasks in a card; the user's own in amber. */
export function TaskList(props: RowsProps) {
  return (
    <div className={props.mine ? ASK_CARD : CARD}>
      <TaskRows {...props} />
    </div>
  )
}

/** Tasks under the goal they serve, in a card headed by it, and by their machine where `named`. */
export function GoalGroup({ items, named, today }: { items: Item[]; named: boolean; today: string }) {
  const first = items[0]
  if (!first) return null
  const goal = first.shelf.book.goals.find(g => g.id === first.task.goal)
  return (
    <div className={`${PANEL} overflow-hidden`}>
      <p className="m-0 flex min-w-0 items-center gap-1.5 px-3 pt-2.5 pb-0.5 text-[12px] text-faint">
        {named ? <span className="flex-none">{first.shelf.name} ·</span> : null}
        <span className="flex-none font-mono text-[11px]">G{first.task.goal}</span>
        <span className="min-w-0 truncate">{goal?.title}</span>
      </p>
      <div className={ROWS}>
        <TaskRows items={items} today={today} />
      </div>
    </div>
  )
}

const INDENT = 16

/** A machine's goals not ended as trees, a card for each at the top: each goal with how far it is,
 * then its tasks not ended in the order to do them, then the goals under it, further in. */
export function GoalTree({ shelf, nodes, today }: { shelf: Shelf; nodes: GoalNode[]; today: string }) {
  const progress = progressOf(shelf.book)
  const walk = (node: GoalNode, depth: number): ReactNode[] => [
    <Link
      key={`g${node.goal.id}`}
      to={goalHref(shelf.mid, node.goal.id)}
      style={{ paddingLeft: 12 + depth * INDENT }}
      className="flex min-h-11 items-center gap-2 py-2.5 pr-3 text-text no-underline active:bg-press"
    >
      <span className="flex-none font-mono text-[11.5px] text-faint">G{node.goal.id}</span>
      <span className={`min-w-0 flex-1 truncate text-[14.5px] ${depth ? 'font-medium' : 'font-semibold'}`}>
        {node.goal.title}
      </span>
      <Meter progress={progress.get(node.goal.id) ?? { done: 0, total: 0 }} />
      <ChevronRight aria-hidden size={15} className="flex-none text-line-strong" />
    </Link>,
    <TaskRows
      key={`t${node.goal.id}`}
      items={node.tasks.map(task => ({ shelf, task }))}
      indent={(depth + 1) * INDENT}
      today={today}
    />,
    ...node.children.flatMap(child => walk(child, depth + 1)),
  ]
  return nodes.map(node => (
    <div key={node.goal.id} className={CARD}>
      {walk(node, 0)}
    </div>
  ))
}

export function Meter({ progress: { done, total } }: { progress: Progress }) {
  return (
    <>
      <span className="h-1 w-10 flex-none overflow-hidden rounded-sm bg-raised-2">
        <span
          className="block h-full rounded-sm bg-ok"
          style={{ width: `${total ? (done / total) * 100 : 0}%` }}
        />
      </span>
      <span className="min-w-[30px] flex-none text-right font-mono text-[11px] text-faint">
        {done}/{total}
      </span>
    </>
  )
}

/** A goal's period and due date, short. */
const whenOf = (locale: string, goal: Goal) =>
  [goal.period, goal.due].flatMap(v => (v ? [periodLabel(locale, v)] : [])).join(' · ')

export function GoalList({ shelf, goals }: { shelf: Shelf; goals: Goal[] }) {
  const t = useI18n()
  const progress = progressOf(shelf.book)
  return (
    <div className={CARD}>
      {goals.map(goal => {
        const when = whenOf(t.locale, goal)
        const over = ended(goal.state)
        return (
          <Link
            key={goal.id}
            to={goalHref(shelf.mid, goal.id)}
            className="flex min-h-11 items-center gap-2.5 px-3 py-2.5 text-[13.5px] text-text no-underline active:bg-press"
          >
            <Target aria-hidden size={15} className="flex-none text-faint" />
            <span className={`min-w-0 flex-1 truncate ${over ? 'text-muted' : 'font-medium'}`}>
              {goal.title}
            </span>
            {when ? <span className="flex-none font-mono text-[11px] text-faint">{when}</span> : null}
            <Meter progress={progress.get(goal.id) ?? { done: 0, total: 0 }} />
          </Link>
        )
      })}
    </div>
  )
}

/** A file under one of the machine's projects, opened to read; one elsewhere only says where it is. */
export function FileChip({ mid, path }: { mid: string; path: string }) {
  const t = useI18n()
  const at = projectHolding(useProjects(), mid, path)
  const look =
    'flex min-h-11 min-w-0 items-center gap-2 rounded-[10px] border border-line bg-bg px-2.5 py-1.5 text-text no-underline'
  const body = (
    <>
      <FileText aria-hidden size={15} className="flex-none text-accent" />
      <span className="min-w-0 flex-1 font-mono text-[12px] [overflow-wrap:anywhere]">
        {at ? at.rel || path : path}
      </span>
    </>
  )
  return at ? (
    <Link to={projectFilesHref(at.project.key, at.rel)} className={`${look} active:bg-press`}>
      {body}
      <b className="flex-none text-[12.5px] font-semibold text-accent">{t('mobile.open')}</b>
    </Link>
  ) : (
    <div className={look}>{body}</div>
  )
}

/** A page with only a bar and a line in it: one not read yet, or gone. */
export function Absent({ note }: { note: string }) {
  return (
    <>
      <PhoneBar>
        <BackButton />
      </PhoneBar>
      <p className="m-0 p-4 text-muted">{note}</p>
    </>
  )
}

/** Labels and their values. */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <dl
      className={`${PANEL} m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-2.5 px-3.5 py-3 text-[13.5px]`}
    >
      {children}
    </dl>
  )
}

/** A label and its value; none where it has none. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === undefined || children === null || children === '') return null
  return (
    <>
      <dt className="pt-px text-[12px] text-faint">{label}</dt>
      <dd className="m-0 min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{children}</dd>
    </>
  )
}
