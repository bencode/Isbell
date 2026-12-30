// A reply on a phone: a field a finger can reach, and one button that sends or, with nothing written
// while the agent works, stops it. Return is a new line here; the button sends. `status`: a row
// under the words, for what the agent is set to. `about`: the message pinned over the chat, which
// what is sent answers. The agent's slash commands and skills are offered above the box as a command
// is typed, and the roles and files `@` finds; each picked by a tap.

import { ArrowUp, Square } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { useI18n } from '../../core/i18n'
import { Attachments, PickFiles } from '../../features/session/attachments'
import { useComposer } from '../../features/session/composer'
import { MentionMenu, useMentionMenu } from '../../features/session/mention-menu'
import { SlashMenu, useSlashMenu } from '../../features/session/slash-menu'
import { useVisibleArea } from '../../features/session/visible-area'
import { VOICE_LABEL, VoiceIcon, VoicePill } from '../../features/session/voice'
import { TAP } from './bar'

export function PhoneComposer({
  mid,
  paneId,
  kind,
  project,
  cwd,
  self,
  machine,
  stoppable,
  onSent,
  onModel,
  held,
  about,
  status,
}: {
  mid: string
  paneId: string
  kind: string | undefined
  project: string
  cwd: string
  self: string | undefined
  machine: string
  stoppable: boolean
  onSent: (text: string) => (went: boolean) => void
  onModel: () => boolean
  held: boolean
  about: number | undefined
  status?: ReactNode
}) {
  const t = useI18n()
  const { text, setText, send, stop, stopping, busy, ready, drafting, error, files, voice } = useComposer({
    mid,
    paneId,
    kind,
    onSent,
    machine,
    onModel,
    held,
    about,
  })
  const slash = useSlashMenu(mid, kind, project, text, setText)
  const box = useRef<HTMLTextAreaElement>(null)
  const mention = useMentionMenu({ mid, cwd, self, text, setText, field: box })
  const to = about === undefined ? self : `M${about}`
  const stops = stoppable && !drafting && !busy
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative flex flex-col gap-1 rounded-[14px] border border-line-strong bg-raised p-[3px] focus-within:border-accent">
        <VoicePill voice={voice} className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2" />
        <AboveBox>
          <SlashMenu id={slash.id} items={slash.items} at={slash.at} onPick={slash.pick} />
          <MentionMenu menu={mention} />
        </AboveBox>
        {files.items.length ? (
          <div className="px-2 pt-1.5">
            <Attachments items={files.items} onRemove={files.remove} />
          </div>
        ) : null}
        <div className="flex items-end gap-0.5">
          {files.taken ? <PickFiles onPick={files.add} className={TAP} /> : <span className="w-2.5" />}
          <textarea
            ref={box}
            rows={1}
            {...mention.aria}
            value={text}
            onChange={e => {
              setText(e.target.value)
              mention.follow(e.target)
            }}
            onSelect={e => mention.follow(e.currentTarget)}
            onPaste={files.paste}
            aria-label={to ? t('composer.replyTo', { name: to }) : t('composer.placeholder')}
            placeholder={to ? t('composer.replyTo', { name: to }) : t('mobile.reply')}
            className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2.5 leading-6 text-text outline-none placeholder:text-faint"
          />
          {voice.available ? (
            <button
              type="button"
              onClick={voice.toggle}
              disabled={voice.state === 'working'}
              aria-label={t(VOICE_LABEL[voice.state])}
              className={voice.state === 'recording' ? `${TAP} text-danger!` : TAP}
            >
              <VoiceIcon state={voice.state} size={20} />
            </button>
          ) : null}
          <button
            type="button"
            onClick={stops ? stop : () => void send()}
            disabled={stops ? stopping : !ready}
            aria-label={t(stops ? 'chat.stop' : 'composer.send')}
            className={`grid size-11 flex-none cursor-pointer place-items-center rounded-[11px] border-0 disabled:cursor-default disabled:opacity-40 ${stops || !ready ? 'bg-raised-2 text-text' : 'bg-accent text-accent-ink'}`}
          >
            {stops ? <Square size={15} fill="currentColor" /> : <ArrowUp size={20} />}
          </button>
        </div>
        {status ? <div className="flex min-w-0 flex-wrap items-center gap-1 px-2 pb-1">{status}</div> : null}
      </div>
      {error ? <p className="m-0 px-1 text-[13px] text-danger">{error}</p> : null}
      {files.problem ? <p className="m-0 px-1 text-[13px] text-danger">{files.problem}</p> : null}
      {voice.error ? <p className="m-0 px-1 text-[13px] text-danger">{voice.error}</p> : null}
    </div>
  )
}

/** Holds the lists above the reply box, no taller than what shows there: iOS lays its keyboard over
 * the page, whose height, and so a list's own limit, stays as it was. */
function AboveBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // Measured again as the keyboard comes and goes, and with each word written, which may add a line.
  useVisibleArea()
  useLayoutEffect(() => {
    const vv = window.visualViewport
    if (!box.current || !vv) return
    // Down the page, where the box ends less where what shows begins, with a gap as under the list.
    const page = document.documentElement.getBoundingClientRect().top
    box.current.style.maxHeight = `${box.current.getBoundingClientRect().bottom - page - vv.pageTop - 6}px`
  })
  return (
    <div ref={box} className="absolute right-0 bottom-full left-0 mb-1.5 flex flex-col">
      {children}
    </div>
  )
}
