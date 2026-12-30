import { Square } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/button'
import { changeDraft, clearDraft, restoreDraft, useDraft } from '../../core/drafts'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { routeSlash } from '../../model/chat/slash'
import { replyTo } from '../../model/codex-asked'
import { sendKeys } from '../../model/herdr'
import { aboutMessage } from '../../model/messages'
import { paneKey } from '../../model/projects'
import { composing, onSubmitKey } from '../../utils/submit-key'
import { Attachments, PickFiles, useAttachments } from './attachments'
import { useShowTerminal } from './context'
import { MentionMenu, useMentionMenu } from './mention-menu'
import { SlashMenu, useSlashMenu } from './slash-menu'
import { useVoice, VOICE_LABEL, VoiceIcon, VoicePill } from './voice'

/** A reply, or something more the agent should know. `machine`: the name of the agent's machine;
 * where it takes files, those pasted, dropped or picked go along, the reply naming where they
 * landed. `stoppable`: the agent is at work, and can be stopped with the key it stops on.
 * `controls` follow the file picker under the words; `aside` sits by the send button. `onShiftTab`:
 * what ⇧Tab in the words does, as in the agent's own terminal, in place of moving the focus back.
 * `kind` and `project`: the agent's slash commands and skills, offered as a command is typed.
 * `cwd` and `self`: where the agent works and the role it took, for what `@` offers: the files
 * there and the other roles. `onModel`, `held` and `about`: as `useComposer`. */
export function Composer({
  mid,
  paneId,
  kind,
  project,
  cwd,
  self,
  about,
  onSent,
  onDraft,
  machine,
  stoppable,
  controls,
  aside,
  onShiftTab,
  onModel,
  held,
  field: box,
  autoFocus = false,
}: {
  mid: string
  paneId: string
  kind: string | undefined
  project: string
  cwd: string
  self: string | undefined
  about?: number | undefined
  onSent: (text: string) => (went: boolean) => void
  /** Something is being written or attached, which keeps its tab. */
  onDraft: () => void
  machine: string
  stoppable: boolean
  controls?: ReactNode
  aside?: ReactNode
  onShiftTab?: (() => void) | undefined
  onModel: () => boolean
  held: boolean
  field: RefObject<HTMLTextAreaElement | null>
  /** Focus the reply box on mount or when toggled true, placing the cursor at the end of any draft. */
  autoFocus?: boolean
}) {
  const t = useI18n()
  const { text, setText, send, stop, stopping, ready, error, files, voice } = useComposer({
    mid,
    paneId,
    kind,
    onSent,
    onDraft,
    machine,
    onModel,
    held,
    about,
  })
  const to = about === undefined ? self : `M${about}`
  const slash = useSlashMenu(mid, kind, project, text, setText)
  const heldRef = useRef(held)
  heldRef.current = held
  const mention = useMentionMenu({ mid, cwd, self, text, setText, field: box })
  useEffect(() => {
    if (!autoFocus || heldRef.current) return
    const el = box.current
    if (!el) return
    el.focus({ preventScroll: true })
    const end = el.value.length
    el.setSelectionRange(end, end)
  }, [autoFocus, box])
  // If the composer unmounts while focused (e.g. an agent ask arrives asynchronously inside peek),
  // hand focus back to the dialog container instead of dropping it to document.body.
  useLayoutEffect(() => {
    const el = box.current
    return () => {
      if (el && document.activeElement === el) {
        el.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true })
      }
    }
  }, [box])

  // Tab first only says where the next one goes, so that one pressed by mistake loses no words.
  const [leaving, setLeaving] = useState(false)
  const submit = onSubmitKey(() => void send())
  const field = (
    <textarea
      ref={box}
      rows={1}
      {...slash.field}
      {...mention.aria}
      value={text}
      onChange={e => {
        setText(e.target.value)
        mention.follow(e.target)
      }}
      onSelect={e => mention.follow(e.currentTarget)}
      onKeyDown={e => {
        if (!e.repeat) setLeaving(false)
        if (slash.onKeyDown(e) || mention.onKeyDown(e)) return
        const tab = e.key === 'Tab' && !composing(e.nativeEvent)
        if (tab && !e.shiftKey && !e.altKey) {
          if (leaving && !e.repeat) return
          e.preventDefault()
          setLeaving(true)
        } else if (onShiftTab && tab && e.shiftKey) {
          e.preventDefault()
          onShiftTab()
        } else submit(e)
      }}
      onBlur={() => setLeaving(false)}
      onPaste={files.paste}
      aria-label={to ? t('composer.replyTo', { name: to }) : t('composer.placeholder')}
      placeholder={to ? t('composer.replyTo', { name: to }) : t('composer.placeholder')}
      className="field-sizing-content max-h-48 min-h-6 resize-none border-0 bg-transparent py-1 text-sm text-text outline-none placeholder:text-faint"
    />
  )
  return (
    <div className="flex flex-col gap-1.5">
      <div
        {...files.drop}
        className="relative flex flex-col gap-1.5 rounded-xl border border-line-strong bg-raised py-2 pr-2 pl-3.5 focus-within:border-accent"
      >
        <VoicePill voice={voice} className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2" />
        <SlashMenu
          id={slash.id}
          items={slash.items}
          at={slash.at}
          onPick={slash.pick}
          className="absolute right-0 bottom-full left-0 mb-1.5"
        />
        <MentionMenu menu={mention} className="absolute right-0 bottom-full left-0 mb-1.5" />
        <Attachments items={files.items} onRemove={files.remove} />
        {field}
        <div className="-ml-1.5 flex min-w-0 items-center gap-1.5">
          {files.taken ? <PickFiles onPick={files.add} /> : null}
          {controls}
          <span className="flex-1" />
          {aside}
          {voice.available ? (
            <Button
              size="icon"
              variant={voice.state === 'recording' ? 'danger' : 'quiet'}
              onClick={voice.toggle}
              disabled={voice.state === 'working'}
              aria-label={t(VOICE_LABEL[voice.state])}
              title={t(VOICE_LABEL[voice.state])}
            >
              <VoiceIcon state={voice.state} size={16} />
            </Button>
          ) : null}
          {stoppable ? (
            <Button onClick={stop} disabled={stopping}>
              <Square size={11} fill="currentColor" />
              {t('chat.stop')}
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => void send()} disabled={!ready}>
            {t('composer.send')}
            <span className="font-mono text-[11px] opacity-70">↵</span>
          </Button>
        </div>
      </div>
      <p role="status" className="m-0 text-xs text-muted empty:-mt-1.5">
        {leaving ? t('composer.leave') : null}
      </p>
      {error ? <p className="m-0 text-[13px] text-danger">{error}</p> : null}
      {files.problem ? <p className="m-0 text-[13px] text-danger">{files.problem}</p> : null}
      {voice.error ? <p className="m-0 text-[13px] text-danger">{voice.error}</p> : null}
    </div>
  )
}

/** A reply being written, whatever it is laid out as: its words and files, sending it, and stopping
 * the agent. A slash command the agent asks more about shows the Terminal, where that is answered.
 * `onModel` shows the agent's models, for one that opens them; false where it cannot now. `held`:
 * nothing can be sent, that menu being up. */
export function useComposer({
  mid,
  paneId,
  kind,
  onSent,
  onDraft,
  machine,
  onModel,
  held,
  about,
}: {
  mid: string
  paneId: string
  kind: string | undefined
  onSent: (text: string) => (went: boolean) => void
  onDraft?: () => void
  machine: string
  onModel: () => boolean
  held: boolean
  /** The message answered, by its number, which goes ahead of the words. */
  about?: number | undefined
}) {
  const t = useI18n()
  const space = useSpace()
  const showTerminal = useShowTerminal()
  const key = paneKey(mid, paneId)
  const draft = useDraft(key)
  const { text } = draft
  const setText = (next: string) => changeDraft(key, () => ({ text: next }))
  const currentKey = useRef(key)
  currentKey.current = key
  const sending = useRef(new Set<string>())
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set())
  const busy = busyKeys.has(key)
  const [errorState, setErrorState] = useState<{ key: string; text: string }>()
  const error = errorState?.key === key ? errorState.text : undefined
  const files = useAttachments(mid, machine, [
    draft.files,
    change => changeDraft(key, d => ({ files: change(d.files) })),
  ])
  // What is said goes after what is written, on a line of its own.
  const voice = useVoice(said =>
    changeDraft(key, ({ text: written }) => ({
      text: written.trim() ? `${written.trimEnd()}\n${said}` : said,
    })),
  )
  const message = [text.trim(), ...files.paths].filter(Boolean).join('\n')
  const drafting = text.trim() !== '' || files.items.length > 0
  // One found written, as the box is shown again, is not being written.
  const found = useRef(drafting)
  useEffect(() => {
    if (!drafting) found.current = false
    else if (!found.current) onDraft?.()
  }, [drafting, onDraft])

  const send = async () => {
    if (!message || busy || held || sending.current.has(key) || files.uploading) return
    const told = about === undefined ? message : [aboutMessage(about, text.trim()), ...files.paths].join('\n')
    const route = files.paths.length ? { send: told } : routeSlash(kind, told)
    if (route.show === 'models') {
      const shown = onModel()
      if (shown) clearDraft(key)
      setErrorState(cur => (shown ? (cur?.key === key ? undefined : cur) : { key, text: t('model.busy') }))
      return
    }
    const sent = draft
    // Shown in the chat as it goes, but for what goes on in the Terminal.
    const settle = route.show ? undefined : onSent(told)
    sending.current.add(key)
    setBusyKeys(prev => new Set(prev).add(key))
    clearDraft(key)
    files.clearProblem()
    setErrorState(cur => (cur?.key === key ? undefined : cur))
    try {
      await replyTo(kind)(space.call, mid, paneId, route.send)
      settle?.(true)
      if (route.show && currentKey.current === key) showTerminal()
    } catch (err) {
      settle?.(false)
      restoreDraft(key, sent)
      if (currentKey.current === key) setErrorState({ key, text: errorText(t, err) })
    } finally {
      sending.current.delete(key)
      setBusyKeys(prev => {
        if (!prev.has(key)) return prev
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }

  const [stopping, setStopping] = useState(false)
  const stop = () => {
    setStopping(true)
    sendKeys(space.call, mid, paneId, ['esc'])
      .then(
        () => setErrorState(cur => (cur?.key === key ? undefined : cur)),
        (err: unknown) => {
          if (currentKey.current === key) setErrorState({ key, text: errorText(t, err) })
        },
      )
      .finally(() => setStopping(false))
  }

  const ready = !!message && !busy && !held && !files.uploading
  return { text, setText, send, stop, stopping, busy, ready, drafting, error, files, voice }
}
