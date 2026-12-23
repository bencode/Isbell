// A project's sessions in the second column: those open first, in herdr's order reversed (the
// last opened first, as each opens in a workspace of its own), kept in place as they work or wait;
// under them those that ran, by when they were last active, the months before as asked for. Plain
// shells live in a collapsible sticky tray at the bottom so the list stays focused on agents. Found
// by part of a name, of what they were asked, or of where they ran: a search reads every month.
// Each opens in a tab.

import { Clock, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type To, useNavigate } from 'react-router'
import { Button } from '../../components/button'
import { IconButton } from '../../components/icon-button'
import type { MenuItem } from '../../components/menu'
import { errorText, useI18n } from '../../core/i18n'
import { changeLoops, useLoops } from '../../core/loops'
import { rememberView, useLocal } from '../../core/prefs'
import { useSessionRecords } from '../../core/session-records'
import { useProjects, useSpace, useSpaceView } from '../../core/space'
import { useTabActions, useTabRoute } from '../../core/tabs'
import { useFilesRoots } from '../../core/worktrees'
import { EndPane } from '../../features/session/end-pane-dialog'
import { SessionRow } from '../../features/session/session-row'
import { SessionTime } from '../../features/session/session-time'
import { type FilesRoot, rootHolding } from '../../model/files/worktrees'
import { awayLoops, type Loop, loopOf } from '../../model/loops'
import { type Project, paneKey } from '../../model/projects'
import { matches, type SessionLine, sessionKey } from '../../model/sessions'
import { describeShell } from '../../model/shells'
import { machineOf } from '../../model/space'
import type { AgentStatus } from '../../model/state'
import { sessionTabId, withTerminal } from '../../model/tabs'
import { useNow } from '../../utils/time'
import { Group, SessionsHistory } from './sessions-history'
import { ShellsTray, useShellActivities } from './shells-tray'

const NOTE = 'm-3 text-[13px] text-muted'

/** An open agent pane as the list shows it. */
type Row = {
  id: string
  paneId: string
  /** An agent's kind, `?` while herdr has not made it out. */
  agent: string
  status?: AgentStatus
  name: string
  /** The role it took. */
  role?: string | undefined
  /** What you last asked it. */
  said?: string | undefined
  /** Its herdr name, said on hovering it. */
  herdrName?: string
  cwd: string
  words: string
  /** When it came to its status, or was last active. */
  at?: number
}

/** The project's agents as the list shows them, in herdr's order reversed; what each is about is the
 * title its agent gives its terminal, else what it was first asked. */
function agentRows(project: Project, recordOf: (paneId: string) => SessionLine | undefined): Row[] {
  return [...project.sessions].reverse().map((s): Row => {
    const record = recordOf(s.paneId)
    const busy = s.status === 'blocked' || s.status === 'working'
    // One standing by was last active when its record last changed, which a restart leaves be.
    const at = busy ? s.statusSince : (record?.updated ?? s.statusSince)
    const name = s.title ?? record?.first ?? s.name
    const said = record?.last ?? record?.first
    return {
      id: sessionTabId(s.mid, s.paneId),
      paneId: s.paneId,
      agent: s.kind ?? '?',
      // A finished session looked at stands by, as far as this list goes.
      status: s.status === 'done' && !s.unread ? 'idle' : s.status,
      name,
      role: s.role,
      said: said === name ? undefined : said,
      ...(s.herdrName ? { herdrName: s.herdrName } : {}),
      cwd: s.cwd ?? project.path,
      words: [name, s.herdrName ?? '', s.title ?? '', record?.first ?? '', record?.last ?? ''].join('\n'),
      at,
    }
  })
}

/** What EndPane needs to confirm closing either an agent pane or a running/unknown shell. */
type Ending = { id: string; paneId: string; name: string; agent: boolean; command?: string }

/** The branch of the worktree `cwd` is in, if not the project's own directory. */
function branchOf(roots: FilesRoot[], cwd: string) {
  const root = rootHolding(roots, cwd)?.root
  return root && !root.own ? (root.branch ?? undefined) : undefined
}

/** A scheduled message whose agent does not run: one of a name waits for it to run again, any other is
 * kept until removed, as it may have taken some writing. */
function AwayLoop({ mid, loop }: { mid: string; loop: Loop }) {
  const t = useI18n()
  const { openStream } = useSpace()
  const [failed, setFailed] = useState<string>()
  const remove = () => {
    setFailed(undefined)
    changeLoops(openStream, mid, loops => loops.filter(l => l.id !== loop.id)).catch((err: unknown) => {
      setFailed(errorText(t, err))
    })
  }
  return (
    <div>
      <div className="flex min-w-0 items-center gap-2 px-3.5 py-[3px] text-[13.5px] leading-5 text-faint">
        <Clock size={12} className="flex-none" />
        <span className="min-w-0 flex-1 truncate" title={loop.message}>
          {loop.message}
        </span>
        {loop.role && loop.enabled ? (
          <span className="max-w-[50%] flex-none truncate text-xs">
            {t('loop.awaits', { name: loop.role })}
          </span>
        ) : null}
        <IconButton label={t('loop.delete')} size="tiny" onClick={remove}>
          <Trash2 size={12} />
        </IconButton>
      </div>
      {failed ? <p className="m-0 px-3.5 pb-1 text-[12.5px] text-danger">{failed}</p> : null}
    </div>
  )
}

type PaneRowProps = {
  r: Row
  roots: FilesRoot[]
  now: number
  looping: boolean | undefined
  needle: string
  link: { shown: boolean; to: To; onKeep: () => void }
  onTerminal: () => void
  onEnd: () => void
}

function PaneRow({ r, roots, now, looping, needle, link, onTerminal, onEnd }: PaneRowProps) {
  const t = useI18n()
  const menu: MenuItem[] = [
    { label: t('sessions.inTerminal'), onClick: onTerminal },
    { label: t('sessions.end'), onClick: onEnd, danger: true },
  ]
  return (
    <SessionRow
      mark={{ agent: r.agent, status: r.status }}
      name={r.name}
      role={r.role}
      detail={r.said}
      branch={branchOf(roots, r.cwd)}
      // One that asks says so in words, under its name.
      time={
        r.at === undefined ? undefined : (
          <SessionTime status={r.status === 'blocked' ? undefined : r.status} at={r.at} now={now} />
        )
      }
      looping={looping}
      hint={r.herdrName}
      menu={menu}
      menuLabel={t('sessions.menu')}
      needle={needle}
      {...link}
    />
  )
}

export function SessionsPanel({ projectKey }: { projectKey: string }) {
  const t = useI18n()
  const projects = useProjects()
  const project = projects.find(p => p.key === projectKey)
  const { machines } = useSpaceView()
  const space = useSpace()
  const { able, loops } = useLoops(project?.mid ?? '')
  const { roots } = useFilesRoots(project)
  const records = useSessionRecords(project)
  const { shown, open: tabs } = useTabRoute()
  const { href, keep, close } = useTabActions()
  const navigate = useNavigate()
  const { terminalViews } = useLocal()
  const now = useNow()
  const [query, setQuery] = useState('')
  const [ending, setEnding] = useState<Ending>()
  const [shellsOpen, setShellsOpen] = useState(false)
  const [probeSeq, setProbeSeq] = useState(0)
  const needle = query.trim().toLowerCase()
  const { loadAll } = records
  useEffect(() => {
    if (needle) loadAll()
  }, [needle, loadAll])

  const plainShells = useMemo(() => {
    if (!project) return []
    const agentPanes = new Set(project.sessions.map(s => s.paneId))
    return project.shells.filter(s => !agentPanes.has(s.paneId))
  }, [project])
  const shellPaneIds = useMemo(() => plainShells.map(s => s.paneId), [plainShells])
  const capsMethods = useMemo(
    () => (project ? (machineOf(machines, project.mid)?.state.caps.methods ?? []) : []),
    [machines, project],
  )
  const { activities, applyProbe } = useShellActivities(
    project?.mid ?? '',
    shellPaneIds,
    project?.online ?? false,
    capsMethods,
    probeSeq,
  )

  if (!project) return <p className={NOTE}>{t('board.loading')}</p>

  const keyOfPane = new Map([...records.running].map(([key, paneId]) => [paneId, key]))
  const lines = new Map(records.history.map(s => [sessionKey(s), s]))
  const recordOf = (paneId: string) => {
    const key = keyOfPane.get(paneId)
    return key === undefined ? undefined : lines.get(key)
  }
  const found = (r: Row) => !needle || r.words.toLowerCase().includes(needle)
  const open = agentRows(project, recordOf).filter(found)
  const shellDisplays = plainShells.map(s => {
    const held = rootHolding(roots, s.cwd)?.root
    const basePath = held?.path ?? project.path
    const branch = held && !held.own ? (held.branch ?? undefined) : undefined
    return describeShell(s, basePath, branch, activities[s.paneId] ?? { state: 'unknown' })
  })
  const matchedShells = needle ? shellDisplays.filter(d => d.words.includes(needle)) : shellDisplays
  const history = records.history.filter(
    s => !records.running.has(sessionKey(s)) && (!needle || matches(s, needle)),
  )
  const row = (id: string, own?: string) => ({
    shown: id === shown,
    to: href(id, own),
    onKeep: () => keep(id),
  })
  const read = records.recent !== undefined
  const count = open.length + matchedShells.length + history.length
  const none = read && !count
  // Only herdr answering can say an agent is gone.
  const herdrKnows = machineOf(machines, project.mid)?.state.herdr.status === 'ready'
  const agents = projects.filter(p => p.mid === project.mid).flatMap(p => p.sessions)
  const away = able && herdrKnows && !needle ? awayLoops(loops, project.path, agents) : []
  // An agent's tab opens in the view it was last looked at in; one open shows as it was left.
  const viewKey = (r: Row) => paneKey(project.mid, r.paneId)
  const ownQuery = (r: Row) =>
    tabs.some(tab => tab.id === r.id) ? undefined : withTerminal('', terminalViews[viewKey(r)] === true)
  const openInTerminal = (r: Row) => {
    rememberView(viewKey(r), true)
    navigate(href(r.id, withTerminal('', true)))
  }
  const paneRow = (r: Row) => (
    <PaneRow
      key={r.id}
      r={r}
      roots={roots}
      now={now}
      looping={able && loopOf(loops, r)?.enabled}
      needle={needle}
      link={row(r.id, ownQuery(r))}
      onTerminal={() => openInTerminal(r)}
      onEnd={() => setEnding({ id: r.id, paneId: r.paneId, name: r.name, agent: true })}
    />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-bg">
      <div className="flex-none px-2.5 pt-2.5 pb-1.5">
        <label className="flex h-[30px] items-center gap-1.5 rounded-md border border-line bg-raised px-2 focus-within:border-accent">
          <Search size={13} className="flex-none text-faint" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') setQuery('')
            }}
            placeholder={t('sessions.search')}
            aria-label={t('sessions.search')}
            className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('sessions.clear')}
              title={t('sessions.clear')}
              className="flex-none cursor-pointer border-0 bg-transparent p-0 text-faint hover:text-text"
            >
              <X size={13} />
            </button>
          ) : null}
        </label>
        {needle && count && !records.busy ? (
          <p className="m-0 px-1 pt-1 text-[11.5px] text-faint">{t('sessions.found', { n: count })}</p>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-2">
        {records.error ? (
          <p className="m-2 text-[12.5px] text-danger">
            {t('sessions.failed', { msg: errorText(t, records.error) })}
          </p>
        ) : null}
        {open.length ? (
          <Group title={t('sessions.open')} count={open.length}>
            {open.map(paneRow)}
          </Group>
        ) : null}
        {away.length ? (
          <Group title={t('sessions.awayLoops')} count={away.length}>
            {away.map(loop => (
              <AwayLoop key={loop.id} mid={project.mid} loop={loop} />
            ))}
          </Group>
        ) : null}
        <SessionsHistory
          mid={project.mid}
          history={history}
          needle={needle}
          now={now}
          branchOf={cwd => branchOf(roots, cwd)}
          row={row}
        />
        {!read && !open.length && !records.error ? <p className={NOTE}>{t('sessions.loading')}</p> : null}
        {none && !records.more ? (
          <p className={NOTE}>{t(needle ? 'sessions.noMatch' : 'sessions.empty')}</p>
        ) : null}
        {records.more && !needle ? (
          <div className="flex justify-center pt-2">
            <Button size="small" disabled={records.busy} onClick={records.loadOlder}>
              {t('sessions.more')}
            </Button>
          </div>
        ) : null}
        {needle && records.busy ? <p className={NOTE}>{t('sessions.loading')}</p> : null}
      </div>
      <ShellsTray
        project={project}
        displays={shellDisplays}
        matched={matchedShells}
        needle={needle}
        shown={shown}
        capsMethods={capsMethods}
        expanded={shellsOpen}
        onToggleExpanded={next => {
          setShellsOpen(next)
          if (next) setProbeSeq(n => n + 1)
        }}
        onFreshProbe={applyProbe}
        rowLink={row}
        onCloseTab={close}
        onEndRunning={(shell, name, command) =>
          setEnding({
            id: sessionTabId(shell.mid, shell.paneId),
            paneId: shell.paneId,
            name,
            agent: false,
            ...(command ? { command } : {}),
          })
        }
      />
      {ending ? (
        <EndPane
          open
          onOpenChange={keepOpen => {
            if (!keepOpen) setEnding(undefined)
          }}
          mid={project.mid}
          paneId={ending.paneId}
          name={ending.name}
          machine={project.machine}
          path={project.display}
          agent={ending.agent}
          command={ending.command}
          onEnded={() => {
            close(ending.id, shown === ending.id)
            if (!ending.agent) void space.refreshShells(project.mid)
            setEnding(undefined)
          }}
        />
      ) : null}
    </div>
  )
}
