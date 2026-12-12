// Which of the Agents list shows: all, or the teams of one lane. In one line: narrower than the names
// need, each state keeps its dot and count, named on pointing. On a phone, a finger's size.

import { type Key, useI18n } from '../../core/i18n'
import { setActiveFilter } from '../../core/prefs'
import type { AgentList, Filter } from './agent-list'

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
  idle: 'bg-line-strong',
}

type Props = Pick<AgentList, 'filter' | 'countOf'> & { touch?: boolean }

export function AgentFilters({ filter, countOf, touch = false }: Props) {
  const t = useI18n()
  const size = touch ? 'h-8 px-3 text-[13px] rounded-lg' : 'h-6 px-2 text-xs rounded-md'
  return (
    <div className={`@container flex-none ${touch ? 'px-3 pb-2' : 'px-2 pt-1.5 pb-1'}`}>
      <div className="flex items-center gap-0.5 overflow-hidden">
        {FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            aria-label={`${t(label)} ${countOf(value)}`}
            title={t(label)}
            onClick={() => setActiveFilter(value)}
            className={`inline-flex flex-none cursor-pointer items-center gap-1.5 border-0 whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${size} ${filter === value ? 'bg-selected font-medium text-text' : 'bg-transparent text-muted hover:bg-hover'}`}
          >
            {value === 'all' ? (
              t(label)
            ) : (
              <>
                <span aria-hidden className={`size-1.5 flex-none rounded-full ${FILTER_DOTS[value]}`} />
                <span className="hidden @[440px]:inline">{t(label)}</span>
              </>
            )}
            <span className="font-normal text-faint">{countOf(value)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
