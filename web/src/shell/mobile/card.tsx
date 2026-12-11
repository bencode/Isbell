// An agent on the phone's Agents tab: a card by its role's name, with the task it does, or by its
// title, with where it runs; how it stands is on the right, not on its face. A team's card has those
// reporting to its lead on a line down from it. The whole card opens the agent, a member's row that
// member; one that asks can go straight to its terminal.

import { SquareTerminal } from 'lucide-react'
import { Link, type To } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { StateTime } from '../../features/session/session-time'
import { placedKey, placedWhere, type Session } from '../../model/projects'
import { sessionHref } from '../../utils/hrefs'
import { type Named, RoleRow, TaskText, useNameOf } from './agent-rows'

type CardProps = {
  agent: Named
  now: number
  members?: Named[]
  /** Where it opens, in its chat or its terminal: its session's page, unless the place says. */
  hrefOf?: (session: Session, terminal: boolean) => To
}

const sessionPage = (session: Session, terminal: boolean) =>
  sessionHref(session.mid, session.paneId, terminal)

const MEMBER = 'h-10 pr-3 pl-2.5 active:bg-press'
const COVER = "after:absolute after:inset-0 after:content-['']"
const TITLE = 'min-w-0 truncate text-[15px] leading-snug font-semibold no-underline'

export function AgentCard({ agent, now, members = [], hrefOf = sessionPage }: CardProps) {
  const t = useI18n()
  const { session } = agent.placed
  const name = useNameOf(agent)
  const blocked = session.status === 'blocked'
  const line = blocked ? (
    <span className="font-medium text-warn">{t('active.waits')}</span>
  ) : agent.role ? (
    agent.doing && <TaskText doing={agent.doing} />
  ) : (
    <span className="text-[12px] text-faint">{placedWhere(agent.placed)}</span>
  )
  return (
    <article
      className={`relative flex flex-col rounded-2xl border active:border-line-strong ${blocked ? 'border-ask-line bg-ask' : 'border-line bg-raised'}`}
    >
      <div className="flex min-w-0 items-start gap-2.5 px-3 pt-2.5 pb-2.5">
        <RoleAvatar name={name} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          {/* As tall as its face, the two centred on one line. */}
          <div className="flex min-h-[30px] min-w-0 items-center gap-1.5">
            <Link to={hrefOf(session, false)} className={`${TITLE} text-text ${COVER}`}>
              {name}
            </Link>
            {members.length ? (
              <span className="flex-none rounded-[5px] bg-accent-soft px-[5px] text-[10px] leading-4 font-semibold tracking-wide text-accent uppercase">
                {t('mobile.lead')}
              </span>
            ) : null}
            <span className="ml-auto flex flex-none pl-1">
              <StateTime session={session} now={now} />
            </span>
          </div>
          {line ? (
            <p className="m-0 line-clamp-2 text-[13px] text-muted [overflow-wrap:anywhere]">{line}</p>
          ) : null}
        </div>
      </div>
      {blocked ? (
        <Link
          to={hrefOf(session, true)}
          className="relative z-[1] mx-3 mb-3 flex h-11 items-center justify-center gap-[7px] rounded-[10px] border border-ask-line bg-raised text-[14.5px] font-semibold text-text no-underline active:bg-hover"
        >
          <SquareTerminal size={16} />
          {t('active.answer')}
        </Link>
      ) : null}
      {members.length ? (
        <div className="relative z-[1] flex flex-col border-t border-line py-1 pl-[26px]">
          <div className="flex flex-col border-l border-line-strong">
            {members.map(m => (
              <RoleRow key={placedKey(m.placed)} member={m} now={now} look={MEMBER} />
            ))}
          </div>
        </div>
      ) : null}
    </article>
  )
}
