// A message in the right column, to be read at a glance: its title and text, which say what it is; its
// latest reply, how it stands; a button for each choice it offers; and where it came from and what it is
// about. The replies before the latest, and the rest of a text that runs long, wait to be asked for.

import { type ReactNode, useState } from 'react'
import { Link, type To } from 'react-router'
import { type Cut, LongText } from '../../components/long-text'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { lastActive, type Message, type MessageKind } from '../../model/messages'
import { since } from '../../utils/time'
import { TEXT_BUTTON } from './column'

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
  'cursor-pointer rounded-[3px] no-underline underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

type PlaceProps = { place: Place; look: string; lit?: string; face?: ReactNode }

/** A place's label, in `look`, after its `face`; one that leads somewhere in `lit` too. */
function PlaceView({ place, look, lit = '', face }: PlaceProps) {
  const { title, to, onPeek, onGo } = place
  const label = (
    <>
      {face}
      {place.label}
    </>
  )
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
      <PlaceView
        place={source}
        look="inline-flex flex-none items-center gap-1.5 font-medium text-muted"
        face={
          <span className={`flex-none ${source.gone ? 'opacity-50' : ''}`}>
            <RoleAvatar name={source.label} size="xs" muted={source.plain} />
          </span>
        }
      />
      {source.where ? <span className="min-w-0 truncate">{source.where}</span> : null}
    </span>
  )
}

/** Over how many lines a text is cut, and to how many: few enough for the rest to be worth asking for. */
const TEXT: Cut = { over: 10, look: 'line-clamp-6', line: 20 }
const REPLY: Cut = { over: 6, look: 'line-clamp-4', line: 20 }

type Props = {
  message: Message
  source: Source | undefined
  /** Who a reply is from, by their role. */
  whoOf: (role: string) => Place
  /** What it links to, and its task. */
  places: (Place & { key: string })[]
  /** The choices it offers, to be sent. */
  choices: ReactNode
  now: number
}

export function MessageRow(props: Props) {
  const { message, source, whoOf, places, choices, now } = props
  const t = useI18n()
  const [older, setOlder] = useState(false)
  const labels = { all: t('messages.showAll'), less: t('messages.showLess') }
  const kind = KINDS[message.kind]
  const { title, text } = message
  const replies = older ? message.replies : message.replies.slice(-1)
  const earlier = message.replies.length - 1
  const age = (ms: number) => (
    <span title={new Date(ms).toLocaleString(t.locale)} className="flex-none font-mono text-xs text-faint">
      {since(ms, now, t.locale)}
    </span>
  )

  return (
    <article className="relative pt-[9px] pr-3.5 pb-2.5 pl-12 text-[13px] leading-5 not-first-of-type:before:absolute not-first-of-type:before:top-0 not-first-of-type:before:right-0 not-first-of-type:before:left-12 not-first-of-type:before:border-t not-first-of-type:before:border-line">
      <span
        aria-hidden
        className={`absolute top-[9px] left-4 grid size-5 place-items-center rounded-full bg-[color-mix(in_srgb,currentColor_15%,transparent)] text-xs leading-none font-bold ${kind.tone}`}
      >
        {kind.glyph}
      </span>
      <div className="flex items-baseline gap-[7px]">
        {title ? (
          <h4 className="m-0 min-w-0 text-[13px] leading-5 font-semibold text-text [overflow-wrap:anywhere]">
            {title}
          </h4>
        ) : (
          <div className="min-w-0 text-text">
            {text ? <LongText text={text} cut={TEXT} button={TEXT_BUTTON} labels={labels} /> : null}
          </div>
        )}
        <span className="flex-none font-mono text-xs text-faint">M{message.id}</span>
        <span className="ml-auto flex-none">{age(lastActive(message))}</span>
      </div>
      {title && text ? (
        <div className="text-muted">
          <LongText text={text} cut={TEXT} button={TEXT_BUTTON} labels={labels} />
        </div>
      ) : null}
      {message.replies.length ? (
        <div className="mt-1.5 flex flex-col gap-1 border-l-2 border-line-strong pl-2.5 text-muted">
          {earlier > 0 ? (
            <button
              type="button"
              aria-expanded={older}
              onClick={() => setOlder(was => !was)}
              className={`${TEXT_BUTTON} self-start`}
            >
              {older ? t('messages.hideEarlier') : t('messages.earlier', { n: earlier })}
            </button>
          ) : null}
          {replies.map(r => (
            <div key={`${r.time}:${r.text}`} className="flex gap-2.5">
              <div className="min-w-0 flex-1">
                <LongText
                  text={r.text}
                  lead={r.role ? <PlaceView place={whoOf(r.role)} look={NAME} /> : null}
                  cut={REPLY}
                  button={TEXT_BUTTON}
                  labels={labels}
                />
              </div>
              {age(r.time)}
            </div>
          ))}
        </div>
      ) : null}
      {choices}
      {source || places.length ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs leading-5 text-faint">
          {source ? <SourceView source={source} /> : null}
          {places.map(({ key, ...place }) => (
            <PlaceView key={key} place={place} look="max-w-full truncate" lit="text-accent" />
          ))}
        </div>
      ) : null}
    </article>
  )
}
