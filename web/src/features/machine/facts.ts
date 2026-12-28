// What the machine panel says about a machine, in the current language: how full its CPU, memory and
// disk are, once its gateway has been read, and what it is.

import type { InfoGroup } from '../../components/info-panel'
import type { T } from '../../core/i18n'
import { formatSize } from '../../model/files/content'
import type { MachineEntry } from '../../model/space'
import type { System } from '../../model/system'
import { since } from '../../utils/time'

type Fact = InfoGroup['rows'][number]

/** How full something is: `percent`, 0 to 100, and what to say of it. */
export type Gauge = { label: string; percent: number; text: string }

/** The items there are: a fact a machine does not offer is left out. */
const present = <Item>(items: (Item | false | null)[]): Item[] =>
  items.filter((item): item is Item => item !== false && item !== null)

const share = (part: number, total: number) =>
  total > 0 ? Math.min(100, Math.max(0, Math.round((part / total) * 100))) : 0

/** Until the first reading, each gauge stands empty, for the panel to keep its height. */
export function gauges(t: T, sys: System | undefined): Gauge[] {
  if (!sys)
    return [t('facts.cpu'), t('facts.memory'), t('facts.disk')].map(label => ({
      label,
      percent: 0,
      text: '—',
    }))
  const { cpu, memory, disk } = sys
  const busy = share(cpu.usage, 100)
  return present([
    { label: t('facts.cpu'), percent: busy, text: `${busy}%` },
    {
      label: t('facts.memory'),
      percent: share(memory.used, memory.total),
      text: `${formatSize(memory.used)} / ${formatSize(memory.total)}`,
    },
    !!disk && {
      label: t('facts.disk'),
      percent: share(disk.total - disk.free, disk.total),
      text: t('facts.left', { free: formatSize(disk.free) }),
    },
  ])
}

/** What the machine is, and the rest of its load. */
export function aboutFacts(t: T, { state }: MachineEntry, sys: System | undefined): Fact[] {
  const { machine, herdr } = state
  return present<Fact>([
    { label: t('facts.hostname'), value: machine.hostname, mono: true },
    { label: t('facts.os'), value: sys?.os || machine.os },
    !!sys && { label: t('facts.processor'), value: cpuSpec(t, sys.cpu) },
    // The time from boot (0) to the reading.
    sys?.uptimeSecs != null && {
      label: t('facts.uptime'),
      value: since(0, sys.uptimeSecs * 1000, t.locale),
    },
    { label: 'isbell', value: machine.version, mono: true },
    { label: 'herdr', value: herdr.version ?? '—', mono: true },
    ...(sys ? restOfLoad(t, sys) : []),
  ])
}

const cpuSpec = (t: T, cpu: System['cpu']) =>
  t('facts.cpuSpec', { brand: cpu.brand || '—', cores: cpu.cores ?? cpu.threads, arch: cpu.arch })

const restOfLoad = (t: T, { load, memory, disk }: System) =>
  present<Fact>([
    !!load && {
      label: t('facts.load'),
      value: [load.one, load.five, load.fifteen].map(n => n.toFixed(2)).join(' / '),
    },
    memory.swapTotal > 0 && {
      label: t('facts.swap'),
      value: t('facts.used', { used: formatSize(memory.swapUsed), total: formatSize(memory.swapTotal) }),
    },
    !!disk && {
      label: t('facts.disk'),
      value: t('facts.free', { free: formatSize(disk.free), total: formatSize(disk.total) }),
    },
  ])
