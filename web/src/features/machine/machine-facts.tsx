// The machine panel's content: what the machine is and, while it is online on an isbell that can
// say, how loaded it is. Mounted only while the panel is open, so its reads stop with it.

import { InfoFacts } from '../../components/info-panel'
import { useI18n } from '../../core/i18n'
import { sharedWithMe } from '../../model/agent-share'
import type { MachineEntry } from '../../model/space'
import { SYSTEM_METHOD } from '../../model/system'
import { machineFacts } from './facts'
import { SetupSection } from './setup-section'
import { useSystem } from './use-system'

export function MachineFacts({ entry }: { entry: MachineEntry }) {
  const t = useI18n()
  const shared = sharedWithMe(entry)
  const able = entry.state.caps.methods.includes(SYSTEM_METHOD)
  const canRead = entry.state.caps.methods.includes('isbell.file.read')
  const sys = useSystem(entry.state.machine.id, entry.online && able)
  return (
    <>
      <InfoFacts groups={machineFacts(t, entry, sys)} />
      {entry.online && !able ? <p className="m-0 text-muted">{t('machine.old')}</p> : null}
      {entry.online && !shared && canRead ? <SetupSection entry={entry} /> : null}
    </>
  )
}
