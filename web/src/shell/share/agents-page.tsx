// What someone opening an agent share's link sees, with no space of their own: the agents shared,
// read live through the share's own space, and the one looked at, its chat and its terminal as the
// owner has them. Several are listed beside it, as the right column lists them; one is all the page.
// On a phone, as its own pages are: the list, and the one opened from it. Someone with a space of
// their own here may also add the share to their Agents, staying on the page.

import { useState } from 'react'
import { useLocation } from 'react-router'
import { Button, buttonClass } from '../../components/button'
import { useI18n } from '../../core/i18n'
import { joinShare, useLocal } from '../../core/prefs'
import { ProvideSpace, useProjects, useSpaceView } from '../../core/space'
import { SessionView } from '../../features/session/session-view'
import { keyOfAgentsHash } from '../../model/agent-share'
import { lanes, locate, openedOrder, type Placed, type Project, paneKey } from '../../model/projects'
import { LANES } from '../../model/roles'
import { PHONE } from '../../utils/phone'
import { useNow } from '../../utils/time'
import { AgentRow } from '../workbench/agent-row'
import { AgentsCard } from '../workbench/agents-card'
import { PhoneShared } from './agents-phone'
import { useShareSpace } from './share-page'

// Lets the phone's styles in styles.css apply, as the app does.
if (PHONE) document.documentElement.dataset.shell = 'phone'

type Looked = { mid: string; paneId: string; terminal: boolean }

export function AgentsPage() {
  const t = useI18n()
  const key = keyOfAgentsHash(useLocation().hash)
  const space = useShareSpace(key)
  return (
    <div className={`flex flex-col bg-bg text-text ${PHONE ? 'min-h-dvh' : 'h-dvh'}`}>
      {!key || space === null ? (
        <Notice title={t('sharedAgents.invalid')} />
      ) : space ? (
        <ProvideSpace space={space}>
          <Shared shareKey={key} />
        </ProvideSpace>
      ) : (
        <Notice title={t('shared.connecting')} />
      )}
    </div>
  )
}

/** For someone with a space of their own: whether the share is in their Agents, and the way to add
 * it; for anyone else, nothing. */
type Joining = { joined: boolean; join: () => void } | undefined

/** The agents shared, in the order the right column has them. */
export type Shown = { agents: Placed[]; projects: Project[]; joining: Joining }

function Shared({ shareKey }: { shareKey: string }) {
  const t = useI18n()
  const view = useSpaceView()
  const projects = useProjects()
  const agents = openedOrder(projects)
  const { key, sharesJoined } = useLocal()
  const joining = key
    ? { joined: sharesJoined.includes(shareKey), join: () => joinShare(shareKey) }
    : undefined
  if (!view.loaded) return <Notice title={t('shared.connecting')} />
  if (!view.machines.some(m => m.online)) return <Notice title={t('sharedWithMe.ended')} />
  if (!agents.length) return <Notice title={t('sharedWithMe.none')} />
  const shown = { agents, projects, joining }
  return PHONE ? <PhoneShared {...shown} /> : <Desk {...shown} />
}

function Desk({ agents, projects, joining }: Shown) {
  const t = useI18n()
  const now = useNow()
  const [looked, setLooked] = useState<Looked>()
  // One taken back, or none looked at yet: the most urgent of them, which then stays,
  // however they stand.
  const kept = agents.find(p => p.session.mid === looked?.mid && p.session.paneId === looked.paneId)
  const live = lanes(projects)
  const { mid = '', paneId = '' } = (kept ?? LANES.flatMap(lane => live[lane])[0])?.session ?? {}
  if (!kept && agents.length) setLooked({ mid, paneId, terminal: false })
  const found = locate(projects, mid, paneId)
  if (!found) return null
  const terminal = kept !== undefined && looked?.terminal === true

  const session = (
    <SessionView
      key={paneKey(mid, paneId)}
      mid={mid}
      paneId={paneId}
      found={found}
      terminal={terminal}
      onShow={shown => setLooked({ mid, paneId, terminal: shown === 'terminal' })}
      onDraft={() => undefined}
      onEnded={() => setLooked(undefined)}
      actions={joining ? <Join joining={joining} /> : undefined}
    />
  )
  if (agents.length === 1) return session
  return (
    <div className="flex min-h-0 flex-1">
      <nav
        aria-label={t('sharedAgents.list')}
        className="@container flex w-60 flex-none flex-col overflow-auto border-r border-line bg-side px-1.5 py-2"
      >
        <AgentsCard
          teams={agents.map(placed => {
            const { session: s } = placed
            return {
              key: paneKey(s.mid, s.paneId),
              node: (
                <AgentRow
                  placed={placed}
                  now={now}
                  peeking={s.mid === mid && s.paneId === paneId}
                  onOpen={inTerminal => setLooked({ mid: s.mid, paneId: s.paneId, terminal: !!inTerminal })}
                />
              ),
            }
          })}
        />
      </nav>
      <main className="min-w-0 flex-1">{session}</main>
    </div>
  )
}

function Join({ joining }: { joining: NonNullable<Joining> }) {
  const t = useI18n()
  return joining.joined ? (
    <a href="/" className={buttonClass('quiet', '', 'tiny')}>
      {t('sharedAgents.openAgents')}
    </a>
  ) : (
    <Button variant="quiet" size="tiny" onClick={joining.join}>
      {t('sharedAgents.join')}
    </Button>
  )
}

function Notice({ title }: { title: string }) {
  return (
    <main className="flex flex-1 items-center justify-center p-4 text-center">
      <b className="text-[15px] font-semibold">{title}</b>
    </main>
  )
}
