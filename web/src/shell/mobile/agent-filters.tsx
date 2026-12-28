// Over the phone's Agents list: how many agents stand in each state. A tap on one lists those alone, a
// tap on it again all. One line, moved sideways where it is too narrow; those that wait come first.

import { X } from 'lucide-react'
import { useI18n } from '../../core/i18n'
import { type AgentList, FILTER_DOTS, FILTERS, type Filter } from '../../features/session/agent-list'

type Props = Pick<AgentList, 'filter' | 'countOf'> & { onPick: (filter: Filter) => void }

export function AgentFilters({ filter, countOf, onPick }: Props) {
  const t = useI18n()
  return (
    // Padded for a finger's reach past each, which its scrolling would cut.
    <div className="-mx-3 -my-1 flex flex-none gap-[5px] overflow-x-auto px-3 py-[5px] [scrollbar-width:none]">
      {FILTERS.map(({ value, label }) => {
        if (value === 'all') return null
        const on = filter === value
        const count = countOf(value)
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? 'all' : value)}
            className={`relative inline-flex h-[34px] flex-none cursor-pointer items-center gap-[5px] rounded-full border-0 px-[9px] text-[13px] whitespace-nowrap after:absolute after:-inset-y-[5px] after:inset-x-0 after:content-[''] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:opacity-70 ${on ? 'bg-text font-semibold text-bg' : `bg-raised ${count ? 'text-muted' : 'text-faint'}`}`}
          >
            {on ? (
              <X size={11} strokeWidth={2.8} aria-hidden />
            ) : (
              <span
                aria-hidden
                className={`size-2 flex-none rounded-full ${FILTER_DOTS[value]} ${count ? '' : 'opacity-45'}`}
              />
            )}
            {t(label)}
            <span className={`tabular-nums ${on ? '' : count ? 'font-semibold text-text' : ''}`}>
              {count}
            </span>
          </button>
        )
      })}
    </div>
  )
}
