// A button naming what a phone's page shows, and a sheet from the bottom to find another by name or
// path: the project and the worktree files are browsed in.

import { Dialog } from '@base-ui/react/dialog'
import { Check, ChevronDown, X } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { useI18n } from '../../core/i18n'
import { Hits } from '../../features/files/search'
import { CutPath } from '../../features/files/worktree-switcher'
import { TAP } from './bar'
import { SearchField } from './files/search'

type Props = {
  title: string
  /** What is shown now, on the button. */
  children: ReactNode
  className: string
  placeholder: string
  /** Beside the title, for what is typed. */
  count?: (query: string) => string
  onOpen?: () => void
  /** The rows for what is typed; `close` shuts the sheet. */
  rows: (query: string, close: () => void) => ReactNode
}

export function PickSheet({ title, children, className, placeholder, count, onOpen, rows }: Props) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const query = text.trim()
  const sheet = useRef<HTMLDivElement>(null)
  const toggle = (next: boolean) => {
    setOpen(next)
    if (!next) return
    setText('')
    onOpen?.()
  }
  return (
    <Dialog.Root open={open} onOpenChange={toggle}>
      <Dialog.Trigger
        aria-label={title}
        className={`flex h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-raised px-[11px] text-text active:bg-press ${className}`}
      >
        {children}
        <ChevronDown size={16} className="flex-none text-muted" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        {/* Of a set height, so the box stays put as the list narrows, above where the keyboard comes
            up; given the focus itself, so the keyboard comes up only when the box is touched. */}
        <Dialog.Popup
          ref={sheet}
          initialFocus={sheet}
          className="fixed inset-x-0 bottom-0 z-50 flex h-[74dvh] flex-col rounded-t-2xl bg-bg pb-[env(safe-area-inset-bottom)] outline-none"
        >
          <div className="mx-auto mt-2 h-1 w-9 flex-none rounded-sm bg-line-strong" />
          <div className="flex flex-none items-center pr-1.5 pl-4">
            <Dialog.Title className="m-0 min-w-0 flex-1 truncate text-base font-semibold">
              {title}
              {count ? (
                <small className="ml-2 text-[12.5px] font-normal text-faint">{count(query)}</small>
              ) : null}
            </Dialog.Title>
            <Dialog.Close aria-label={t('close')} className={TAP}>
              <X size={20} />
            </Dialog.Close>
          </div>
          <div className="flex flex-none px-3 pb-2">
            <SearchField value={text} onChange={setText} placeholder={placeholder} />
          </div>
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-3 pb-6">
            {rows(query, () => setOpen(false)) || (
              <p className="m-0 py-10 text-center text-[13.5px] text-muted">{t('palette.empty')}</p>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function PickGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title ? (
        <h3 className="mx-1 mt-3.5 mb-[7px] flex items-center gap-[7px] text-[12.5px] font-medium text-muted">
          {title}
        </h3>
      ) : null}
      <div className="overflow-hidden rounded-[14px] bg-raised">{children}</div>
    </section>
  )
}

const intoView = (row: HTMLButtonElement | null) => row?.scrollIntoView({ block: 'center' })

/** One to pick. The one shown now is where the sheet opens. */
export function PickRow({
  name,
  path,
  query,
  tag,
  current,
  disabled,
  onPick,
}: {
  name: string
  path: string
  query: string
  tag?: string | undefined
  current: boolean
  disabled?: boolean
  onPick: () => void
}) {
  return (
    <button
      ref={current ? intoView : null}
      type="button"
      aria-current={current || undefined}
      disabled={disabled}
      onClick={onPick}
      className="flex min-h-14 w-full cursor-pointer items-center gap-2.5 border-0 border-t border-solid border-line bg-transparent px-3.5 py-2 text-left text-text first:border-t-0 active:bg-press disabled:cursor-default disabled:opacity-45"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-[15px] leading-[1.3] font-semibold wrap-anywhere">
          <Hits text={name} query={query} />
        </b>
        <CutPath path={path} query={query} />
      </span>
      {tag ? (
        <span className="flex-none rounded-[5px] border border-line-strong px-1.5 text-[11px] text-muted">
          {tag}
        </span>
      ) : null}
      {current ? <Check size={20} className="flex-none text-accent" /> : null}
    </button>
  )
}
