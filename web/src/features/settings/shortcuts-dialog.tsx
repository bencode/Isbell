// Every keyboard shortcut, as this keyboard has it, from the one table they are kept in.

import { Modal } from '../../components/dialog'
import { useI18n } from '../../core/i18n'
import { comboKeys, GROUPS, OURS, THEIRS } from '../../model/shortcuts'
import { MAC } from '../../utils/shortcuts'

const ALL = [...Object.values(OURS), ...THEIRS]

function Line({ shortcut }: { shortcut: (typeof ALL)[number] }) {
  const t = useI18n()
  return (
    <li className="flex min-h-8 items-center gap-2.5 border-t border-line py-1 text-[13.5px]">
      <span className="min-w-0 flex-1">
        {t(shortcut.label)}
        {'note' in shortcut ? <span className="block text-xs text-faint">{t(shortcut.note)}</span> : null}
      </span>
      {shortcut.keys.map(combo => {
        const names = comboKeys(combo, MAC)
        return (
          <span key={names.join()} className="flex flex-none gap-[3px]">
            {names.map(name => (
              <kbd
                key={name}
                className="grid h-[21px] min-w-[21px] place-items-center rounded-[5px] border border-b-2 border-line-strong bg-bg px-[5px] font-mono text-[11.5px] leading-none"
              >
                {name}
              </kbd>
            ))}
          </span>
        )
      })}
    </li>
  )
}

export function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useI18n()
  return (
    <Modal wide open={open} onOpenChange={onOpenChange} title={t('keys.open')} closeLabel={t('close')}>
      <div className="gap-x-9 sm:columns-2">
        {GROUPS.map(group => (
          <section key={group} className="break-inside-avoid pb-4">
            <h3 className="mt-0 mb-1 text-xs font-semibold text-faint">{t(`keys.${group}`)}</h3>
            <ul className="m-0 list-none p-0">
              {ALL.filter(s => s.group === group).map(s => (
                <Line key={s.label} shortcut={s} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  )
}
