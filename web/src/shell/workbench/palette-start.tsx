// What ⌘K starts a new session with, in the place of its list: the project's start templates, the one
// started last first, and a plain shell. ⌫ with nothing typed goes back.

import { Autocomplete } from '@base-ui/react/autocomplete'
import { SquareTerminal } from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { SHELL, type useStartSession } from '../../features/session/use-start-session'
import { agentKindName } from '../../model/agent-name'
import type { Project } from '../../model/projects'
import { plain, type StartTemplate } from '../../model/start-templates'
import { composing } from '../../utils/submit-key'

// The highlighted row's ground, which its dot's ring takes on too; on it a greyed face stands off, and
// what is faint is a step darker.
export const ITEM =
  'flex h-10 cursor-pointer items-center gap-[11px] rounded-md [--row:var(--raised)] data-highlighted:[--face:var(--raised)] data-highlighted:[--faint:var(--muted)] data-highlighted:[--row:color-mix(in_srgb,var(--text)_10%,var(--raised))] px-2.5 text-[13.5px] text-text outline-none select-none bg-(--row) data-disabled:cursor-default data-disabled:bg-transparent data-disabled:text-faint'
export const LIST = 'min-h-0 overflow-auto p-1.5 empty:hidden'
export const LABEL = 'text-[11px] font-semibold tracking-[0.04em] text-faint'
export const NOTHING = 'm-0 px-4 py-6 text-center text-[13px] text-faint empty:hidden'
/** Holds an icon where the other rows have a face. */
export const MARK = 'grid size-6 flex-none place-items-center text-muted'

/** `open`: the palette stays; it keeps the cursor until it closes. `moved`: shown in the place of the
 * other list, it takes the cursor itself; as the palette opens, the dialog gives it, and later gives it
 * back to where it was. */
export function PaletteInput({
  open,
  moved,
  placeholder,
  onKeyDown,
}: {
  open: boolean
  moved: boolean
  placeholder: string
  onKeyDown: NonNullable<ComponentProps<typeof Autocomplete.Input>['onKeyDown']>
}) {
  return (
    <Autocomplete.Input
      autoFocus={moved}
      onKeyDown={e => {
        // Held down, ↵ would go on to choose from the list that comes next.
        if (e.key === 'Enter' && e.repeat) {
          e.preventDefault()
          e.preventBaseUIHandler()
        } else onKeyDown(e)
      }}
      // A terminal that comes up under it, as in the peek just opened, takes the keys: the next ↵
      // would answer its agent.
      onBlur={e => {
        if (open && e.relatedTarget) e.currentTarget.focus()
      }}
      placeholder={placeholder}
      className="h-12 flex-none border-0 border-b border-line bg-transparent px-4 text-[15px] text-text outline-none"
    />
  )
}

/** `template`: none for the shell. */
type Row = { name: string; template?: StartTemplate; able: boolean }

export function StartChoices({
  open,
  moved,
  project,
  last,
  session: { templates, starting, start },
  error,
  onBack,
  onClose,
}: {
  open: boolean
  moved: boolean
  project: Project
  /** The template started last, by its name. */
  last: string | null
  session: ReturnType<typeof useStartSession>
  /** Why the last start in it failed. */
  error: string | undefined
  onBack: () => void
  onClose: () => void
}) {
  const t = useI18n()
  const [query, setQuery] = useState('')
  const isLast = (row: Row) => row.able && row.name === last
  const listed = templates.map(({ template, able }): Row => ({ name: template.name, template, able }))
  const rows: Row[] = [
    ...listed.filter(isLast),
    ...listed.filter(row => !isLast(row)),
    { name: t('info.terminal'), able: true },
  ]
  return (
    <Autocomplete.Root
      inline
      open
      // Choosing one leaves the list as it is, to say it is starting.
      onOpenChange={(stays, { reason }) => stays || reason === 'item-press' || onClose()}
      items={rows}
      value={query}
      onValueChange={setQuery}
      itemToStringValue={row => row.name}
      autoHighlight="always"
    >
      <PaletteInput
        open={open}
        moved={moved}
        placeholder={t('palette.startWith')}
        onKeyDown={e => {
          // Held down to clear what was typed, it stops there.
          if (e.key !== 'Backspace' || query || e.repeat || composing(e.nativeEvent)) return
          if (starting === undefined) onBack()
        }}
      />
      <p className={`m-0 truncate px-4 pt-3 pb-1 ${LABEL}`} title={project.display}>
        {t('session.startIn', { path: project.display })}
      </p>
      <Autocomplete.Empty className={NOTHING}>{t('palette.empty')}</Autocomplete.Empty>
      <Autocomplete.List className={LIST}>
        {({ name, template, able }: Row) => (
          <Autocomplete.Item
            key={template ? name : SHELL}
            value={{ name, template, able }}
            disabled={!able}
            title={able ? template?.command : t('templates.old')}
            onClick={() => void start(template ? { template } : 'shell')}
            className={ITEM}
          >
            {template ? (
              <RoleAvatar name={agentKindName(template.agent) ?? '·'} size="list" muted />
            ) : (
              <span className={MARK}>
                <SquareTerminal size={15} strokeWidth={1.5} absoluteStrokeWidth />
              </span>
            )}
            <span
              className={`min-w-0 truncate font-medium ${template && plain(template) ? 'font-mono' : ''}`}
            >
              {name}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint">
              {template && !plain(template) ? template.agent : null}
            </span>
            {starting === (template ? name : SHELL) ? (
              <span className="flex-none text-[12.5px] text-faint">{t('ns.starting')}</span>
            ) : null}
          </Autocomplete.Item>
        )}
      </Autocomplete.List>
      {error ? <p className="m-0 px-4 pb-3 text-[12.5px] text-danger">{error}</p> : null}
    </Autocomplete.Root>
  )
}
