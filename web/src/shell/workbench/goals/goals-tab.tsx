// The All tasks page: every task on the machines online, ended ones too, as a table narrowed by
// machine, words, state and owner, grouped by goal (the default), state or owner, or not, and sorted
// by number, due day or priority. A task picked opens in the task pane beside the table, or over it
// when narrow, and stays picked when the page is opened again. What the table is narrowed to,
// grouped and folded stays while the tab is open.

import { useState } from 'react'
import { useGoalShelves, useRunningRoles } from '../../../core/books'
import { useI18n } from '../../../core/i18n'
import { setTaskPick, useLocal } from '../../../core/prefs'
import { type Goals, localDay, progressOf, underWay } from '../../../model/goals'
import { roleKey } from '../../../model/roles'
import {
  chipCounts,
  type GroupBy,
  groupRows,
  type ListFilter,
  matches,
  type Row,
  type Sort,
  type SortKey,
  sortRows,
} from '../../../model/task-list'
import { useNow } from '../../../utils/time'
import { TaskPane } from '../task-detail/task-pane'
import { ListToolbar } from './list-toolbar'
import { TaskTable } from './task-table'

/** The next sort when a column's head is clicked: up, then down, then none. */
const nextSort = (sort: Sort | undefined, key: SortKey): Sort | undefined =>
  sort?.key !== key ? { key, desc: false } : sort.desc ? undefined : { key, desc: true }

export function GoalsTab() {
  const t = useI18n()
  const now = useNow()
  const shelves = useGoalShelves()
  const agents = useRunningRoles()
  const picked = useLocal().layout.taskPick
  const [filter, setFilter] = useState<ListFilter>({ chip: 'all' })
  const [groupBy, setGroupBy] = useState<GroupBy>('goal')
  const [sort, setSort] = useState<Sort>()
  const [folds, setFolds] = useState<ReadonlySet<string>>(new Set())
  const [goalOpen, setGoalOpen] = useState<string | null>(null)

  if (!shelves.length) return <p className="m-0 px-5 py-4 text-[13px] text-muted">{t('tasks.none')}</p>

  // With goals on one machine only, as most have, its name says nothing anywhere.
  const named = shelves.length > 1
  // A machine gone offline narrows nothing: its choice is gone from the toolbar too.
  const mid = shelves.some(s => s.mid === filter.mid) ? filter.mid : undefined
  const narrowed: ListFilter = { ...filter, mid }
  const books = new Map<string, Goals>(shelves.map(s => [s.mid, s.book]))
  const rows: Row[] = shelves.flatMap(s => s.book.tasks.map(task => ({ mid: s.mid, task })))
  const counts = chipCounts(rows, { owner: filter.owner, mid, needle: filter.needle })
  const groups = sortRows(
    groupRows(
      rows.filter(r => matches(narrowed, r)),
      groupBy,
      books,
      shelves.map(s => s.mid),
    ),
    sort,
  )
  const progress = new Map(shelves.map(s => [s.mid, progressOf(s.book)]))
  const owners = [...new Set(rows.flatMap(r => (r.task.owner ? [r.task.owner] : [])))]
  const toggle = (set: (f: (was: ReadonlySet<string>) => ReadonlySet<string>) => void) => (key: string) =>
    set(was => new Set(was.has(key) ? [...was].filter(k => k !== key) : [...was, key]))

  // The task picked, while its machine still has it.
  const open = picked
    ? shelves.flatMap(shelf => {
        const task = shelf.mid === picked.mid ? shelf.book.tasks.find(x => x.id === picked.id) : undefined
        return task ? [{ shelf, task }] : []
      })[0]
    : undefined
  const tasks = rows.map(r => r.task)

  return (
    // Narrow, as beside both right columns, the table leaves out what matters least.
    <div className="@container flex h-full flex-col">
      <div className="flex flex-none flex-wrap items-baseline gap-2 px-[18px] pt-3">
        <h2 className="m-0 mr-2 text-[15px] font-semibold">{t('list.title')}</h2>
        <span className="text-xs whitespace-nowrap text-muted">
          {t('goals.summary', {
            doing: tasks.filter(task => underWay(task.state)).length,
            todo: tasks.filter(task => task.state === 'todo').length,
            done: tasks.filter(task => task.state === 'done').length,
          })}
        </span>
      </div>
      <ListToolbar
        machines={shelves.map(s => ({ mid: s.mid, name: s.name }))}
        filter={narrowed}
        counts={counts}
        owners={owners}
        groupBy={groupBy}
        onFilter={setFilter}
        onGroupBy={setGroupBy}
      />
      <div className="flex min-h-0 flex-1">
        <div
          className={`@container min-h-0 min-w-0 flex-1 overflow-auto px-3 pt-2 pb-6 ${open ? '@max-[900px]:hidden' : ''}`}
        >
          {groups.some(g => g.rows.length) ? (
            <TaskTable
              groups={groups}
              goalsOf={mid => books.get(mid)?.goals ?? []}
              named={named}
              machineName={mid => shelves.find(s => s.mid === mid)?.name ?? mid}
              sort={sort}
              onSort={key => setSort(was => nextSort(was, key))}
              picked={open ? picked : null}
              onPick={({ mid, task }) =>
                setTaskPick(picked?.mid === mid && picked.id === task.id ? null : { mid, id: task.id })
              }
              folds={folds}
              onFold={toggle(setFolds)}
              goalOpen={goalOpen}
              onGoalOpen={key => setGoalOpen(was => (was === key ? null : key))}
              now={now}
              today={localDay(now)}
              agentOf={(mid, owner) => agents.get(roleKey(mid, owner))}
              progressOf={(mid, goal) => progress.get(mid)?.get(goal)}
              needle={filter.needle?.trim() || undefined}
            />
          ) : (
            <p className="m-0 px-2 py-6 text-[13px] text-muted">{t('goals.empty')}</p>
          )}
        </div>
        {open ? (
          <aside className="min-h-0 w-[460px] flex-none overflow-auto border-l border-line bg-raised @max-[900px]:w-full @max-[900px]:border-l-0">
            <TaskPane
              key={`${open.shelf.mid}:${open.task.id}`}
              mid={open.shelf.mid}
              machine={named ? open.shelf.name : undefined}
              task={open.task}
              goals={open.shelf.book.goals}
              onClose={() => setTaskPick(null)}
            />
          </aside>
        ) : null}
      </div>
    </div>
  )
}
