// When a session in a list stands as it does, said the one way in every list: how long it has
// waited for you, how long it has worked (its dot says it works), or else how long since it was last
// active; the moment itself on pointing. A running agent's, where its face carries no status, can say
// it by marks.

import { useI18n } from '../../core/i18n'
import type { Session } from '../../model/projects'
import type { AgentStatus } from '../../model/state'
import { since } from '../../utils/time'

type Props = {
  /** A running agent's status; none for a session that ran. */
  status?: AgentStatus | undefined
  /** When it came to that status, or was last active. */
  at: number
  now: number
}

export function SessionTime({ status, at, now }: Props) {
  const t = useI18n()
  const base = 'flex-none font-mono text-[11.5px] tabular-nums'
  const moment = new Date(at).toLocaleString(t.locale)
  const d = since(at, now, t.locale)
  if (status === 'blocked')
    return (
      <span title={moment} className={`${base} font-semibold text-warn`}>
        {t('time.waiting', { d })}
      </span>
    )
  if (status === 'working')
    return (
      <span title={moment} className={`${base} text-accent`}>
        {d}
      </span>
    )
  return (
    <span title={moment} className={`${base} text-faint`}>
      {d}
    </span>
  )
}

const TIME = 'font-mono text-[11.5px] tabular-nums'

/** How long it has stood as it does: a spinner by it while it works, a dot while what it finished is
 * unseen; while it asks, as every list says it. Without `marks`, where its face carries its status,
 * the time alone, in the colour of how it stands, its right edge kept in line down a list. */
export function StateTime({
  session,
  now,
  marks = true,
}: {
  session: Session
  now: number
  marks?: boolean
}) {
  const t = useI18n()
  const d = since(session.statusSince, now, t.locale)
  if (!marks) {
    const { status, unread } = session
    const look =
      status === 'blocked'
        ? 'font-semibold text-warn'
        : status === 'working'
          ? 'text-accent'
          : status === 'done' && unread
            ? 'text-text'
            : 'text-faint'
    // Its look says it in colour alone, so in words on pointing.
    const title =
      status === 'working'
        ? t('time.working', { d })
        : status === 'done' && unread
          ? t('active.finished')
          : new Date(session.statusSince).toLocaleString(t.locale)
    return (
      <span
        title={title}
        className={`min-w-[3ch] flex-none text-right font-mono text-xs tabular-nums ${look}`}
      >
        {d}
      </span>
    )
  }
  if (session.status === 'working')
    return (
      <span title={t('time.working', { d })} className="inline-flex items-center gap-[5px]">
        <span
          aria-hidden
          className="size-2.5 animate-spin rounded-full border-[1.5px] border-accent/25 border-t-accent motion-reduce:animate-none"
        />
        <span className={`${TIME} text-accent`}>{d}</span>
      </span>
    )
  if (session.status === 'done' && session.unread)
    return (
      <span title={t('active.finished')} className="inline-flex items-center gap-[5px]">
        <span aria-hidden className="size-[7px] rounded-full bg-ok" />
        <span className={`${TIME} text-text`}>{d}</span>
      </span>
    )
  return <SessionTime status={session.status} at={session.statusSince} now={now} />
}
