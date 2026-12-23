// Where to go, under ⌘K: the agents looked at last but the one on screen, so ⌘K ↵ goes back and
// forth; typed into, every agent on the machines online, by its name, its task or its project.
// Choosing one looks at it, or opens its tab with ⌘ held, as the right column does. Its last row
// starts a session in the project on screen.

import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { rememberAgentShown, updateLocal, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { startable, useStartSession } from '../../features/session/use-start-session'
import { agentKindName } from '../../model/agent-name'
import { lanes, openedOrder, type Placed, type Project, placedKey, placedOf } from '../../model/projects'
import { peekOf, sessionTabId, tabOf } from '../../model/tabs'
import { commandHeld, useCommandKey } from '../../utils/command-key'
import { composing } from '../../utils/submit-key'
import { projectOf } from './address'
import { ITEM, LABEL, LIST, MARK, NOTHING, PaletteInput, StartChoices } from './palette-start'
import { opensInTerminal, usePeek } from './peek'
import { isTab, sessionTabHref } from './tab-kinds'

/** How many of the agents looked at are listed. */
const RECENT = 9

type Row = { placed: Placed } | { fresh: Project }
type Group = { key: string; label?: string; items: Row[] }

const nameIn = (project: Project) => (project.configured ? project.name : project.display)

// Its role and herdr name too, which the CLI goes by.
const textOf = ({ session, project }: Placed) =>
  [session.name, session.role, session.herdrName, project.name].filter(Boolean).join(' ')

/** The agent on screen, in the peek or else in the tab; one in a share is none of the user's own. */
function onScreen(search: string, projects: Project[]): Placed | undefined {
  const peek = peekOf(search)
  if (peek?.space) return undefined
  const shown = peek ? sessionTabId(peek.mid, peek.paneId) : tabOf(search, isTab)
  return openedOrder(projects).find(({ session }) => sessionTabId(session.mid, session.paneId) === shown)
}

/** `titled`: with what a role is at, which it may have been found by. */
function Line({ placed: { session, project }, titled }: { placed: Placed; titled: boolean }) {
  const t = useI18n()
  const { role, name, kind, status } = session
  return (
    <>
      <RoleAvatar name={role ?? agentKindName(kind) ?? '·'} size="list" status={status} muted={!role} />
      <span className={`min-w-0 truncate ${role ? 'font-semibold' : 'font-medium'}`}>{role ?? name}</span>
      {role && titled ? <span className="min-w-0 truncate text-[12.5px] text-muted">{name}</span> : null}
      <span className="min-w-20 flex-1 truncate text-[12.5px] text-faint">{nameIn(project)}</span>
      {status === 'blocked' ? (
        <span className="flex-none text-[12.5px] font-medium text-warn">{t('active.waiting')}</span>
      ) : null}
    </>
  )
}

function FreshLine({ project }: { project: Project }) {
  const t = useI18n()
  const where = nameIn(project)
  return (
    <>
      <span className={MARK}>
        <Plus size={16} strokeWidth={1.5} absoluteStrokeWidth />
      </span>
      <span className="flex-none font-medium">{t('session.new')}</span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-faint">
        {project.online ? where : `${where} · ${t('active.offline')}`}
      </span>
    </>
  )
}

/** Whether what is typed asks for a new session, by its name in either language: from its first word
 * on, as a letter or two of it are a name's too. */
const asksForNew = (query: string) =>
  [
    ['新建', '新建会话'],
    ['new', 'new session'],
  ].some(([word = '', name = '']) => {
    const typed = query.trim().toLowerCase()
    return typed.startsWith(word) && name.startsWith(typed)
  })

/** `fresh`: the project a session can be started in, if any; `onFresh`: starting one is chosen. */
function Choices({
  open: shown,
  moved,
  fresh,
  onFresh,
  onClose,
}: {
  open: boolean
  moved: boolean
  fresh: Project | undefined
  onFresh: () => void
  onClose: () => void
}) {
  const t = useI18n()
  const [query, setQuery] = useState('')
  const { contains } = Autocomplete.useFilter()
  const projects = useProjects()
  const { agentsShown } = useLocal()
  const { search, open, openTab } = usePeek()
  const highlighted = useRef<Row>(undefined)
  const at = onScreen(search, projects)
  const agents = () => {
    if (!query)
      return placedOf(
        projects,
        agentsShown.filter(key => !at || key !== placedKey(at)),
      ).slice(0, RECENT)
    const { asking, finished, running, standing } = lanes(projects)
    return [...asking, ...finished, ...running, ...standing].filter(p => contains(textOf(p), query))
  }
  const found = agents()
  const named = asksForNew(query)
  const start: Group[] = fresh ? [{ key: 'fresh', items: [{ fresh }] }] : []
  const listed: Group[] = found.length
    ? [
        {
          key: 'agents',
          label: t(query ? 'palette.agents' : 'palette.recent'),
          items: found.map(placed => ({ placed })),
        },
      ]
    : []
  // Named, it comes first; with agents found by what is typed, it keeps out of the way.
  const groups = named ? [...start, ...listed] : query && found.length ? listed : [...listed, ...start]
  const pick = (row: Row, tab: boolean) => {
    if ('fresh' in row) {
      if (startable(row.fresh)) onFresh()
      return
    }
    onClose()
    const to = tab ? openTab : open
    to(row.placed, opensInTerminal(row.placed.session))
  }

  return (
    <Autocomplete.Root
      inline
      open
      // Choosing a row says itself whether the palette closes.
      onOpenChange={(stays, { reason }) => stays || reason === 'item-press' || onClose()}
      // Listed and ordered here.
      mode="none"
      items={groups}
      value={query}
      onValueChange={setQuery}
      itemToStringValue={row => ('fresh' in row ? t('session.new') : textOf(row.placed))}
      autoHighlight="always"
      onItemHighlighted={row => {
        highlighted.current = row
      }}
    >
      <PaletteInput
        open={shown}
        moved={moved}
        placeholder={t('palette.placeholder')}
        // The list takes ↵ only when no key is held with it.
        onKeyDown={e => {
          if (e.key !== 'Enter' || !commandHeld(e) || composing(e.nativeEvent)) return
          if (highlighted.current) pick(highlighted.current, true)
        }}
      />
      {found.length || (named && fresh) ? null : (
        <p role="status" className={NOTHING}>
          {t(query ? 'palette.empty' : 'palette.none')}
        </p>
      )}
      <Autocomplete.List className={LIST}>
        {(group: Group) => (
          <Autocomplete.Group
            key={group.key}
            items={group.items}
            className="flex flex-col border-line pb-1 last:pb-0 [&+&]:border-t [&+&]:pt-1"
          >
            {group.label ? (
              <Autocomplete.GroupLabel className={`px-2.5 pt-2 pb-1 uppercase ${LABEL}`}>
                {group.label}
              </Autocomplete.GroupLabel>
            ) : null}
            <Autocomplete.Collection>
              {(row: Row) => (
                <Autocomplete.Item
                  key={'fresh' in row ? 'fresh' : placedKey(row.placed)}
                  value={row}
                  disabled={'fresh' in row && !startable(row.fresh)}
                  onClick={e => pick(row, commandHeld(e))}
                  className={ITEM}
                >
                  {'fresh' in row ? (
                    <FreshLine project={row.fresh} />
                  ) : (
                    <Line placed={row.placed} titled={query !== ''} />
                  )}
                </Autocomplete.Item>
              )}
            </Autocomplete.Collection>
          </Autocomplete.Group>
        )}
      </Autocomplete.List>
    </Autocomplete.Root>
  )
}

export function CommandPalette() {
  const t = useI18n()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const projects = useProjects()
  const { lastAgent } = useLocal()
  const [open, setOpen] = useState(false)
  // `start`: what to start in the project of that key, rather than the list of agents. `moved`: come to
  // from the other of the two; else the palette opened on it, on `start` only to say why one failed.
  const [step, setStep] = useState<{ start?: string; moved: boolean }>({ moved: false })
  const at = onScreen(search, projects)
  const shown = at && placedKey(at)
  useEffect(() => {
    if (shown) rememberAgentShown(shown)
  }, [shown])
  useCommandKey(() => {
    setOpen(!open)
    setStep({ moved: false })
  })
  const current = projectOf(pathname)
  const project = projects.find(p => p.key === (step.start ?? current))
  // Closed meanwhile, it still leads to what it started, or opens again to say why it could not.
  const session = useStartSession(project, open, {
    onStarted: ({ key, mid }, paneId, shell, choice) => {
      if (choice !== 'shell') updateLocal(() => ({ lastAgent: choice.template.name }))
      setOpen(false)
      navigate(sessionTabHref(key, mid, paneId, shell))
    },
    onFailed: ({ key }) => {
      setStep({ start: key, moved: false })
      setOpen(true)
    },
  })
  const close = () => setOpen(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Popup className="fixed top-[14vh] left-1/2 z-50 flex max-h-[70vh] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line bg-raised shadow-lg outline-none">
          <Dialog.Title className="sr-only">{t('palette.title')}</Dialog.Title>
          {step.start && project ? (
            <StartChoices
              open={open}
              moved={step.moved}
              project={project}
              last={lastAgent}
              session={session}
              error={step.moved ? undefined : session.error}
              onBack={() => setStep({ moved: true })}
              onClose={close}
            />
          ) : (
            <Choices
              open={open}
              moved={step.moved}
              fresh={project}
              onFresh={() => project && setStep({ start: project.key, moved: true })}
              onClose={close}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
