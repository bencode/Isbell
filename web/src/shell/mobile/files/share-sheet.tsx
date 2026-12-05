// Sharing a file read on a phone: the mark in its bar, and the panel Files has elsewhere in a sheet from
// the bottom, with the link to open in the browser or send on, as the phone sends things.

import { Dialog } from '@base-ui/react/dialog'
import { Share2 } from 'lucide-react'
import { useState } from 'react'
import { errorText, useI18n } from '../../../core/i18n'
import { SharePanel, type ShareTarget, useShareOf } from '../../../features/files/share-button'
import { DEFAULT_LASTS, type Lasts } from '../../../model/share'
import { TAP } from '../bar'

const ACTION =
  'h-11 flex-1 cursor-pointer rounded-lg border border-line-strong bg-transparent text-[14.5px] font-semibold text-text active:bg-press'

export function PhoneShare({ name, ...target }: ShareTarget & { name: string }) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  const [lasts, setLasts] = useState<Lasts>(DEFAULT_LASTS)
  const of = useShareOf(target)
  if (!of) return null
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {of.share ? (
        <Dialog.Trigger className="mx-1 inline-flex h-7 flex-none cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 text-xs font-medium text-accent">
          <span className="size-[7px] rounded-full bg-accent" />
          {t('share.sharing')}
        </Dialog.Trigger>
      ) : (
        <Dialog.Trigger aria-label={t('share.share')} className={TAP}>
          <Share2 size={19} />
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Popup className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-2xl bg-raised px-4 pt-2 pb-[calc(16px+env(safe-area-inset-bottom))] text-[15px] text-text outline-none">
          <div className="mx-auto mb-1 h-1 w-9 flex-none rounded-sm bg-line-strong" />
          <Dialog.Title className="sr-only">{t('share.share')}</Dialog.Title>
          <SharePanel
            mid={target.mid}
            root={target.root}
            {...of}
            lasts={lasts}
            setLasts={setLasts}
            onStopped={() => setOpen(false)}
            more={link => <LinkActions link={link} name={name} />}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function LinkActions({ link, name }: { link: string; name: string }) {
  const t = useI18n()
  const [error, setError] = useState<unknown>()
  const send = () => {
    setError(undefined)
    navigator.share({ title: name, url: link }).catch((err: unknown) => {
      // Closing the phone's sheet without sending.
      if (err instanceof DOMException && err.name === 'AbortError') return
      console.error('could not send the link', err)
      setError(err)
    })
  }
  return (
    <>
      <div className="flex gap-2">
        <button type="button" onClick={() => window.open(link, '_blank', 'noopener')} className={ACTION}>
          {t('share.open')}
        </button>
        {'share' in navigator ? (
          <button type="button" onClick={send} className={ACTION}>
            {t('share.send')}
          </button>
        ) : null}
      </div>
      {error ? <p className="m-0 text-[13px] text-danger">{errorText(t, error)}</p> : null}
    </>
  )
}
