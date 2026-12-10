// In the composer, what the agent is set to as it shows under its own input box: its mode, which
// can be switched from here, its model and effort; and, apart, how full its context is. Only what
// was read.

import { Check, ChevronDown } from 'lucide-react'
import { DropdownMenu } from '../../components/menu'
import { useI18n } from '../../core/i18n'
import { type Footer, type Mode, modesOf } from '../../model/agent-footer'
import { modelName } from '../../model/chat/tools'
import type { AgentStatus } from '../../model/state'
import { TerminalLink } from './context'

// Plan in green, accept edits in violet, as Claude Code colours them.
const TINT: Record<Mode, string> = {
  auto: '',
  normal: '',
  edits: 'bg-hue-4 text-hue-4-ink',
  plan: 'bg-hue-2 text-hue-2-ink',
  bypass: 'bg-end text-danger',
}
const SWATCH: Record<Mode, string> = {
  auto: 'border border-line-strong',
  normal: 'border border-line-strong',
  edits: 'bg-hue-4-ink',
  plan: 'bg-hue-2-ink',
  bypass: 'bg-danger',
}

// Where pi itself starts to warn.
const FULL = 70

export function ComposerStatus({
  kind,
  status,
  footer,
  unread,
  model,
  switching,
  failed,
  onSwitch,
}: {
  kind: string | undefined
  status: AgentStatus
  footer: Footer | undefined
  /** The agent's footer could never be read: it may draw it in a way not known here. */
  unread: boolean
  /** The model its record names, for an agent that does not show it under its input box. */
  model: string | undefined
  switching: Mode | undefined
  failed: Mode | undefined
  onSwitch: (mode: Mode) => void
}) {
  const t = useI18n()
  const modes = modesOf(kind)
  const mode = footer?.mode
  const busy = status === 'working' || status === 'blocked'
  const shown = footer?.model ?? (model ? modelName(model) : undefined)
  const label = (m: Mode) => t(`mode.${m}`)

  return (
    <>
      {mode && modes.length ? (
        <DropdownMenu
          trigger={
            <button
              type="button"
              disabled={busy || !!switching}
              title={busy ? t('mode.busy') : t('mode.label')}
              aria-label={t('mode.label')}
              className={`flex h-7 flex-none cursor-pointer items-center gap-1 rounded-md border-0 px-2 text-xs whitespace-nowrap hover:bg-hover disabled:cursor-default disabled:opacity-60 data-[popup-open]:bg-hover ${TINT[mode] || 'bg-transparent text-muted'}`}
            >
              {switching ? t('mode.switching') : label(mode)}
              <ChevronDown size={12} className="opacity-60" />
            </button>
          }
          items={modes.map(m => ({
            label: (
              <>
                <span aria-hidden className={`size-2 flex-none rounded-full ${SWATCH[m]}`} />
                <span className="flex-1">{label(m)}</span>
                <Check size={14} className={m === mode ? 'text-accent' : 'invisible'} />
              </>
            ),
            // The menu may have been opened before the agent got busy.
            onClick: () => {
              if (!busy && m !== mode) onSwitch(m)
            },
          }))}
        />
      ) : null}
      {unread ? (
        <span className="flex-none text-xs whitespace-nowrap text-faint">
          {t('mode.unread')} <TerminalLink>{t('session.terminal')}</TerminalLink>
        </span>
      ) : null}
      {failed ? (
        <span className="flex-none text-xs whitespace-nowrap text-danger">
          {t('mode.failed', { mode: label(failed) })} <TerminalLink>{t('session.terminal')}</TerminalLink>
        </span>
      ) : null}
      {shown ? (
        <span className="min-w-0 truncate px-1 text-xs text-faint">
          {[shown, footer?.effort].filter(Boolean).join(' · ')}
        </span>
      ) : null}
    </>
  )
}

/** How full the agent's context is, where it shows that. */
export function ContextUse({ used, window }: { used?: number | undefined; window: string }) {
  const t = useI18n()
  const full = used !== undefined && used > FULL
  return (
    <span
      title={t('context.title', { used: used === undefined ? '?' : `${used}%`, window })}
      className={`flex flex-none items-center gap-1.5 text-[11.5px] whitespace-nowrap ${full ? 'text-warn' : 'text-faint'}`}
    >
      <span aria-hidden className="h-1 w-8 overflow-hidden rounded-sm bg-raised-2">
        <span
          className={`block h-full ${full ? 'bg-warn' : 'bg-faint'}`}
          style={{ width: `${Math.min(100, used ?? 0)}%` }}
        />
      </span>
      {t('context.used', { n: used === undefined ? '?' : Math.round(used) })}
    </span>
  )
}
