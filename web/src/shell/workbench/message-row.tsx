// A message in the right column, to be read at a glance: its title and text, which say what it is; its
// latest reply, how it stands; a button for each choice it offers; and where it came from and what it is
// about. The replies before the latest, and the rest of a text that runs long, wait to be asked for.

import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, type To } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { lastActive, type Message, type MessageKind } from '../../model/messages'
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
  'cursor-pointer rounded-[3px] no-underline underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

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

const MORE =
  'cursor-pointer rounded-[3px] border-0 bg-transparent p-0 text-xs leading-5 text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const LINE = 20

/** Over how many lines a text is cut, and to how many: few enough for the rest to be worth asking for. */
const CUTS = {
  text: { over: 10, look: 'line-clamp-6' },
  reply: { over: 6, look: 'line-clamp-4' },
}

/** A text, after `lead`; one that runs long is cut until asked for. */
function LongText({ as, lead, text }: { as: keyof typeof CUTS; lead?: ReactNode; text: string }) {
  const t = useI18n()
  const { over, look } = CUTS[as]
  const body = useRef<HTMLParagraphElement>(null)
  const [long, setLong] = useState(false)
  const [all, setAll] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text, cut as the last was, is as high
  useLayoutEffect(() => {
    const p = body.current
    if (!p) return
    const measure = () => setLong(p.scrollHeight > over * LINE)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(p)
    return () => observer.disconnect()
  }, [text, over])
  const toggle = () => {
    flushSync(() => setAll(was => !was))
    // Cut again, a text may have its start out of sight, above.
    if (all) body.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <>
      <p
        ref={body}
        className={`m-0 whitespace-pre-line [overflow-wrap:anywhere] ${long && !all ? look : ''}`}
      >
        {lead}
        {text}
      </p>
      {long ? (
        <button type="button" aria-expanded={all} onClick={toggle} className={MORE}>
          {t(all ? 'messages.showLess' : 'messages.showAll')}
        </button>
      ) : null}
    </>
  )
}

type Props = {
  message: Message
  source: Source | undefined
  /** Who a reply is from, by their role. */
  whoOf: (role: string) => Place
  /** What it links to, and its task. */
  places: (Place & { key: string })[]
  /** The choices it offers; none while `choices` is there. */
  options: readonly string[]
  /** Brings `choices`, with this one picked, by when it returns. */
  onChoose: (label: string) => void
  /** The panel a choice is sent from. */
  choices: ReactNode
  /** Puts `choices` away; without it, they stay. */
  onCancel: (() => void) | undefined
  now: number
}

export function MessageRow(props: Props) {
  const { message, source, whoOf, places, options, onChoose, choices, onCancel, now } = props
  const t = useI18n()
  const row = useRef<HTMLElement>(null)
  const [older, setOlder] = useState(false)
  const kind = KINDS[message.kind]
  const { title, text } = message
  const replies = older ? message.replies : message.replies.slice(-1)
  const earlier = message.replies.length - 1
  const age = (ms: number) => (
    <span title={new Date(ms).toLocaleString(t.locale)} className="flex-none font-mono text-xs text-faint">
      {since(ms, now)}
    </span>
  )

  const choose = (label: string) => {
    onChoose(label)
    const radio = row.current?.querySelector<HTMLInputElement>('input:checked')
    radio?.focus({ preventScroll: true })
    radio?.closest('label')?.scrollIntoView({ block: 'nearest' })
  }
  const cancel = () => {
    onCancel?.()
    row.current?.querySelector<HTMLElement>('[data-option]')?.focus({ preventScroll: true })
  }
  // Escape in what floats over the panel, as its skills' list, comes here too, and is for that.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const ours = e.target instanceof Node && e.currentTarget.contains(e.target)
    if (e.key !== 'Escape' || !onCancel || !ours || e.defaultPrevented) return
    e.stopPropagation()
    cancel()
  }

  return (
    <article
      ref={row}
      className="relative pt-[9px] pr-3.5 pb-2.5 pl-12 text-[13px] leading-5 not-first-of-type:before:absolute not-first-of-type:before:top-0 not-first-of-type:before:right-0 not-first-of-type:before:left-12 not-first-of-type:before:border-t not-first-of-type:before:border-line"
    >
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
          <div className="min-w-0 text-text">{text ? <LongText as="text" text={text} /> : null}</div>
        )}
        <span className="flex-none font-mono text-xs text-faint">M{message.id}</span>
        <span className="ml-auto flex-none">{age(lastActive(message))}</span>
      </div>
      {title && text ? (
        <div className="text-muted">
          <LongText as="text" text={text} />
        </div>
      ) : null}
      {message.replies.length ? (
        <div className="mt-1.5 flex flex-col gap-1 border-l-2 border-line-strong pl-2.5 text-muted">
          {earlier > 0 ? (
            <button
              type="button"
              aria-expanded={older}
              onClick={() => setOlder(was => !was)}
              className={`${MORE} self-start`}
            >
              {older ? t('messages.hideEarlier') : t('messages.earlier', { n: earlier })}
            </button>
          ) : null}
          {replies.map(r => (
            <div key={`${r.time}:${r.text}`} className="flex gap-2.5">
              <div className="min-w-0 flex-1">
                <LongText
                  as="reply"
                  lead={r.role ? <PlaceView place={whoOf(r.role)} look={NAME} /> : null}
                  text={r.text}
                />
              </div>
              {age(r.time)}
            </div>
          ))}
        </div>
      ) : null}
      {options.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {options.map(label => (
            <button
              key={label}
              type="button"
              data-option
              title={label}
              onClick={() => choose(label)}
              className="max-w-full cursor-pointer truncate rounded-md border border-line-strong bg-transparent px-[9px] py-0.5 text-xs leading-[18px] text-text transition-colors duration-75 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      {choices ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape, from any control in it
        <div onKeyDown={onKeyDown} className="mt-2 mb-1">
          {choices}
          {onCancel ? (
            <button type="button" onClick={cancel} className={`${MORE} mt-1`}>
              {t('cancel')}
            </button>
          ) : null}
        </div>
      ) : null}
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
