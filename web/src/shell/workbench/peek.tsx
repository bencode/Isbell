// A session looked at without leaving the work on screen: a drawer over the workspace, showing it as
// its tab would. Who is looked at, and in which view, is in the address, in place: it goes with any
// address that leads elsewhere.

import { Dialog } from '@base-ui/react/dialog'
import { FolderPlus, Maximize2, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { IconButton } from '../../components/icon-button'
import { errorText, useI18n } from '../../core/i18n'
import { lastInTerminal, tabsOf } from '../../core/prefs'
import { useSharedSpaces, useSharedSpacesReady } from '../../core/shared-spaces'
import { ProvideSpace, useProjects, useSpace, useSpaceView } from '../../core/space'
import { usePinned } from '../../features/session/pinned'
import { type Found, locate, type Placed, type Project, paneKey, type Session } from '../../model/projects'
import { projectsSettled } from '../../model/space'
import {
  type Peek as Peeked,
  peekOf,
  restore,
  sessionTabId,
  showsTerminal,
  tabOf,
  withPeek,
} from '../../model/tabs'
import { MAC } from '../../utils/command-key'
import { COARSE } from '../../utils/phone'
import { isTab, sessionTabHref } from './tab-kinds'

const SMALL = { size: 14, strokeWidth: 1.5, absoluteStrokeWidth: true }
const OPEN_KEY = MAC ? '⌥↩' : 'Alt+Enter'

/** ⌥↩ (Alt+Enter) opens what is looked at in its tab, from anywhere in the drawer, the terminal too:
 * caught on the way down. The ⌥ let go after it is no tap of the voice key. */
function useOpenKey(open: () => void) {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    let held = false
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      held = true
      latest.current()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || !held) return
      held = false
      e.stopPropagation()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [])
}

/** One that asks opens where it is answered; the rest as they were last viewed. */
export const opensInTerminal = ({ mid, paneId, status }: Session) =>
  status === 'blocked' || lastInTerminal(paneKey(mid, paneId))

// It brings the terminal, which loads with the first session looked at.
const SessionView = lazy(() =>
  import('../../features/session/session-view').then(m => ({ default: m.SessionView })),
)

export function usePeek() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const go = useCallback(
    (to: Peeked | null) => navigate({ pathname, search: withPeek(search, to) }, { replace: true }),
    [navigate, pathname, search],
  )
  /** Looks at a session; the tab on screen keeps its view unless the terminal is asked for. One in
   * the share whose space has the sid `space` has no tab, and is always looked at here. */
  const open = ({ session: { mid, paneId }, project }: Placed, terminal?: boolean, space?: string) => {
    const view = terminal ?? lastInTerminal(paneKey(mid, paneId))
    if (space) go({ mid, paneId, terminal: view, space })
    else if (tabOf(search, isTab) !== sessionTabId(mid, paneId)) go({ mid, paneId, terminal: view })
    else if (terminal) navigate(sessionTabHref(project.key, mid, paneId, true), { replace: true })
    else if (peekOf(search)) go(null)
  }
  /** Looks at a session to answer `message` of its machine: at its chat, which has it pinned, also
   * over the session's own tab, which has none. */
  const answer = ({ session: { mid, paneId } }: Placed, message: number) =>
    go({ mid, paneId, terminal: false, message })
  /** Shows a session in its tab, opening one when it has none; one open keeps its view unless the
   * terminal is asked for. */
  const openTab = ({ session: { mid, paneId }, project }: Placed, terminal?: boolean) => {
    const id = sessionTabId(mid, paneId)
    const tab = restore(tabsOf(project.key), isTab).open.find(tab => tab.id === id)
    const kept = tab ? showsTerminal(tab.query ?? '') : lastInTerminal(paneKey(mid, paneId))
    navigate(sessionTabHref(project.key, mid, paneId, terminal || kept), {
      replace: tabOf(search, isTab) === id,
    })
  }
  return { peek: peekOf(search), search, go, open, answer, openTab }
}

/** A directory run in but not listed, made one of its machine's projects. */
function AddAsProject({ project: { mid, path } }: { project: Project }) {
  const t = useI18n()
  const space = useSpace()
  const [problem, setProblem] = useState<string>()
  if (problem)
    return (
      <span title={problem} className="max-w-40 truncate text-danger">
        {problem}
      </span>
    )
  const add = () =>
    space
      .changeProjects(mid, paths => (paths?.includes(path) ? undefined : [...(paths ?? []), path]))
      .catch((err: unknown) => {
        console.error('could not add a project', err)
        setProblem(errorText(t, err))
      })
  return (
    <IconButton label={t('peek.addProject')} size="small" onClick={() => void add()}>
      <FolderPlus {...SMALL} />
    </IconButton>
  )
}

function Looking({ peek, found, go }: { peek: Peeked; found: Found; go: (to: Peeked | null) => void }) {
  const t = useI18n()
  const navigate = useNavigate()
  const { mid, paneId } = peek
  // One shared with the user has no tab, and its machine none of the user's projects.
  const own = !peek.space
  const message = usePinned(mid, peek.message)
  const { message: _, ...unpinned } = peek
  const openTab = () => {
    if (own) navigate(sessionTabHref(found.project.key, mid, paneId, peek.terminal))
  }
  useOpenKey(openTab)
  const close = (
    <Dialog.Close
      render={
        <IconButton label={t('peek.close')} size="small">
          <X {...SMALL} />
        </IconButton>
      }
    />
  )
  return (
    <SessionView
      mid={mid}
      paneId={paneId}
      found={found}
      terminal={peek.terminal}
      autoFocus={!COARSE}
      pinned={message && { message, onClose: () => go(unpinned) }}
      onShow={view => go({ ...peek, terminal: view === 'terminal' })}
      // No tab here to keep for it.
      onDraft={() => undefined}
      onEnded={() => go(null)}
      actions={
        own ? (
          <>
            {found.project.configured ? null : <AddAsProject project={found.project} />}
            <IconButton label={`${t('peek.open')} (${OPEN_KEY})`} size="small" onClick={openTab}>
              <Maximize2 {...SMALL} />
            </IconButton>
            {close}
          </>
        ) : (
          close
        )
      }
    />
  )
}

/** `container`: the workspace, which it covers. One looked at in a share given to the user is seen
 * through the share's space; with the share gone, so is the drawer. */
export function Peek({ container }: { container: HTMLElement | null }) {
  const { peek, go } = usePeek()
  const shared = useSharedSpaces().find(s => s.sid === peek?.space)
  const ready = useSharedSpacesReady()
  const lost = !!peek?.space && ready && !shared
  useEffect(() => {
    if (lost) go(null)
  }, [lost, go])
  if (lost) return null
  const drawer = <Drawer container={container} peek={peek} go={go} />
  return shared ? <ProvideSpace space={shared.space}>{drawer}</ProvideSpace> : drawer
}

function Drawer({
  container,
  peek,
  go,
}: {
  container: HTMLElement | null
  peek: Peeked | null
  go: (to: Peeked | null) => void
}) {
  const t = useI18n()
  const popup = useRef<HTMLDivElement>(null)
  const projects = useProjects()
  const settled = projectsSettled(useSpaceView())
  const found = peek ? locate(projects, peek.mid, peek.paneId) : undefined
  const gone = peek !== null && !found && settled
  useEffect(() => {
    if (gone) go(null)
  }, [gone, go])
  // Switching to another agent while the drawer stays open: if no child (Composer or Terminal) took
  // focus, move focus off the outside trigger onto the drawer container without highlighting an option.
  const looking = peek && found ? `${peek.space ?? ''}/${peek.mid}/${peek.paneId}` : undefined
  useEffect(() => {
    if (!looking || !popup.current) return
    if (!popup.current.contains(document.activeElement)) popup.current.focus({ preventScroll: true })
  }, [looking])
  if (!container) return null
  const inTerminal = peek?.terminal || (found !== undefined && 'shell' in found.pane)
  return (
    <Dialog.Root
      open={peek !== null && found !== undefined}
      // The cards stay in reach, to look at another.
      modal={false}
      disablePointerDismissal
      onOpenChange={(open, details) => {
        if (open) return
        // There, Esc is the agent's: its menus take it.
        if (details.reason === 'escape-key' && inTerminal) details.cancel()
        else go(null)
      }}
    >
      <Dialog.Portal container={container}>
        <Dialog.Backdrop
          className="absolute inset-0 z-20 bg-scrim transition-opacity duration-150 ease-out data-starting-style:opacity-0 motion-reduce:transition-none"
          onClick={() => go(null)}
        />
        <Dialog.Popup
          ref={popup}
          initialFocus={() => (popup.current?.contains(document.activeElement) ? false : popup.current)}
          aria-label={t('peek.label')}
          className="absolute inset-y-0 right-0 z-20 flex w-[min(720px,100%)] flex-col border-l border-line bg-bg shadow-[-8px_0_24px_rgb(0_0_0/0.08)] outline-none transition-transform duration-200 ease-fold data-starting-style:translate-x-full motion-reduce:transition-none"
        >
          {peek && found ? (
            <Suspense>
              <Looking key={looking} peek={peek} found={found} go={go} />
            </Suspense>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
