// The right column's Tasks, from each machine's goals book, in two tabs, the one last chosen shown:
// Now, what is being done on any of them; Goals, each machine's goals as a tree, under its name once
// more than one has goals, with the tasks not ended under them in the order to do them. A goal or a
// machine folds away, and the goals ended wait folded at the end; each stays as it was left.

import { ArrowUpRight, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { type Shelf, useGoalShelves, useRunningRoles, useRunningSession } from '../../core/books'
import { useI18n } from '../../core/i18n'
import { setTasksTab, toggleTaskKey, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { projectHolding } from '../../model/files/worktrees'
import {
  ended,
  type Goal,
  type GoalNode,
  nowTasks,
  openTree,
  periodLabel,
  type Task,
  type TaskSession,
  taskCount,
  underWay,
} from '../../model/goals'
import { roleKey } from '../../model/roles'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { useNow } from '../../utils/time'
import { MachineHeading } from './machine-heading'
import { usePeek } from './peek'
import { GOALS_TAB } from './tab-kinds'
import { type SessionLink, TaskRow } from './task-row'

const INDENT = 14

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

function GoalRow(props: { goal: Goal; depth: number; open: boolean; count: number; onToggle: () => void }) {
  const t = useI18n()
  const { goal, depth, open, count, onToggle } = props
  const side = open
    ? [goal.period, goal.due].flatMap(v => (v ? [periodLabel(t.locale, v)] : [])).join(' · ')
    : String(count)
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title={goal.outcome}
      style={{ paddingLeft: 6 + depth * INDENT }}
      className="flex flex-none cursor-pointer items-center gap-1.5 rounded-[7px] border-0 bg-transparent py-1 pr-1.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span
        className={`flex w-3 flex-none justify-center text-faint transition-transform duration-100 ${open ? '' : '-rotate-90'}`}
      >
        <ChevronDown aria-hidden size={11} />
      </span>
      <span className="min-w-[26px] flex-none font-mono text-[11px] text-faint">G{goal.id}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-text">{goal.title}</span>
      {side ? <span className="flex-none font-mono text-[11px] text-faint">{side}</span> : null}
    </button>
  )
}

export function TasksView() {
  const t = useI18n()
  const now = useNow()
  const shelves = useGoalShelves()
  const agents = useRunningRoles()
  const running = useRunningSession()
  const projects = useProjects()
  const { taskToggles: toggles, tasksTab } = useLocal().layout
  const { pathname } = useLocation()
  const { open: peekAt } = usePeek()

  if (!shelves.length) return <p className="m-0 px-4 py-3 text-[13px] text-muted">{t('tasks.none')}</p>

  const sessionLinkFor =
    (mid: string) =>
    (s: TaskSession): SessionLink => {
      const live = running(mid, s.agent, s.id)
      if (live) return { live }
      const at = projectHolding(projects, mid, s.dir)
      if (!at) return {}
      return {
        to: {
          pathname: projectHref(at.project.key),
          search: withTab('', closedTabId(mid, s.agent, s.id)),
        },
      }
    }

  // With goals on one machine only, as most have, its name says nothing.
  const named = shelves.length > 1
  const items = shelves.flatMap(shelf => shelf.book.tasks.map(task => ({ shelf, task })))
  const count = (state: Task['state']) => items.filter(i => i.task.state === state).length

  const row = (where: 'now' | 'tree', shelf: Shelf, task: Task) => {
    const key = `${where}:${shelf.mid}:${task.id}`
    const agent = task.owner ? agents.get(roleKey(shelf.mid, task.owner)) : undefined
    const goal = shelf.book.goals.find(g => g.id === task.goal)
    const under =
      where === 'now' ? [goal?.title, named ? shelf.name : undefined].filter(Boolean).join(' · ') : undefined
    return (
      <TaskRow
        key={key}
        mid={shelf.mid}
        task={task}
        under={under}
        onPeek={agent ? () => peekAt(agent) : undefined}
        onPeekAgent={peekAt}
        sessionLink={sessionLinkFor(shelf.mid)}
        now={now}
      />
    )
  }

  const tree = (shelf: Shelf, nodes: GoalNode[], depth: number): ReactNode[] =>
    nodes.flatMap(node => {
      const key = `goal:${shelf.mid}:${node.goal.id}`
      const open = !toggles.includes(key)
      return [
        <GoalRow
          key={key}
          goal={node.goal}
          depth={depth}
          open={open}
          count={taskCount(node)}
          onToggle={() => toggleTaskKey(key)}
        />,
        ...(open
          ? [
              <div
                key={`${key}:tasks`}
                className="flex flex-col"
                style={{ marginLeft: (depth + 1) * INDENT }}
              >
                {node.tasks.map(task => row('tree', shelf, task))}
              </div>,
              ...tree(shelf, node.children, depth + 1),
            ]
          : []),
      ]
    })

  const endedGoals = (shelf: Shelf) => {
    const goals = shelf.book.goals.filter(g => ended(g.state))
    if (!goals.length) return null
    const key = `ended:${shelf.mid}`
    const shown = toggles.includes(key)
    return (
      <>
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => toggleTaskKey(key)}
          className="flex h-6 flex-none cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className={`inline-flex transition-transform duration-100 ${shown ? '' : '-rotate-90'}`}>
            <ChevronDown aria-hidden size={11} />
          </span>
          {t('tasks.ended', { n: goals.length })}
        </button>
        {shown
          ? goals.map(goal => (
              <div
                key={goal.id}
                className="flex items-center gap-1.5 py-1 pr-1.5 pl-6 text-[13px] text-faint"
              >
                <span className="min-w-[26px] flex-none font-mono text-[11px]">G{goal.id}</span>
                <span className="min-w-0 truncate">
                  {goal.state === 'done' ? '✓' : '✕'} {goal.title}
                </span>
              </div>
            ))
          : null}
      </>
    )
  }

  const doingNow = nowTasks(items, startOfDay(now))
  const tabs = [
    { value: 'now', label: t('tasks.now'), n: doingNow.length },
    {
      value: 'goals',
      label: t('tasks.goals'),
      n: shelves.flatMap(s => s.book.goals).filter(g => !ended(g.state)).length,
    },
  ] as const
  const goalTrees = () =>
    shelves.map(shelf => {
      const key = `machine:${shelf.mid}`
      const open = !(named && toggles.includes(key))
      return (
        <section key={shelf.mid} className="flex flex-none flex-col pb-2">
          {named ? (
            <MachineHeading
              name={shelf.name}
              count={shelf.book.tasks.filter(task => !ended(task.state)).length}
              asking={0}
              open={open}
              onToggle={() => toggleTaskKey(key)}
            />
          ) : null}
          {open ? (
            <>
              {tree(shelf, openTree(shelf.book), 0)}
              {endedGoals(shelf)}
            </>
          ) : null}
        </section>
      )
    })
  const body =
    tasksTab === 'goals' ? (
      goalTrees()
    ) : doingNow.length ? (
      doingNow.map(({ shelf, task }) => row('now', shelf, task))
    ) : (
      <p className="m-0 px-1 py-2 text-[13px] text-muted">{t('tasks.nothingNow')}</p>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2 pt-1.5 pb-3.5">
      <div className="flex items-center gap-0.5 pb-1">
        {tabs.map(({ value, label, n }) => (
          <button
            key={value}
            type="button"
            aria-pressed={tasksTab === value}
            onClick={() => setTasksTab(value)}
            className={`inline-flex h-6 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 px-2 text-xs whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${tasksTab === value ? 'bg-selected font-medium text-text' : 'bg-transparent text-muted hover:bg-hover'}`}
          >
            {label}
            <span className="font-normal text-faint">{n}</span>
          </button>
        ))}
        {/* Opened again, the tab is shown where it stands. */}
        <Link
          to={{ pathname, search: withTab('', GOALS_TAB) }}
          className="ml-auto inline-flex h-[22px] items-center gap-1 rounded-md px-1.5 text-[11.5px] text-accent no-underline hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
        >
          {t('tasks.all')}
          <ArrowUpRight size={11} />
        </Link>
      </div>
      <p className="m-0 px-1 pb-1 text-xs text-muted">
        {t('tasks.summary', { doing: items.filter(i => underWay(i.task.state)).length, todo: count('todo') })}
      </p>
      {body}
    </div>
  )
}
