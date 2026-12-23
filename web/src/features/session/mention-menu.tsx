// What `@` offers above the reply box: the files of the agent's directory and the other roles on
// its machine, with a sticky category bar (`All` / `Files` / `Roles`) so neither category crowds
// out the other. When the query is empty, ← / → switch category tabs; once typing begins, ← / →
// return to the reply box's caret. ↑ ↓ move in the list, Enter or Tab picks (drilling into
// folders), tap picks on a phone, and Esc puts the list away.

import { ChevronRight, FileText, Folder } from 'lucide-react'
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
  buildMentionView,
  fileItems,
  MAX_FILES_IN_SINGLE,
  MENTION_SCOPES,
  type MentionItem,
  type MentionRole,
  type MentionScope,
  roleItems,
  rootFileItems,
  stepScope,
  typingMention,
} from '../../model/chat/mention'
import { type Entry, list, search } from '../../model/files/remote'
import { projectHolding } from '../../model/files/worktrees'
import { machineOf } from '../../model/space'
import { composing } from '../../utils/submit-key'

const LIST_METHOD = 'isbell.file.list'
const SEARCH_METHOD = 'isbell.file.search'
/** A search waits this long for the typing to stop. */
const SEARCH_AFTER_MS = 150

/** The roles in the books of machine `mid`, running or not, with where each runs or ran and
 * whether it belongs to the current agent's project. */
function useMentionRoles(mid: string, cwd: string): { roles: MentionRole[]; dirLabel: string } {
  const roster = useRoster()
  const projects = useProjects()
  const current = cwd ? projectHolding(projects, mid, cwd) : undefined
  const currentKey = current?.project.key
  const dirLabel = current
    ? current.rel
      ? `${current.project.display}/${current.rel}`
      : current.project.display
    : cwd

  const running = roster.members.flatMap<MentionRole>(m => {
    const placed = roster.placedBy.get(m.key)
    if (m.machine !== mid || !m.role || !placed) return []
    const { session, project } = placed
    return [
      {
        name: m.role.name,
        live: true,
        here: Boolean(currentKey && project.key === currentKey),
        ...(session.kind ? { kind: session.kind } : {}),
        where: project.display,
      },
    ]
  })
  const away = roster.away.flatMap<MentionRole>(({ machine, role, last }) => {
    if (machine !== mid) return []
    if (!last) return [{ name: role.name, live: false }]
    const found = projectHolding(projects, mid, last.dir)
    const where = found?.project.display ?? last.dir
    return [
      {
        name: role.name,
        live: false,
        here: Boolean(currentKey && found?.project.key === currentKey),
        kind: last.agent,
        where,
        at: last.at,
      },
    ]
  })
  return { roles: [...running, ...away], dirLabel }
}

/** Immediate entries of `root`, fetched when `@` opens with an empty query. Previous entries for
 * the same `(mid, root)` stay visible while refreshing so repeat `@` triggers do not flash. */
function useRootEntries(mid: string, root: string, active: boolean) {
  const { call } = useSpace()
  const machine = machineOf(useSpaceView().machines, mid)
  const able = !!machine?.online && !!machine.state.caps.methods.includes(LIST_METHOD) && !!root
  const at = `${mid}\n${root}`
  const [state, setState] = useState<{ at: string; entries: Entry[]; ready: boolean }>({
    at,
    entries: [],
    ready: false,
  })
  useEffect(() => {
    if (!active || !able) return
    let live = true
    list(call, mid, root).then(
      ({ entries }) => live && setState({ at, entries, ready: true }),
      (err: unknown) => {
        console.warn('could not list', root, err)
        if (live) setState(prev => ({ at, entries: prev.at === at ? prev.entries : [], ready: true }))
      },
    )
    return () => {
      live = false
    }
  }, [call, mid, root, active, able, at])
  const mine = state.at === at
  return {
    entries: mine ? state.entries : [],
    loading: active && able && (!mine || !state.ready),
    able,
  }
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
  return {
    paths: mine ? found.paths : [],
    searching: !!wanted && (!mine || found.query !== wanted),
    able,
  }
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
  const query = typing?.query ?? ''
  const isPathQuery = query.includes('/')

  // As the slash list: where it stands, whether a row was moved to, and whether Esc put it away,
  // for these words and this caret. Reset when spot changes so Esc on a previous `@` does not keep
  // a later `@` at the same spot closed.
  const spot = `${caret}\n${text}`
  const fresh = { spot, at: 0, away: false }
  const [nav, setNav] = useState(fresh)
  if (nav.spot !== spot) setNav(fresh)
  const mine = nav.spot === spot ? nav : fresh
  const active = !!typing && !mine.away

  // Category tab persists while typing the same `@` mention and resets once the mention ends or
  // moves, so a later `@` at the same index always starts back on `all`.
  const mentionKey = typing ? `${mid}\n${cwd}\n${typing.start}` : ''
  const [tab, setTab] = useState<{ key: string; scope: MentionScope }>({ key: '', scope: 'all' })
  if (tab.key !== mentionKey) setTab({ key: mentionKey, scope: 'all' })
  const scope: MentionScope = tab.key === mentionKey ? tab.scope : 'all'

  const { roles, dirLabel } = useMentionRoles(mid, cwd)
  const rootFiles = useRootEntries(mid, cwd, active && !query)
  const found = useFound(mid, cwd, active && query ? query : undefined)

  const matchingRoles = typing ? roleItems(roles, query, self) : []
  const matchingFiles = typing
    ? query
      ? fileItems(found.paths, query, MAX_FILES_IN_SINGLE)
      : rootFileItems(rootFiles.entries)
    : []
  const view = buildMentionView({ scope, query, roles: matchingRoles, files: matchingFiles })
  const { items } = view
  const hasContent = items.length > 0 || !!query || rootFiles.able || found.able || matchingRoles.length > 0
  const open = active && hasContent
  const id = useId()
  const at = Math.min(mine.at, Math.max(items.length - 1, 0))

  const setScope = (next: MentionScope) => {
    if (!mentionKey) return
    setTab({ key: mentionKey, scope: next })
    setNav({ spot, at: 0, away: false })
  }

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
    if (!open || !plain || composing(e.nativeEvent)) return false
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && query === '') {
      setScope(stepScope(view.effectiveScope, e.key === 'ArrowRight' ? 1 : -1))
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return false
      const step = e.key === 'ArrowDown' ? 1 : items.length - 1
      setNav({ spot, at: (at + step) % items.length, away: false })
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      const item = items[at]
      if (!item) return false
      pick(item)
    } else if (e.key === 'Escape') {
      setNav({ spot, at, away: true })
    } else {
      return false
    }
    e.preventDefault()
    // Esc puts away the list, not the drawer or dialog the reply box is in.
    e.stopPropagation()
    return true
  }

  /** What the reply box tells a screen reader of the list its keys move in. */
  const aria = open && items.length ? { 'aria-controls': id, 'aria-activedescendant': `${id}-${at}` } : {}
  const loadingFiles = open && (query ? found.searching : rootFiles.loading)
  return {
    id,
    open,
    view,
    items: open ? items : [],
    at,
    query,
    isPathQuery,
    dirLabel,
    canList: rootFiles.able,
    canSearch: found.able,
    loadingFiles,
    setScope,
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

function RoleRow({ role, query }: { role: MentionRole; query: string }) {
  const t = useI18n()
  const when = role.live ? t('mention.running') : role.at ? t('mention.last', { when: day(role.at) }) : ''
  const idx = query ? role.name.toLowerCase().indexOf(query.toLowerCase()) : -1
  return (
    <>
      <span
        aria-hidden
        className={`size-2 flex-none self-center rounded-full ${role.live ? 'bg-ok' : 'shadow-[inset_0_0_0_1.5px_var(--faint)]'}`}
      />
      <span className="flex-none font-medium text-text">
        {idx >= 0 ? <Marked text={role.name} a={idx} b={idx + query.length} /> : role.name}
      </span>
      {role.kind ? <span className="flex-none font-mono text-[11.5px] text-faint">{role.kind}</span> : null}
      {role.live && role.here ? (
        <span className="flex-none rounded bg-accent-soft px-1.5 text-[10.5px] font-medium text-accent">
          {t('mention.here')}
        </span>
      ) : null}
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
      {dir ? (
        <Folder size={14} aria-hidden className="flex-none self-center text-accent/80" />
      ) : (
        <FileText size={14} aria-hidden className="flex-none self-center text-faint" />
      )}
      <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">
        <span className="text-faint">{mark(path.slice(0, cut), 0)}</span>
        <span className="text-text">{mark(path.slice(cut), cut)}</span>
        {dir ? <span className="text-faint">/</span> : null}
      </span>
      {dir ? <ChevronRight size={14} aria-label={t('mention.dir')} className="flex-none text-faint" /> : null}
    </>
  )
}

export function MentionMenu({ menu, className = '' }: { menu: MentionMenuState; className?: string }) {
  const t = useI18n()
  const listEl = useRef<HTMLDivElement>(null)
  const { id, items, at, query, open, view } = menu
  const prevScope = useRef(view.effectiveScope)
  // The row moved to is kept in the list's own view, the page left where it is; switching tabs or
  // returning to row 0 scrolls all the way to the top so section headings stay visible.
  useEffect(() => {
    const box = listEl.current
    if (!box) return
    const scopeChanged = prevScope.current !== view.effectiveScope
    prevScope.current = view.effectiveScope
    if (scopeChanged || at === 0) {
      box.scrollTop = 0
      return
    }
    const row = box.querySelector(`#${CSS.escape(`${id}-${at}`)}`)
    if (!(row instanceof HTMLElement)) return
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
  }, [id, at, view.effectiveScope])

  if (!open) return null

  const scopeLabel = (s: MentionScope) =>
    s === 'all' ? t('mention.all') : s === 'files' ? t('mention.files') : t('mention.roles')
  const scopeCount = (s: MentionScope) => {
    if (s === 'roles') return view.roleCount > 0 ? view.roleCount : undefined
    if (s === 'files') return query && view.fileCount > 0 ? view.fileCount : undefined
    return undefined
  }
  const fileSub = query.endsWith('/') ? query : !query ? menu.dirLabel : ''
  const showPendingFilesSection =
    view.effectiveScope === 'all' &&
    !view.sections.some(s => s.kind === 'files') &&
    (menu.loadingFiles || (!query && !menu.canList && menu.canSearch))

  const emptyMessage = () => {
    if (menu.loadingFiles && view.effectiveScope !== 'roles') return t('mention.searching')
    if (!query && view.effectiveScope !== 'roles' && !menu.canList && menu.canSearch) {
      return t('mention.more')
    }
    if (view.effectiveScope === 'roles') return t('mention.noneRoles')
    if (view.effectiveScope === 'files') return t('mention.noneFiles')
    return t('mention.none')
  }

  let optionIndex = 0
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <div
      className={`z-20 flex max-h-[min(24rem,50dvh)] flex-col overflow-hidden rounded-lg border border-line-strong bg-raised shadow-lg sm:max-h-96 ${className}`}
    >
      <div className="flex flex-none items-center gap-1 border-b border-line bg-bg/50 px-2 py-1.5">
        {MENTION_SCOPES.map(s => {
          const active = view.effectiveScope === s
          const disabled = s !== 'files' && menu.isPathQuery
          const count = scopeCount(s)
          return (
            <button
              key={s}
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-pressed={active}
              onMouseDown={keepFocus}
              onClick={() => menu.setScope(s)}
              className={`inline-flex h-6 flex-none cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[12px] whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-40 ${
                active
                  ? 'border-accent/30 bg-accent-soft font-semibold text-accent'
                  : 'border-transparent bg-transparent font-medium text-muted hover:bg-hover hover:text-text'
              }`}
            >
              <span>{scopeLabel(s)}</span>
              {count !== undefined ? (
                <span className="font-mono text-[10.5px] opacity-75">{count}</span>
              ) : null}
            </button>
          )
        })}
        {query ? (
          <span className="ml-auto min-w-0 max-w-[40%] truncate font-mono text-[11px] text-faint">
            @{query}
          </span>
        ) : null}
      </div>

      <div
        ref={listEl}
        id={id}
        role="listbox"
        aria-label={t('mention.label')}
        className="relative min-h-0 flex-1 overflow-auto p-1"
      >
        {showPendingFilesSection ? (
          <div role="presentation">
            <div className="flex items-center justify-between gap-2 px-2.5 pt-1.5 pb-0.5">
              <span className="flex min-w-0 items-baseline gap-1.5 text-[11px] font-medium tracking-wide text-faint uppercase">
                <span>{t('mention.files')}</span>
                {fileSub ? (
                  <span className="truncate font-mono text-[11px] font-normal tracking-normal normal-case opacity-85">
                    · {fileSub}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="px-2.5 py-1.5 text-[12.5px] text-faint">
              {menu.loadingFiles ? t('mention.searching') : t('mention.more')}
            </div>
          </div>
        ) : null}

        {view.sections.map((section, sIdx) => {
          const isFiles = section.kind === 'files'
          const spaced = sIdx > 0 || showPendingFilesSection
          const moreText = isFiles
            ? query
              ? t('mention.allFiles', { n: section.total })
              : t('mention.browseFiles')
            : t('mention.allRoles', { n: section.total })
          return (
            <div key={section.kind} role="presentation">
              <div
                className={`flex items-center justify-between gap-2 px-2.5 pb-0.5 ${
                  spaced ? 'mt-1 border-t border-line pt-2' : 'pt-1.5'
                }`}
              >
                <span className="flex min-w-0 items-baseline gap-1.5 text-[11px] font-medium tracking-wide text-faint uppercase">
                  <span>{isFiles ? t('mention.files') : t('mention.roles')}</span>
                  {isFiles && fileSub ? (
                    <span className="truncate font-mono text-[11px] font-normal tracking-normal normal-case opacity-85">
                      · {fileSub}
                    </span>
                  ) : null}
                </span>
                {section.truncated ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={keepFocus}
                    onClick={() => menu.setScope(section.kind)}
                    className="flex-none cursor-pointer rounded border-0 bg-transparent px-1.5 py-0.5 text-[11.5px] text-accent hover:bg-accent-soft"
                  >
                    {moreText}
                  </button>
                ) : null}
              </div>

              {section.items.map(item => {
                const i = optionIndex++
                return (
                  <button
                    key={item.type === 'role' ? `role ${item.role.name}` : `${item.type} ${item.path}`}
                    type="button"
                    id={`${id}-${i}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === at}
                    onMouseDown={keepFocus}
                    onClick={() => menu.pick(item)}
                    className={`flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-[13px] ${
                      i === at ? 'bg-selected' : 'bg-transparent hover:bg-hover'
                    }`}
                  >
                    {item.type === 'role' ? (
                      <RoleRow role={item.role} query={query} />
                    ) : (
                      <FileRow path={item.path} dir={item.type === 'dir'} query={query} />
                    )}
                  </button>
                )
              })}
            </div>
          )
        })}

        {!items.length && !showPendingFilesSection ? (
          <div className="px-2.5 py-2 text-[12.5px] text-faint">{emptyMessage()}</div>
        ) : null}
      </div>

      <div className="flex flex-none items-center border-t border-line bg-bg/50 px-2.5 py-1 text-[11.5px] text-faint">
        <span className="hidden sm:inline">{query ? t('mention.hintFilter') : t('mention.hintKeys')}</span>
        <span className="inline sm:hidden">{t('mention.hintMobile')}</span>
      </div>
    </div>
  )
}
