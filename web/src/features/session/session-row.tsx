// A session in a project's list, two lines each: what it is about and when; then the role it took, the
// agent it runs under, any worktree's branch and what you last asked it. Before them the agent's mark,
// with how it stands at its corner. A click shows it in the preview tab, a double click keeps it; a
// menu beside it does what else there is to do with it.

import { Bot, Clock, MoreHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, type To } from 'react-router'
import { DropdownMenu, type MenuItem } from '../../components/menu'
import { StatusDot } from '../../components/status-dot'
import { type T, useI18n } from '../../core/i18n'
import { excerpt, type Said, saidOf } from '../../model/sessions'
import type { AgentStatus } from '../../model/state'

/** The agent of a session, with its status while it runs. */
type Mark = { agent: string; status?: AgentStatus | undefined }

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
/** A session's dot, for statuses worth one: one standing by needs nothing said. A working agent's ring
 * starts a little out from its dot, to read at its size. */
export const STATUS_DOTS: Partial<Readonly<Record<AgentStatus, string>>> = {
  blocked: 'bg-warn',
  done: 'bg-ok',
  working:
    "bg-accent after:absolute after:-inset-px after:rounded-full after:bg-accent after:content-[''] after:animate-ring motion-reduce:after:hidden",
}

/** The agents' own marks, as the landing page has them. */
const LOGOS: Readonly<Record<string, string>> = {
  claude: '/landing/logos/claude.svg',
  codex: '/landing/logos/codex.svg',
  agy: '/landing/logos/agy.svg',
}
/** pi's is one shape in black: drawn in the text's colour, to be seen by night too. */
const PI = "bg-text [mask:url('/landing/logos/pi.svg')_center/contain_no-repeat]"

function AgentLogo({ agent }: { agent: string }) {
  const src = LOGOS[agent]
  if (src) return <img src={src} alt="" className="size-4" />
  if (agent === 'pi') return <span className={`size-4 ${PI}`} />
  return <Bot size={16} className="text-faint" />
}

/** The agent's mark, how it stands at its corner; its name is in words beside it. */
function MarkSlot({ mark: { agent, status }, past }: { mark: Mark; past: boolean | undefined }) {
  return (
    <span aria-hidden className="relative grid size-[18px] flex-none place-items-center">
      <span className={`grid ${past ? 'opacity-55' : ''}`}>
        <AgentLogo agent={agent} />
      </span>
      {status && STATUS_DOTS[status] ? (
        <span className="absolute -right-1 -bottom-[3px] grid place-items-center rounded-full bg-(--row) p-[1.5px]">
          <StatusDot status={status} />
        </span>
      ) : null}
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

const MARK_KEYS = {
  image: 'sessions.image',
  agentMessage: 'sessions.agentMessage',
  voiceEnded: 'sessions.voiceEnded',
} as const

/** Who sent it, where an agent did, or what its markup stands for. */
const sentBy = (t: T, { from, mark }: Said) =>
  from ? t('sessions.from', { name: from }) : mark ? t(MARK_KEYS[mark]) : undefined

const has = (text: string | undefined, needle: string) => !!text?.toLowerCase().includes(needle)

type FoundProps = { shown?: string | undefined; texts: (string | undefined)[]; needle: string }

/** `shown`, else the first of `texts`; but where what is searched for is only in one of `texts`, that,
 * from just before the match. */
function Found({ shown, texts, needle }: FoundProps) {
  const found = needle && !has(shown, needle) ? texts.find(text => has(text, needle)) : undefined
  return <Marked text={found ? excerpt(found, needle) : (shown ?? texts[0] ?? '')} needle={needle} />
}

// The ground of a row, which its dot's ring takes on too; on any but the plain one what is faint is a
// step darker, to stay readable. As the right column's agents have it.
const GROUNDS = {
  plain: '[--row:var(--bg)] hover:[--row:var(--row-hover)] hover:[--faint:var(--muted)]',
  shown: '[--row:var(--row-selected)] [--faint:var(--muted)]',
  asking: '[--row:var(--ask)] hover:[--row:var(--ask-hover)] [--faint:var(--muted)]',
}
/** The bar of the one shown: it keeps it while it asks. */
const BAR =
  "before:absolute before:inset-y-[7px] before:left-0 before:w-0.5 before:bg-accent before:content-['']"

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
  const t = useI18n()
  const { agent, status } = mark
  const asking = status === 'blocked'
  const about = saidOf(name)
  const title = about.text || sentBy(t, about) || name
  const last = detail ? saidOf(detail) : undefined
  // An agent's message is told by its sender: what it says is not what you asked.
  const note = last ? sentBy(t, last) : about.text ? sentBy(t, about) : undefined
  // A sender found by its name shows under the title, which then need not be the message whole.
  const underHas = has(note, needle)
  // Hovering, or with its menu open, the row shows the menu's button where its time is.
  const behindMenu = menu
    ? 'group-hover:invisible group-has-[[data-popup-open]]:invisible group-has-[button:focus-visible]:invisible'
    : ''
  return (
    <div className={`group relative ${faded ? 'opacity-60' : ''}`}>
      <Link
        to={to}
        title={hint}
        onDoubleClick={onKeep}
        aria-current={shown ? 'page' : undefined}
        className={`relative flex h-[46px] items-center gap-2.5 bg-(--row) px-3.5 text-inherit no-underline transition-colors duration-75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${GROUNDS[asking ? 'asking' : shown ? 'shown' : 'plain']} ${shown ? BAR : ''}`}
      >
        <MarkSlot mark={mark} past={past} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2 text-[13.5px] leading-5">
            <span className={`min-w-0 flex-1 truncate ${past ? '' : 'font-medium'}`}>
              <Found shown={title} texts={underHas ? [] : [name]} needle={needle} />
            </span>
            {looping ? <Clock size={11} className="flex-none text-faint" /> : null}
            {time ? <span className={`flex flex-none ${behindMenu}`}>{time}</span> : null}
          </span>
          <span className="flex min-w-0 items-baseline gap-[7px] overflow-hidden whitespace-nowrap text-xs leading-[17px] text-faint">
            {asking ? <span className="flex-none font-medium text-warn">{t('active.waiting')}</span> : null}
            {role ? (
              <span title={role} className="max-w-32 min-w-0 truncate font-medium text-muted">
                {role}
              </span>
            ) : null}
            <span className="flex-none">{AGENT_NAMES[agent] ?? agent}</span>
            {/* Gives way before the role does. */}
            {branch ? (
              <span
                title={branch}
                className="max-w-32 min-w-0 shrink-[999] truncate font-mono text-[11px] text-muted"
              >
                {branch}
              </span>
            ) : null}
            {detail || note ? (
              <span className="min-w-[52px] flex-1 truncate">
                <Found shown={note} texts={[last?.text, detail]} needle={needle} />
              </span>
            ) : null}
          </span>
        </span>
      </Link>
      {menu?.length ? (
        <DropdownMenu
          items={menu}
          trigger={
            <button
              type="button"
              aria-label={menuLabel}
              title={menuLabel}
              className="absolute top-[5px] right-3 grid size-5 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-muted opacity-0 hover:bg-hover hover:text-text focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent group-hover:opacity-100 data-[popup-open]:opacity-100"
            >
              <MoreHorizontal size={14} />
            </button>
          }
        />
      ) : null}
    </div>
  )
}
