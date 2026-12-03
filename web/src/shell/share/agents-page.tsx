// What someone opening an agent share's link sees, with no space of their own: the agents shared,
// read live through the share's own space, and the one looked at, its chat and its terminal as the
// owner has them. Several are listed beside it, as the right column lists them; one is all the page.
// Someone with a space of their own here may also add the share to their Agents, staying on the page.

import { useState } from 'react'
import { useLocation } from 'react-router'
import { Button, buttonClass } from '../../components/button'
import { useI18n } from '../../core/i18n'
import { joinShare, useLocal } from '../../core/prefs'
import { ProvideSpace, useProjects, useSpaceView } from '../../core/space'
import { SessionView } from '../../features/session/session-view'
import { keyOfAgentsHash } from '../../model/agent-share'
import { lanes, locate, paneKey } from '../../model/projects'
import { LANES } from '../../model/roles'
import { useNow } from '../../utils/time'
import { AgentRow } from '../workbench/agent-row'
import { useShareSpace } from './share-page'

type Looked = { mid: string; paneId: string; terminal: boolean }

export function AgentsPage() {
  const t = useI18n()
  const key = keyOfAgentsHash(useLocation().hash)
  const space = useShareSpace(key)
  return (
    <div className="flex h-dvh flex-col bg-bg text-text">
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

function Shared({ shareKey }: { shareKey: string }) {
  const t = useI18n()
  const view = useSpaceView()
  const projects = useProjects()
  const now = useNow()
  const live = lanes(projects)
  const agents = LANES.flatMap(lane => live[lane])
  const [looked, setLooked] = useState<Looked>()
  // One taken back, or none looked at yet: the first of them.
  const current =
    agents.find(p => p.session.mid === looked?.mid && p.session.paneId === looked.paneId) ?? agents[0]
  const { mid = '', paneId = '' } = current?.session ?? {}
  const found = current && locate(projects, mid, paneId)
  if (!view.loaded) return <Notice title={t('shared.connecting')} />
  if (!view.machines.some(m => m.online)) return <Notice title={t('sharedWithMe.ended')} />
  if (!found) return <Notice title={t('sharedWithMe.none')} />
  const terminal = looked?.mid === mid && looked.paneId === paneId && looked.terminal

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
      actions={<Join shareKey={shareKey} />}
    />
  )
  if (agents.length === 1) return session
  return (
    <div className="flex min-h-0 flex-1">
      <nav
        aria-label={t('sharedAgents.list')}
        className="flex w-60 flex-none flex-col gap-1.5 overflow-auto border-r border-line bg-side px-1.5 py-2"
      >
        {agents.map(placed => {
          const { session: s } = placed
          return (
            <AgentRow
              key={paneKey(s.mid, s.paneId)}
              placed={placed}
              now={now}
              peeking={s.mid === mid && s.paneId === paneId}
              onOpen={inTerminal => setLooked({ mid: s.mid, paneId: s.paneId, terminal: !!inTerminal })}
            />
          )
        })}
      </nav>
      <main className="min-w-0 flex-1">{session}</main>
    </div>
  )
}

/** For someone with a space of their own: adds the share to their Agents, or opens them once it is. */
function Join({ shareKey }: { shareKey: string }) {
  const t = useI18n()
  const { key, sharesJoined } = useLocal()
  if (!key) return null
  return sharesJoined.includes(shareKey) ? (
    <a href="/" className={buttonClass('quiet', '', 'tiny')}>
      {t('sharedAgents.openAgents')}
    </a>
  ) : (
    <Button variant="quiet" size="tiny" onClick={() => joinShare(shareKey)}>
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
