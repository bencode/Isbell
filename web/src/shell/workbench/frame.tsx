// The frame on a computer. The left column has the agents and the projects (left-column); a project's
// sessions and files, folded or not beside each, and each view of the right column, are dragged wider or
// folded away; the rest is the workspace. The sessions' fold button stays where it is as they move: it
// hangs in the frame, not in their column.

import { Tooltip } from '@base-ui/react/tooltip'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Group,
  type Layout,
  Panel,
  type PanelSize,
  useDefaultLayout,
  useGroupRef,
  usePanelRef,
} from 'react-resizable-panels'
import { ICON, IconButton } from '../../components/icon-button'
import { ResizeHandle } from '../../components/resize-handle'
import { useAgentSharesPull } from '../../core/agent-shares'
import { useBooksPull } from '../../core/books'
import { type Key, useI18n } from '../../core/i18n'
import {
  RIGHT_VIEWS,
  type RightView,
  rememberList,
  setRightViews,
  toggledViews,
  useLocal,
} from '../../core/prefs'
import { SharedSpacesProvider } from '../../core/shared-spaces'
import { type Overlay, Overlays } from '../../features/settings/settings-dialog'
import { ReconnectBanner } from '../reconnect-banner'
import { BAR } from './bar'
import {
  COLUMN_MIN,
  givenBack,
  listNoted,
  MAIN_MIN,
  openedList,
  roomFor,
  type Taken,
  withoutAgents,
  withWidth,
} from './columns'
import { CommandPalette } from './command-palette'
import { LeftColumn } from './left-column'
import { ListColumn } from './list-column'
import { MessagesView } from './messages-view'
import { Peek } from './peek'
import { RightBar } from './right-bar'
import { ProjectMark, TabStrip } from './tab-strip'
import { TasksView } from './tasks-view'

/** Each right column: its title and what it shows. */
const VIEW_PARTS: Record<RightView, { title: Key; Body: () => ReactNode }> = {
  tasks: { title: 'workbench.tasks', Body: TasksView },
  messages: { title: 'workbench.messages', Body: MessagesView },
}
const PANELS = ['list', 'main', ...RIGHT_VIEWS]
/** Those of a layout kept while the agents were a right column. */
const OLD_PANELS = ['list', 'main', 'agents', ...RIGHT_VIEWS]
const LIST_WIDTH = 268
const FOLD_MS = 200
const MOVING =
  'motion-safe:[&>[data-panel]]:transition-[flex-grow] motion-safe:[&>[data-panel]]:duration-200 motion-safe:[&>[data-panel]]:ease-fold'

/** A column folded by the panel's own collapse, so the layout saved keeps it too. It opens to the
 * width it last settled at, so one dragged shut opens as wide as before the drag; folded when the
 * page loaded it has none, and opens to `base`, or to `kept`, the width kept elsewhere. `sizeTo`, if
 * given, sets its width in pixels in place of the panel's own resize, which takes from the column
 * beside it. */
function useFold(base: number, { sizeTo, kept }: { sizeTo?: (px: number) => void; kept?: number } = {}) {
  const panel = usePanelRef()
  const [folded, setFolded] = useState(false)
  const [opened, setOpened] = useState(false)
  const [moving, setMoving] = useState(false)
  const [settled, setSettled] = useState(base)
  const width = kept ?? settled
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return {
    panel,
    base,
    folded,
    /** It was open at some time since the page came up. */
    opened,
    moving,
    width,
    onResize: (size: PanelSize) => {
      setFolded(size.inPixels === 0)
      if (size.inPixels) setOpened(true)
    },
    settle: () => {
      const size = panel.current?.getSize().inPixels
      if (size) setSettled(size)
    },
    toggle: () => {
      setMoving(true)
      const opening = panel.current?.isCollapsed() ?? false
      if (sizeTo) sizeTo(opening ? width : 0)
      else if (opening) panel.current?.resize(`${width}px`)
      else panel.current?.collapse()
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setMoving(false), FOLD_MS)
    },
  }
}

type Fold = ReturnType<typeof useFold>

/** A column that folds: what is on it keeps its width as it goes, cut rather than squeezed, and is
 * out of reach of the keyboard once gone. `ground`: what it lies on. `shut` starts it folded where no
 * layout was saved. */
function FoldingColumn({
  id,
  fold,
  ground = 'bg-side',
  shut = false,
  children,
}: {
  id: string
  fold: Fold
  ground?: 'bg-side' | 'bg-bg'
  shut?: boolean
  children: ReactNode
}) {
  return (
    <Panel
      id={id}
      className={`flex ${ground}`}
      defaultSize={shut ? '0px' : `${fold.base}px`}
      // Dragged to half of this, it folds.
      minSize={`${COLUMN_MIN}px`}
      collapsible
      collapsedSize="0px"
      groupResizeBehavior="preserve-pixel-size"
      panelRef={fold.panel}
      onResize={fold.onResize}
    >
      <div className="flex min-w-0 flex-1 overflow-hidden" inert={fold.folded && !fold.moving}>
        <div
          className="flex min-w-0 flex-1 flex-col"
          style={{ minWidth: fold.moving ? fold.width : undefined }}
        >
          {children}
        </div>
      </div>
    </Panel>
  )
}

/** `inProject`: the address is in a project, whose tabs the workspace lists; `children`, what they show.
 * The frame only makes room for it, so it comes from outside: a column opened or drawn wider does not
 * draw every open chat again. */
export function Frame({ inProject, children }: { inProject: boolean; children?: ReactNode }) {
  const t = useI18n()
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [workspace, setWorkspace] = useState<HTMLElement | null>(null)
  const { left, listShut, listWidth, rightViews: views } = useLocal().layout
  const group = useGroupRef()
  const frame = useRef<HTMLDivElement>(null)
  const main = usePanelRef()
  // What the columns share: the frame less the lines between them.
  const totalWidth = () =>
    [...(frame.current?.children ?? [])]
      .filter(e => e.hasAttribute('data-panel'))
      .reduce((sum, e) => sum + e.getBoundingClientRect().width, 0)
  const relay = (change: (layout: Layout, total: number) => Layout) => {
    const layout = group.current?.getLayout()
    const total = totalWidth()
    if (layout && total) group.current?.setLayout(change(layout, total))
  }
  // A column opens and folds against the workspace, whichever column stands beside it.
  const sizeTo = (id: 'list' | RightView) => (px: number) =>
    relay((layout, total) => withWidth(layout, id, px, total))
  // The sessions, where the workspace has no room for them, take some from the right columns, and give
  // it back as they fold, unless the user has dragged a column since.
  const taken = useRef<Taken>({})
  const giveBack = (layout: Layout, total: number) => {
    const back = givenBack(layout, taken.current, total)
    taken.current = {}
    return back
  }
  const list = useFold(LIST_WIDTH, {
    kept: listWidth,
    sizeTo: px =>
      relay((layout, total) => {
        if (!px) return giveBack(withWidth(layout, 'list', 0, total), total)
        const opened = openedList(layout, px, total)
        taken.current = opened.taken
        return opened.layout
      }),
  })
  const columns: Record<RightView, Fold> = {
    tasks: useFold(340, { sizeTo: sizeTo('tasks') }),
    messages: useFold(320, { sizeTo: sizeTo('messages') }),
  }
  const split = useDefaultLayout({ id: 'isbell.workbench', panelIds: PANELS, storage: localStorage })
  const before = useDefaultLayout({ id: 'isbell.workbench', panelIds: OLD_PANELS, storage: localStorage })
  const layout = split.defaultLayout ?? (before.defaultLayout && withoutAgents(before.defaultLayout))
  const moving = list.moving || RIGHT_VIEWS.some(v => columns[v].moving)
  useBooksPull()
  useAgentSharesPull()
  // Each view is a column of its own, which opens and folds with it.
  const toggleView = (view: RightView) => {
    const opening = !views.includes(view)
    if (opening === (columns[view].panel.current?.isCollapsed() ?? false)) columns[view].toggle()
    setRightViews(toggledViews(views, view))
  }
  // The views open are the columns open: dragged shut, one closes, and as the page comes up they
  // agree with the layout saved.
  const agree = () => {
    const open = RIGHT_VIEWS.filter(v => columns[v].panel.current?.isCollapsed() === false)
    if (open.join() !== views.join()) setRightViews(open)
  }
  const agreed = useRef(false)
  useEffect(() => {
    if (agreed.current || RIGHT_VIEWS.some(v => !columns[v].panel.current)) return
    agreed.current = true
    agree()
  })
  // Reckoned from the layout: as the library tells of one, the page may still show the one before.
  const listPx = useRef(0)
  const noteList = (layout: Layout, byUser: boolean) => {
    const { px, keep } = listNoted(layout, listPx.current, totalWidth(), byUser)
    if (keep) rememberList(keep.shut, keep.width)
    if (byUser) taken.current = {}
    listPx.current = px
  }
  const toggleList = () => {
    rememberList(!list.panel.current?.isCollapsed())
    list.toggle()
  }
  // As the page comes up, and as the left column's tab changes, the sessions column is as it was left
  // beside that tab.
  const aligned = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another tab moves it
  useLayoutEffect(() => {
    const panel = list.panel.current
    const first = !aligned.current
    aligned.current = true
    if (first && group.current) noteList(group.current.getLayout(), false)
    const shut = listShut[left]
    if (shut) {
      const now = panel?.getSize().inPixels
      if (!now) return
      // The width it had before there were tabs to keep it for.
      if (first) rememberList(true, Math.round(now))
      panel?.collapse()
    }
    // The library knows how wide the frame is by the end of the next frame; opened sooner, the column
    // would be sized to the old width, and take from the right ones.
    let next = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => {
        if (shut) return relay(giveBack)
        const now = panel?.getSize().inPixels ?? 0
        const width = roomFor(listWidth, now, main.current?.getSize().inPixels ?? 0)
        if (width !== undefined && Math.abs(width - now) >= 2) sizeTo('list')(width)
      })
    })
    return () => cancelAnimationFrame(next)
  }, [left])
  // Folded as the page comes up, it starts so rather than opening first; then never again, as a first
  // width that changes makes the library take the columns in anew.
  const [startShut] = useState(listShut[left])
  return (
    <Tooltip.Provider delay={400} timeout={500}>
      {/* The shares given to the user, which the left column lists and the peek opens. */}
      <SharedSpacesProvider>
        <div className="flex h-full">
          <LeftColumn onOverlay={setOverlay} />
          <div className="flex min-w-0 flex-1 flex-col">
            <ReconnectBanner />
            <div className="flex min-h-0 flex-1">
              <div className="relative min-w-0 flex-1">
                <IconButton
                  label={t(list.folded ? 'workbench.unfoldList' : 'workbench.foldList')}
                  onClick={toggleList}
                  className="absolute top-[3px] left-2 z-10"
                >
                  {list.folded ? <PanelLeftOpen {...ICON} /> : <PanelLeftClose {...ICON} />}
                </IconButton>
                <Group
                  orientation="horizontal"
                  className={`h-full ${moving ? MOVING : ''}`}
                  groupRef={group}
                  elementRef={frame}
                  defaultLayout={layout}
                  onLayoutChanged={(layout, meta) => {
                    split.onLayoutChanged(layout, meta)
                    noteList(layout, meta.isUserInteraction)
                    if (!moving) for (const view of RIGHT_VIEWS) columns[view].settle()
                    agree()
                  }}
                >
                  <FoldingColumn id="list" fold={list} shut={startShut && !list.opened}>
                    <ListColumn />
                  </FoldingColumn>
                  <ResizeHandle
                    label={t('workbench.resizeList')}
                    disabled={list.folded}
                    onDoubleClick={() => rememberList(false, LIST_WIDTH)}
                  />
                  <Panel
                    id="main"
                    className="flex"
                    minSize={`${MAIN_MIN}px`}
                    panelRef={main}
                    // The library lets a panel scroll; this one's content scrolls inside it. Clipped, the
                    // peek's drawer taking focus as it slides in from past the edge cannot scroll it aside.
                    style={{ overflow: 'clip' }}
                  >
                    <main ref={setWorkspace} className="relative flex min-w-0 flex-1 flex-col">
                      <div
                        className={`${BAR} bg-side transition-[padding] duration-200 ease-fold motion-reduce:transition-none ${list.folded ? 'pl-11' : ''}`}
                      >
                        {inProject && left === 'agents' ? (
                          <ProjectMark onOpen={list.folded ? toggleList : undefined} />
                        ) : null}
                        {inProject ? <TabStrip edged={list.folded && left === 'projects'} /> : null}
                      </div>
                      {children}
                      <Peek container={workspace} />
                    </main>
                  </Panel>
                  {RIGHT_VIEWS.map(view => {
                    const { title, Body } = VIEW_PARTS[view]
                    const fold = columns[view]
                    return (
                      <Fragment key={view}>
                        <ResizeHandle
                          label={t('workbench.resizeRight')}
                          disabled={fold.folded}
                          // Put back to its first width, a column has what it gave: nothing is owed.
                          onDoubleClick={() => {
                            taken.current = {}
                          }}
                        />
                        <FoldingColumn id={view} fold={fold} ground="bg-bg" shut={!views.includes(view)}>
                          <div className={`${BAR} bg-side pr-2 pl-3.5 text-[13px] font-semibold`}>
                            {t(title)}
                          </div>
                          {fold.folded || !views.includes(view) ? null : <Body />}
                        </FoldingColumn>
                      </Fragment>
                    )
                  })}
                </Group>
              </div>
              <RightBar onToggle={toggleView} />
            </div>
          </div>
        </div>
      </SharedSpacesProvider>
      <Overlays overlay={overlay} setOverlay={setOverlay} />
      <CommandPalette />
    </Tooltip.Provider>
  )
}
