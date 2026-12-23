// In the composer, what the agent is set to as it shows under its own input box: its mode, its
// model and effort; and, apart, how full its context is. Only what was read. A tap on the model shows
// those it can be set to (model-panel). A tap on the mode, or
// on pi's thinking level, which its ⇧Tab steps instead, presses the agent's own ⇧Tab once, for where
// there are no keys; in the input box, ⇧Tab does the same.

import { Repeat2 } from 'lucide-react'
import { effortLabel, useI18n } from '../../core/i18n'
import type { Footer, Mode } from '../../model/agent-footer'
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

const SETTING =
  'min-w-0 cursor-pointer truncate rounded-md border-0 bg-transparent px-1 py-1 text-xs text-faint hover:bg-hover active:bg-press disabled:cursor-default pointer-coarse:px-2 pointer-coarse:py-2.5 disabled:opacity-60'

// Where pi itself starts to warn.
const FULL = 70

export function ComposerStatus({
  status,
  footer,
  unread,
  model,
  stepping,
  held,
  stuck,
  onStep,
  onModel,
}: {
  status: AgentStatus
  footer: Footer | undefined
  /** The agent's footer could never be read: it may draw it in a way not known here. */
  unread: boolean
  /** The model its record names, for an agent that does not show it under its input box. */
  model: string | undefined
  stepping: boolean
  /** Its models' menu is up, which would take the keys. */
  held: boolean
  /** The last ⇧Tab was not seen taken. */
  stuck: boolean
  onStep: () => void
  /** Shows its models, where they can be chosen here. */
  onModel: (() => void) | undefined
}) {
  const t = useI18n()
  const mode = footer?.mode
  const busy = status === 'working' || status === 'blocked'
  const effort = footer?.effort ? effortLabel(t, footer.effort) : undefined
  // pi's, which has no modes.
  const stepsEffort = !mode && !!effort
  const shown = footer?.model ?? (model ? modelName(model) : undefined)

  return (
    <>
      {mode ? (
        <button
          type="button"
          disabled={busy || stepping || held}
          onClick={onStep}
          title={busy ? t('mode.busy') : t('mode.hint')}
          aria-label={`${t('mode.label')}: ${t(`mode.${mode}`)}. ${t('mode.hint')}`}
          className={`flex h-7 flex-none cursor-pointer items-center gap-1 rounded-md border-0 px-2 text-xs whitespace-nowrap hover:bg-hover active:bg-press disabled:cursor-default pointer-coarse:h-9 pointer-coarse:px-3 disabled:opacity-60 ${TINT[mode] || 'bg-transparent text-muted'}`}
        >
          {t(`mode.${mode}`)}
          <Repeat2 size={12} className={stepping ? 'animate-spin opacity-60' : 'opacity-60'} />
        </button>
      ) : null}
      {unread ? (
        <span className="flex-none text-xs whitespace-nowrap text-faint">
          {t('mode.unread')} <TerminalLink>{t('session.terminal')}</TerminalLink>
        </span>
      ) : null}
      {stuck ? (
        <span className="flex-none text-xs whitespace-nowrap text-danger">
          {t('mode.stuck')} <TerminalLink>{t('session.terminal')}</TerminalLink>
        </span>
      ) : null}
      {shown && onModel ? (
        <button
          type="button"
          disabled={busy || stepping || held}
          onClick={onModel}
          title={busy ? t('mode.busy') : t('model.hint')}
          className={SETTING}
        >
          {[shown, stepsEffort ? undefined : effort].filter(Boolean).join(' · ')}
        </button>
      ) : shown ? (
        <span className="min-w-0 truncate px-1 text-xs text-faint">
          {[shown, stepsEffort ? undefined : effort].filter(Boolean).join(' · ')}
        </span>
      ) : null}
      {stepsEffort ? (
        <button
          type="button"
          disabled={busy || stepping || held}
          onClick={onStep}
          title={busy ? t('mode.busy') : t('effort.hint')}
          className={`${SETTING} flex-none`}
        >
          {effort}
        </button>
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
