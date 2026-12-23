// The agent's /model menu, over the reply box: what the menu shows, one step of it after another, each
// tap pressing the agent's own keys.

import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Button } from '../../components/button'
import { effortLabel, useI18n } from '../../core/i18n'
import { tapOf } from '../../model/model-menu'
import { composing } from '../../utils/submit-key'
import { TerminalLink } from './context'
import { MenuOption } from './menu-options'
import type { ModelMenuState } from './use-model-menu'

const SEARCH_MS = 300

const MORE =
  'w-full cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-center text-xs text-muted hover:bg-hover active:bg-press disabled:cursor-default disabled:opacity-55 pointer-coarse:py-2.5'
const STEP =
  'grid size-7 cursor-pointer place-items-center rounded-md border border-line bg-raised p-0 text-text hover:bg-hover active:bg-press disabled:cursor-default disabled:opacity-55 pointer-coarse:size-10'

export function ModelPanel({
  kind,
  state,
  large = false,
  field,
}: {
  kind: string | undefined
  state: ModelMenuState
  /** For a finger. */
  large?: boolean
  /** The reply box, which takes the keys back once the panel closes. */
  field?: RefObject<HTMLTextAreaElement | null> | undefined
}) {
  const t = useI18n()
  const { shown, busy } = state
  const menu = shown?.menu
  const box = useRef<HTMLElement>(null)
  const open = !!shown
  // Esc is the panel's while it is open. Closed with the keys still in it, it leaves them nowhere.
  useEffect(() => {
    if (!open) return
    box.current?.focus({ preventScroll: true })
    return () => {
      // Words selected meanwhile, as to copy them, stay so.
      if (document.activeElement !== document.body || document.getSelection()?.isCollapsed === false) return
      field?.current?.focus({ preventScroll: true })
    }
  }, [open, field])
  if (!shown) return null

  const { problem } = shown
  const takes = menu && tapOf(kind, menu) === 'move'
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label={t('model.title')}
      onKeyDown={e => {
        if (e.key !== 'Escape' || composing(e.nativeEvent)) return
        e.preventDefault()
        // The panel, not the drawer or dialog the chat is in.
        e.stopPropagation()
        state.close()
      }}
      className="absolute right-0 bottom-full left-0 z-20 mb-1.5 flex max-h-[min(60vh,480px)] flex-col gap-2 rounded-lg border border-line-strong bg-raised-2 p-3 shadow-lg outline-none"
    >
      <div className="flex items-center gap-2">
        <h2 className="m-0 min-w-0 flex-1 truncate text-[13.5px] font-semibold">
          {t(menu ? `model.${menu.step}` : 'model.title')}
        </h2>
        <button
          type="button"
          onClick={state.close}
          aria-label={t('model.close')}
          title={t('model.close')}
          className="grid size-7 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-muted hover:bg-hover hover:text-text pointer-coarse:size-10"
        >
          <X size={15} />
        </button>
      </div>

      {menu?.body && menu.step !== 'models' ? (
        <p className="m-0 text-xs leading-relaxed text-muted">{menu.body}</p>
      ) : null}
      {menu?.search !== undefined ? (
        <Search found={menu.search} busy={busy} large={large} onSearch={state.search} />
      ) : null}

      {menu ? (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-auto *:flex-none">
          {menu.above ? (
            <button type="button" disabled={busy} onClick={() => state.more('up')} className={MORE}>
              {t('model.above')}
            </button>
          ) : null}
          {menu.rows.map(row => (
            <MenuOption
              key={row.key}
              label={row.label}
              description={row.note}
              selected={row.at}
              disabled={busy}
              large={large}
              aside={
                row.current ? (
                  <Check size={15} aria-label={t('model.current')} className="mt-0.5 flex-none text-accent" />
                ) : null
              }
              onClick={() => state.tap(row)}
            />
          ))}
          {menu.rows.length ? null : <p className="m-0 px-1 text-xs text-muted">{t('model.none')}</p>}
          {menu.below ? (
            <button type="button" disabled={busy} onClick={() => state.more('down')} className={MORE}>
              {t('model.below')}
            </button>
          ) : null}
        </div>
      ) : problem ? null : (
        <p className="m-0 text-xs text-muted">{t('model.opening')}</p>
      )}

      {takes ? (
        <div className="flex items-center gap-2">
          {menu.effort ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => state.adjust('left')}
                aria-label={t('model.less')}
                className={STEP}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="min-w-16 text-center text-[13px]">
                {t('model.effort', { effort: effortLabel(t, menu.effort) })}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => state.adjust('right')}
                aria-label={t('model.harder')}
                className={STEP}
              >
                <ChevronRight size={14} />
              </button>
            </>
          ) : null}
          <span className="flex-1" />
          <Button variant="primary" disabled={busy} onClick={state.take}>
            {t('model.take')}
          </Button>
        </div>
      ) : null}

      {problem ? (
        <p className="m-0 text-xs text-danger">
          {problem === 'lost' ? t('model.lost') : problem.text}{' '}
          <TerminalLink>{t('session.terminal')}</TerminalLink>
        </p>
      ) : (
        <p className={`m-0 text-xs ${kind === 'agy' ? 'text-warn' : 'text-faint'}`}>
          {t(kind === 'agy' ? 'model.agyDefault' : 'model.session')}
        </p>
      )}
    </section>
  )
}

/** Words narrowing the list, given to the agent once they are no longer being typed. */
function Search({
  found,
  busy,
  large,
  onSearch,
}: {
  /** Those the agent's list is narrowed by. */
  found: string
  busy: boolean
  large: boolean
  onSearch: (words: string) => void
}) {
  const t = useI18n()
  const [words, setWords] = useState(found)
  const give = useRef(onSearch)
  give.current = onSearch
  // Those last given, so that ones the agent takes otherwise are not given over and over.
  const given = useRef(found)
  useEffect(() => {
    if (busy || words === given.current) return
    const timer = setTimeout(() => {
      given.current = words
      give.current(words)
    }, SEARCH_MS)
    return () => clearTimeout(timer)
  }, [words, busy])
  return (
    <input
      value={words}
      onChange={e => setWords(e.target.value)}
      placeholder={t('model.search')}
      aria-label={t('model.search')}
      className={`flex-none rounded-md border border-line bg-raised text-text outline-none placeholder:text-faint focus:border-accent ${large ? 'h-11 px-3 text-[16px]' : 'h-8 px-2.5 text-[13px]'}`}
    />
  )
}
