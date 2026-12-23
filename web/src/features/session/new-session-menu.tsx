// The menu a project's new session is started from: its machine's start templates and a plain shell.
// Starting goes on with the menu closed, and leads to it.

import { Popover } from '@base-ui/react/popover'
import { Plus, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { IconButton } from '../../components/icon-button'
import { useI18n } from '../../core/i18n'
import type { Project } from '../../model/projects'
import { plain } from '../../model/start-templates'
import { SHELL, startable, useStartSession } from './use-start-session'

const SMALL = { size: 14, strokeWidth: 1.5, absoluteStrokeWidth: true }
const ROW =
  'flex cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 py-2 text-left text-text outline-none enabled:hover:bg-raised focus-visible:bg-raised disabled:cursor-default disabled:text-faint'

/** `onStarted`: where to go once the pane is running; `shell`, it runs a shell rather than an agent. */
export function NewSessionMenu({
  project,
  onStarted,
}: {
  project: Project
  onStarted: (mid: string, paneId: string, shell: boolean) => void
}) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  // Gone to another project while starting: the pane shows in this one's list, without leading back.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const { templates, starting, error, start } = useStartSession(project, open, {
    onStarted: ({ mid }, paneId, shell) => {
      setOpen(false)
      if (live.current) onStarted(mid, paneId, shell)
    },
    onFailed: () => setOpen(true),
  })

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={!startable(project)}
        render={
          <IconButton label={t('session.new')} size="small">
            <Plus {...SMALL} />
          </IconButton>
        }
      />
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50 outline-none">
          <Popover.Popup className="flex w-60 flex-col gap-0.5 rounded-lg border border-line bg-raised-2 p-1.5 text-[13px] index-card-lifted outline-none">
            <p className="m-0 truncate px-2.5 pt-1 pb-1.5 text-xs text-faint" title={project.display}>
              {t('session.startIn', { path: project.display })}
            </p>
            {templates.map(({ template: tm, able }) => (
              <button
                key={tm.name}
                type="button"
                disabled={starting !== undefined || !able}
                title={able ? tm.command : t('templates.old')}
                onClick={() => void start({ template: tm })}
                className={ROW}
              >
                <span className={`min-w-0 flex-1 truncate pl-6 ${plain(tm) ? 'font-mono' : ''}`}>
                  {tm.name}
                </span>
                {plain(tm) ? null : <span className="font-mono text-xs text-faint">{tm.agent}</span>}
                {starting === tm.name ? <span className="text-xs text-faint">{t('ns.starting')}</span> : null}
              </button>
            ))}
            <button
              type="button"
              disabled={starting !== undefined}
              onClick={() => void start('shell')}
              className={ROW}
            >
              <SquareTerminal {...SMALL} className="text-muted" />
              <span className="flex-1">{t('info.terminal')}</span>
              {starting === SHELL ? <span className="text-xs text-faint">{t('ns.starting')}</span> : null}
            </button>
            {error ? <p className="m-0 px-2.5 py-1.5 text-xs text-danger">{error}</p> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
