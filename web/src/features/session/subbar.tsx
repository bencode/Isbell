// The bar over a session's tab: its name, renamed in place, where it works and how it stands, which
// opens its facts; then what can be done: the switch between its chat and its terminal, its tools,
// ending it, and, set apart, what the place it is in adds.

import { Popover } from '@base-ui/react/popover'
import { Info, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton, SMALL_ICON } from '../../components/icon-button'
import { Segmented } from '../../components/segmented'
import { StatusDot } from '../../components/status-dot'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { isFallback, subOf } from '../../model/agent-name'
import type { Pane } from '../../model/projects'
import { NameEditor } from './name-editor'

export type View = 'chat' | 'terminal'

type Props = {
  pane: Pane
  /** The branch of the worktree it works in, once known; null outside any branch. */
  branch: string | null | undefined
  /** The view shown and how to switch it; absent for a shell, which has only its terminal. */
  view: { shown: View; onShow: (view: View) => void } | undefined
  /** What it has to offer beyond its facts, before them. */
  tools?: ReactNode
  facts: ReactNode
  /** Absent for a pane shared with the user: its owner names and ends it. */
  onEnd?: (() => void) | undefined
  /** What the place it is in adds, at its end. */
  actions?: ReactNode
}

export function Subbar({ pane, branch, view, tools, facts, onEnd, actions }: Props) {
  const t = useI18n()
  // A fallback name says its kind already; a role's name goes with its task.
  const about =
    'session' in pane
      ? [isFallback(pane.session) ? undefined : pane.session.kind, t(`status.${pane.session.status}`)]
      : [t('info.terminal'), pane.shell.title]
  const task = 'session' in pane ? subOf(pane.session) : undefined
  return (
    <div className="flex h-[34px] flex-none items-center gap-2.5 border-b border-line px-3 text-xs text-faint">
      {'session' in pane ? (
        <>
          <StatusDot status={pane.session.status} />
          {onEnd ? (
            <NameEditor session={pane.session} />
          ) : (
            <span
              className={`min-w-0 truncate text-[13px] ${isFallback(pane.session) ? 'text-muted' : 'text-text'}`}
            >
              {pane.session.name}
            </span>
          )}
        </>
      ) : (
        <span className="font-mono text-[13px] text-text">{pane.shell.paneId}</span>
      )}
      <Popover.Root>
        <Tip label={t('session.info')}>
          <Popover.Trigger className="-mx-1.5 flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-faint transition-colors duration-75 hover:bg-hover hover:text-muted focus-visible:outline-2 focus-visible:outline-accent data-[popup-open]:bg-hover">
            <span className="min-w-0 truncate">
              {task ? <span className="text-muted">{task} · </span> : null}
              {branch ? <span className="font-mono text-muted">{branch} · </span> : null}
              {about.filter(Boolean).join(' · ')}
            </span>
            <Info aria-hidden {...SMALL_ICON} size={12} className="flex-none" />
          </Popover.Trigger>
        </Tip>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50 outline-none">
            <Popover.Popup className="flex max-h-[70vh] w-[360px] flex-col gap-5 overflow-auto rounded-[10px] border border-line-strong bg-raised p-4 text-[13px] text-text shadow-[0_8px_28px_rgb(0_0_0/0.2)] outline-none">
              {facts}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <span className="ml-auto flex flex-none items-center gap-1">
        {view ? <ViewSwitch {...view} /> : null}
        {tools}
        {onEnd ? (
          <IconButton
            label={t('session' in pane ? 'end.confirm' : 'terminal.endConfirm')}
            size="small"
            onClick={onEnd}
            className="hover:text-danger"
          >
            <Square {...SMALL_ICON} />
          </IconButton>
        ) : null}
        {actions ? (
          <>
            <span aria-hidden className="mx-[5px] h-3.5 w-px flex-none bg-line" />
            {actions}
          </>
        ) : null}
      </span>
    </div>
  )
}

function ViewSwitch({ shown, onShow }: { shown: View; onShow: (view: View) => void }) {
  const t = useI18n()
  const views: { value: View; label: string }[] = [
    { value: 'chat', label: t('session.chat') },
    { value: 'terminal', label: t('session.terminal') },
  ]
  return <Segmented compact label={t('session.view')} value={shown} onChange={onShow} segments={views} />
}
