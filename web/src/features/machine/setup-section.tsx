// A machine's agent hooks and isbell-tools skill: one line while all is well, with what needs work
// listed under it, each with the command to run there; the rest goes under the panel's More.

import { RotateCw } from 'lucide-react'
import { useState } from 'react'
import { Command } from '../../components/command'
import { IconButton } from '../../components/icon-button'
import { FactList } from '../../components/info-panel'
import { type T, useI18n } from '../../core/i18n'
import type { useMachineSetup } from '../../core/machine-setup'
import {
  AGENT_LABEL,
  type AgentSetup,
  hookNeedsWork,
  type MachineSetup,
  type SkillState,
} from '../../model/setup-check'

const TOGGLE =
  'flex-none cursor-pointer border-0 bg-transparent p-0 text-xs text-accent underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent'

type Row = { label: string; status: string; tone: string; command?: string | undefined }

/** What is wrong with one thing, and the command that mends it, shown when asked for. */
function CommandRow({ label, status, tone, command }: Row) {
  const t = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="min-w-0 wrap-anywhere">{label}</span>
        <span className="flex flex-none items-center gap-2 text-xs">
          <span className={tone}>{status}</span>
          {command ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={TOGGLE}>
              {t(open ? 'setup.hideCommand' : 'setup.showCommand')}
            </button>
          ) : null}
        </span>
      </div>
      {open && command ? <Command text={command} labels={{ copy: t('copy'), copied: t('copied') }} /> : null}
    </div>
  )
}

const names = (t: T, agents: AgentSetup[]) =>
  agents.map(a => AGENT_LABEL[a.agent]).join(t.locale.startsWith('zh') ? '、' : ', ')

const unset = (setup: MachineSetup) => setup.agents.filter(a => a.hook.state === 'missing')

function hookRow(t: T, { agent, hook, command }: AgentSetup): Row {
  const label = t('setup.hookOf', { agent: AGENT_LABEL[agent] })
  if (hook.state === 'unreadable')
    return { label, status: t('setup.unreadable'), tone: 'text-danger', command }
  if (hook.state === 'outdated') return { label, status: t('setup.outdated'), tone: 'text-warn', command }
  if (hook.state === 'missing') return { label, status: t('setup.missing'), tone: 'text-muted', command }
  return { label, status: t('setup.herdrMissing'), tone: 'text-warn', command }
}

function skillRow(t: T, skill: SkillState): Row | undefined {
  if (skill.state === 'outdated') {
    const status = `${skill.version} → ${skill.latest}`
    return { label: 'isbell-tools', status, tone: 'text-warn', command: skill.command }
  }
  if (skill.state === 'missing')
    return {
      label: 'isbell-tools',
      status: t('setup.notInstalled'),
      tone: 'text-muted',
      command: skill.command,
    }
}

const troubles = (t: T, { agents, skill }: MachineSetup): Row[] => {
  const skillTrouble = skillRow(t, skill)
  return [
    ...agents.filter(hookNeedsWork).map(item => hookRow(t, item)),
    ...(skillTrouble ? [skillTrouble] : []),
  ]
}

export function SetupStatus({ check }: { check: ReturnType<typeof useMachineSetup> }) {
  const t = useI18n()
  const { setup, checking, error, refresh } = check
  const rows = setup ? troubles(t, setup) : []
  const missing = setup ? unset(setup) : []
  const summary = () => {
    if (error) return <span className="text-muted">{t('setup.checkFailed')}</span>
    if (!setup) return <span className="text-faint">{checking ? t('setup.checking') : null}</span>
    if (missing.length)
      return <span className="text-muted">{t('setup.notSetUp', { agents: names(t, missing) })}</span>
    return rows.length ? null : <span className="text-ok">{t('setup.allCurrent')}</span>
  }
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center gap-2">
        <h3 className="m-0 flex-none text-[length:inherit] font-normal">{t('setup.title')}</h3>
        <span className="min-w-0 flex-1 text-right">{summary()}</span>
        <IconButton
          label={t('setup.checkAgain')}
          size="small"
          onClick={refresh}
          disabled={checking}
          className="-mr-1"
        >
          <RotateCw size={12} className={checking ? 'animate-spin motion-reduce:animate-none' : ''} />
        </IconButton>
      </div>
      {rows.map(row => (
        <CommandRow key={row.label} {...row} />
      ))}
    </section>
  )
}

/** What `SetupStatus` leaves out: what is current, and the agents without a hook. */
export function SetupRest({ setup }: { setup: MachineSetup }) {
  const t = useI18n()
  const { skill } = setup
  const missing = unset(setup)
  const current = setup.agents.filter(a => a.hook.state !== 'missing' && !hookNeedsWork(a))
  const version =
    skill.state === 'current'
      ? `v${skill.version}`
      : skill.state === 'checkout'
        ? t('setup.skillCheckout')
        : undefined
  return (
    <>
      <FactList
        rows={[
          ...(current.length
            ? [{ label: 'Hook', value: `${names(t, current)} · ${t('setup.current')}` }]
            : []),
          ...(version ? [{ label: 'isbell-tools', value: version }] : []),
        ]}
      />
      {missing.map(item => (
        <CommandRow key={item.agent} {...hookRow(t, item)} />
      ))}
      {missing.length ? (
        <p className="m-0 text-[11.5px] leading-snug text-faint">{t('setup.customDirHint')}</p>
      ) : null}
    </>
  )
}
