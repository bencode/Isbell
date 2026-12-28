// A session's chat on a phone, scrolling with the page, with the reply stuck to the bottom of the
// screen; while the agent asks, the live terminal prompt and its actions sit there instead.

import type { Ran } from '../../core/session-records'
import { AskingBanner } from '../../features/session/asking'
import { ToEndButton } from '../../features/session/chat'
import { ComposerStatus, ContextUse } from '../../features/session/composer-status'
import { ModelPanel } from '../../features/session/model-panel'
import { SessionBody, useSession } from '../../features/session/session-parts'
import type { Project, Session } from '../../model/projects'
import { PhoneComposer } from './composer'
import { usePageChat } from './page-chat'

export function PhoneChat({
  project,
  session,
  ran,
  about,
}: {
  project: Project
  session: Session
  ran: Ran | undefined
  /** The message pinned over it, by its number. */
  about: number | undefined
}) {
  const { mid, paneId } = session
  const state = useSession(mid, paneId, session, project, ran)
  const { log, models } = state
  const asking = state.asks
  const { follow, earlier } = usePageChat(log, asking)
  const { footer, unread, stepping, stuck, step } = state.footer
  const model = log.turns?.at(-1)?.model

  return (
    <>
      <main className="min-w-0 flex-1 px-4 pt-4 text-[15px] leading-[1.55]">
        <SessionBody
          mid={mid}
          paneId={paneId}
          project={project}
          session={session}
          state={{ ...state, log: { ...log, earlier } }}
          pending={follow.pending}
          asksInDock
        />
      </main>
      <div
        className={`sticky bottom-0 z-10 border-t pb-[calc(env(safe-area-inset-bottom)+8px)] ${asking ? 'border-ask-line bg-ask px-3.5 pt-3' : 'border-line bg-bg px-2.5 pt-2'}`}
      >
        {follow.unseen ? <ToEndButton onClick={follow.toEnd} className="bottom-full mb-2" /> : null}
        {asking ? (
          <AskingBanner
            mid={mid}
            paneId={paneId}
            name={session.name}
            statusSince={session.statusSince}
            variant="dock"
            {...(log.ask ? { ask: log.ask } : {})}
          />
        ) : null}
        {/* Hidden, not gone, so that a reply half written is still there once the agent is answered. */}
        <div className={asking ? 'hidden' : 'relative'}>
          <ModelPanel kind={session.kind} state={models} large />
          <PhoneComposer
            mid={mid}
            paneId={paneId}
            kind={session.kind}
            project={project.path}
            cwd={session.cwd ?? project.path}
            self={session.role}
            machine={project.machine}
            stoppable={session.status === 'working'}
            onSent={follow.onSent}
            onModel={models.open}
            held={models.holds}
            about={about}
            status={
              footer || unread || model ? (
                <>
                  <ComposerStatus
                    status={session.status}
                    footer={footer}
                    unread={unread}
                    model={model}
                    stepping={stepping}
                    held={models.holds}
                    stuck={stuck}
                    onStep={step}
                    onModel={models.can ? models.open : undefined}
                  />
                  <span className="flex-1" />
                  {footer?.context ? <ContextUse {...footer.context} /> : null}
                </>
              ) : undefined
            }
          />
        </div>
      </div>
    </>
  )
}
