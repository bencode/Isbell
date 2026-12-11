// What `@` offers above the reply box: the other roles on the agent's machine, then the files of
// its directory as more is typed. Picked by ↑ ↓ and Enter or Tab on a keyboard, by a tap on a
// phone; Esc puts the list away. A folder picked is gone into, the list staying open.

import { ChevronRight } from 'lucide-react'
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useI18n } from '../../core/i18n'
import { useRoster } from '../../core/roster'
import { useProjects, useSpace, useSpaceView } from '../../core/space'
import {
  applyMention,
  fileItems,
  type MentionItem,
  type MentionRole,
  roleItems,
  typingMention,
} from '../../model/chat/mention'
import { search } from '../../model/files/remote'
import { projectHolding } from '../../model/files/worktrees'
import { machineOf } from '../../model/space'

const SEARCH_METHOD = 'isbell.file.search'
/** A search waits this long for the typing to stop. */
const SEARCH_AFTER_MS = 150

/** The roles in the books of machine `mid`, running or not, with where each runs or ran. */
function useMentionRoles(mid: string): MentionRole[] {
  const roster = useRoster()
  const projects = useProjects()
  const running = roster.members.flatMap<MentionRole>(m => {
    const placed = roster.placedBy.get(m.key)
    if (m.machine !== mid || !m.role || !placed) return []
    const { session, project } = placed
    return [
      {
        name: m.role.name,
        live: true,
        ...(session.kind ? { kind: session.kind } : {}),
        where: project.display,
      },
    ]
  })
  const away = roster.away.flatMap<MentionRole>(({ machine, role, last }) => {
    if (machine !== mid) return []
    if (!last) return [{ name: role.name, live: false }]
    const where = projectHolding(projects, mid, last.dir)?.project.display ?? last.dir
    return [{ name: role.name, live: false, kind: last.agent, where, at: last.at }]
  })
  return [...running, ...away]
}

/** The paths found under `root` for the latest query, searched once the typing stops. Those of an
 * earlier query stay meanwhile: the list narrows them as it is typed on. Not `useSearch`, which
 * neither waits for the typing nor keeps what was found before. */
function useFound(mid: string, root: string, query: string | undefined) {
  const { call } = useSpace()
  const machine = machineOf(useSpaceView().machines, mid)
  const able = !!machine?.online && !!machine.state.caps.methods.includes(SEARCH_METHOD) && !!root
  const at = `${mid}\n${root}`
  const [found, setFound] = useState({ at, query: '', paths: [] as string[] })
  const wanted = able && query ? query : undefined
  useEffect(() => {
    if (!wanted) return
    let live = true
    const timer = setTimeout(() => {
      search(call, mid, root, wanted).then(
        ({ paths }) => live && setFound({ at, query: wanted, paths }),
        (err: unknown) => {
          console.warn('could not search', root, err)
          if (live) setFound({ at, query: wanted, paths: [] })
        },
      )
    }, SEARCH_AFTER_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [call, mid, root, wanted, at])
  // What was found elsewhere is not offered here.
  const mine = found.at === at
  return { paths: mine ? found.paths : [], searching: !!wanted && (!mine || found.query !== wanted) }
}

/** The list for the `@` being typed in the reply box, and the keys that move in it and pick from
 * it. `self`: the role of the agent written to, left out of the list. `field`: the reply box, whose
 * caret the list follows and puts after what is picked. */
export function useMentionMenu({
  mid,
  cwd,
  self,
  text,
  setText,
  field,
}: {
  mid: string
  cwd: string
  self: string | undefined
  text: string
  setText: (text: string) => void
  field: RefObject<HTMLTextAreaElement | null>
}) {
  const [caret, setCaret] = useState(0)
  // Where the caret goes once the words picked are in the box.
  const putCaret = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const box = field.current
    const at = putCaret.current
    if (!box || at === undefined) return
    putCaret.current = undefined
    box.setSelectionRange(at, at)
  })
  const typing = typingMention(text, Math.min(caret, text.length))
  const roles = useMentionRoles(mid)
  const { paths, searching } = useFound(mid, cwd, typing?.query)
  const query = typing?.query ?? ''
  const people = typing ? roleItems(roles, query, self) : []
  const files = typing && query ? fileItems(paths, query) : []
  const items = [...people, ...files]
  const id = useId()

  // As the slash list: where it stands, whether a row was moved to, and whether Esc put it away,
  // for these words and this caret.
  const spot = `${caret}\n${text}`
  const fresh = { spot, at: 0, away: false }
  const [nav, setNav] = useState(fresh)
  if (nav.spot !== spot) setNav(fresh)
  const mine = nav.spot === spot ? nav : fresh
  const open = !!typing && !mine.away
  const at = Math.min(mine.at, Math.max(items.length - 1, 0))

  /** Follows the caret of the reply box: on each change to its words or where the caret is. */
  const follow = (box: HTMLTextAreaElement) => setCaret(box.selectionStart)

  const pick = (item: MentionItem) => {
    if (!typing) return
    const next = applyMention(text, typing, item)
    putCaret.current = next.caret
    setCaret(next.caret)
    setText(next.text)
    field.current?.focus()
  }

  /** Takes the keys the list answers to while it is open; whether it took this one. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const plain = !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
    if (!open || !plain || e.nativeEvent.isComposing || e.keyCode === 229) return false
    const item = items[at]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return false
      const step = e.key === 'ArrowDown' ? 1 : items.length - 1
      setNav({ spot, at: (at + step) % items.length, away: false })
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (!item) return false
      pick(item)
    } else if (e.key === 'Escape') setNav({ ...mine, away: true })
    else return false
    e.preventDefault()
    // Esc puts away the list, not the drawer or dialog the reply box is in.
    e.stopPropagation()
    return true
  }

  /** What the reply box tells a screen reader of the list its keys move in. */
  const aria = open && items.length ? { 'aria-controls': id, 'aria-activedescendant': `${id}-${at}` } : {}
  return {
    id,
    open,
    items: open ? items : [],
    at,
    query,
    more: open && !query,
    searching: open && searching,
    pick,
    onKeyDown,
    follow,
    aria,
  }
}

export type MentionMenuState = ReturnType<typeof useMentionMenu>

/** `text` with its characters from `a` to `b` marked. */
function Marked({ text, a, b }: { text: string; a: number; b: number }) {
  if (b <= a) return text
  return (
    <>
      {text.slice(0, a)}
      <span className="font-semibold text-accent">{text.slice(a, b)}</span>
      {text.slice(b)}
    </>
  )
}

/** As `12-02`, in either language. */
const day = (at: number) => {
  const d = new Date(at)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function RoleRow({ role }: { role: MentionRole }) {
  const t = useI18n()
  const when = role.live ? t('mention.running') : role.at ? t('mention.last', { when: day(role.at) }) : ''
  return (
    <>
      <span
        aria-hidden
        className={`size-2 flex-none self-center rounded-full ${role.live ? 'bg-ok' : 'shadow-[inset_0_0_0_1.5px_var(--faint)]'}`}
      />
      <span className="flex-none text-text">{role.name}</span>
      {role.kind ? <span className="flex-none font-mono text-[11.5px] text-faint">{role.kind}</span> : null}
      <span className="min-w-0 flex-1 truncate text-right text-[12px] text-muted">
        {[when, role.where].filter(Boolean).join(' · ')}
      </span>
    </>
  )
}

function FileRow({ path, dir, query }: { path: string; dir: boolean; query: string }) {
  const t = useI18n()
  // Marked in the whole path, the folders before the name faint.
  const cut = path.lastIndexOf('/') + 1
  const from = query ? path.toLowerCase().indexOf(query.toLowerCase()) : -1
  const mark = (part: string, offset: number) => {
    if (from < 0) return part
    const a = Math.max(from - offset, 0)
    const b = Math.min(from + query.length - offset, part.length)
    return <Marked text={part} a={a} b={b} />
  }
  return (
    <>
      <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">
        <span className="text-faint">{mark(path.slice(0, cut), 0)}</span>
        <span className="text-text">{mark(path.slice(cut), cut)}</span>
        {dir ? <span className="text-faint">/</span> : null}
      </span>
      {dir ? <ChevronRight size={14} aria-label={t('mention.dir')} className="flex-none text-faint" /> : null}
    </>
  )
}

const Heading = ({ children }: { children: string }) => (
  <div className="px-2.5 pt-1.5 pb-0.5 text-[11px] font-medium tracking-wide text-faint uppercase">
    {children}
  </div>
)

export function MentionMenu({ menu, className = '' }: { menu: MentionMenuState; className?: string }) {
  const t = useI18n()
  const list = useRef<HTMLDivElement>(null)
  const { id, items, at, query, open } = menu
  // The row moved to is kept in the list's own view, the page left where it is.
  useEffect(() => {
    const row = list.current?.querySelector(`#${CSS.escape(`${id}-${at}`)}`)
    const box = list.current
    if (!box || !(row instanceof HTMLElement)) return
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
  }, [id, at])
  if (!open || (!items.length && !query && !menu.more)) return null
  const firstFile = items.findIndex(i => i.type !== 'role')
  const note = (words: string) => <div className="px-2.5 py-1.5 text-[12.5px] text-faint">{words}</div>
  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={t('mention.label')}
      className={`z-20 max-h-80 overflow-auto rounded-lg border border-line-strong bg-raised p-1 shadow-lg ${className}`}
    >
      {items.map((item, i) => (
        <div
          key={item.type === 'role' ? `role ${item.role.name}` : `${item.type} ${item.path}`}
          role="presentation"
        >
          {i === 0 && item.type === 'role' ? <Heading>{t('mention.roles')}</Heading> : null}
          {i === firstFile ? <Heading>{t('mention.files')}</Heading> : null}
          <button
            type="button"
            id={`${id}-${i}`}
            role="option"
            // The reply box keeps the focus, and a phone its keyboard.
            tabIndex={-1}
            aria-selected={i === at}
            onMouseDown={e => e.preventDefault()}
            onClick={() => menu.pick(item)}
            className={`flex min-h-9 w-full cursor-pointer items-baseline gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-[13px] ${i === at ? 'bg-selected' : 'bg-transparent hover:bg-hover'}`}
          >
            {item.type === 'role' ? (
              <RoleRow role={item.role} />
            ) : (
              <FileRow path={item.path} dir={item.type === 'dir'} query={query} />
            )}
          </button>
        </div>
      ))}
      {menu.more ? note(t('mention.more')) : null}
      {query && !items.length ? note(t(menu.searching ? 'mention.searching' : 'mention.none')) : null}
    </div>
  )
}
