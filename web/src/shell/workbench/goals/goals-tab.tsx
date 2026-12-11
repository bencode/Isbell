// The All tasks page, in two tabs. Open: every task on the machines online, ended ones too, as a
// table narrowed by machine, words, state and owner, grouped by goal (the default), state or owner,
// or not, and sorted by number, due day or priority. A task picked opens in the task pane beside the
// table, or over it when narrow, and stays picked when the page is opened again. Archived: the tasks
// put away on one machine, read from its archive files when the tab is shown, grouped by archive
// file by default, each only to read, and each file brought back by an agent. What each tab is
// narrowed to, grouped, sorted and folded by stays while the page is open; the archive file chosen
// and the archived task picked, only while the tab is.

import { type ReactNode, useState } from 'react'
import { type Archives, useArchives } from '../../../core/archive'
import { type Shelf, useGoalShelves, useRunningRoles } from '../../../core/books'
import { errorText, useI18n } from '../../../core/i18n'
import { setTaskPick, useLocal } from '../../../core/prefs'
import { type Archive, archiveLabel } from '../../../model/archive'
import { type Goal, type Goals, localDay, progressOf, underWay } from '../../../model/goals'
import { roleKey } from '../../../model/roles'
import {
  ARCHIVED_CHIPS,
  CHIPS,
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

const OPEN_GROUPS: readonly GroupBy[] = ['goal', 'state', 'owner', 'none']
const ARCHIVED_GROUPS: readonly GroupBy[] = ['archive', 'goal', 'owner', 'none']

/** The next sort when a column's head is clicked: up, then down, then none. */
const nextSort = (sort: Sort | undefined, key: SortKey): Sort | undefined =>
  sort?.key !== key ? { key, desc: false } : sort.desc ? undefined : { key, desc: true }

/** What one tab's table is narrowed to, grouped, sorted and folded by. */
function useListState(groupFirst: GroupBy) {
  const [filter, setFilter] = useState<ListFilter>({ chip: 'all' })
  const [groupBy, setGroupBy] = useState<GroupBy>(groupFirst)
  const [sort, setSort] = useState<Sort>()
  const [folds, setFolds] = useState<ReadonlySet<string>>(new Set())
  const [goalOpen, setGoalOpen] = useState<string | null>(null)
  return {
    filter,
    setFilter,
    groupBy,
    setGroupBy,
    sort,
    onSort: (key: SortKey) => setSort(was => nextSort(was, key)),
    folds,
    onFold: (key: string) =>
      setFolds(was => new Set(was.has(key) ? [...was].filter(k => k !== key) : [...was, key])),
    goalOpen,
    onGoalOpen: (key: string) => setGoalOpen(was => (was === key ? null : key)),
  }
}
type ListState = ReturnType<typeof useListState>

/** The owners of `rows`, and the owner `filter` narrows to while one of them still is. */
function owned(rows: Row[], filter: ListFilter) {
  const owners = [...new Set(rows.flatMap(r => (r.task.owner ? [r.task.owner] : [])))]
  return { owners, owner: filter.owner && owners.includes(filter.owner) ? filter.owner : undefined }
}

export function GoalsTab() {
  const t = useI18n()
  const shelves = useGoalShelves()
  const [tab, setTab] = useState<'open' | 'archived'>('open')
  const open = useListState('goal')
  const archived = useListState('archive')
  // Archives are each on their own machine: one is chosen, the first by default.
  const archiveMid = (shelves.find(s => s.mid === archived.filter.mid) ?? shelves[0])?.mid
  const { archives, reload } = useArchives(tab === 'archived' ? archiveMid : undefined)

  if (!shelves.length || !archiveMid)
    return <p className="m-0 px-5 py-4 text-[13px] text-muted">{t('tasks.none')}</p>

  const tasks = shelves.flatMap(s => s.book.tasks)
  const archivedCount =
    archives.status === 'ready' ? archives.files.reduce((n, a) => n + a.tasks.length, 0) : undefined
  const tabButton = (value: 'open' | 'archived', label: string, n: number | undefined) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => setTab(value)}
      className={`-mb-px cursor-pointer border-0 border-b-2 bg-transparent px-0.5 pb-1.5 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-accent ${tab === value ? 'border-accent font-semibold text-text' : 'border-transparent text-muted hover:text-text'}`}
    >
      {label}
      {n === undefined ? null : <span className="ml-1 font-normal text-faint">{n}</span>}
    </button>
  )

  return (
    // Narrow, as beside both right columns, the table leaves out what matters least.
    <div className="@container flex h-full flex-col">
      <div className="flex flex-none flex-wrap items-end gap-x-4 gap-y-1 border-b border-line px-[18px] pt-3">
        <h2 className="m-0 mr-2 pb-1.5 text-[15px] font-semibold">{t('list.title')}</h2>
        <div role="tablist" className="flex gap-4">
          {tabButton('open', t('list.tab.open'), tasks.length)}
          {tabButton('archived', t('list.tab.archived'), archivedCount)}
        </div>
        {tab === 'open' ? (
          <span className="ml-auto pb-1.5 text-xs whitespace-nowrap text-muted">
            {t('goals.summary', {
              doing: tasks.filter(task => underWay(task.state)).length,
              todo: tasks.filter(task => task.state === 'todo').length,
              done: tasks.filter(task => task.state === 'done').length,
            })}
          </span>
        ) : null}
      </div>
      {tab === 'open' ? (
        <OpenList shelves={shelves} state={open} />
      ) : (
        <ArchivedList
          key={archiveMid}
          shelves={shelves}
          mid={archiveMid}
          archives={archives}
          reload={reload}
          state={archived}
        />
      )}
    </div>
  )
}

/** The table and, when a task is picked, its pane beside it, or over it when narrow. */
function Board({ table, pane }: { table: ReactNode; pane: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <div
        className={`@container min-h-0 min-w-0 flex-1 overflow-auto px-3 pt-2 pb-6 ${pane ? '@max-[900px]:hidden' : ''}`}
      >
        {table}
      </div>
      {pane ? (
        <aside className="min-h-0 w-[460px] flex-none overflow-auto border-l border-line bg-raised @max-[900px]:w-full @max-[900px]:border-l-0">
          {pane}
        </aside>
      ) : null}
    </div>
  )
}

const note = (text: string, tone = 'text-muted') => (
  <p className={`m-0 px-2 py-6 text-[13px] ${tone}`}>{text}</p>
)

function OpenList({ shelves, state }: { shelves: Shelf[]; state: ListState }) {
  const t = useI18n()
  const now = useNow()
  const agents = useRunningRoles()
  const picked = useLocal().layout.taskPick
  const { filter } = state

  // With goals on one machine only, as most have, its name says nothing anywhere.
  const named = shelves.length > 1
  // A machine gone offline narrows nothing: its choice is gone from the toolbar too.
  const mid = shelves.some(s => s.mid === filter.mid) ? filter.mid : undefined
  const books = new Map<string, Goals>(shelves.map(s => [s.mid, s.book]))
  const rows: Row[] = shelves.flatMap(s => s.book.tasks.map(task => ({ mid: s.mid, task })))
  // Nor does an owner no task has now.
  const { owners, owner } = owned(rows, filter)
  const narrowed: ListFilter = { ...filter, mid, owner }
  const counts = chipCounts(rows, { owner, mid, needle: filter.needle })
  const groups = sortRows(
    groupRows(
      rows.filter(r => matches(narrowed, r)),
      state.groupBy,
      books,
      shelves.map(s => s.mid),
    ),
    state.sort,
  )
  const progress = new Map(shelves.map(s => [s.mid, progressOf(s.book)]))

  // The task picked, while its machine still has it.
  const open = picked
    ? shelves.flatMap(shelf => {
        const task = shelf.mid === picked.mid ? shelf.book.tasks.find(x => x.id === picked.id) : undefined
        return task ? [{ shelf, task }] : []
      })[0]
    : undefined

  return (
    <>
      <ListToolbar
        machines={shelves.map(s => ({ mid: s.mid, name: s.name }))}
        anyMachine
        filter={narrowed}
        chips={CHIPS}
        counts={counts}
        owners={owners}
        groups={OPEN_GROUPS}
        groupBy={state.groupBy}
        onFilter={state.setFilter}
        onGroupBy={state.setGroupBy}
      />
      <Board
        table={
          groups.some(g => g.rows.length) ? (
            <TaskTable
              groups={groups}
              goalsOf={mid => books.get(mid)?.goals ?? []}
              named={named}
              machineName={mid => shelves.find(s => s.mid === mid)?.name ?? mid}
              sort={state.sort}
              onSort={state.onSort}
              picked={open ? picked : null}
              onPick={({ mid, task }) =>
                setTaskPick(picked?.mid === mid && picked.id === task.id ? null : { mid, id: task.id })
              }
              folds={state.folds}
              onFold={state.onFold}
              goalOpen={state.goalOpen}
              onGoalOpen={state.onGoalOpen}
              now={now}
              today={localDay(now)}
              agentOf={(mid, owner) => agents.get(roleKey(mid, owner))}
              progressOf={(mid, goal) => progress.get(mid)?.get(goal)}
              needle={filter.needle?.trim() || undefined}
            />
          ) : (
            note(t('goals.empty'))
          )
        }
        pane={
          open ? (
            <TaskPane
              key={`${open.shelf.mid}:${open.task.id}`}
              mid={open.shelf.mid}
              machine={named ? open.shelf.name : undefined}
              task={open.task}
              goals={open.shelf.book.goals}
              onClose={() => setTaskPick(null)}
            />
          ) : null
        }
      />
    </>
  )
}

/** The goals archived tasks are under: the archives' own first, then the book's, to reach those not
 * archived, as `Archive::chain` does. */
function goalsWith(files: Archive[], book: Goal[]): Goal[] {
  const own = new Map<number, Goal>()
  for (const a of files) for (const g of a.goals) if (!own.has(g.id)) own.set(g.id, g)
  return [...own.values(), ...book.filter(g => !own.has(g.id))]
}

function ArchivedList({
  shelves,
  mid,
  archives,
  reload,
  state,
}: {
  shelves: Shelf[]
  /** The machine whose archives these are. */
  mid: string
  archives: Archives
  reload: () => void
  state: ListState
}) {
  const t = useI18n()
  const now = useNow()
  const [which, setWhich] = useState<'all' | string>('all')
  const [picked, setPicked] = useState<{ name: string; id: number } | null>(null)
  const { filter } = state

  const files = archives.status === 'ready' ? archives.files : []
  const shelf = shelves.find(s => s.mid === mid)
  // A file gone, as one brought back, narrows nothing.
  const chosen = files.find(a => a.name === which)
  const rows: Row[] = (chosen ? [chosen] : files).flatMap(a =>
    a.tasks.map(({ task }) => ({ mid, task, archive: a.name })),
  )
  const goals = goalsWith(files, shelf?.book.goals ?? [])
  const books = new Map<string, Goals>([[mid, { goals, tasks: [] }]])
  const { owners, owner } = owned(rows, filter)
  const narrowed: ListFilter = { ...filter, mid, owner }
  const counts = chipCounts(rows, { owner, mid, needle: filter.needle })
  const groups = sortRows(
    groupRows(
      rows.filter(r => matches(narrowed, r)),
      state.groupBy,
      books,
      [mid],
      files.map(a => a.name),
    ),
    state.sort,
  )
  const labels = new Map(files.map(a => [a.name, archiveLabel(a, t.locale)]))

  // The task picked, while its file still holds it.
  const pickedFile = picked ? files.find(a => a.name === picked.name) : undefined
  const open = picked ? pickedFile?.tasks.find(x => x.task.id === picked.id) : undefined

  const body =
    archives.status === 'loading' ? (
      note(t('list.archive.loading'))
    ) : archives.status === 'error' ? (
      note(errorText(t, archives.error), 'text-danger')
    ) : !files.length ? (
      note(t('list.archive.none'))
    ) : groups.some(g => g.rows.length) ? (
      <TaskTable
        groups={groups}
        goalsOf={() => goals}
        named={false}
        machineName={() => shelf?.name ?? mid}
        sort={state.sort}
        onSort={state.onSort}
        picked={open && picked ? { mid, id: picked.id, archive: picked.name } : null}
        onPick={({ task, archive }) =>
          setPicked(was =>
            !archive || (was?.name === archive && was.id === task.id) ? null : { name: archive, id: task.id },
          )
        }
        folds={state.folds}
        onFold={state.onFold}
        goalOpen={state.goalOpen}
        onGoalOpen={state.onGoalOpen}
        now={now}
        today={localDay(now)}
        // Only to read, as in the pane: who runs now says nothing of what was archived.
        agentOf={() => undefined}
        progressOf={() => undefined}
        needle={filter.needle?.trim() || undefined}
        archived
        archiveLabel={name => labels.get(name)}
      />
    ) : (
      note(t('goals.empty'))
    )

  return (
    <>
      <ListToolbar
        machines={shelves.map(s => ({ mid: s.mid, name: s.name }))}
        anyMachine={false}
        filter={narrowed}
        chips={ARCHIVED_CHIPS}
        counts={counts}
        owners={owners}
        groups={ARCHIVED_GROUPS}
        groupBy={state.groupBy}
        onFilter={state.setFilter}
        onGroupBy={state.setGroupBy}
        archive={{
          names: files.map(a => {
            const label = labels.get(a.name)
            return {
              name: a.name,
              label: label ? `${label.day} · ${label.what}` : a.name,
              count: a.tasks.length,
            }
          }),
          value: chosen ? chosen.name : 'all',
          onPick: setWhich,
          onReload: reload,
        }}
      />
      {archives.status === 'ready' && archives.skipped.length ? (
        <p className="m-0 flex-none truncate border-b border-line bg-ask px-[18px] py-1.5 text-[12.5px] text-warn">
          {t('list.archive.skipped', { n: archives.skipped.length, names: archives.skipped.join(', ') })}
        </p>
      ) : null}
      <Board
        table={body}
        pane={
          open && pickedFile ? (
            <TaskPane
              key={`${pickedFile.name}:${open.task.id}`}
              mid={mid}
              task={open.task}
              goals={goals}
              onClose={() => setPicked(null)}
              archived={{ name: pickedFile.name, at: pickedFile.archivedAt }}
              detail={open.detail}
            />
          ) : null
        }
      />
    </>
  )
}
