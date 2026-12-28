// Which machines run an older isbell than this app was built with, and the command that upgrades
// one.

import type { MachineState } from './state'

/** The version of isbell this web app was built with: the newest a machine should run. */
export const NEWEST: string = __ISBELL_VERSION__

/** Installs or upgrades isbell; it works on every version, older ones having no `isbell upgrade`. */
export const INSTALL = 'curl -fsSL https://isbell.fmap.cn/install.sh | sh'
/** The same on Windows, in PowerShell; once the machine is in a space, it also starts the gateway. */
export const INSTALL_WINDOWS = 'irm https://isbell.fmap.cn/install.ps1 | iex'

/** The command that installs or upgrades isbell on a machine. */
export const installOf = (windows: boolean): string => (windows ? INSTALL_WINDOWS : INSTALL)

const parts = (version: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)

/** Whether `version` (x.y.z) is older than `latest`; false when either cannot be read. */
export function behind(version: string, latest: string = NEWEST): boolean {
  const have = parts(version)
  const want = parts(latest)
  if (!have || !want) return false
  const differs = have.findIndex((n, i) => n !== want[i])
  return differs >= 0 && (have[differs] ?? 0) < (want[differs] ?? 0)
}

/** What a gateway serves to upgrade its machine from afar. */
export const UPGRADE_METHOD = 'isbell.upgrade'

/** How an upgrade asked for while the gateway was `boot` stands, once that gateway is gone:
 * `undefined` until another runs. */
export type Outcome =
  | { phase: 'trial'; to: string }
  | { phase: 'done'; version: string }
  | { phase: 'failed'; why: 'failed' | 'crashed' | 'offline'; to: string }

export function outcomeOf({ boot, machine, upgrade }: MachineState, before: number): Outcome | undefined {
  if (boot <= before) return undefined
  // One that does not tell is upgraded by being back.
  if (!upgrade || upgrade.phase === 'done') return { phase: 'done', version: machine.version }
  if (upgrade.phase === 'trial') return { phase: 'trial', to: upgrade.to }
  return {
    phase: 'failed',
    why: upgrade.phase === 'back' ? (upgrade.why ?? 'failed') : 'failed',
    to: upgrade.to,
  }
}

/** What a machine's last upgrade left to say to a page that did not ask for it. Nothing once another
 * isbell was installed since by other means. */
export function standing({
  machine,
  upgrade,
}: MachineState): Exclude<Outcome, { phase: 'done' }> | undefined {
  if (upgrade?.phase === 'trial') return { phase: 'trial', to: upgrade.to }
  if (upgrade?.phase === 'back' && machine.version === upgrade.from)
    return { phase: 'failed', why: upgrade.why ?? 'failed', to: upgrade.to }
  return undefined
}
