// Which of the Agents list shows: all, or those in one lane. In one line: narrower than the names
// need, each state keeps its dot and count, named on pointing.

import { useI18n } from '../../core/i18n'
import { setActiveFilter } from '../../core/prefs'
import { type AgentList, FILTER_DOTS, FILTERS } from '../../features/session/agent-list'
import { ColumnTools, ToolButton } from './column'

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
