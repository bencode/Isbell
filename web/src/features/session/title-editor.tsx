// An agent's title on the bar over its tab, given in place: a click turns it into a field, ↵ gives
// its pane that title in herdr, an empty one takes it away, back to the task its agent names; Esc
// or a click elsewhere leaves it. Its role (who it is) is not given here.

import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { isFallback } from '../../model/agent-name'
import { renamePane } from '../../model/herdr'
import type { Session } from '../../model/projects'
import { composing } from '../../utils/submit-key'

/** The longest title given: a tab shows far less. */
const MAX_TITLE = 200

export function TitleEditor({ session, secondary = false }: { session: Session; secondary?: boolean }) {
  const t = useI18n()
  const space = useSpace()
  const { mid, paneId } = session
  // The field's text while giving a title (null: not giving one).
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const leave = () => {
    setDraft(null)
    setError(undefined)
  }
  const save = async () => {
    if (draft === null || busy) return
    const title = draft.trim().slice(0, MAX_TITLE) || null
    if (title === (session.title ?? null)) return leave()
    setBusy(true)
    setError(undefined)
    try {
      await renamePane(space.call, mid, paneId, title)
      await space.refreshShells(mid)
      leave()
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setBusy(false)
    }
  }

  if (draft === null) {
    const tone = secondary
      ? 'font-normal text-muted hover:text-text'
      : `font-semibold ${isFallback(session) ? 'text-muted' : 'text-text'}`
    return (
      <button
        type="button"
        onClick={() => setDraft(session.title ?? '')}
        title={t('title.edit')}
        className={`group -ml-1 flex min-w-0 cursor-text items-center gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-[13px] hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent ${tone}`}
      >
        <span className="min-w-0 truncate">{session.name}</span>
        <Pencil
          size={11}
          className="flex-none text-faint opacity-0 transition-opacity duration-75 group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </button>
    )
  }
  return (
    <span className="relative -ml-1 min-w-0 max-w-72 flex-1">
      <input
        // biome-ignore lint/a11y/noAutofocus: it opens on a click meant to type the title
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onFocus={e => e.target.select()}
        onBlur={() => !busy && leave()}
        onKeyDown={e => {
          if (composing(e.nativeEvent)) return
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape') {
            // The title's, not the drawer's it may be in.
            e.stopPropagation()
            leave()
          }
        }}
        disabled={busy}
        maxLength={MAX_TITLE}
        placeholder={t('title.placeholder')}
        aria-label={t('title.edit')}
        spellCheck={false}
        className="h-7 w-full rounded-md border border-accent bg-bg px-1.5 text-[13px] text-text outline-none"
      />
      {error ? (
        <span className="absolute top-full left-0 z-10 mt-1 w-max max-w-80 rounded-md border border-line bg-raised-2 px-2 py-1 text-xs text-danger index-card-lifted">
          {error}
        </span>
      ) : null}
    </span>
  )
}
