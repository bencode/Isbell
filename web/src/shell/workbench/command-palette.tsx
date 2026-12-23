// Where to go, under ⌘K: the agents looked at last but the one on screen, so ⌘K ↵ goes back and
// forth; typed into, every agent on the machines online, by its name, its task or its project.
// Choosing one looks at it, or opens its tab with ⌘ held, as the right column does.

import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { rememberAgentShown, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { agentKindName } from '../../model/agent-name'
import { lanes, openedOrder, type Placed, type Project, placedKey, placedOf } from '../../model/projects'
import { peekOf, sessionTabId, tabOf } from '../../model/tabs'
import { commandHeld, useCommandKey } from '../../utils/command-key'
import { composing } from '../../utils/submit-key'
import { opensInTerminal, usePeek } from './peek'
import { isTab } from './tab-kinds'

/** How many of the agents looked at are listed. */
const RECENT = 9

type Group = { label: string; items: Placed[] }

// The highlighted row's ground, which its dot's ring takes on too; on it a greyed face stands off, and
// what is faint is a step darker.
const ITEM =
  'flex h-10 cursor-pointer items-center gap-[11px] rounded-md [--row:var(--raised)] data-highlighted:[--face:var(--raised)] data-highlighted:[--faint:var(--muted)] data-highlighted:[--row:color-mix(in_srgb,var(--text)_10%,var(--raised))] px-2.5 text-[13.5px] text-text outline-none select-none bg-(--row)'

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
      <span className="min-w-20 flex-1 truncate text-[12.5px] text-faint">
        {project.configured ? project.name : project.display}
      </span>
      {status === 'blocked' ? (
        <span className="flex-none text-[12.5px] font-medium text-warn">{t('active.waiting')}</span>
      ) : null}
    </>
  )
}

function Choices({ open: shown, onClose }: { open: boolean; onClose: () => void }) {
  const t = useI18n()
  const [query, setQuery] = useState('')
  const projects = useProjects()
  const { agentsShown } = useLocal()
  const { search, open, openTab } = usePeek()
  const highlighted = useRef<Placed>(undefined)
  const at = onScreen(search, projects)
  const items = () => {
    if (!query)
      return placedOf(
        projects,
        agentsShown.filter(key => !at || key !== placedKey(at)),
      ).slice(0, RECENT)
    const { asking, finished, running, standing } = lanes(projects)
    return [...asking, ...finished, ...running, ...standing]
  }
  const listed = items()
  const groups: Group[] = listed.length
    ? [{ label: t(query ? 'palette.agents' : 'palette.recent'), items: listed }]
    : []
  const go = (placed: Placed, tab: boolean) => {
    onClose()
    const to = tab ? openTab : open
    to(placed, opensInTerminal(placed.session))
  }

  return (
    <Autocomplete.Root
      inline
      open
      onOpenChange={stays => stays || onClose()}
      items={groups}
      value={query}
      onValueChange={setQuery}
      itemToStringValue={textOf}
      autoHighlight="always"
      onItemHighlighted={placed => {
        highlighted.current = placed
      }}
    >
      <Autocomplete.Input
        // The list takes ↵ only when no key is held with it.
        onKeyDown={e => {
          if (e.key !== 'Enter' || !commandHeld(e) || composing(e.nativeEvent)) return
          if (highlighted.current) go(highlighted.current, true)
        }}
        // A terminal that comes up under it, as in the peek just opened, takes the keys: the next ↵
        // would answer its agent.
        onBlur={e => {
          if (shown && e.relatedTarget) e.currentTarget.focus()
        }}
        placeholder={t('palette.placeholder')}
        className="h-12 flex-none border-0 border-b border-line bg-transparent px-4 text-[15px] text-text outline-none"
      />
      <Autocomplete.Empty className="px-4 py-6 text-center text-[13px] text-faint empty:hidden">
        {t(query ? 'palette.empty' : 'palette.none')}
      </Autocomplete.Empty>
      <Autocomplete.List className="min-h-0 overflow-auto p-1.5 empty:hidden">
        {(group: Group) => (
          <Autocomplete.Group key={group.label} items={group.items} className="flex flex-col pb-1">
            <Autocomplete.GroupLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">
              {group.label}
            </Autocomplete.GroupLabel>
            <Autocomplete.Collection>
              {(placed: Placed) => (
                <Autocomplete.Item
                  key={placedKey(placed)}
                  value={placed}
                  onClick={e => go(placed, commandHeld(e))}
                  className={ITEM}
                >
                  <Line placed={placed} titled={query !== ''} />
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
  const [open, setOpen] = useState(false)
  const at = onScreen(useLocation().search, useProjects())
  const shown = at && placedKey(at)
  useEffect(() => {
    if (shown) rememberAgentShown(shown)
  }, [shown])
  useCommandKey(() => setOpen(was => !was))
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Popup className="fixed top-[14vh] left-1/2 z-50 flex max-h-[70vh] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line bg-raised shadow-lg outline-none">
          <Dialog.Title className="sr-only">{t('palette.title')}</Dialog.Title>
          <Choices open={open} onClose={() => setOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
