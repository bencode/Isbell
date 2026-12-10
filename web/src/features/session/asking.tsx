// That the agent asks, in its chat: reads the visible terminal prompt via `agent.read(visible)`,
// renders numbered single-select and checkbox multi-select TUI menus backed by `agent.send_keys`
// (with a pre-send freshness check and post-send re-read), and degrades safely to the terminal
// excerpt plus the link to the terminal for any non-menu interaction. Claude Code's AskUserQuestion
// takes its questions from the record and is answered a step at a time (model/claude-ask), words
// typed in the card included.

import { Check, RotateCw, SquareTerminal } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { toolLine } from '../../model/agent-note'
import { type ClaudeAsk, type ClaudeGoal, claudePrompt, driveClaude } from '../../model/claude-ask'
import { agentScreenVisible, sendKeys } from '../../model/herdr'
import {
  answerKeySteps,
  multiSelectKeySteps,
  parseTerminalPrompt,
  type TerminalPrompt,
  type TerminalPromptOption,
  writeInKeySteps,
} from '../../model/terminal-prompt'
import { TerminalLink, useShowTerminal } from './context'
import { useAgentNote } from './use-agent-note'

const KEY_GAP_MS = 40
const POST_READ_FIRST_MS = 350
const POST_READ_RETRY_MS = 700
const DRIVE_PAUSE_MS = 120

const BANNER_ACTION =
  'cursor-pointer rounded-md border border-line bg-raised px-2.5 py-1 text-xs font-medium text-muted hover:border-line-strong hover:text-text focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55'

/** A dock action beside the way to the terminal, which gives way where they do not fit. */
const DOCK_ACTION =
  'flex h-10 flex-1 cursor-pointer items-center justify-center rounded-[9px] border border-line bg-raised px-3 text-[13.5px] font-medium text-text active:bg-press disabled:cursor-default disabled:opacity-55 whitespace-nowrap'

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

type ScreenState = {
  status: 'loading' | 'ready' | 'error'
  prompt?: TerminalPrompt
  error?: string
}

function initialChecked(prompt: TerminalPrompt | undefined): Set<number> {
  if (prompt?.kind !== 'multiselect') return new Set()
  return new Set(prompt.options.filter(o => o.checked === true).map(o => o.number))
}

/** The keys that type `words` into a menu's free-text row, where it has one. */
const generalWriteIn = (menu: Extract<TerminalPrompt, { kind: 'menu' }>, words: string) => {
  const at = menu.options.findIndex(o => o.writeIn)
  return at < 0 ? undefined : writeInKeySteps(menu.selectedIndex, at, words, !!menu.options[at]?.typed)
}

/** The row taking words, for a goal on this screen. */
const writeInOf = (prompt: TerminalPrompt) => {
  const n = prompt.kind === 'raw' ? undefined : prompt.options.find(o => o.writeIn)?.number
  return n ? { writeIn: n } : {}
}

/** Shown while the agent waits for an answer; reads the live visible terminal screen and lets the
 * user answer structured menus directly from chat, falling back cleanly to the terminal. */
export function AskingBanner({
  mid,
  paneId,
  name,
  statusSince,
  variant = 'banner',
  ask,
}: {
  mid: string
  paneId: string
  name: string
  statusSince: number
  variant?: 'banner' | 'dock'
  /** Claude Code's question, from its record: read and answered as its menus go. */
  ask?: ClaudeAsk
}) {
  const t = useI18n()
  const { call } = useSpace()
  const showTerminal = useShowTerminal()
  const waits = useAgentNote({ mid, paneId, status: 'blocked', statusSince })?.asking
  // The record is read again while the question is open; a new read of the same question is not a
  // new question.
  const askRef = useRef(ask)
  askRef.current = ask
  const askId = ask?.id
  const parse = useCallback(
    (text: string) => {
      void askId
      const open = askRef.current
      return open ? claudePrompt(text, open) : parseTerminalPrompt(text)
    },
    [askId],
  )

  const [screen, setScreen] = useState<ScreenState>({ status: 'loading' })
  const [checkedByFp, setCheckedByFp] = useState<{ fp: string; numbers: Set<number> }>()
  // Words for the row taking them, typed here rather than in the terminal (Claude Code's).
  const [wordsByFp, setWordsByFp] = useState<{ fp: string; text: string }>()
  const [sendingKey, setSendingKey] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [staleNotice, setStaleNotice] = useState<string>()

  const mountedRef = useRef(true)
  const seqRef = useRef(0)
  const sendingRef = useRef(false)
  const errorTextRef = useRef((err: unknown) => errorText(t, err))
  errorTextRef.current = err => errorText(t, err)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      seqRef.current += 1
    }
  }, [])

  const readScreen = useCallback(
    async (keepExisting: boolean) => {
      const seq = ++seqRef.current
      if (!keepExisting) {
        setScreen({ status: 'loading' })
      } else {
        setScreen(prev => ({ status: 'loading', ...(prev.prompt ? { prompt: prev.prompt } : {}) }))
      }
      try {
        const text = await agentScreenVisible(call, mid, paneId)
        if (!mountedRef.current || seq !== seqRef.current) return
        const parsed = parse(text)
        setScreen({ status: 'ready', ...(parsed ? { prompt: parsed } : {}) })
      } catch (err) {
        if (!mountedRef.current || seq !== seqRef.current) return
        setScreen(prev => ({
          status: 'error',
          ...(prev.prompt ? { prompt: prev.prompt } : {}),
          error: errorTextRef.current(err),
        }))
      }
    },
    [call, mid, paneId, parse],
  )

  // Re-read whenever the session target or blocked timestamp changes; not while keys are sent, which
  // change it as the agent takes them, and are followed by a read of their own.
  useEffect(() => {
    void statusSince
    if (sendingRef.current) return
    setActionError(undefined)
    setStaleNotice(undefined)
    setSendingKey(undefined)
    setCheckedByFp(undefined)
    setWordsByFp(undefined)
    void readScreen(false)
  }, [readScreen, statusSince])

  // And when returning to foreground.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !sendingRef.current) {
        void readScreen(true)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [readScreen])

  const dispatchKeys = async (
    keyId: string,
    resolve: (fresh: TerminalPrompt) => string[] | ClaudeGoal | undefined,
  ) => {
    const current = screen.prompt
    if (!current || sendingRef.current) return

    const startSeq = ++seqRef.current
    sendingRef.current = true
    setSendingKey(keyId)
    setActionError(undefined)
    setStaleNotice(undefined)

    try {
      try {
        // Pre-send freshness check: never send navigation/enter to a prompt that already changed.
        const freshText = await agentScreenVisible(call, mid, paneId)
        if (!mountedRef.current || startSeq !== seqRef.current) return
        const fresh = parse(freshText)
        if (!fresh || fresh.fingerprint !== current.fingerprint) {
          setScreen({ status: 'ready', ...(fresh ? { prompt: fresh } : {}) })
          setStaleNotice(t('ask.stale'))
          return
        }

        const plan = resolve(fresh)
        if (!plan) return
        if (Array.isArray(plan)) {
          for (let i = 0; i < plan.length; i += 1) {
            const key = plan[i]
            if (!key) continue
            await sendKeys(call, mid, paneId, [key])
            if (!mountedRef.current || startSeq !== seqRef.current) return
            if (i < plan.length - 1) await sleep(KEY_GAP_MS)
          }
        } else {
          const live = () => mountedRef.current && startSeq === seqRef.current
          const done = await driveClaude(
            {
              read: () => agentScreenVisible(call, mid, paneId),
              send: keys => sendKeys(call, mid, paneId, keys),
              pause: () => sleep(DRIVE_PAUSE_MS),
              live,
            },
            plan,
          )
          if (done === 'gone') return
          if (done === 'stuck') setActionError(t('ask.stuck'))
        }
      } catch (err) {
        if (!mountedRef.current || startSeq !== seqRef.current) return
        setActionError(errorText(t, err))
        return
      }

      // Post-send re-read is isolated from sendKeys errors so a transient read error after
      // successful dispatch never misleads the user into re-submitting.
      try {
        await sleep(POST_READ_FIRST_MS)
        if (!mountedRef.current || startSeq !== seqRef.current) return
        const afterFirst = parse(await agentScreenVisible(call, mid, paneId))
        if (!mountedRef.current || startSeq !== seqRef.current) return
        if (afterFirst && afterFirst.fingerprint !== current.fingerprint) {
          setScreen({ status: 'ready', prompt: afterFirst })
          return
        }

        await sleep(POST_READ_RETRY_MS)
        if (!mountedRef.current || startSeq !== seqRef.current) return
        const afterSecond = parse(await agentScreenVisible(call, mid, paneId))
        if (!mountedRef.current || startSeq !== seqRef.current) return
        setScreen({ status: 'ready', ...(afterSecond ? { prompt: afterSecond } : {}) })
      } catch (err) {
        if (!mountedRef.current || startSeq !== seqRef.current) return
        setScreen(prev => ({
          status: 'error',
          ...(prev.prompt ? { prompt: prev.prompt } : {}),
          error: errorTextRef.current(err),
        }))
      }
    } finally {
      if (mountedRef.current && startSeq === seqRef.current) {
        sendingRef.current = false
        setSendingKey(undefined)
      }
    }
  }

  const prompt = screen.prompt
  const isDock = variant === 'dock'
  const sending = sendingKey !== undefined
  const isInteractive = prompt?.kind === 'menu' || prompt?.kind === 'multiselect'
  const checkedNumbers =
    prompt?.kind === 'multiselect'
      ? checkedByFp?.fp === prompt.fingerprint
        ? checkedByFp.numbers
        : initialChecked(prompt)
      : new Set<number>()

  // What is typed on screen, until changed here.
  const words = !isInteractive
    ? ''
    : wordsByFp?.fp === prompt.fingerprint
      ? wordsByFp.text
      : (prompt.options.find(o => o.writeIn)?.typed ?? '')

  const toggleMulti = (optionNumber: number) => {
    if (prompt?.kind !== 'multiselect' || sending) return
    const next = new Set(checkedNumbers)
    if (next.has(optionNumber)) next.delete(optionNumber)
    else next.add(optionNumber)
    setCheckedByFp({ fp: prompt.fingerprint, numbers: next })
  }

  const heading = prompt?.kind === 'menu' || prompt?.kind === 'multiselect' ? prompt.heading : undefined
  const bodyText =
    prompt?.kind === 'menu' || prompt?.kind === 'multiselect'
      ? prompt.body || (waits ? toolLine(waits) : '')
      : prompt?.kind === 'raw'
        ? prompt.excerpt || (waits ? toolLine(waits) : '')
        : waits
          ? toolLine(waits)
          : ''
  const errText = actionError ?? screen.error

  const optionText = (label: string, description: string | undefined) => (
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      {label}
      {description ? <span className="mt-0.5 block text-xs text-muted">{description}</span> : null}
    </span>
  )

  // A row taking words: typed here for Claude Code's question and a menu's free-text row, in the
  // terminal otherwise.
  const renderWriteIn = (option: TerminalPromptOption, submit?: () => void) =>
    ask || (prompt?.kind === 'menu' && option.writeIn) ? (
      <div key={option.number} className="flex items-center gap-2">
        <input
          value={words}
          onChange={e => prompt && setWordsByFp({ fp: prompt.fingerprint, text: e.target.value })}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !words.trim()) return
            e.preventDefault()
            submit?.()
          }}
          disabled={sending}
          placeholder={ask || option.typed ? t('ask.writeIn') : option.label}
          aria-label={ask || option.typed ? t('ask.writeIn') : option.label}
          className={`min-w-0 flex-1 rounded-lg border border-dashed border-line bg-raised/85 text-text outline-none placeholder:text-muted focus:border-solid focus:border-accent/60 disabled:opacity-55 ${
            isDock ? 'min-h-11 px-3 text-[16px]' : 'px-3 py-2 text-[13px]'
          }`}
        />
        {submit && prompt?.kind === 'menu' ? (
          <button
            type="button"
            disabled={sending || !words.trim()}
            onClick={submit}
            className={`flex-none cursor-pointer rounded-lg border-0 bg-accent font-semibold text-accent-ink active:opacity-85 disabled:cursor-default disabled:opacity-50 ${
              isDock ? 'h-11 px-4 text-[14.5px]' : 'h-9 px-4 text-[13px]'
            }`}
          >
            {sendingKey === 'writeIn' ? t('ask.sending') : t('ask.submit')}
          </button>
        ) : null}
      </div>
    ) : (
      <button
        key={option.number}
        type="button"
        disabled={sending}
        onClick={showTerminal}
        className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-line bg-raised/70 text-left text-muted transition-colors duration-75 hover:border-line-strong hover:text-text focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 ${
          isDock
            ? 'min-h-11 px-3 py-2.5 text-[13.5px] active:bg-press'
            : 'px-3 py-2 text-[13px] hover:bg-hover active:bg-press'
        }`}
      >
        <SquareTerminal size={14} className="flex-none" />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
      </button>
    )

  const submitWords = () =>
    void dispatchKeys('writeIn', fresh =>
      fresh.kind !== 'menu' || !words.trim()
        ? undefined
        : askRef.current
          ? { kind: 'writeIn', typed: words, ...writeInOf(fresh) }
          : generalWriteIn(fresh, words),
    )

  const typed = words.trim()
  const submitMulti = () => {
    const target = new Set(checkedNumbers)
    void dispatchKeys('submit', fresh =>
      fresh.kind !== 'multiselect'
        ? undefined
        : askRef.current
          ? {
              kind: 'multi',
              options: fresh.options.filter(o => !o.writeIn).length,
              want: target,
              ...(typed ? { typed } : {}),
              ...writeInOf(fresh),
            }
          : multiSelectKeySteps(fresh.selectedIndex, fresh.options, target),
    )
  }

  const renderBack = (className: string) =>
    isInteractive && prompt.canGoBack ? (
      <button
        type="button"
        disabled={sending}
        onClick={() =>
          void dispatchKeys('back', fresh =>
            fresh.kind === 'raw' ? undefined : { kind: 'back', ...writeInOf(fresh) },
          )
        }
        className={className}
      >
        {sendingKey === 'back' ? t('ask.sending') : t('ask.back')}
      </button>
    ) : null

  const renderCancel = (className: string) =>
    prompt?.canCancel ? (
      <button
        type="button"
        disabled={sending}
        onClick={() => void dispatchKeys('cancel', () => ['esc'])}
        className={className}
      >
        {sendingKey === 'cancel' ? t('ask.sending') : t('ask.cancel')}
      </button>
    ) : null

  return (
    <section
      className={
        isDock ? 'flex flex-col gap-2' : 'flex flex-col gap-2.5 rounded-lg border border-ask-line bg-ask p-4'
      }
    >
      <div className="flex min-w-0 items-center gap-2">
        <h2
          className={`m-0 flex min-w-0 flex-1 items-center gap-[7px] font-semibold ${
            isDock ? 'text-[13.5px]' : 'text-sm'
          }`}
        >
          <span className="size-[7px] flex-none rounded-full bg-warn" />
          <span className="truncate">{t('ask.title', { name })}</span>
          {heading ? (
            <span className="flex-none rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">
              {heading}
            </span>
          ) : null}
        </h2>
        <button
          type="button"
          disabled={sending || screen.status === 'loading'}
          onClick={() => {
            setStaleNotice(undefined)
            void readScreen(true)
          }}
          aria-label={t('ask.refresh')}
          title={t('ask.refresh')}
          className="grid size-7 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-muted hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-45"
        >
          <RotateCw size={13} className={screen.status === 'loading' ? 'animate-spin' : undefined} />
        </button>
      </div>

      {bodyText ? (
        <pre
          className={`m-0 overflow-auto rounded border border-line bg-raised font-mono whitespace-pre-wrap [overflow-wrap:anywhere] ${
            isDock
              ? 'max-h-36 rounded-[7px] px-2.5 py-[7px] text-[12px] leading-[1.45]'
              : 'max-h-56 px-3 py-2 text-[12.5px] leading-normal'
          }`}
        >
          {bodyText}
        </pre>
      ) : screen.status === 'loading' ? (
        <p className="m-0 text-xs text-muted">{t('ask.reading')}</p>
      ) : null}

      {prompt?.kind === 'menu' ? (
        <div className={`flex flex-col gap-1.5 ${isDock ? 'max-h-56 overflow-auto pr-0.5' : ''}`}>
          {prompt.options.map((option, idx) => {
            if (option.writeIn) return renderWriteIn(option, submitWords)
            const keyId = `opt:${option.number}`
            const isSendingThis = sendingKey === keyId
            return (
              <button
                key={option.number}
                type="button"
                disabled={sending}
                onClick={() =>
                  void dispatchKeys(keyId, fresh =>
                    fresh.kind !== 'menu'
                      ? undefined
                      : askRef.current
                        ? { kind: 'pick', n: option.number, ...writeInOf(fresh) }
                        : answerKeySteps(fresh.selectedIndex, idx),
                  )
                }
                className={`flex w-full cursor-pointer items-start gap-2.5 rounded-lg border text-left text-text transition-colors duration-75 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 ${
                  isDock
                    ? 'min-h-11 px-3 py-2.5 text-[13.5px] leading-snug active:bg-press'
                    : 'px-3 py-2 text-[13px] leading-snug hover:bg-hover active:bg-press'
                } ${
                  option.selected
                    ? 'border-accent/55 bg-raised shadow-[0_1px_2px_rgb(0_0_0/0.04)]'
                    : 'border-line bg-raised/85 hover:border-line-strong'
                }`}
              >
                <span
                  className={`mt-0.5 grid size-5 flex-none place-items-center rounded font-mono text-[11px] font-semibold ${
                    option.selected ? 'bg-accent text-accent-ink' : 'bg-raised-2 text-muted'
                  }`}
                >
                  {option.number}
                </span>
                {optionText(isSendingThis ? t('ask.sending') : option.label, option.description)}
              </button>
            )
          })}
        </div>
      ) : null}

      {prompt?.kind === 'multiselect' ? (
        <div className="flex flex-col gap-2">
          <div className={`flex flex-col gap-1.5 ${isDock ? 'max-h-48 overflow-auto pr-0.5' : ''}`}>
            {prompt.options.map(option => {
              if (option.checked === undefined) return renderWriteIn(option, submitMulti)
              const isChecked = checkedNumbers.has(option.number)
              return (
                <button
                  key={option.number}
                  type="button"
                  disabled={sending}
                  aria-pressed={isChecked}
                  onClick={() => toggleMulti(option.number)}
                  className={`flex w-full cursor-pointer items-start gap-2.5 rounded-lg border text-left text-text transition-colors duration-75 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 ${
                    isDock
                      ? 'min-h-11 px-3 py-2.5 text-[13.5px] leading-snug active:bg-press'
                      : 'px-3 py-2 text-[13px] leading-snug hover:bg-hover active:bg-press'
                  } ${
                    isChecked
                      ? 'border-accent/60 bg-accent-soft/45'
                      : 'border-line bg-raised/85 hover:border-line-strong'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 grid size-4 flex-none place-items-center rounded-[4px] border ${
                      isChecked
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line-strong bg-raised text-transparent'
                    }`}
                  >
                    <Check size={11} strokeWidth={2.6} />
                  </span>
                  {optionText(option.label, option.description)}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            disabled={sending || (checkedNumbers.size === 0 && !typed)}
            onClick={submitMulti}
            className={`cursor-pointer rounded-lg border-0 bg-accent font-semibold text-accent-ink active:opacity-85 disabled:cursor-default disabled:opacity-50 ${
              isDock ? 'h-11 w-full text-[14.5px]' : 'h-9 self-start px-4 text-[13px]'
            }`}
          >
            {sendingKey === 'submit'
              ? t('ask.sending')
              : checkedNumbers.size + (typed ? 1 : 0) > 0
                ? t('ask.submitCount', { n: checkedNumbers.size + (typed ? 1 : 0) })
                : t('ask.submit')}
          </button>
        </div>
      ) : null}

      {staleNotice ? <p className="m-0 text-xs text-warn">{staleNotice}</p> : null}
      {errText ? <p className="m-0 text-xs text-danger">{errText}</p> : null}

      {isDock ? (
        isInteractive ? (
          <div className="flex items-center gap-2 pt-0.5">
            {renderBack(DOCK_ACTION)}
            {renderCancel(DOCK_ACTION)}
            <button
              type="button"
              disabled={sending}
              onClick={showTerminal}
              className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-line bg-raised px-3 text-[13.5px] font-medium text-muted active:bg-press disabled:cursor-default disabled:opacity-55"
            >
              <SquareTerminal size={15} className="flex-none" />
              <span className="truncate">{t('ask.inTerminal')}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {renderCancel(
              'flex h-12 flex-none cursor-pointer items-center justify-center rounded-[10px] border border-line bg-raised px-3.5 text-[14px] font-medium text-text active:bg-press disabled:cursor-default disabled:opacity-55',
            )}
            <button
              type="button"
              onClick={showTerminal}
              className="flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[10px] border-0 bg-accent px-3 text-[15px] font-semibold text-accent-ink active:opacity-85"
            >
              <SquareTerminal size={17} />
              <span className="truncate">{t('ask.inTerminal')}</span>
            </button>
          </div>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          {renderBack(BANNER_ACTION)}
          {renderCancel(BANNER_ACTION)}
          <TerminalLink>{t('ask.inTerminal')}</TerminalLink>
        </div>
      )}
    </section>
  )
}
