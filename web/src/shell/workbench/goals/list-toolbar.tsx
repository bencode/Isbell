// What the All tasks list is narrowed to and how it is grouped: the machine, words, a state chip,
// the owner, and the grouping. It knows only what it is given, for the archived list to use too.

import { Check, ChevronDown, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu } from '../../../components/menu'
import { Segmented } from '../../../components/segmented'
import { type Key, useI18n } from '../../../core/i18n'
import { ownerLabel } from '../../../model/goals'
import { CHIPS, type Chip, type GroupBy, type ListFilter, ownerOrder } from '../../../model/task-list'

const CHIP_LABELS: Record<Chip, Key> = {
  all: 'list.chip.all',
  mine: 'list.chip.mine',
  backlog: 'goals.backlog',
  todo: 'goals.todo',
  doing: 'goals.doing',
  review: 'goals.review',
  ended: 'list.chip.ended',
}
const GROUPS: GroupBy[] = ['goal', 'state', 'owner', 'none']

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

export function ListToolbar({
  machines,
  filter,
  counts,
  owners,
  groupBy,
  onFilter,
  onGroupBy,
}: {
  /** Shown to choose from only when there is more than one. */
  machines: { mid: string; name: string }[]
  filter: ListFilter
  counts: Record<Chip, number>
  owners: string[]
  groupBy: GroupBy
  onFilter: (filter: ListFilter) => void
  onGroupBy: (groupBy: GroupBy) => void
}) {
  const t = useI18n()
  const needle = filter.needle ?? ''
  const people = [...owners].sort(ownerOrder)
  return (
    <div className="flex flex-none flex-wrap items-center gap-2 border-b border-line px-[18px] py-2.5">
      {machines.length > 1 ? (
        <Pick
          label={t('list.machine')}
          value={filter.mid}
          options={[
            { value: undefined, label: t('list.anyMachine') },
            ...machines.map(m => ({ value: m.mid as string | undefined, label: m.name })),
          ]}
          onPick={mid => onFilter({ ...filter, mid })}
        />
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
        segments={CHIPS.map(chip => ({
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
        options={GROUPS.map(g => ({ value: g, label: t(`list.group.${g}`) }))}
        onPick={onGroupBy}
      />
    </div>
  )
}
