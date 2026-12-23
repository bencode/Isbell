// A pane's terminal in its tab, under full control: unmounting detaches, ending is the tab's. On a
// tablet it takes a finger as the phone's does: the keys a touch keyboard lacks under it, the keyboard
// up only when asked for, and the page kept to what the keyboard leaves of it.

import '@xterm/xterm/css/xterm.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/button'
import { IconButton, iconButtonClass } from '../../components/icon-button'
import type { Attachment } from '../../core/drafts'
import { errorText, useI18n } from '../../core/i18n'
import { typedPath } from '../../model/files/uploads'
import type { Via } from '../../model/space'
import { COARSE } from '../../utils/phone'
import { keysText } from '../../utils/shortcuts'
import { Attachments, PickFiles, useAttachments } from './attachments'
import { KeyBar } from './key-bar'
import { useTerminalAppearance } from './terminal-appearance'
import { useTerminal } from './use-terminal'
import { useVisibleArea, type VisibleArea } from './visible-area'
import { useVoice, useVoiceKey, VOICE_KEY, VOICE_LABEL, VoiceIcon, VoicePill } from './voice'

/** `machine`: the name of the machine `mid`. `onVia`: the path the terminal's stream took, for the
 * tab's facts. `shown`: whether it shows, rather than the chat. */
export function Terminal({
  mid,
  paneId,
  machine,
  agent,
  onVia,
  shown,
}: {
  mid: string
  paneId: string
  machine: string
  /** Whether an agent runs in it, rather than a shell. */
  agent: boolean
  onVia: (via: Via | undefined) => void
  shown: boolean
}) {
  const t = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const { appearance, resolved, look } = useTerminalAppearance()
  const { state, reconnect, paste, press, toggleKeyboard } = useTerminal(box, mid, paneId, agent, !COARSE, {
    theme: resolved,
    fontSize: appearance.fontSize,
  })
  const area = useVisibleArea()
  useAboveKeyboard(COARSE && shown && area?.keyboard ? area : undefined)
  const files = useAttachments(mid, machine, useState<Attachment[]>([]), path => paste(`${typedPath(path)} `))
  // What is said is pasted at the cursor, as a paste of text is: nothing is sent until Enter.
  const voice = useVoice(paste)
  // Stopping is always open; starting, only into a terminal that would take the words.
  const voiceOpen = voice.state === 'recording' || (voice.state === 'idle' && state.phase === 'open')
  const voiceKey = useVoiceKey(() => {
    if (voiceOpen) voice.toggle()
  })
  useEffect(() => onVia(state.via), [onVia, state.via])
  const statusText =
    state.phase === 'opening'
      ? t('terminal.opening')
      : state.phase === 'ended'
        ? t('terminal.disconnected')
        : state.via
          ? t(`via.${state.via}`)
          : ''
  const statusDot =
    state.phase === 'open'
      ? 'bg-ok'
      : state.phase === 'opening'
        ? 'bg-warn animate-pulse motion-reduce:animate-none'
        : 'bg-faint/50'
  const voiceTip =
    voice.state === 'idle'
      ? `${t(VOICE_LABEL.idle)} (${t('voice.keyHint', { key: VOICE_KEY })})`
      : `${t(VOICE_LABEL[voice.state])} (${VOICE_KEY})`
  const canvasStyle = { backgroundColor: look.palette.background }
  return (
    <div className="flex h-full flex-col">
      {/* In capture, before xterm: it would take a paste of files for a paste of no text. */}
      <div
        className="relative min-h-0 flex-1 overflow-hidden px-3 py-2"
        style={canvasStyle}
        onPasteCapture={files.paste}
        {...files.drop}
        {...(voice.available ? voiceKey : {})}
      >
        <div ref={box} className="h-full w-full" style={canvasStyle} />
        <VoicePill
          voice={voice}
          hint={t('voice.again', { key: VOICE_KEY })}
          className="absolute bottom-3 left-1/2 -translate-x-1/2"
        />
        {state.phase === 'ended' ? (
          <div className="absolute inset-0 grid place-items-center bg-scrim">
            <div className="flex max-w-md flex-col items-start gap-3 rounded-lg border border-line bg-raised p-5 index-card-lifted">
              {/* Ended by herdr with no error: another screen took it over, or the pane closed. */}
              <p className="m-0 font-semibold">{t(state.error ? 'terminal.ended' : 'terminal.takenOver')}</p>
              {state.error ? <p className="m-0 text-[13px] text-muted">{errorText(t, state.error)}</p> : null}
              <Button variant="primary" onClick={reconnect}>
                {t(state.error ? 'terminal.reconnect' : 'terminal.takeBack')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      {/* Of a fixed height: a taller one would shrink the terminal, and the pane with it. */}
      <footer className="flex h-8 flex-none items-center gap-3 border-t border-line px-3 text-xs text-faint">
        <div className="flex min-w-0 items-center gap-1.5 font-mono">
          <span aria-hidden className={`size-1.5 flex-none rounded-full ${statusDot}`} />
          {statusText ? <span className="truncate">{statusText}</span> : null}
          {statusText && state.size ? <span aria-hidden>·</span> : null}
          {state.size ? (
            <span className="flex-none tabular-nums">
              {state.size.cols}×{state.size.rows}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 overflow-hidden">
          {files.items.length ? (
            <div className="max-h-[26px] min-w-0 overflow-hidden">
              <Attachments items={files.items} onRemove={files.remove} />
            </div>
          ) : null}
          {files.problem ? <span className="min-w-0 truncate text-danger">{files.problem}</span> : null}
          {voice.error ? <span className="min-w-0 truncate text-danger">{voice.error}</span> : null}
        </div>
        <div className="flex flex-none items-center gap-1">
          {files.taken ? (
            <PickFiles
              onPick={files.add}
              size={14}
              strokeWidth={1.5}
              tip={`${t('upload.attach')} (${t('terminal.sendFiles', { key: keysText('paste') })})`}
              tipSide="top"
              className={iconButtonClass('small')}
            />
          ) : null}
          {voice.available && !COARSE ? (
            <IconButton
              side="top"
              size="small"
              label={voiceTip}
              onClick={voice.toggle}
              disabled={!voiceOpen}
              className={voice.state === 'recording' ? 'text-danger! hover:text-danger!' : ''}
            >
              <VoiceIcon state={voice.state} size={14} />
            </IconButton>
          ) : null}
        </div>
      </footer>
      {COARSE ? (
        <div className="flex-none bg-[#161c27]">
          <KeyBar
            wide
            live={state.phase === 'open'}
            keyboard={!!area?.keyboard}
            onKeyboard={toggleKeyboard}
            onKey={press}
            voice={voice.available ? voice : undefined}
          />
        </div>
      ) : null}
    </div>
  )
}

/** Keeps the page to `area` while given one: on a tablet the keyboard is laid over the page, the rail
 * and the columns with it. */
function useAboveKeyboard(area: VisibleArea | undefined) {
  useLayoutEffect(() => {
    if (!area) return
    const root = document.documentElement
    root.dataset.viewport = 'visual'
    root.style.setProperty('--visible-top', `${area.top}px`)
    root.style.setProperty('--visible-height', `${area.height}px`)
    return () => {
      delete root.dataset.viewport
      root.style.removeProperty('--visible-top')
      root.style.removeProperty('--visible-height')
    }
  }, [area])
}
