// A session in a project's list: how it stands, the role it took, what it is about and when, and
// under that what you last asked it, any worktree's branch and the agent it runs under. A click
// shows it in the preview tab, a double click keeps it; a menu beside it does what else there is to
// do with it.

import { Clock, MoreHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, type To } from 'react-router'
import { DropdownMenu, type MenuItem } from '../../components/menu'
import { useI18n } from '../../core/i18n'
import { promptParts, type TextPart } from '../../model/sessions'
import type { AgentStatus } from '../../model/state'

/** A shell, or the agent of a session, with its status while it runs. */
type Mark = 'shell' | { agent: string; status?: AgentStatus | undefined }

type Props = {
  mark: Mark
  name: string
  /** The role the session took. */
  role?: string | undefined
  detail?: string | undefined
  branch?: string | undefined
  time?: ReactNode
  /** It has a scheduled message running. */
  looping?: boolean | undefined
  /** Shown on hovering the row. */
  hint?: string | undefined
  /** It is hidden from the list, and shown as asked. */
  faded?: boolean | undefined
  /** It ran, and is no longer open. */
  past?: boolean | undefined
  menu?: MenuItem[] | undefined
  menuLabel?: string | undefined
  /** What is searched for, in lower case, to pick out. */
  needle: string
  shown: boolean
  to: To
  onKeep: () => void
}

/** Each agent's name, as it calls itself. */
export const AGENT_NAMES: Readonly<Record<string, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  pi: 'pi',
  agy: 'agy',
}
/** The dot before a session, for statuses worth one: one standing by needs nothing said. A working
 * agent's ring starts a little out from its dot, to read at its size. */
export const STATUS_DOTS: Partial<Readonly<Record<AgentStatus, string>>> = {
  blocked: 'bg-warn',
  done: 'bg-ok',
  working:
    "bg-accent after:absolute after:-inset-px after:rounded-full after:bg-accent after:content-[''] after:animate-ring motion-reduce:after:hidden",
}

/** How far a row's second line sits in, under its title: the status slot, then the gap after it. */
const UNDER_SLOT = 'pl-[14px]'

/** The status dot in a slot of its own, kept for every row so the titles line up; a shell's square. */
function StatusSlot({ mark }: { mark: Mark }) {
  if (mark === 'shell')
    return <span aria-hidden className="size-1.5 flex-none rounded-[1px] bg-line-strong" />
  const dot = mark.status ? STATUS_DOTS[mark.status] : undefined
  return <span aria-hidden className={`relative size-1.5 flex-none rounded-full ${dot ?? ''}`} />
}

function AgentKind({ agent }: { agent: string }) {
  return (
    <span className="flex-none text-[10.5px] tracking-[0.02em] text-faint">
      {AGENT_NAMES[agent] ?? agent}
    </span>
  )
}

export function Marked({ text, needle }: { text: string; needle: string }) {
  const at = needle ? text.toLowerCase().indexOf(needle) : -1
  if (at < 0) return text
  const end = at + needle.length
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[2px] bg-accent-soft px-px text-inherit">{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  )
}

/** A name, or what markup stands for, small among the words: the role a session took stands out. A
 * long one is cut, so the words after it still show, and said whole on pointing. */
function Tag({ text, accent }: { text: string; accent?: boolean }) {
  return (
    <span
      title={text}
      className={`mr-1 inline-block max-w-32 truncate rounded px-1 align-[-3px] text-[10.5px] leading-[15px] ${accent ? 'bg-accent-soft font-semibold text-accent' : 'bg-hover text-muted'}`}
    >
      {text}
    </span>
  )
}

const MARK_KEYS = { image: 'sessions.image', agentMessage: 'sessions.agentMessage' } as const

/** A piece of what was said: words, a name, or what markup stands for. */
function Part({ part }: { part: TextPart }) {
  const t = useI18n()
  if ('text' in part) return part.text
  if ('tag' in part) return <Tag text={part.tag} />
  if (part.mark === 'voiceEnded') return <span className="italic">{t('sessions.voiceEnded')}</span>
  return <Tag text={t(MARK_KEYS[part.mark])} />
}

/** What was said, its markup and paths each told by what they mean; as it is, where it holds what
 * is searched for, which a tag could hide. */
function Readable({ text, needle }: { text: string; needle: string }) {
  if (needle && text.toLowerCase().includes(needle)) return <Marked text={text} needle={needle} />
  return promptParts(text).map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts come from the text alone, in its order.
    <Part key={i} part={part} />
  ))
}

export function SessionRow({
  mark,
  name,
  role,
  detail,
  branch,
  time,
  looping,
  hint,
  faded,
  past,
  menu,
  menuLabel,
  needle,
  shown,
  to,
  onKeep,
}: Props) {
  const under = detail || branch
  const agent = mark === 'shell' ? undefined : mark.agent
  // Hovering, or with its menu open, the row shows the menu's button where its time is.
  const behindMenu = menu
    ? 'group-hover:invisible group-has-[[data-popup-open]]:invisible group-has-[button:focus-visible]:invisible'
    : ''
  return (
    <div className={`group relative mb-px ${faded ? 'opacity-60' : ''}`}>
      <Link
        to={to}
        title={hint}
        onDoubleClick={onKeep}
        aria-current={shown ? 'page' : undefined}
        className={`block rounded-[7px] px-2 text-inherit no-underline transition-colors duration-75 hover:bg-hover active:bg-press focus-visible:outline-2 focus-visible:outline-accent ${under ? 'pt-[5px] pb-1.5' : 'py-1'} ${shown ? 'bg-selected' : ''}`}
      >
        <span className="flex min-w-0 items-center gap-2 text-[13.5px] leading-5">
          <StatusSlot mark={mark} />
          <span className={`min-w-0 flex-1 truncate ${past && !shown ? 'text-muted' : ''}`}>
            {role ? <Tag text={role} accent /> : null}
            <Readable text={name} needle={needle} />
          </span>
          {looping ? <Clock size={11} className="flex-none text-faint" /> : null}
          {agent && !under ? <AgentKind agent={agent} /> : null}
          {time ? <span className={`flex flex-none ${behindMenu}`}>{time}</span> : null}
        </span>
        {under ? (
          <span
            className={`mt-[3px] flex min-w-0 items-baseline gap-1.5 ${UNDER_SLOT} text-xs leading-4 ${shown ? 'text-muted' : 'text-faint'}`}
          >
            <span className="min-w-0 flex-1 truncate">
              {detail ? <Readable text={detail} needle={needle} /> : null}
            </span>
            {branch ? (
              <span className="max-w-24 flex-none truncate font-mono text-[11px] text-muted">{branch}</span>
            ) : null}
            {agent ? <AgentKind agent={agent} /> : null}
          </span>
        ) : null}
      </Link>
      {menu?.length ? (
        <DropdownMenu
          items={menu}
          trigger={
            <button
              type="button"
              aria-label={menuLabel}
              title={menuLabel}
              className="absolute top-[3px] right-1.5 grid size-5 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-muted opacity-0 hover:bg-hover hover:text-text focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent group-hover:opacity-100 data-[popup-open]:opacity-100"
            >
              <MoreHorizontal size={14} />
            </button>
          }
        />
      ) : null}
    </div>
  )
}
