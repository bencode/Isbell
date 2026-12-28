// The machine panel's content: whether the machine is online, how this page reaches it, how loaded it
// is and what of its setup needs work; the rest under More. Mounted only while the panel is open, so
// its reads stop with it.

import { ChevronDown } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { FactList } from '../../components/info-panel'
import { useI18n } from '../../core/i18n'
import { connectionFacts, useLink } from '../../core/link'
import { useMachineSetup } from '../../core/machine-setup'
import { RELAY_URL, useSpaceView } from '../../core/space'
import { sharedWithMe } from '../../model/agent-share'
import type { MachineEntry } from '../../model/space'
import { SYSTEM_METHOD } from '../../model/system'
import { aboutFacts, type Gauge, gauges } from './facts'
import { SetupRest, SetupStatus } from './setup-section'
import { useSystem } from './use-system'

const PART = 'border-t border-line pt-3.5'
/** From here on, a gauge says it is nearly full. */
const HOT = 90

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <span
      aria-hidden
      className={`size-2 flex-none rounded-full ${online ? 'bg-ok' : 'shadow-[inset_0_0_0_1.5px_var(--faint)]'}`}
    />
  )
}

/** `named` is false where the machine's name already stands above; `children` come after its state. */
export function MachineFacts({
  entry,
  named = true,
  children,
}: {
  entry: MachineEntry
  named?: boolean
  children?: ReactNode
}) {
  const t = useI18n()
  const [more, setMore] = useState(false)
  const { online } = entry
  const { machine, caps } = entry.state
  const able = caps.methods.includes(SYSTEM_METHOD)
  const checked = online && !sharedWithMe(entry) && caps.methods.includes('isbell.file.read')
  const sys = useSystem(machine.id, online && able)
  const check = useMachineSetup(entry, checked)
  const { status } = useSpaceView()
  const { via, ...link } = useLink(machine.id, online ? 'calls' : undefined)
  const reached = online && via ? via : undefined
  const rtt = reached && reached !== 'relay' ? link.stats?.rttMs : undefined
  const state = [
    t(online ? 'facts.online' : 'facts.offline'),
    reached && t(`via.${reached}`),
    rtt !== undefined && `${rtt} ms`,
  ]
  return (
    <>
      <div>
        {named ? (
          <h2 className="m-0 flex items-center gap-2 text-[15px] font-semibold">
            <OnlineDot online={online} />
            <span className="min-w-0 wrap-anywhere">{machine.name}</span>
          </h2>
        ) : null}
        <p className={`m-0 text-[12.5px] text-muted ${named ? 'pl-4' : ''}`}>
          {state.filter(Boolean).join(' · ')}
        </p>
      </div>
      {children}
      {!online ? null : able ? (
        <div
          className={`${PART} grid auto-rows-[minmax(28px,auto)] grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1`}
        >
          {gauges(t, sys).map(gauge => (
            <GaugeRow key={gauge.label} gauge={gauge} />
          ))}
        </div>
      ) : (
        <p className={`${PART} m-0 text-muted`}>{t('machine.old')}</p>
      )}
      {checked ? (
        <div className={PART}>
          <SetupStatus check={check} />
        </div>
      ) : null}
      <div className="border-t border-line pt-1">
        <button
          type="button"
          aria-expanded={more}
          onClick={() => setMore(!more)}
          className="flex min-h-9 w-full cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent p-0 text-left text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ChevronDown
            aria-hidden
            size={14}
            className={`transition-transform duration-100 motion-reduce:transition-none ${more ? '' : '-rotate-90'}`}
          />
          {t('machine.more')}
        </button>
        {more ? (
          <div className="flex flex-col gap-2 pt-1">
            <FactList rows={aboutFacts(t, entry, sys)} />
            {checked && check.setup ? <SetupRest setup={check.setup} /> : null}
            {reached ? (
              <FactList
                rows={connectionFacts(t, { via: reached, relay: { url: RELAY_URL, status }, ...link }).rows}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  )
}

function GaugeRow({ gauge: { label, percent, text } }: { gauge: Gauge }) {
  return (
    <div className="contents">
      <span className="text-muted">{label}</span>
      <span aria-hidden className="h-[5px] overflow-hidden rounded-[3px] bg-raised-2">
        <span
          className={`block h-full ${percent >= HOT ? 'bg-warn' : 'bg-faint'}`}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="text-right tabular-nums">{text}</span>
    </div>
  )
}
