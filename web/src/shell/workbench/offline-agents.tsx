// Offline named roles folded at the bottom of the right column's Agents list: collapsed by default,
// sorted by last activity descending. Clicking a role opens its last closed session as a preview tab
// in its project, the same way the Sessions panel does.

import { useState } from 'react'
import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import type { OfflineRole } from '../../model/agent-listing'
import { agentKindName } from '../../model/agent-name'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { since } from '../../utils/time'
import { GroupHeading } from './column'

const PLAIN = '[--row:var(--bg)] hover:[--row:var(--row-hover)] hover:[--faint:var(--muted)]'
const PICKED = '[--row:var(--row-selected)] [--faint:var(--muted)]'
const BAR =
  "before:absolute before:inset-y-[7px] before:left-0 before:w-0.5 before:bg-accent before:content-['']"

type Props = {
  items: readonly OfflineRole[]
  /** True when more than one machine is online, so each row names its machine. */
  named: boolean
  now: number
  /** The tab currently shown on screen (null when covered by a peek drawer). */
  shown: string | null
}

export function OfflineAgents({ items, named, now, shown }: Props) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  if (!items.length) return null

  return (
    <section className="flex flex-none flex-col border-b border-line">
      <GroupHeading
        label={t('active.offline')}
        count={items.length}
        fold={{ open, onToggle: () => setOpen(v => !v) }}
      />
      {open
        ? items.map(item => {
            const tabId = closedTabId(item.mid, item.last.agent, item.last.id)
            const active = shown === tabId
            const to = { pathname: projectHref(item.project.key), search: withTab('', tabId) }
            const kind = agentKindName(item.last.agent) ?? item.last.agent
            const title = [item.project.name, kind, named ? item.machine : undefined]
              .filter(Boolean)
              .join(' · ')
            return (
              <div
                key={item.key}
                className={`relative flex h-11 flex-none items-center gap-2.5 bg-(--row) px-3.5 transition-colors duration-75 ${active ? `${PICKED} ${BAR}` : PLAIN}`}
              >
                <span className="opacity-60 saturate-50">
                  <RoleAvatar name={item.role.name} size="list" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-[19px]">
                    <Link
                      to={to}
                      title={title}
                      className={`min-w-0 truncate font-medium no-underline outline-none after:absolute after:inset-0 focus-visible:after:z-[1] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent ${active ? 'text-text' : 'text-muted hover:text-text'}`}
                    >
                      {item.role.name}
                    </Link>
                  </div>
                  <div className="flex min-w-0 items-baseline gap-1.5 overflow-hidden text-xs leading-[17px] whitespace-nowrap text-faint">
                    <span className="min-w-0 truncate">{item.project.name}</span>
                    <span className="flex-none">{kind}</span>
                    {named ? <span className="flex-none">· {item.machine}</span> : null}
                  </div>
                </div>
                <span className="min-w-[3ch] flex-none text-right font-mono text-xs text-faint tabular-nums">
                  {since(item.at, now, t.locale)}
                </span>
              </div>
            )
          })
        : null}
    </section>
  )
}
