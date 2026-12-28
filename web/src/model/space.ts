// What this client knows of its space, as an external store: each machine's latest state and
// whether it is online (pushed by the relay), each machine's plain shells (pulled from herdr,
// since machine state only lists agents), and the projects it lists and its recorded sessions ran
// in (read from the machine's files).

import { sharedWithMe } from './agent-share'
import { type ConnStatus, connect } from './connection'
import { type DirectLink, openDirect, type Path } from './direct'
import { wirePaths } from './files/paths'
import { read, writeText } from './files/remote'
import { repoRootOf } from './files/repo'
import { type Caller, panes as fetchPanes, type Run, type Shell } from './herdr'
import type { Identity } from './identity'
import type { LinkNote } from './link-log'
import { type ProjectConfig, projectsPath, readProjects, serializeProjects } from './project-config'
import { dirKey, type Repos } from './projects'
import { parseRoots, type Roots, rootsPath } from './sessions'
import { isNewer, isWindows, type MachineState, readState } from './state'
import { CallError, type Opened, type StreamEvents, withRoom } from './streams'

export type MachineEntry = { state: MachineState; online: boolean }

/** The machine `mid` as the space last heard of it. */
export const machineOf = (machines: MachineEntry[], mid: string) =>
  machines.find(m => m.state.machine.id === mid)

/** How a stream reaches its machine. */
export type Via = 'relay' | Path

/** After a direct link fails, streams and calls to that machine use the relay this long before trying
 * again. */
const DIRECT_RETRY_MS = 5 * 60_000
/** Far above what years of projects take. */
const ROOTS_MAX = 1 << 20

/** Where this client stands with a machine's direct link. */
export type DirectStatus =
  /** Not tried yet, or the last failure is old enough to try again. */
  | { state: 'none' }
  /** The machine is offline, or its gateway cannot open one. */
  | { state: 'unsupported' }
  | { state: 'opening' }
  | { state: 'open'; link: DirectLink }
  /** `retryInMs` counts from when this status was read. */
  | { state: 'failed'; error: unknown; retryInMs: number }

export type SpaceView = {
  status: ConnStatus
  /** False until the first snapshot arrives. */
  loaded: boolean
  /** Ordered by name, then id. */
  machines: MachineEntry[]
  shells: Shell[]
  /** The task of each agent's pane, by machine id and pane id, where its terminal's title names one. */
  titles: Readonly<Record<string, Record<string, string>>>
  /** The session of each agent's pane, by machine id, then pane id. */
  runs: Readonly<Record<string, Record<string, Run>>>
  repos: Repos
  /** Directories, by `dirKey(mid, cwd)`, whose repository is still being looked up; until it is
   * found, each stands as a project of its own. */
  looking: ReadonlySet<string>
  /** Where each machine's recorded sessions ran, by machine id. */
  recorded: Readonly<Record<string, Roots>>
  /** What each machine lists as its projects, by machine id; none for a machine not read yet, or
   * whose gateway cannot be asked. The same object until one of them is read or written. */
  configs: Readonly<Record<string, ProjectConfig>>
  /** The machines whose shells have come since they came online. */
  shellsKnown: ReadonlySet<string>
  /** Whether some machine's shells, or what it lists and where its sessions ran, are still being
   * pulled for the first time since the snapshot. */
  pulling: boolean
}

/** Whether the projects are as they will stay: a project or pane not among them now is gone, not
 * still to come. */
export const projectsSettled = (view: SpaceView) => view.loaded && !view.pulling && !view.looking.size

/** A Windows machine's state, its paths in the form the web reads (`C:/x`). */
const wiredState = (state: MachineState | undefined) => (isWindows(state) ? wirePaths(state) : state)

export type Space = {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => SpaceView
  /** Calls machine `mid` over its direct link when one is open and takes pieces, else over the relay. */
  call: Caller
  /** Calls machine `mid` over the relay, even when its direct link is open. A machine takes what comes
   * over the relay in order, so its answer says all sent that way before has arrived. */
  relayCall: Caller
  openThenEnd: Caller
  /** Opens a stream on machine `mid`: over its direct link when one is open, else over the relay at
   * once, starting a link for the streams after it. `direct` takes an open link or fails. */
  openStream: (
    mid: string,
    m: string,
    p: unknown,
    timeoutMs: number,
    events: StreamEvents,
    transport?: 'auto' | 'direct',
  ) => Promise<Opened & { via: Via }>
  /** Read on demand; it is not part of the view, so it notifies no one. */
  directStatus: (mid: string) => DirectStatus
  /** Tells `heard` each time a direct link to machine `mid` opens; returns how to stop. */
  onDirect: (mid: string, heard: () => void) => () => void
  /** Where a call to machine `mid` goes now; read on demand, like `directStatus`. */
  callVia: (mid: string) => Via
  /** Pulls the shells of one machine, or of every online machine; true once each has listed them. */
  refreshShells: (mid?: string) => Promise<boolean>
  /** Reads again what the machines list where it could not be read: a machine with nothing new to
   * say would otherwise never be asked again. */
  refreshUnreadLists: () => void
  /** Changes what machine `mid` lists as its projects, from what its file says now (undefined for no
   * file), so that nothing edited there since it was read is lost. Refuses a file that cannot be
   * read. Nothing is written when `change` gives back undefined. */
  changeProjects: (
    mid: string,
    change: (paths: string[] | undefined) => string[] | undefined,
  ) => Promise<void>
  reconnectNow: () => void
  /** Drops the connection to the relay and dials anew, failing what is in flight on it. */
  redial: () => void
  close: () => void
}

/** `note` is told how its connection to the relay goes. */
export function createSpace(url: string, id: Identity, note?: LinkNote): Space {
  const machines = new Map<string, MachineEntry>()
  const shells = new Map<string, Shell[]>()
  const titles = new Map<string, Record<string, string>>()
  const runs = new Map<string, Record<string, Run>>()
  // A newer pull for a machine wins over a slower, older one.
  const pulls = new Map<string, number>()
  // The pull whose shells each machine shows: an older one that comes back later does not replace
  // them, and one that comes back first is shown until the newer one is.
  const taken = new Map<string, number>()
  // The repositories found for the directories reported, and the directories asked about, so each
  // is asked once.
  const repos = new Map<string, string>()
  const asked = new Set<string>()
  const looking = new Set<string>()
  // The machines whose first shells, after a snapshot, have not come yet.
  const pulling = new Set<string>()
  // Where each machine's recorded sessions ran; the machines whose files are read now, and those to
  // read once more after, as states can come faster than reads; the machines whose first read, after
  // a snapshot, has not come yet.
  const recorded = new Map<string, Roots>()
  const reads = new Set<string>()
  const again = new Set<string>()
  const reading = new Set<string>()
  // Read once a machine comes online, and kept while it is away; replaced, never changed.
  let configs: Readonly<Record<string, ProjectConfig>> = {}
  const shellsKnown = new Set<string>()
  const listeners = new Set<() => void>()
  // Per machine: the link being opened or open (undefined once an attempt failed), and the open one.
  const links = new Map<string, Promise<DirectLink | undefined>>()
  const direct = new Map<string, DirectLink>()
  const failures = new Map<string, { at: number; error: unknown }>()
  const directHeard = new Set<{ mid: string; heard: () => void }>()
  let status: ConnStatus = 'connecting'
  let loaded = false
  let view = build()

  function build(): SpaceView {
    return {
      status,
      loaded,
      machines: [...machines.values()].sort(
        (a, b) =>
          a.state.machine.name.localeCompare(b.state.machine.name) ||
          a.state.machine.id.localeCompare(b.state.machine.id),
      ),
      shells: [...shells.values()].flat(),
      titles: Object.fromEntries(titles),
      runs: Object.fromEntries(runs),
      repos: Object.fromEntries(repos),
      looking: new Set(looking),
      recorded: Object.fromEntries(recorded),
      configs,
      shellsKnown: new Set(shellsKnown),
      pulling: pulling.size > 0 || reading.size > 0,
    }
  }

  const changed = () => {
    view = build()
    for (const listener of listeners) listener()
  }

  // A share's machine shows the user only its agents shared: no shells, nor the files projects
  // are made of.
  const pullable = (mid: string) => {
    const m = machines.get(mid)
    return m?.online === true && m.state.herdr.status === 'ready' && !sharedWithMe(m)
  }

  const directable = (mid: string) => {
    const m = machines.get(mid)
    return m?.online === true && m.state.caps.methods.includes('isbell.rtc.offer')
  }

  /** The last failure, while it still keeps streams and calls on the relay. */
  const recentFailure = (mid: string) => {
    const failure = failures.get(mid)
    return failure && Date.now() - failure.at < DIRECT_RETRY_MS ? failure : undefined
  }

  const directTo = (mid: string): Promise<DirectLink | undefined> => {
    const known = links.get(mid)
    if (known) return known
    if (!directable(mid) || recentFailure(mid)) return Promise.resolve(undefined)
    const link = openDirect(conn.call, mid).then(
      opened => {
        direct.set(mid, opened)
        void opened.closed.then(() => {
          direct.delete(mid)
          links.delete(mid)
        })
        for (const h of [...directHeard]) if (h.mid === mid) h.heard()
        return opened
      },
      err => {
        links.delete(mid)
        failures.set(mid, { at: Date.now(), error: err })
        console.warn('no direct link; streams and calls use the relay', mid, err)
        return undefined
      },
    )
    links.set(mid, link)
    return link
  }

  /** The link calls to `mid` take: an open one that takes pieces, since without them an answer
   * too long for one message would end it. */
  const callLink = (mid: string) => {
    const link = direct.get(mid)
    return link?.pieces ? link : undefined
  }

  /** What machine `mid` says, its Windows paths in the form the web reads (`C:/x`). */
  const heard = <T>(mid: string, said: T) => (isWindows(machines.get(mid)?.state) ? wirePaths(said) : said)

  const call: Caller = async (mid, m, p, timeoutMs) => {
    const link = callLink(mid)
    if (link) return heard(mid, await link.call(m, p, timeoutMs))
    // Not waited for: it serves the calls after this one.
    void directTo(mid)
    return relayCall(mid, m, p, timeoutMs)
  }

  const relayCall: Caller = async (mid, m, p, timeoutMs) => heard(mid, await conn.call(mid, m, p, timeoutMs))

  const openThenEnd: Caller = async (mid, m, p, timeoutMs) =>
    heard(mid, await conn.openThenEnd(mid, m, p, timeoutMs))

  const openStream: Space['openStream'] = (mid, m, p, timeoutMs, events, transport = 'auto') => {
    // The link is picked at each try: the one before may be lost by then, and would never answer.
    const opening = async () => {
      const link = direct.get(mid)
      if (!link && transport === 'direct') throw new CallError('direct_failed', 'no direct link is open')
      // Not waited for: it serves the streams after this one.
      if (!link) void directTo(mid)
      const opened = link
        ? await link.open(m, p, timeoutMs, events)
        : await conn.open(mid, m, p, timeoutMs, events)
      const via: Via = link ? link.path : 'relay'
      return { ...opened, result: heard(mid, opened.result), via }
    }
    // One asked over the link alone has another way to fall back on: it does not wait for room.
    return transport === 'direct' ? opening() : withRoom(opening)
  }

  const directStatus = (mid: string): DirectStatus => {
    const open = direct.get(mid)
    if (open) return { state: 'open', link: open }
    if (links.has(mid)) return { state: 'opening' }
    const failure = recentFailure(mid)
    if (failure)
      return { state: 'failed', error: failure.error, retryInMs: failure.at + DIRECT_RETRY_MS - Date.now() }
    return directable(mid) ? { state: 'none' } : { state: 'unsupported' }
  }

  /** Asks machine `mid` which repository each directory it reports is in, once for each. */
  const findRepos = (mid: string) => {
    const m = machines.get(mid)
    if (!m?.online || !m.state.caps.methods.includes('isbell.file.list')) return
    const cwds = [...m.state.agents.map(a => a.cwd), ...(shells.get(mid) ?? []).map(s => s.cwd)]
    for (const cwd of new Set(cwds.filter((cwd): cwd is string => Boolean(cwd)))) {
      const key = dirKey(mid, cwd)
      if (asked.has(key)) continue
      asked.add(key)
      looking.add(key)
      repoRootOf(call, mid, cwd).then(
        root => {
          if (root) repos.set(key, root)
          looking.delete(key)
          changed()
        },
        (err: unknown) => {
          // Asked again on the next report; until then it stands as its own project.
          asked.delete(key)
          looking.delete(key)
          changed()
          console.warn('could not find the repository of', cwd, err)
        },
      )
    }
  }

  /** True once the machine's shells are listed as they were when it began, or as they were later. */
  const refreshOne = async (mid: string) => {
    if (!pullable(mid)) return false
    const seq = (pulls.get(mid) ?? 0) + 1
    pulls.set(mid, seq)
    try {
      const found = await fetchPanes(call, mid)
      if (seq < (taken.get(mid) ?? 0)) return true
      taken.set(mid, seq)
      shells.set(mid, found.shells)
      titles.set(mid, found.titles)
      runs.set(mid, found.runs)
      shellsKnown.add(mid)
      // Its shells' directories are being looked up before it stops counting as pulling.
      findRepos(mid)
      pulling.delete(mid)
      changed()
      return true
    } catch (err) {
      pulling.delete(mid)
      changed()
      console.warn('could not list shells', mid, err)
      return false
    }
  }

  const readable = (mid: string) => {
    const m = machines.get(mid)
    return m?.online === true && m.state.caps.methods.includes('isbell.file.read') && !sharedWithMe(m)
  }

  const setConfig = (mid: string, config: ProjectConfig) => {
    configs = { ...configs, [mid]: config }
  }

  /** Reads what machine `mid` lists, unless that is known; left unread, it is asked again next time. */
  const refreshConfig = async (mid: string) => {
    if (configs[mid]) return
    try {
      setConfig(mid, await readProjects(openStream, mid))
    } catch (err) {
      console.warn('could not read the projects listed', mid, err)
    }
  }

  /** Reads where machine `mid`'s recorded sessions ran: none where its hook never recorded one, or
   * its gateway takes no path under `~`. */
  const refreshRoots = async (mid: string) => {
    try {
      const found = await read(openStream, mid, rootsPath, ROOTS_MAX)
      if (found.bytes) recorded.set(mid, parseRoots(new TextDecoder().decode(found.bytes)))
      else console.warn('the sessions recorded are too many to list', mid, found.size)
    } catch (err) {
      if (err instanceof CallError && (err.code === 'not_found' || err.code === 'bad_request'))
        recorded.set(mid, {})
      // The last read stands, so the projects stay as they were.
      else console.warn('could not read where the sessions recorded ran', mid, err)
    }
  }

  /** Reads the files machine `mid`'s projects come from. Asked while a read is out, it reads once
   * more after. */
  const refreshFiles = async (mid: string) => {
    if (!readable(mid)) return
    if (reads.has(mid)) {
      again.add(mid)
      return
    }
    reads.add(mid)
    await Promise.all([refreshConfig(mid), refreshRoots(mid)])
    reads.delete(mid)
    reading.delete(mid)
    changed()
    if (again.delete(mid)) void refreshFiles(mid)
  }

  const refreshShells = async (mid?: string) => {
    const mids = mid ? [mid] : [...machines.keys()]
    return (await Promise.all(mids.map(refreshOne))).every(Boolean)
  }

  const conn = connect(url, id, {
    note,
    status: s => {
      status = s
      changed()
    },
    snapshot: entries => {
      machines.clear()
      shellsKnown.clear()
      configs = {}
      for (const entry of entries) {
        const state = wiredState(readState(entry.state))
        if (state) machines.set(state.machine.id, { state, online: entry.online })
      }
      for (const mid of shells.keys()) {
        if (machines.get(mid)?.online) continue
        shells.delete(mid)
        titles.delete(mid)
        runs.delete(mid)
      }
      loaded = true
      // What is still to be found out is known before anyone sees the space loaded.
      for (const mid of machines.keys()) {
        if (pullable(mid)) pulling.add(mid)
        if (readable(mid)) reading.add(mid)
        findRepos(mid)
      }
      changed()
      void refreshShells()
      for (const mid of machines.keys()) void refreshFiles(mid)
    },
    state: value => {
      const state = wiredState(readState(value))
      if (!state) return
      const mid = state.machine.id
      const old = machines.get(mid)
      if (old && !isNewer(state, old.state)) return
      if (old && state.boot > old.state.boot) {
        conn.failMachine(mid)
        direct.get(mid)?.close()
        // Its `closed` drops it only later, and the pull below must not go to the closed link.
        direct.delete(mid)
      }
      machines.set(mid, { state, online: old?.online ?? true })
      findRepos(mid)
      changed()
      void refreshOne(mid)
      // A session's turn that ends changes the state, and what it recorded.
      void refreshFiles(mid)
    },
    presence: (mid, online) => {
      const old = machines.get(mid)
      if (!old) return
      machines.set(mid, { ...old, online })
      if (!online) {
        shells.delete(mid)
        titles.delete(mid)
        runs.delete(mid)
        shellsKnown.delete(mid)
        direct.get(mid)?.close()
      } else configs = Object.fromEntries(Object.entries(configs).filter(([id]) => id !== mid))
      changed()
      if (online) {
        void refreshOne(mid)
        void refreshFiles(mid)
      }
    },
  })

  return {
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => view,
    call,
    callVia: mid => callLink(mid)?.path ?? 'relay',
    relayCall,
    openThenEnd,
    openStream,
    directStatus,
    onDirect: (mid, heard) => {
      const entry = { mid, heard }
      directHeard.add(entry)
      return () => directHeard.delete(entry)
    },
    refreshShells,
    refreshUnreadLists: () => {
      for (const mid of machines.keys())
        if (!configs[mid] && readable(mid)) void refreshConfig(mid).then(changed)
    },
    changeProjects: async (mid, change) => {
      const config = await readProjects(openStream, mid)
      setConfig(mid, config)
      changed()
      if (config.state === 'broken') throw new CallError('projects_broken', projectsPath)
      const paths = config.state === 'listed' ? config.paths : undefined
      const next = change(paths)
      if (!next) return
      try {
        await writeText(openStream, mid, projectsPath, serializeProjects(next))
      } catch (err) {
        if (!paths) {
          setConfig(mid, { state: 'unwritable' })
          changed()
        }
        throw err
      }
      setConfig(mid, { state: 'listed', paths: next })
      changed()
    },
    reconnectNow: conn.reconnectNow,
    redial: conn.redial,
    close: () => {
      for (const link of direct.values()) link.close()
      conn.close()
    },
  }
}
