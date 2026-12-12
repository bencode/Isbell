// What the All tasks list is narrowed to and how it is grouped: the machine, words, a state chip,
// the owner, and the grouping. It knows only what it is given, for the archived list to use too.

import { Check, ChevronDown, RotateCw, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu } from '../../../components/menu'
import { Segmented } from '../../../components/segmented'
import { type Key, useI18n } from '../../../core/i18n'
import { ownerLabel } from '../../../model/goals'
import { type Chip, type GroupBy, type ListFilter, ownerOrder } from '../../../model/task-list'

const CHIP_LABELS: Record<Chip, Key> = {
  all: 'list.chip.all',
  mine: 'list.chip.mine',
  backlog: 'goals.backlog',
  todo: 'goals.todo',
  doing: 'goals.doing',
  review: 'goals.review',
  ended: 'list.chip.ended',
  done: 'goals.done',
  dropped: 'goals.dropped',
}

const FIELD =
  'inline-flex h-[26px] max-w-[180px] cursor-pointer items-center gap-1 rounded-md border border-line bg-raised px-2 text-xs text-text outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent'

function Pick<T>({
  label,
  value,
  options,
  onPick,
}: {
  label: string
  value: T
  options: { value: T; label: ReactNode }[]
  onPick: (value: T) => void
}) {
  const shown = options.find(o => o.value === value)?.label
  return (
    <DropdownMenu
      trigger={
        <button type="button" className={FIELD}>
          <span className="flex-none text-faint">{label}</span>
          <span className="truncate">{shown}</span>
          <ChevronDown size={12} className="flex-none text-faint" />
        </button>
      }
      items={options.map(o => ({
        label: (
          <>
            <Check size={13} className={`flex-none ${o.value === value ? '' : 'invisible'}`} />
            <span className="truncate">{o.label}</span>
          </>
        ),
        onClick: () => onPick(o.value),
      }))}
    />
  )
}

/** The archives to choose from, by name, as they are called and with how many tasks each holds. */
export type ArchivePick = {
  names: { name: string; label: string; count: number }[]
  value: 'all' | string
  onPick: (value: 'all' | string) => void
  onReload: () => void
}

export function ListToolbar({
  machines,
  anyMachine,
  filter,
  chips,
  counts,
  owners,
  groups,
  groupBy,
  archive,
  onFilter,
  onGroupBy,
}: {
  /** Shown to choose from when there is more than one, or when one must be chosen. */
  machines: { mid: string; name: string }[]
  /** Whether all machines at once may be chosen; archives are each on their own machine. */
  anyMachine: boolean
  filter: ListFilter
  chips: readonly Chip[]
  counts: Record<Chip, number>
  owners: string[]
  groups: readonly GroupBy[]
  groupBy: GroupBy
  archive?: ArchivePick | undefined
  onFilter: (filter: ListFilter) => void
  onGroupBy: (groupBy: GroupBy) => void
}) {
  const t = useI18n()
  const needle = filter.needle ?? ''
  const people = [...owners].sort(ownerOrder)
  return (
    <div className="flex flex-none flex-wrap items-center gap-2 border-b border-line px-[18px] py-2.5">
      {machines.length > 1 || !anyMachine ? (
        <Pick
          label={t('list.machine')}
          value={filter.mid}
          options={[
            ...(anyMachine ? [{ value: undefined, label: t('list.anyMachine') }] : []),
            ...machines.map(m => ({ value: m.mid as string | undefined, label: m.name })),
          ]}
          onPick={mid => onFilter({ ...filter, mid })}
        />
      ) : null}
      {archive ? (
        <>
          <Pick
            label={t('list.archive')}
            value={archive.value}
            options={[
              { value: 'all', label: t('list.archive.all', { n: archive.names.length }) },
              ...archive.names.map(a => ({ value: a.name, label: `${a.label} (${a.count})` })),
            ]}
            onPick={archive.onPick}
          />
          <button
            type="button"
            onClick={archive.onReload}
            title={t('list.archive.reload')}
            aria-label={t('list.archive.reload')}
            className="inline-flex size-[26px] cursor-pointer items-center justify-center rounded-md border border-line bg-raised text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
          >
            <RotateCw size={12} />
          </button>
        </>
      ) : null}
      <label className="flex h-[26px] w-[200px] items-center gap-1.5 rounded-md border border-line bg-raised px-2 focus-within:border-accent">
        <Search size={12} className="flex-none text-faint" />
        <input
          type="search"
          value={needle}
          onChange={e => onFilter({ ...filter, needle: e.target.value || undefined })}
          onKeyDown={e => {
            if (e.key === 'Escape') onFilter({ ...filter, needle: undefined })
          }}
          placeholder={t('list.search')}
          aria-label={t('list.search')}
          className="min-w-0 flex-1 border-0 bg-transparent text-xs text-text outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {needle ? (
          <button
            type="button"
            onClick={() => onFilter({ ...filter, needle: undefined })}
            aria-label={t('sessions.clear')}
            title={t('sessions.clear')}
            className="flex-none cursor-pointer border-0 bg-transparent p-0 text-faint hover:text-text"
          >
            <X size={12} />
          </button>
        ) : null}
      </label>
      <Segmented
        compact
        label={t('goals.state')}
        value={filter.chip}
        onChange={chip => onFilter({ ...filter, chip })}
        segments={chips.map(chip => ({
          value: chip,
          label: (
            <>
              {t(CHIP_LABELS[chip])}
              <span
                className={`ml-1 ${chip === 'mine' && counts.mine ? 'font-semibold text-warn' : 'font-normal text-faint'}`}
              >
                {counts[chip]}
              </span>
            </>
          ),
        }))}
      />
      <Pick
        label={t('list.owner')}
        value={filter.owner}
        options={[
          { value: undefined, label: t('list.chip.all') },
          ...people.map(o => ({ value: o as string | undefined, label: ownerLabel(o, t('tasks.me')) })),
        ]}
        onPick={owner => onFilter({ ...filter, owner })}
      />
      <Pick
        label={t('list.group')}
        value={groupBy}
        options={groups.map(g => ({ value: g, label: t(`list.group.${g}`) }))}
        onPick={onGroupBy}
      />
    </div>
  )
}
