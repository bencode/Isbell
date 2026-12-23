// Which of the Agents list shows: all, or those in one lane. In one line: narrower than the names
// need, each state keeps its dot and count, named on pointing.

import { type Key, useI18n } from '../../core/i18n'
import { setActiveFilter } from '../../core/prefs'
import type { AgentList, Filter } from '../../features/session/agent-list'
import { ColumnTools, ToolButton } from './column'

const FILTERS: { value: Filter; label: Key }[] = [
  { value: 'all', label: 'active.all' },
  { value: 'blocked', label: 'active.waiting' },
  { value: 'working', label: 'active.running' },
  { value: 'finished', label: 'active.finished' },
  { value: 'idle', label: 'active.idle' },
]

/** Each state's dot, as its agents' rows have it, without the ring a working one's has there. */
const FILTER_DOTS: Readonly<Record<Exclude<Filter, 'all'>, string>> = {
  blocked: 'bg-warn',
  working: 'bg-accent',
  finished: 'bg-ok',
  idle: 'shadow-[inset_0_0_0_1.5px_var(--faint)]',
}

type Props = Pick<AgentList, 'filter' | 'countOf'>

export function AgentFilters({ filter, countOf }: Props) {
  const t = useI18n()
  return (
    <ColumnTools>
      {FILTERS.map(({ value, label }) => (
        <ToolButton
          key={value}
          on={filter === value}
          onClick={() => setActiveFilter(value)}
          count={countOf(value)}
          label={t(label)}
        >
          {value === 'all' ? (
            t(label)
          ) : (
            <>
              <span aria-hidden className={`size-1.5 flex-none rounded-full ${FILTER_DOTS[value]}`} />
              <span className="hidden @[440px]:inline">{t(label)}</span>
            </>
          )}
        </ToolButton>
      ))}
    </ColumnTools>
  )
}
