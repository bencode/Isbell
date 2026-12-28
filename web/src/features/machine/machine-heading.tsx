// A machine's name over what the phone's list shows of it: one that folds them away, saying while they
// are how many ask and how many work.

import { ChevronDown, ChevronRight } from 'lucide-react'
import { useI18n } from '../../core/i18n'

type Heading = {
  name: string
  count: number
  asking?: number
  running?: number
  open: boolean
  onToggle?: () => void
}

export function MachineHeading({ name, count, asking = 0, running = 0, open, onToggle }: Heading) {
  const t = useI18n()
  const inner = (
    <>
      {onToggle ? open ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}
      <span className="min-w-0 truncate">{name}</span>
      <span className="flex-none font-mono font-medium">· {count}</span>
      {!open && asking ? (
        <State dot="bg-warn" look="text-warn" label={t('active.waiting')} n={asking} />
      ) : null}
      {!open && running ? (
        <State dot="bg-accent" look="text-accent" label={t('active.running')} n={running} />
      ) : null}
    </>
  )
  const look = 'flex h-7 min-w-0 flex-none items-center gap-1 px-2 text-[12.5px] font-semibold text-faint'
  return onToggle ? (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`${look} cursor-pointer rounded-md border-0 bg-transparent text-left hover:bg-hover active:bg-press hover:text-text focus-visible:outline-2 focus-visible:outline-accent`}
    >
      {inner}
    </button>
  ) : (
    <h3 className={`${look} m-0`}>{inner}</h3>
  )
}

function State({ dot, look, label, n }: { dot: string; look: string; label: string; n: number }) {
  return (
    <span className={`ml-1 inline-flex flex-none items-center gap-1 ${look}`}>
      <span aria-hidden className={`size-[7px] rounded-full ${dot}`} />
      {label} {n}
    </span>
  )
}
