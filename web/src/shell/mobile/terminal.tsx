// A pane's terminal on a phone: laid over a page that does not move, as tall as what the keyboard
// leaves of the screen, so that it loses rows as any terminal would and the cursor and the keys stay
// in sight. A menu is answered from the keys under it; the keyboard comes up at a tap, as in any
// terminal, and its key puts it away. Files picked or pasted go to the machine, and where each landed
// is typed at the cursor. Back from the background, it attaches again by itself.

import '@xterm/xterm/css/xterm.css'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '../../components/button'
import type { Attachment } from '../../core/drafts'
import { errorText, useI18n } from '../../core/i18n'
import { useSpaceView } from '../../core/space'
import { Attachments, useAttachments } from '../../features/session/attachments'
import { KeyBar } from '../../features/session/key-bar'
import { useTerminal } from '../../features/session/use-terminal'
import { useVisibleArea } from '../../features/session/visible-area'
import { useVoice, VoicePill } from '../../features/session/voice'
import { typedPath } from '../../model/files/uploads'
import type { Via } from '../../model/space'

/** While mounted the page neither scrolls nor bounces. Let go of in a layout effect, for the chat
 * that shows after it to find a page it can put its place back in. */
function useLockedPage() {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.scroll = 'locked'
    return () => {
      delete root.dataset.scroll
    }
  }, [])
}

const onVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}
const pageVisible = () => document.visibilityState === 'visible'

/** Attaches a terminal whose connection was lost (`lost`: it ended with an error; one opened elsewhere
 * since ends without, and stays ended, for two screens not to take it from each other for ever), once
 * for each time it was connected, so that a pane it cannot attach to is not tried for ever. Returns
 * whether it is only waiting for the moment. In a layout effect, for "disconnected" not to flash
 * before a try that is about to start. */
function useReattach(phase: 'opening' | 'open' | 'ended', lost: boolean, reattach: () => void) {
  const { status } = useSpaceView()
  const visible = useSyncExternalStore(onVisibility, pageVisible)
  const ready = status === 'open' && visible
  const spare = useRef(true)
  useLayoutEffect(() => {
    if (phase === 'open' || !ready) spare.current = true
    else if (phase === 'ended' && lost && spare.current) {
      spare.current = false
      reattach()
    }
  }, [phase, lost, ready, reattach])
  return !ready
}

export function PhoneTerminal({
  bar,
  mid,
  paneId,
  machine,
  onVia,
}: {
  bar: ReactNode
  mid: string
  paneId: string
  /** The name of the machine `mid`. */
  machine: string
  onVia: (via: Via | undefined) => void
}) {
  const t = useI18n()
  useLockedPage()
  const area = useVisibleArea()
  // The home indicator is under the page only while the keyboard is down.
  const keyboard = !!area?.keyboard
  const box = useRef<HTMLDivElement>(null)
  const { state, reconnect, press, toggleKeyboard, paste } = useTerminal(box, mid, paneId, false)
  // What is said is pasted at the cursor; Enter sends it.
  const voice = useVoice(paste)
  const files = useAttachments(mid, machine, useState<Attachment[]>([]), path => paste(`${typedPath(path)} `))
  const waiting = useReattach(state.phase, state.error !== undefined, reconnect)
  useEffect(() => onVia(state.via), [onVia, state.via])
  const ended = state.phase === 'ended' && !waiting

  return (
    <div
      className="fixed inset-x-0 flex flex-col bg-term pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
      style={area ? { top: area.top, height: area.height } : { top: 0, bottom: 0 }}
    >
      {bar}
      {/* In capture, before xterm: it would take a paste of files for a paste of no text. */}
      <div className="relative min-h-0 flex-1 overflow-hidden px-2 py-1.5" onPasteCapture={files.paste}>
        <div ref={box} className="h-full w-full bg-term" />
        <VoicePill voice={voice} className="absolute bottom-2 left-1/2 -translate-x-1/2" />
        {state.phase !== 'open' && !ended ? (
          <p className="absolute inset-0 m-0 grid place-items-center font-mono text-xs text-faint">
            {t('terminal.opening')}
          </p>
        ) : null}
        {ended ? (
          <div className="absolute inset-0 grid place-items-center bg-scrim p-4">
            <div className="flex max-w-md flex-col items-start gap-3 rounded-lg border border-line bg-raised p-5 index-card-lifted">
              <p className="m-0 font-semibold">{t('terminal.ended')}</p>
              {state.error ? <p className="m-0 text-[13px] text-muted">{errorText(t, state.error)}</p> : null}
              <Button variant="primary" onClick={reconnect}>
                {t('terminal.reconnect')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <div className={`flex-none bg-[#161c27] ${keyboard ? '' : 'pb-[env(safe-area-inset-bottom)]'}`}>
        {voice.error ? (
          <p className="m-0 truncate px-3 pt-1.5 font-mono text-xs text-[#ff8a80]">{voice.error}</p>
        ) : null}
        {/* Dark whatever the theme, as the keys under it are. */}
        {files.items.length || files.problem ? (
          <div className="px-2 pt-1.5 [color-scheme:dark]">
            <Attachments items={files.items} onRemove={files.remove} />
            {files.problem ? (
              <p className="m-0 truncate pt-1 text-xs text-[#ff8a80]">{files.problem}</p>
            ) : null}
          </div>
        ) : null}
        <KeyBar
          live={state.phase === 'open'}
          keyboard={keyboard}
          onKeyboard={toggleKeyboard}
          onKey={press}
          voice={voice.available ? voice : undefined}
          onFiles={files.taken ? files.add : undefined}
        />
      </div>
    </div>
  )
}
