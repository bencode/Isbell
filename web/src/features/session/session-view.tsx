// A session or a shell, in whichever place shows it, its tab or the peek: the bar that names it, its
// chat and its terminal. The place says which of the two is wanted, and what writing to it and ending
// it mean there. The terminal attaches once first shown and stays while the chat is.

import { lazy, type ReactNode, Suspense, useCallback, useState } from 'react'
import { rememberView } from '../../core/prefs'
import { usePaneSession } from '../../core/session-records'
import { useSpaceView } from '../../core/space'
import { useFilesRoots } from '../../core/worktrees'
import { sharedWithMe } from '../../model/agent-share'
import { rootHolding } from '../../model/files/worktrees'
import { type Found, paneKey } from '../../model/projects'
import { machineOf, type Via } from '../../model/space'
import { Chat } from './chat'
import { ChatAppearanceControl } from './chat-appearance'
import { PathRoot, ShowTerminal } from './context'
import { EndPane } from './end-pane-dialog'
import { LoopButton } from './loops/loop-button'
import type { PinnedMessage } from './pinned'
import { PaneFacts } from './session-parts'
import { Subbar, type View } from './subbar'
import { TerminalAppearanceControl } from './terminal-appearance'

// With xterm, which a chat alone does not need.
const Terminal = lazy(() => import('./terminal').then(m => ({ default: m.Terminal })))

type Props = {
  mid: string
  paneId: string
  found: Found
  /** Whether the place wants the terminal; a shell has nothing else to show. */
  terminal: boolean
  /** Focus the chat reply box when the chat view opens or becomes visible. */
  autoFocus?: boolean
  /** The message its chat was opened to answer. */
  pinned?: PinnedMessage | undefined
  onShow: (view: View) => void
  /** A reply is being written. */
  onDraft: () => void
  onEnded: () => void
  /** What the place adds to the bar. */
  actions?: ReactNode
}

export function SessionView({
  mid,
  paneId,
  found: { project, pane },
  terminal,
  autoFocus = false,
  pinned,
  onShow,
  onDraft,
  onEnded,
  actions,
}: Props) {
  const agent = 'session' in pane ? pane.session : undefined
  const ran = usePaneSession(mid, paneId, agent?.kind, agent?.status)
  const cwd = 'session' in pane ? (pane.session.cwd ?? project.path) : pane.shell.cwd
  // A pane just started is listed as a shell until its agent is made out.
  const shown: View = agent && !terminal ? 'chat' : 'terminal'
  // Only the toggle is a choice of view, remembered for the next opening; the chat's links to the
  // terminal are not.
  const isAgent = agent !== undefined
  const show = useCallback(
    (view: View) => {
      if (isAgent) rememberView(paneKey(mid, paneId), view === 'terminal')
      onShow(view)
    },
    [isAgent, mid, paneId, onShow],
  )
  const showTerminal = useCallback(() => onShow('terminal'), [onShow])
  // The terminal, once shown, stays attached behind the chat.
  const [attached, setAttached] = useState(shown === 'terminal')
  if (shown === 'terminal' && !attached) setAttached(true)
  const [via, setVia] = useState<Via>()
  const [ending, setEnding] = useState(false)
  const { roots } = useFilesRoots(project)
  const branch = roots.length ? (rootHolding(roots, cwd)?.root.branch ?? null) : undefined
  const shared = sharedWithMe(machineOf(useSpaceView().machines, mid))

  return (
    <ShowTerminal value={showTerminal}>
      <div className="flex h-full flex-col">
        <Subbar
          pane={pane}
          view={agent ? { shown, onShow: show } : undefined}
          tools={
            <>
              {shown === 'chat' ? <ChatAppearanceControl /> : <TerminalAppearanceControl />}
              {agent ? <LoopButton mid={mid} agent={agent} project={project.path} /> : null}
            </>
          }
          facts={
            <PaneFacts
              mid={mid}
              project={project}
              pane={pane}
              branch={branch}
              via={shown === 'terminal' ? via : 'calls'}
            />
          }
          onEnd={shared ? undefined : () => setEnding(true)}
          actions={actions}
        />
        <div className="relative min-h-0 flex-1">
          {agent ? (
            <div className={`absolute inset-0 ${shown === 'chat' ? '' : 'invisible'}`}>
              <Chat
                project={project}
                session={agent}
                ran={ran}
                pinned={pinned}
                onDraft={onDraft}
                autoFocus={autoFocus && shown === 'chat'}
              />
            </div>
          ) : null}
          {attached ? (
            <div className={`absolute inset-0 ${shown === 'terminal' ? '' : 'hidden'}`}>
              <Suspense>
                <PathRoot value={{ project, cwd }}>
                  <Terminal
                    mid={mid}
                    paneId={paneId}
                    machine={project.machine}
                    onVia={setVia}
                    shown={shown === 'terminal'}
                  />
                </PathRoot>
              </Suspense>
            </div>
          ) : null}
        </div>
      </div>
      <EndPane
        open={ending}
        onOpenChange={setEnding}
        mid={mid}
        paneId={paneId}
        name={agent?.name ?? paneId}
        machine={project.machine}
        path={project.display}
        agent={!!agent}
        onEnded={onEnded}
      />
    </ShowTerminal>
  )
}
