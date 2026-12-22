// A message in the right column. Closed: its title, the last said on it with who said it, and a button
// for each choice it offers. Opened, in place: all of its text and replies, its choices to send, and
// where it came from and what it is about. Its names and links go where they say.

import { Check } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useRef } from 'react'
import { Link, type To } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { digest, lastActive, type Message, type MessageKind } from '../../model/messages'
import { since } from '../../utils/time'

const KINDS: Readonly<Record<MessageKind, { glyph: string; tone: string }>> = {
  ask: { glyph: '?', tone: 'text-warn' },
  warn: { glyph: '!', tone: 'text-danger' },
  done: { glyph: '✓', tone: 'text-ok' },
  info: { glyph: 'i', tone: 'text-faint' },
}

/** What a name or a link leads to: an agent looked at (`onPeek`), a page gone to (`to`, with `onGo` as
 * it goes), or neither. */
export type Place = { label: string; title?: string; to?: To; onPeek?: () => void; onGo?: () => void }

/** Who sent a message. */
export type Source = Place & {
  /** An agent with no role, called by its kind. */
  plain: boolean
  /** Its session ended. */
  gone: boolean
  /** Its project, and its machine once more than one has messages. */
  where: string
}

const GOES =
  'relative z-[1] cursor-pointer rounded-[3px] no-underline underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/** A place's label, in `look`; one that leads somewhere in `lit` too. */
function PlaceView({ place, look, lit = '' }: { place: Place; look: string; lit?: string }) {
  const { label, title, to, onPeek, onGo } = place
  if (onPeek)
    return (
      <button
        type="button"
        onClick={onPeek}
        title={title}
        className={`${GOES} ${look} ${lit} border-0 bg-transparent p-0`}
      >
        {label}
      </button>
    )
  if (to)
    return (
      <Link to={to} onClick={onGo} title={title} className={`${GOES} ${look} ${lit}`}>
        {label}
      </Link>
    )
  return (
    <span title={title} className={look}>
      {label}
    </span>
  )
}

const NAME = 'mr-1.5 font-medium text-text'

function SourceView({ source }: { source: Source }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      <span className={`flex-none ${source.gone ? 'opacity-50' : ''}`}>
        <RoleAvatar name={source.label} size="xs" muted={source.plain} />
      </span>
      <PlaceView place={source} look="flex-none font-medium text-muted" />
      {source.where ? <span className="min-w-0 truncate">{source.where}</span> : null}
    </span>
  )
}

type Props = {
  /** Its machine and number, told on its element for the list to find it by. */
  id: string
  message: Message
  source: Source | undefined
  /** Who a reply is from, by their role. */
  whoOf: (role: string) => Place
  /** What it links to, and its task. */
  places: (Place & { key: string })[]
  /** The choice sent, in words. */
  picked: string | undefined
  /** The choices to offer while it is closed. */
  options: readonly string[]
  onChoose: (label: string) => void
  /** The panel its choices are sent from. */
  choices: ReactNode
  open: boolean
  /** Opens or closes it, done once it returns. */
  onToggle: () => void
  now: number
}

export function MessageRow(props: Props) {
  const { id, message, source, whoOf, places, picked, options, onChoose, choices, open, onToggle, now } =
    props
  const t = useI18n()
  const title = useRef<HTMLButtonElement>(null)
  const kind = KINDS[message.kind]
  const { heading, titled, latest } = digest(message)
  const age = (ms: number) => (
    <span title={new Date(ms).toLocaleString(t.locale)} className="flex-none font-mono text-xs text-faint">
      {since(ms, now)}
    </span>
  )
  const reply = latest?.reply
  const who = reply ? (reply.role ? whoOf(reply.role) : undefined) : source

  // Escape in what floats over the row, as its skills' list, comes here too, and is for that.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const ours = e.target instanceof Node && e.currentTarget.contains(e.target)
    if (e.key !== 'Escape' || !open || !ours || e.defaultPrevented) return
    e.stopPropagation()
    onToggle()
    title.current?.focus({ preventScroll: true })
  }

  return (
    <article
      data-message={id}
      onKeyDown={onKeyDown}
      className={`relative pt-[9px] pr-3.5 pb-2.5 pl-12 text-[13px] leading-5 not-first-of-type:before:absolute not-first-of-type:before:top-0 not-first-of-type:before:right-0 not-first-of-type:before:left-12 not-first-of-type:before:border-t not-first-of-type:before:border-line ${open ? '' : 'hover:bg-(--row-hover) hover:[--faint:var(--muted)]'}`}
    >
      {open ? <span aria-hidden className="absolute inset-y-[7px] left-0 w-0.5 bg-accent" /> : null}
      <span
        aria-hidden
        className={`absolute top-[9px] left-4 grid size-5 place-items-center rounded-full bg-[color-mix(in_srgb,currentColor_15%,transparent)] text-xs leading-none font-bold ${kind.tone}`}
      >
        {kind.glyph}
      </span>
      {/* The title takes the clicks of the whole row; of an open one, whose text is to be selected,
          only those around it. */}
      <div className={`flex items-baseline gap-[7px] ${open ? 'relative' : ''}`}>
        <button
          ref={title}
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={`min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left text-text outline-none after:absolute focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent ${titled ? 'font-semibold' : ''} ${open ? 'whitespace-pre-line after:-top-[9px] after:-right-3.5 after:bottom-0 after:-left-12 [overflow-wrap:anywhere]' : 'truncate after:inset-0'}`}
        >
          {heading}
        </button>
        <span className={`flex-none font-mono text-xs text-faint ${open ? '' : '@max-[300px]:hidden'}`}>
          M{message.id}
        </span>
        <span className="ml-auto flex-none">{age(lastActive(message))}</span>
      </div>
      {open ? (
        <>
          {titled && message.text ? (
            <p className="m-0 whitespace-pre-line text-text [overflow-wrap:anywhere]">{message.text}</p>
          ) : null}
          {message.replies.length ? (
            <div className="mt-1.5 flex flex-col gap-1.5 border-l-2 border-line-strong pl-2.5 text-muted">
              {message.replies.map(r => (
                <div key={`${r.time}:${r.text}`} className="flex gap-2.5">
                  <div className="min-w-0 flex-1 whitespace-pre-line [overflow-wrap:anywhere]">
                    {r.role ? <PlaceView place={whoOf(r.role)} look={NAME} /> : null}
                    {r.text}
                  </div>
                  {age(r.time)}
                </div>
              ))}
            </div>
          ) : null}
          {choices ? <div className="mt-2">{choices}</div> : null}
          {source || places.length ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs leading-5 text-faint">
              {source ? <SourceView source={source} /> : null}
              {places.map(({ key, ...place }) => (
                <PlaceView key={key} place={place} look="max-w-full truncate" lit="text-accent" />
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {picked ? (
            <p className="m-0 line-clamp-2 text-muted [overflow-wrap:anywhere]">
              <Check aria-hidden size={13} className="mr-1 inline align-[-2px] text-ok" />
              {picked}
            </p>
          ) : who || latest ? (
            <p className="m-0 line-clamp-2 text-muted [overflow-wrap:anywhere]">
              {who ? <PlaceView place={who} look={NAME} /> : null}
              {latest?.text}
            </p>
          ) : null}
          {options.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {options.map(label => (
                <button
                  key={label}
                  type="button"
                  title={label}
                  onClick={() => onChoose(label)}
                  className="relative z-[1] max-w-full cursor-pointer truncate rounded-md border border-line-strong bg-transparent px-[9px] py-0.5 text-xs leading-[18px] text-text transition-colors duration-75 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </article>
  )
}
