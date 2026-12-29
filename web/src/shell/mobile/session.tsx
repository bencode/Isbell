// A session's page on a phone: the bar that names it and switches between its chat, which scrolls
// with the page, and its terminal, which is laid over it and attached only while shown. Opened from a
// message, the chat has it pinned under the bar.

import { Ellipsis } from 'lucide-react'
import {
  Activity,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Modal } from '../../components/dialog'
import { DropdownMenu } from '../../components/menu'
import { RoleAvatar } from '../../components/role-avatar'
import { Segmented } from '../../components/segmented'
import { StatusDot } from '../../components/status-dot'
import { useI18n } from '../../core/i18n'
import { filesRootOf } from '../../core/prefs'
import { usePaneSession } from '../../core/session-records'
import { useFilesRoots } from '../../core/worktrees'
import { PathRoot, ShowTerminal } from '../../features/session/context'
import { EndPane } from '../../features/session/end-pane-dialog'
import { Pinned, usePinned } from '../../features/session/pinned'
import { PaneFacts } from '../../features/session/session-parts'
import type { View } from '../../features/session/subbar'
import { useFoundPane } from '../../features/session/use-found-pane'
import { rootHolding } from '../../model/files/worktrees'
import { type Found, placedWhere } from '../../model/projects'
import type { Via } from '../../model/space'
import { showsTerminal, withTerminal } from '../../model/tabs'
import { PIN, projectFilesHref } from '../../utils/hrefs'
import { Loading } from '../loading'
import { BackButton, PhoneBar, TAP } from './bar'
import { PhoneChat } from './chat'

// With xterm, which a chat alone does not need.
const PhoneTerminal = lazy(() => import('./terminal').then(m => ({ default: m.PhoneTerminal })))

export function PhoneSession() {
  const t = useI18n()
  const { mid = '', '*': paneId = '' } = useParams()
  const { found, waiting } = useFoundPane(mid, paneId)
  const { search } = useLocation()
  // Just started it is listed as a shell until its agent is made out, and it is the agent that was
  // asked for, not that shell's terminal.
  const starting = !!found && !('session' in found.pane) && new URLSearchParams(search).get('from') === 'new'
  // Not made out in time, it is a shell after all: its terminal says why.
  const [late, setLate] = useState<string>()
  useEffect(() => {
    if (!starting) return
    const timer = setTimeout(() => setLate(paneId), 30_000)
    return () => clearTimeout(timer)
  }, [starting, paneId])
  if (found && (!starting || late === paneId))
    return <Opened key={`${mid}/${paneId}`} mid={mid} paneId={paneId} found={found} />
  return (
    <>
      <PhoneBar>
        <BackButton />
      </PhoneBar>
      <p className="m-0 p-4 text-muted">{t(waiting || starting ? 'board.loading' : 'session.gone')}</p>
    </>
  )
}

function Opened({ mid, paneId, found }: { mid: string; paneId: string; found: Found }) {
  const t = useI18n()
  const navigate = useNavigate()
  const { search } = useLocation()
  const { project, pane } = found
  const agent = 'session' in pane ? pane.session : undefined
  const placed = agent && { session: agent, project }
  // A pane just started is listed as a shell until its agent is made out.
  const shown: View = agent && !showsTerminal(search) ? 'chat' : 'terminal'
  // In place, so that back still leaves the session.
  const show = useCallback(
    (view: View) => navigate({ search: withTerminal(search, view === 'terminal') }, { replace: true }),
    [navigate, search],
  )
  const showTerminal = useCallback(() => show('terminal'), [show])
  // Consume the `?from=` navigation marker on arrival; blocked sessions stay in chat where the
  // asking dock now answers prompts inline.
  useLayoutEffect(() => {
    const params = new URLSearchParams(search)
    if (!params.has('from')) return
    params.delete('from')
    navigate({ search: params.toString() }, { replace: true })
  }, [search, navigate])
  // Where the agent works, which may be another of the project's worktrees.
  const { roots } = useFilesRoots(project)
  const cwd = ('session' in pane ? pane.session.cwd : pane.shell.cwd) ?? project.path
  const heldRoot = rootHolding(roots, cwd)?.root
  const branch = roots.length ? (heldRoot?.branch ?? null) : undefined
  const [info, setInfo] = useState(false)
  const [ending, setEnding] = useState(false)
  const [via, setVia] = useState<Via>()
  const pinned = usePinned(mid, Number(new URLSearchParams(search).get(PIN)))
  const unpin = () => {
    const params = new URLSearchParams(search)
    params.delete(PIN)
    navigate({ search: params.toString() }, { replace: true })
  }

  const barWith = (under?: ReactNode) => (
    <PhoneBar under={under}>
      <BackButton />
      {agent?.role ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 [--row:var(--bg)]">
          <RoleAvatar name={agent.role} status={agent.status} />
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[14.5px] leading-tight font-semibold">{agent.role}</b>
            <span className="block truncate text-[11.5px] leading-tight text-faint">{found.name}</span>
          </div>
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[14.5px] leading-tight font-semibold">{found.name}</b>
          <span className="flex min-w-0 items-center gap-[5px] text-[11.5px] leading-tight text-faint">
            {agent ? <StatusDot status={agent.status} /> : null}
            <span className="min-w-0 truncate">{placed ? placedWhere(placed) : project.display}</span>
          </span>
        </div>
      )}
      {agent ? (
        <Segmented
          label={t('session.view')}
          value={shown}
          onChange={show}
          segments={[
            { value: 'chat', label: t('session.chat') },
            { value: 'terminal', label: t('session.terminal') },
          ]}
        />
      ) : null}
      <DropdownMenu
        trigger={
          <button type="button" aria-label={t('mobile.more')} className={TAP}>
            <Ellipsis size={20} />
          </button>
        }
        items={[
          {
            label: t('workbench.files'),
            onClick: () => navigate(projectFilesHref(filesRootOf(project.key))),
          },
          { label: t('session.info'), onClick: () => setInfo(true) },
          {
            label: t(agent ? 'end.confirm' : 'terminal.endConfirm'),
            onClick: () => setEnding(true),
            danger: true,
          },
        ]}
      />
    </PhoneBar>
  )

  return (
    <>
      <PhonePanes
        mid={mid}
        paneId={paneId}
        found={found}
        shown={shown}
        showTerminal={showTerminal}
        chatBar={barWith(pinned ? <Pinned key={pinned.id} message={pinned} onClose={unpin} /> : null)}
        about={pinned?.id}
        terminalBar={barWith()}
        onVia={setVia}
      />
      <Modal open={info} onOpenChange={setInfo} title={t('session.info')} closeLabel={t('close')}>
        {info ? (
          <PaneFacts
            mid={mid}
            project={project}
            pane={pane}
            branch={branch}
            via={shown === 'terminal' ? via : 'calls'}
          />
        ) : null}
      </Modal>
      <EndPane
        open={ending}
        onOpenChange={setEnding}
        mid={mid}
        paneId={paneId}
        name={agent?.name ?? paneId}
        machine={project.machine}
        path={project.display}
        agent={!!agent}
        onEnded={() => navigate('/', { replace: true })}
      />
    </>
  )
}

type PanesProps = {
  mid: string
  paneId: string
  found: Found
  shown: View
  showTerminal: () => void
  chatBar: ReactNode
  terminalBar: ReactNode
  /** The message pinned over the chat, by its number. */
  about?: number | undefined
  onVia: (via: Via | undefined) => void
}

/** A session's chat and its terminal on a phone, wherever it is looked at: the terminal laid over the
 * page while shown, the chat kept behind it. The place gives the bars over them. */
export function PhonePanes({
  mid,
  paneId,
  found,
  shown,
  showTerminal,
  chatBar,
  terminalBar,
  about,
  onVia,
}: PanesProps) {
  const { project, pane } = found
  const agent = 'session' in pane ? pane.session : undefined
  const ran = usePaneSession(mid, paneId, agent?.kind, agent?.status)
  const cwd = ('session' in pane ? pane.session.cwd : pane.shell.cwd) ?? project.path
  return (
    <ShowTerminal value={showTerminal}>
      {shown === 'terminal' ? (
        <Suspense fallback={<Loading />}>
          <PathRoot value={{ project, cwd }}>
            <PhoneTerminal
              bar={terminalBar}
              mid={mid}
              paneId={paneId}
              machine={project.machine}
              onVia={onVia}
            />
          </PathRoot>
        </Suspense>
      ) : null}
      {/* Kept behind the terminal: a reply half written, what was just sent, and its place. */}
      {agent ? (
        <Activity mode={shown === 'chat' ? 'visible' : 'hidden'}>
          <div className="flex min-h-dvh flex-col">
            {chatBar}
            <PhoneChat project={project} session={agent} ran={ran} about={about} />
          </div>
        </Activity>
      ) : null}
    </ShowTerminal>
  )
}
