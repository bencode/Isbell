// The bar over a session's tab or peek: who is talking (when named as a role), its title edited in
// place, an info button opening its facts, and the controls to switch view, configure, or end it.

import { Popover } from '@base-ui/react/popover'
import { Info, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton, SMALL_ICON } from '../../components/icon-button'
import { RoleAvatar } from '../../components/role-avatar'
import { Segmented } from '../../components/segmented'
import { StatusDot } from '../../components/status-dot'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { useSpaceView } from '../../core/space'
import { isFallback } from '../../model/agent-name'
import type { Pane } from '../../model/projects'
import { machineOf } from '../../model/space'
import { canRetitle } from '../../model/state'
import { TitleEditor } from './title-editor'

export type View = 'chat' | 'terminal'

type Props = {
  pane: Pane
  /** The view shown and how to switch it; absent for a shell, which has only its terminal. */
  view: { shown: View; onShow: (view: View) => void } | undefined
  /** What it has to offer beyond its facts, before them. */
  tools?: ReactNode
  facts: ReactNode
  /** Absent for a pane shared with the user: its owner titles and ends it. Titling also needs its
   * gateway to let it. */
  onEnd?: (() => void) | undefined
  /** What the place it is in adds, at its end. */
  actions?: ReactNode
}

export function Subbar({ pane, view, tools, facts, onEnd, actions }: Props) {
  const t = useI18n()
  const { machines } = useSpaceView()
  // Titled here where its owner may, and where its gateway lets it (0.17 on).
  const titled = !!onEnd && 'session' in pane && canRetitle(machineOf(machines, pane.session.mid)?.state)
  const role = 'session' in pane ? pane.session.role : undefined
  return (
    <div className="flex h-[38px] flex-none items-center gap-2 border-b border-line px-3 text-xs text-faint">
      {'session' in pane ? (
        <>
          {role ? (
            <>
              <span className="inline-flex flex-none items-center gap-1.5 [--row:var(--bg)]">
                <RoleAvatar name={role} status={pane.session.status} size="sm" />
                <span className="max-w-40 truncate text-[13px] font-semibold text-text">{role}</span>
              </span>
              <span aria-hidden className="flex-none text-[13px] text-line-strong">
                /
              </span>
            </>
          ) : (
            <StatusDot status={pane.session.status} />
          )}
          {titled ? (
            <TitleEditor session={pane.session} secondary={!!role} />
          ) : (
            <span
              className={`min-w-0 truncate text-[13px] ${role || isFallback(pane.session) ? 'text-muted' : 'font-semibold text-text'}`}
            >
              {pane.session.name}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="flex-none font-mono text-[13px] text-text">{pane.shell.paneId}</span>
          {pane.shell.title ? (
            <>
              <span aria-hidden className="flex-none text-[13px] text-line-strong">
                /
              </span>
              <span className="min-w-0 truncate text-xs text-muted">{pane.shell.title}</span>
            </>
          ) : null}
        </>
      )}
      <Popover.Root>
        <Tip label={t('session.info')}>
          <Popover.Trigger
            aria-label={t('session.info')}
            className="grid size-6 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint transition-colors duration-75 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent data-[popup-open]:bg-hover data-[popup-open]:text-text"
          >
            <Info aria-hidden {...SMALL_ICON} />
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
