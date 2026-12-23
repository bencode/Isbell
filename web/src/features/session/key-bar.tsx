// The keys a touch keyboard lacks, under the terminal on a phone or a tablet. Those that answer an
// agent's menu and the one that brings up the keyboard stay in sight, Enter at the right edge under
// the thumb; the rest scroll beside them where they do not fit, files to send first, ^C last, as a
// second press quits an agent.

import { Keyboard } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { type Key as I18nKey, useI18n } from '../../core/i18n'
import type { BarKey } from '../../model/term-keys'
import { PickFiles } from './attachments'
import { VOICE_LABEL, VoiceIcon, type VoiceState } from './voice'

type Key = { key: BarKey; label: ReactNode; ariaKey?: I18nKey }

const SCROLLED: Key[] = [
  { key: 'esc', label: 'Esc' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: 'backTab', label: '⇧Tab', ariaKey: 'terminal.key.backTab' },
  { key: 'pageUp', label: 'PgUp', ariaKey: 'terminal.key.pageUp' },
  { key: 'pageDown', label: 'PgDn', ariaKey: 'terminal.key.pageDown' },
  { key: 'tab', label: 'Tab' },
  { key: 'interrupt', label: '^C', ariaKey: 'terminal.key.interrupt' },
]
const UP_DOWN: Key[] = [
  { key: 'up', label: '↑' },
  { key: 'down', label: '↓' },
]
// With room for them, the keys that move along the line too.
const ARROWS: Key[] = [{ key: 'left', label: '←' }, ...UP_DOWN, { key: 'right', label: '→' }]

// On the terminal's night page (NIGHT in use-terminal.ts), as tall as a finger and as narrow as lets
// the keys that answer a menu fit on a phone.
const KEY =
  'inline-flex h-11 w-10 flex-none cursor-pointer items-center justify-center rounded-[9px] border border-[#2c3546] bg-[#1f2737] font-mono text-[13px] text-[#e9e5d9] disabled:opacity-40'
const ON = 'border-[#8fb0ff]! bg-[#2b3a5c]!'
const ENTER = 'w-12! border-[#8fb0ff]! bg-[#8fb0ff]! text-[17px] font-bold text-[#0c1018]!'

// Focus stays where it is, so the system keyboard stays as it is.
const keepFocus = (e: MouseEvent) => e.preventDefault()

/** `keyboard`: the system keyboard is up. `live`: the terminal is connected, so a key would arrive.
 * `voice`: voice input, when there is a speech service. `onFiles`: files picked to send, when the
 * machine takes them. `wide`: on a tablet, with ← and → as well. */
export function KeyBar({
  live,
  keyboard,
  onKeyboard,
  onKey,
  voice,
  onFiles,
  wide = false,
}: {
  live: boolean
  keyboard: boolean
  onKeyboard: () => void
  onKey: (key: BarKey) => void
  voice?: { state: VoiceState; toggle: () => void } | undefined
  onFiles?: ((files: File[]) => void) | undefined
  wide?: boolean
}) {
  const t = useI18n()
  const button = ({ key, label, ariaKey }: Key, extra = '') => (
    <button
      key={key}
      type="button"
      disabled={!live}
      onMouseDown={keepFocus}
      onClick={() => onKey(key)}
      aria-label={ariaKey ? t(ariaKey) : undefined}
      className={`${KEY} ${extra}`}
    >
      {label}
    </button>
  )
  return (
    <div role="toolbar" aria-label={t('terminal.keys')} className="flex px-2 pt-[7px] pb-1">
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
        {onFiles ? <PickFiles onPick={onFiles} disabled={!live} size={18} className={KEY} /> : null}
        {SCROLLED.map(k => button(k))}
      </div>
      <div className="ml-1.5 flex flex-none gap-1 border-l border-[#2c3546] pl-1.5">
        {voice ? (
          <button
            type="button"
            disabled={voice.state === 'working' || (voice.state === 'idle' && !live)}
            onMouseDown={keepFocus}
            onClick={voice.toggle}
            aria-label={t(VOICE_LABEL[voice.state])}
            className={`${KEY} ${voice.state === 'recording' ? 'border-[#ff8a80]! text-[#ff8a80]!' : ''}`}
          >
            <VoiceIcon state={voice.state} size={18} />
          </button>
        ) : null}
        <button
          type="button"
          disabled={!live}
          onMouseDown={keepFocus}
          onClick={onKeyboard}
          aria-pressed={keyboard}
          aria-label={t('terminal.keyboard')}
          className={`${KEY} ${keyboard ? ON : ''}`}
        >
          <Keyboard size={18} />
        </button>
        {(wide ? ARROWS : UP_DOWN).map(k => button(k))}
        {button({ key: 'enter', label: '⏎', ariaKey: 'terminal.key.enter' }, ENTER)}
      </div>
    </div>
  )
}
