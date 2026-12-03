// An agent share's page on a phone, as the phone's own pages are: the agents shared as cards, and the
// one opened from them, its chat or its terminal, with the way back to them; one shared is all the
// page. The one opened is in the address, for back to go to the list.

import { Ellipsis } from 'lucide-react'
import { useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { DropdownMenu } from '../../components/menu'
import { Segmented } from '../../components/segmented'
import { StatusDot } from '../../components/status-dot'
import { useI18n } from '../../core/i18n'
import type { View } from '../../features/session/subbar'
import {
  type Found,
  locate,
  type Placed,
  paneKey,
  placedTitle,
  placedWhere,
  type Session,
} from '../../model/projects'
import { showsTerminal, withTerminal } from '../../model/tabs'
import { useNow } from '../../utils/time'
import { BackButton, PhoneBar, TAP } from '../mobile/bar'
import { AgentCard } from '../mobile/card'
import { PhonePanes } from '../mobile/session'
import type { Shown } from './agents-page'

const OPENED = 'agent'

const openedKey = (session: Session) => paneKey(session.mid, session.paneId)

export function PhoneShared({ agents, projects, joining }: Shown) {
  const navigate = useNavigate()
  const { search, hash } = useLocation()
  const opened = new URLSearchParams(search).get(OPENED)
  const only = agents.length === 1 ? agents[0] : undefined
  // The only one is in the address too, to stay open once another is shared.
  const onlyKey = only && openedKey(only.session)
  useEffect(() => {
    if (!onlyKey || opened === onlyKey) return
    const params = new URLSearchParams(search)
    params.set(OPENED, onlyKey)
    void navigate({ search: params.toString(), hash }, { replace: true })
  }, [onlyKey, opened, search, hash, navigate])
  // One taken back since it was opened leaves the list.
  const placed = only ?? agents.find(p => openedKey(p.session) === opened)
  if (!placed) return <List agents={agents} />
  const found = locate(projects, placed.session.mid, placed.session.paneId)
  return found ? (
    <Looking key={openedKey(placed.session)} placed={placed} found={found} joining={joining} back={!only} />
  ) : null
}

function List({ agents }: { agents: Placed[] }) {
  const t = useI18n()
  const now = useNow()
  const { hash } = useLocation()
  const hrefOf = (session: Session, terminal: boolean) => ({
    search: withTerminal(new URLSearchParams({ [OPENED]: openedKey(session) }).toString(), terminal),
    hash,
  })
  return (
    <>
      <PhoneBar>
        <b className="min-w-0 flex-1 truncate px-2.5 text-[16px] font-semibold">{t('sharedAgents.list')}</b>
      </PhoneBar>
      <main className="flex flex-col gap-2.5 px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        {agents.map(placed => (
          <AgentCard key={openedKey(placed.session)} agent={{ placed }} now={now} hrefOf={hrefOf} />
        ))}
      </main>
    </>
  )
}

type LookingProps = Pick<Shown, 'joining'> & {
  placed: Placed
  found: Found
  /** Whether there is a list to go back to. */
  back: boolean
}

function Looking({ placed, found, joining, back }: LookingProps) {
  const t = useI18n()
  const navigate = useNavigate()
  const { search, hash } = useLocation()
  const { session } = placed
  const shown: View = showsTerminal(search) ? 'terminal' : 'chat'
  // In place, so that back still goes to the list.
  const show = useCallback(
    (view: View) => navigate({ search: withTerminal(search, view === 'terminal'), hash }, { replace: true }),
    [navigate, search, hash],
  )
  const showTerminal = useCallback(() => show('terminal'), [show])
  // Opened straight, from a link to it, the list is not behind it.
  const toList = () => {
    if (window.history.state?.idx > 0) void navigate(-1)
    else void navigate({ search: '', hash }, { replace: true })
  }

  const bar = (
    <PhoneBar>
      {back ? <BackButton onClick={toList} /> : <span className="w-2.5 flex-none" />}
      <div className="min-w-0 flex-1">
        <b className="block truncate text-[14.5px] leading-tight font-semibold">{placedTitle(placed)}</b>
        <span className="flex min-w-0 items-center gap-[5px] text-[11.5px] leading-tight text-faint">
          <StatusDot status={session.status} />
          <span className="min-w-0 truncate">{placedWhere(placed)}</span>
        </span>
      </div>
      <Segmented
        label={t('session.view')}
        value={shown}
        onChange={show}
        segments={[
          { value: 'chat', label: t('session.chat') },
          { value: 'terminal', label: t('session.terminal') },
        ]}
      />
      {joining ? (
        <DropdownMenu
          trigger={
            <button type="button" aria-label={t('mobile.more')} className={TAP}>
              <Ellipsis size={20} />
            </button>
          }
          items={[
            joining.joined
              ? { label: t('sharedAgents.openAgents'), onClick: () => window.location.assign('/') }
              : { label: t('sharedAgents.join'), onClick: joining.join },
          ]}
        />
      ) : null}
    </PhoneBar>
  )
  return (
    <PhonePanes
      mid={session.mid}
      paneId={session.paneId}
      found={found}
      shown={shown}
      showTerminal={showTerminal}
      chatBar={bar}
      terminalBar={bar}
      onVia={() => undefined}
    />
  )
}
