// The parts of a session's chat: its conversation as the agent records it, the dock that adds to
// it, and the facts needed to reach it by hand. What the agent's screen shows is in its terminal.

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Command } from '../../components/command'
import { InfoFacts } from '../../components/info-panel'
import { useChatLog } from '../../core/chat-log'
import { errorText, useI18n } from '../../core/i18n'
import { connectionFacts, useLink } from '../../core/link'
import { useAgentHookCheck } from '../../core/machine-setup'
import { markSeen } from '../../core/prefs'
import { type Ran, useSessionRecords } from '../../core/session-records'
import { RELAY_URL, useSpace, useSpaceView } from '../../core/space'
import { SESSION, sharedWithMe } from '../../model/agent-share'
import { readsRecord } from '../../model/chat/turns'
import { codexTakesReply } from '../../model/codex-asked'
import { type Pane, type Project, paneKey, type Session } from '../../model/projects'
import { AGENT_LABEL } from '../../model/setup-check'
import { machineOf, type Via } from '../../model/space'
import { COARSE } from '../../utils/phone'
import { useNow } from '../../utils/time'
import { AskingBanner } from './asking'
import { Composer } from './composer'
import { ComposerStatus, ContextUse } from './composer-status'
import { PathRoot, TerminalLink } from './context'
import { Conversation, EarlierButton, Marker, type Pending } from './conversation'
import { attachCommand, paneFacts } from './facts'
import { ModelPanel } from './model-panel'
import { useAgentFooter } from './use-agent-footer'
import { useModelMenu } from './use-model-menu'

/** A session as its chat shows it: its conversation as recorded, and what can be done with it. */
type SessionState = ReturnType<typeof useSession>

/** `ran`: the session the agent in the pane runs, once known. */
export function useSession(
  mid: string,
  paneId: string,
  session: Session,
  project: Project,
  ran: Ran | undefined,
) {
  const shared = sharedWithMe(machineOf(useSpaceView().machines, mid))
  const lent = useSharedTranscript(mid, paneId, shared, ran?.id)
  // A share's machine keeps its records to itself.
  const { recent } = useSessionRecords(shared ? undefined : project)
  // Not a session of the agent the pane ran before this one.
  const own = ran?.agent === session.kind ? ran : undefined
  const transcript = shared
    ? lent?.transcript
    : own && (recent?.find(r => r.agent === own.agent && r.id === own.id)?.transcript ?? own.file)
  const log = useChatLog(mid, session.kind, transcript, session.status)
  const footer = useAgentFooter(mid, paneId, session.kind, session.status)
  const models = useModelMenu({
    mid,
    paneId,
    kind: session.kind,
    status: session.status,
    up: footer.models,
    onDone: footer.reread,
  })
  const choosing = footer.models !== undefined || models.shown !== undefined

  // Looking at a finished session marks it read.
  useEffect(() => {
    if (session.status === 'done') markSeen(paneKey(mid, paneId), session.statusSince)
  }, [session, mid, paneId])

  return {
    log,
    transcript,
    // Until the project's records are read, a record may still be found.
    read: shared ? lent !== undefined : recent !== undefined,
    // The agent waits on an answer: herdr sees it ask, or Claude Code's record has a question open,
    // which herdr misses while a multiple choice is up, or it has stopped with a menu up, as Codex
    // asks whether to carry out its plan. Its models are no question: they have their own panel.
    asks:
      log.ask !== undefined ||
      (!choosing &&
        ((session.status === 'blocked' && !codexTakesReply(session.kind, session.status, footer.codex)) ||
          footer.menu)),
    /** What it shows under its input box, and its own ⇧Tab. */
    footer,
    /** Its models, to choose from. */
    models,
  }
}

type Lent = { ran: string | undefined; transcript?: string }

/** For a pane shared with the user, the conversation's file its machine lets them read, for the
 * session `ranId` the pane runs: undefined until answered, without `transcript` when none is known. */
function useSharedTranscript(mid: string, paneId: string, shared: boolean, ranId: string | undefined) {
  const { call } = useSpace()
  const [lent, setLent] = useState<Lent>()
  useEffect(() => {
    if (!shared) return
    let gone = false
    call(mid, SESSION, { paneId }, 15_000).then(
      found => {
        if (!gone) setLent({ ...(found as { transcript?: string }), ran: ranId })
      },
      (err: unknown) => {
        console.warn('could not learn the session shared in', paneId, err)
        if (!gone) setLent({ ran: ranId })
      },
    )
    return () => {
      gone = true
    }
  }, [call, mid, paneId, shared, ranId])
  // What was found for the session run before is not this one's.
  return lent?.ran === ranId ? lent : undefined
}

type Parts = { mid: string; paneId: string; project: Project; session: Session; state: SessionState }

/**
 * The conversation as recorded, with what was just sent until the record has it, and the agent's
 * question, answered in its terminal. Without a record yet, or before the agent wrote its file (pi
 * names it first), why there may be none.
 */
export function SessionBody({
  mid,
  paneId,
  project,
  session,
  state,
  pending,
  asksInDock = false,
}: Parts & {
  pending: readonly Pending[]
  /** The agent's question is shown by the dock, not under the last turn. */
  asksInDock?: boolean
}) {
  const t = useI18n()
  const { log, transcript, read } = state
  // One value while it says the same, as when the user goes between tabs: every path and link in the
  // chat reads it, and a new one tells them all that it changed. An agent's new status makes one too.
  const cwd = session.cwd ?? project.path
  const root = useMemo(() => ({ project, cwd }), [project, cwd])
  const machine = machineOf(useSpaceView().machines, mid)
  const shared = sharedWithMe(machine)
  const canRead = Boolean(machine?.online && machine.state.caps.methods.includes('isbell.file.read'))
  const noRecord =
    canRead && !shared && !log.turns && !log.unread && !transcript && read && readsRecord(session.kind)
  const hookCheck = useAgentHookCheck(mid, session.kind, noRecord)
  const asking =
    state.asks && !asksInDock ? (
      <AskingBanner
        mid={mid}
        paneId={paneId}
        name={session.name}
        statusSince={session.statusSince}
        {...(log.ask ? { ask: log.ask } : {})}
      />
    ) : null
  const note = (children: ReactNode) => (
    <p className="m-0 mb-[18px] text-[13px] leading-relaxed text-muted">{children}</p>
  )
  const hookHint = (() => {
    const setup = hookCheck.setup
    if (!noRecord || !setup?.command) return null
    const agent = AGENT_LABEL[setup.agent]
    const reason =
      setup.hook.state === 'outdated'
        ? t('setup.chatOutdated', { agent })
        : setup.hook.state === 'missing'
          ? t('setup.chatMissing', { agent, machine: project.machine })
          : t('setup.chatHerdrMissing', { agent })
    return (
      <div className="mb-[18px] flex flex-col gap-2 rounded-lg border border-line bg-raised p-3 text-[13px]">
        <p className="m-0 text-text">{reason}</p>
        <Command text={setup.command} labels={{ copy: t('copy'), copied: t('copied') }} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>{t('setup.chatHint')}</span>
          <button
            type="button"
            onClick={hookCheck.refresh}
            disabled={hookCheck.checking}
            className="cursor-pointer border-0 bg-transparent p-0 text-xs text-accent underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60"
          >
            {t('setup.checkAgain')}
          </button>
        </div>
      </div>
    )
  })()
  const top = log.turns ? (
    <Marker>
      {log.start ? t('chat.start') : <EarlierButton onClick={log.earlier} paging={log.paging} />}
    </Marker>
  ) : log.unread === 'large' ? (
    note(t('chat.unreadRecord'))
  ) : !read || (transcript && log.unread !== 'missing') ? (
    note(t('session.reading'))
  ) : (
    <>
      {note(
        <>
          {t('chat.noRecord')} {session.kind === 'codex' ? `${t('chat.noRecordCodex')} ` : ''}
          <TerminalLink>{t('session.terminal')}</TerminalLink>
        </>,
      )}
      {hookHint}
    </>
  )
  return (
    <>
      <PathRoot value={root}>
        <Conversation
          turns={log.turns ?? []}
          kind={session.kind}
          status={session.status}
          statusSince={session.statusSince}
          top={top}
          asking={asking}
          pending={pending}
        />
      </PathRoot>
      {log.error ? <p className="m-0 text-[13px] text-danger">{errorText(t, log.error)}</p> : null}
    </>
  )
}

/** A reply, sent as typed into the agent; while the agent asks, its terminal takes the answer, as
 * words typed here would land in its menu. `about`: the message pinned over the chat. */
export function SessionDock({
  mid,
  paneId,
  project,
  session,
  state,
  about,
  onDraft,
  onSent,
  autoFocus = false,
}: Parts & {
  about?: number | undefined
  onDraft: () => void
  onSent: (text: string) => (went: boolean) => void
  autoFocus?: boolean
}) {
  const t = useI18n()
  const { footer, unread, stepping, stuck, step } = state.footer
  const { models } = state
  const field = useRef<HTMLTextAreaElement>(null)
  // Only focus on open, agent switch, or Terminal -> Chat; do not steal focus if `state.asks` clears
  // asynchronously while the user is already interacting with this chat.
  const [prevAutoFocus, setPrevAutoFocus] = useState(autoFocus)
  const [focusComposer, setFocusComposer] = useState(autoFocus && !state.asks)
  if (autoFocus !== prevAutoFocus) {
    setPrevAutoFocus(autoFocus)
    setFocusComposer(autoFocus && !state.asks)
  } else if (state.asks && focusComposer) {
    setFocusComposer(false)
  }
  if (state.asks)
    return (
      <p className="m-0 text-[12.5px] text-muted">
        {t('chat.answerAbove')} <TerminalLink>{t('ask.inTerminal')}</TerminalLink>
      </p>
    )
  return (
    <div className="relative">
      {/* On a tablet the box would bring up the keyboard. */}
      <ModelPanel kind={session.kind} state={models} field={COARSE ? undefined : field} />
      <Composer
        field={field}
        mid={mid}
        paneId={paneId}
        kind={session.kind}
        project={project.path}
        cwd={session.cwd ?? project.path}
        self={session.role}
        about={about}
        onSent={onSent}
        onDraft={onDraft}
        machine={project.machine}
        stoppable={session.status === 'working'}
        onShiftTab={footer && !models.holds ? step : undefined}
        onModel={models.open}
        held={models.holds}
        autoFocus={focusComposer}
        controls={
          <ComposerStatus
            status={session.status}
            footer={footer}
            unread={unread}
            model={state.log.turns?.at(-1)?.model}
            stepping={stepping}
            held={models.holds}
            stuck={stuck}
            onStep={step}
            onModel={models.can ? models.open : undefined}
          />
        }
        aside={footer?.context ? <ContextUse {...footer.context} /> : undefined}
      />
    </div>
  )
}

/** How to reach a pane by hand, and the path to it: a terminal's stream's `via`, else the path its
 * chat's calls take. Mounted only while shown, so the path stops being read with it. */
export function PaneFacts({
  mid,
  project,
  pane,
  branch,
  via: stream,
}: {
  mid: string
  project: Project
  pane: Pane
  branch?: string | null | undefined
  via: Via | 'calls' | undefined
}) {
  const t = useI18n()
  const view = useSpaceView()
  const now = useNow()
  const { via, ...link } = useLink(mid, stream)
  return (
    <InfoFacts
      groups={[
        ...paneFacts(t, now, project, pane, branch),
        ...(via
          ? [connectionFacts(t, { via, relay: { url: RELAY_URL, status: view.status }, ...link })]
          : []),
      ]}
      command={{
        label: t('facts.attach'),
        text: attachCommand(project, pane),
        note: t('facts.attachNote'),
        copy: { copy: t('copy'), copied: t('copied') },
      }}
    />
  )
}
