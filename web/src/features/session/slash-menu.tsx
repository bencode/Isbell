// The agent's slash commands and skills, offered above the reply box as a command's name is typed:
// picked by ↑ ↓ and Enter or Tab on a keyboard, by a tap on a phone; Esc puts the list away.

import { ArrowUpRight } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import {
  chosen,
  hasSlash,
  type SlashItem,
  slashItems,
  startsWithTyped,
  typingCommand,
} from '../../model/chat/slash'
import { skillsForProject } from '../../model/skills'
import { composing } from '../../utils/submit-key'

/** The list for the words in the reply box, and the keys that move in it and pick from it. */
export function useSlashMenu(
  mid: string,
  kind: string | undefined,
  project: string,
  text: string,
  setText: (text: string) => void,
) {
  // Skills are asked for once a command's name is being typed, not before.
  const { skills } = useMachineSkills(mid, [project], typingCommand(text) && hasSlash(kind))
  const items = slashItems(kind, skillsForProject(skills, project), text)
  const id = useId()
  // Where the list stands, whether a row was moved to, and whether Esc put it away, for these
  // words: any change to them starts the list again at the top.
  const fresh = { text, at: 0, moved: false, away: false }
  const [nav, setNav] = useState(fresh)
  if (nav.text !== text) setNav(fresh)
  const mine = nav.text === text ? nav : fresh
  const open = items.length > 0 && !mine.away
  const at = Math.min(mine.at, Math.max(items.length - 1, 0))

  const pick = (item: SlashItem) => setText(chosen(item))

  /** Takes the keys the list answers to while it is open; whether it took this one. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const plain = !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
    if (!open || !plain || composing(e.nativeEvent)) return false
    const item = items[at]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : items.length - 1
      setNav({ text, at: (at + step) % items.length, moved: true, away: false })
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      // Unless a row was moved to, Enter sends what is typed when it names a command in full, or
      // when no name starts with it: a command not in the table goes as typed. Tab always picks.
      const asTyped = items.some(i => i.insert === text) || !startsWithTyped(item, text)
      if (!item || (e.key === 'Enter' && asTyped && !mine.moved)) return false
      pick(item)
    } else if (e.key === 'Escape') setNav({ ...mine, away: true })
    else return false
    e.preventDefault()
    // Esc puts away the list, not the drawer or dialog the reply box is in.
    e.stopPropagation()
    return true
  }

  /** What the reply box tells a screen reader of the list its keys move in. */
  const field = open ? { 'aria-controls': id, 'aria-activedescendant': `${id}-${at}` } : {}
  return { id, items: open ? items : [], at, pick, onKeyDown, field }
}

export function SlashMenu({
  id,
  items,
  at,
  onPick,
  className = '',
}: {
  id: string
  items: SlashItem[]
  at: number
  onPick: (item: SlashItem) => void
  className?: string
}) {
  const t = useI18n()
  const list = useRef<HTMLDivElement>(null)
  // The row moved to is kept in the list's own view, the page left where it is.
  useEffect(() => {
    const box = list.current
    const row = box?.children[at]
    if (!box || !(row instanceof HTMLElement)) return
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
  }, [at])
  if (!items.length) return null
  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={t('slash.label')}
      className={`z-20 max-h-72 overflow-auto rounded-lg border border-line-strong bg-raised p-1 shadow-lg ${className}`}
    >
      {items.map((item, i) => (
        <button
          type="button"
          key={`${item.skill ? 'skill' : 'command'} ${item.insert}`}
          id={`${id}-${i}`}
          role="option"
          // The reply box keeps the focus; its keys move in the list.
          tabIndex={-1}
          aria-selected={i === at}
          // The reply box keeps the focus, and a phone its keyboard.
          onMouseDown={e => e.preventDefault()}
          onClick={() => onPick(item)}
          className={`flex min-h-9 w-full cursor-pointer items-baseline gap-2 rounded-md border-0 px-2.5 py-1.5 text-left text-[13px] ${i === at ? 'bg-selected' : 'bg-transparent hover:bg-hover'}`}
        >
          <span className="flex-none font-mono text-text">{item.label}</span>
          {item.argsKey || item.args ? (
            <span className="flex-none font-mono text-[12px] text-faint">
              {item.argsKey ? t(item.argsKey) : item.args}
            </span>
          ) : null}
          <span className="min-w-0 flex-1 truncate text-muted">
            {item.hintKey ? t(item.hintKey) : item.hint}
          </span>
          {item.terminal ? (
            <span className="flex flex-none items-center gap-0.5 text-[11.5px] text-faint">
              {t('slash.terminal')}
              <ArrowUpRight size={12} />
            </span>
          ) : item.skill ? (
            <span className="flex-none text-[11.5px] text-faint">{t('slash.skill')}</span>
          ) : null}
        </button>
      ))}
    </div>
  )
}
