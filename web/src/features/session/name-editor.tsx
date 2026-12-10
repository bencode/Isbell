// An agent's name on the bar over its tab, given in place. Its name is its role, which the agent takes
// itself: a click turns the name into a field, which says what the name comes to (a new role, one
// carried on, its own renamed or left), and ↵ asks the agent to take it, once it has stopped. Esc,
// a click elsewhere or nothing typed leaves it.

import { Pencil, X } from 'lucide-react'
import { useState } from 'react'
import { useBooks } from '../../core/books'
import { useI18n } from '../../core/i18n'
import { useSpaceView } from '../../core/space'
import { isFallback, shortPane } from '../../model/agent-name'
import type { Session } from '../../model/projects'
import { type NameOutcome, nameOutcome } from '../../model/roles'
import { dropNameRequest, requestName, useNameRequest } from './name-requests'

const NOTE =
  'absolute top-full left-0 z-10 mt-1 w-max max-w-80 rounded-md border border-line bg-raised-2 px-2 py-1 text-xs index-card-lifted'

export function NameEditor({ session }: { session: Session }) {
  const t = useI18n()
  const { mid, paneId } = session
  const runs = useSpaceView().runs[mid] ?? {}
  const run = runs[paneId]
  const book = useBooks()[mid]?.roles
  const request = useNameRequest(mid, paneId)
  // The field's text while naming (null: not naming).
  const [draft, setDraft] = useState<string | null>(null)

  const leave = () => setDraft(null)
  const { [paneId]: _, ...others } = runs
  const outcome = draft && run ? nameOutcome(book, run, draft, others) : undefined
  const save = () => {
    if (!draft || !outcome) return leave()
    if (outcome.kind === 'format' || outcome.kind === 'taken') return
    if (outcome.kind !== 'same') requestName(mid, paneId, draft)
    leave()
  }

  if (draft === null) {
    const asked =
      request && t(`name.${request.phase === 'sending' ? 'sent' : request.phase}`, { name: request.name })
    return (
      <span className="relative flex min-w-0 items-center">
        <button
          type="button"
          onClick={() => run && setDraft(session.role?.name ?? '')}
          disabled={!run}
          title={t(run ? 'name.rename' : 'name.noSession')}
          className={`group -ml-1 flex min-w-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-[13px] font-semibold enabled:cursor-text enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent ${isFallback(session) ? 'text-muted' : 'text-text'}`}
        >
          <span className="min-w-0 truncate">{session.name}</span>
          <Pencil size={11} className="flex-none text-faint group-hover:text-muted" />
        </button>
        {asked ? (
          <span
            className={`ml-1.5 flex min-w-0 items-center gap-1 text-xs ${request.phase === 'failed' ? 'text-danger' : 'text-muted'}`}
          >
            <span className="min-w-0 truncate" title={asked}>
              {asked}
            </span>
            {request.phase === 'sent' || request.phase === 'sending' ? null : (
              <button
                type="button"
                onClick={() => dropNameRequest(mid, paneId)}
                aria-label={t('name.cancel')}
                className="grid flex-none cursor-pointer place-items-center rounded border-0 bg-transparent p-0.5 text-faint hover:bg-hover hover:text-muted"
              >
                <X size={11} />
              </button>
            )}
          </span>
        ) : null}
      </span>
    )
  }
  const note = outcome && outcomeNote(t, outcome)
  const refused = outcome?.kind === 'format' || outcome?.kind === 'taken'
  return (
    <span className="relative -ml-1 min-w-0">
      <input
        // biome-ignore lint/a11y/noAutofocus: it opens on a click meant to type the name
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onFocus={e => e.target.select()}
        onBlur={leave}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') leave()
        }}
        placeholder={session.name}
        aria-label={t('name.rename')}
        aria-invalid={refused}
        spellCheck={false}
        autoCapitalize="off"
        className={`h-7 w-56 rounded-md border bg-bg px-1.5 text-[13px] text-text outline-none ${refused ? 'border-danger' : 'border-accent'}`}
      />
      {note ? <span className={`${NOTE} ${refused ? 'text-danger' : 'text-muted'}`}>{note}</span> : null}
    </span>
  )
}

/** What the field says the name comes to; nothing for the role it has. */
function outcomeNote(t: ReturnType<typeof useI18n>, outcome: NameOutcome): string | undefined {
  switch (outcome.kind) {
    case 'format':
      return t('name.format')
    case 'same':
      return undefined
    case 'taken':
      return t('name.taken', { name: outcome.name, pane: shortPane(outcome.pane) })
    case 'join': {
      const { name, count, leaves } = outcome
      if (!leaves) return t('name.join', { name, count })
      return t(leaves.goes ? 'name.joinLeavingGone' : 'name.joinLeaving', { name, count, from: leaves.name })
    }
    case 'rename':
      return t('name.renameRole', { from: outcome.from })
    case 'move':
      return t('name.move', { from: outcome.from })
    case 'new':
      return t('name.new')
  }
}
