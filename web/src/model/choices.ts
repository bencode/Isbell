// Next-step choices offered on a task or a standalone message: parsing, single-source-of-truth
// resolution (task messages always show their task's choices), same-machine agent routing, and the
// prompt lines sent when a user picks one.

import type { Task } from './goals'
import type { Run } from './herdr'
import type { Message } from './messages'
import { lanes, type Placed, type Project, placedKey } from './projects'
import { type Roles, roleKey, roleNamed } from './roles'
import { formatSkillDirective, type SkillEntry, SYSTEM_SKILL } from './skills'

/** One next-step option written by an agent via `isbell task|message --choice`. */
export type Choice = { label: string; prompt?: string }

/** Clean body text and trailing `Use skill(s): …` recommendations extracted from a choice's prompt. */
export type ParsedChoicePrompt = {
  body: string | undefined
  skills: string[]
}

/** Recommended skills partitioned against the target machine's installed skills. */
export type ResolvedChoiceSkills = {
  /** Recommended skills present on the machine, canonicalized to their exact installed name. */
  valid: string[]
  /** Recommended skills absent from the machine (always empty until `ready === true`). */
  missing: string[]
}

/** A running agent on a machine that can receive a choice prompt. */
export type TargetCandidate = {
  /** `roleKey(mid, role)` when named; otherwise `placedKey(placed)`. */
  key: string
  /** Role name when named, else the agent's pane name. */
  label: string
  placed: Placed
  isLead: boolean
  /** Running session identity reported for this pane, if known. */
  run?: Run
}

export type EffectiveChoices =
  | { source: 'task'; task: Task; choices: Choice[] }
  | { source: 'message'; message: Message; choices: Choice[] }
  | { source: 'none'; choices: [] }

export type TargetPref = { kind: 'task'; task: Task } | { kind: 'message'; message: Message }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isChoice = (v: unknown): v is Choice =>
  isObject(v) && typeof v.label === 'string' && (v.prompt === undefined || typeof v.prompt === 'string')

/** Stable scope key for a choice batch (task-linked messages share the task's key as SSOT). */
export const choiceScopeKey = (mid: string, kind: 'task' | 'message', id: number) => `${kind}:${mid}:${id}`

/** Fingerprint of a choice batch; changes when the agent clears or refreshes choices. */
export const choicesFingerprint = (choices: readonly Choice[]) =>
  choices.map(c => `${c.label}\0${c.prompt ?? ''}`).join('\n')

/** Parses an optional `choices` array from a book; undefined when malformed. */
export function parseChoices(v: unknown): Choice[] | undefined {
  if (v === undefined) return []
  if (!Array.isArray(v) || !v.every(isChoice)) return undefined
  return v.map(c => (c.prompt === undefined ? { label: c.label } : { label: c.label, prompt: c.prompt }))
}

/** The choices to render for a message: a task-linked ask/warn message delegates to its open task
 * (SSOT), while done/info task messages show none; standalone messages use their own choices unless
 * already done. */
export function effectiveChoices(message: Message, tasks: readonly Task[]): EffectiveChoices {
  if (message.task !== undefined) {
    if (message.kind !== 'ask' && message.kind !== 'warn') return { source: 'none', choices: [] }
    const task = tasks.find(t => t.id === message.task)
    if (task && task.state !== 'done' && task.state !== 'dropped' && task.choices.length > 0)
      return { source: 'task', task, choices: task.choices }
    return { source: 'none', choices: [] }
  }
  if (message.kind !== 'done' && message.choices.length > 0)
    return { source: 'message', message, choices: message.choices }
  return { source: 'none', choices: [] }
}

/** Builds available (non-blocked) target candidates from live projects, reported runs, and role
 * books: leads first, then by label. A blocked session never masks another live session of the same
 * role, while its team relationship still marks its lead. */
export function buildCandidates(
  projects: readonly Project[],
  runs: Readonly<Record<string, Readonly<Record<string, Run>>>>,
  books: Readonly<Record<string, { roles?: Roles | undefined } | undefined>>,
): TargetCandidate[] {
  const live = lanes([...projects])
  const placed = [...live.asking, ...live.running, ...live.finished, ...live.standing]
  const withRole = placed.map(p => {
    const run = runs[p.session.mid]?.[p.session.paneId]
    const book = books[p.session.mid]?.roles
    return { p, run, role: p.session.role ? roleNamed(book, p.session.role) : undefined }
  })
  const leadKeys = new Set(
    withRole.flatMap(({ p, role }) => (role?.lead ? [roleKey(p.session.mid, role.lead)] : [])),
  )
  const seen = new Set<string>()
  const list: TargetCandidate[] = []
  for (const { p, run, role } of withRole) {
    if (p.session.status === 'blocked') continue
    const key = role ? roleKey(p.session.mid, role.name) : placedKey(p)
    if (seen.has(key)) continue
    seen.add(key)
    list.push({
      key,
      label: role ? role.name : p.session.name,
      placed: p,
      isLead: role ? leadKeys.has(key) : false,
      ...(run ? { run } : {}),
    })
  }
  return list.sort((a, b) => Number(b.isLead) - Number(a.isLead) || a.label.localeCompare(b.label))
}

/** Picks the default running non-blocked target on machine `mid` for a task or standalone message. */
export function pickTarget(
  mid: string,
  candidates: readonly TargetCandidate[],
  pref: TargetPref,
): TargetCandidate | undefined {
  const free = candidates.filter(c => c.placed.session.mid === mid && c.placed.session.status !== 'blocked')
  if (!free.length) return undefined

  if (pref.kind === 'task') {
    const { task } = pref
    if (task.owner) {
      const ownerKey = roleKey(mid, task.owner)
      const byOwner = free.find(c => c.key === ownerKey)
      if (byOwner) return byOwner
    }
    for (let i = task.sessions.length - 1; i >= 0; i--) {
      const s = task.sessions[i]
      const bySession = s && free.find(c => c.run?.agent === s.agent && c.run.id === s.id)
      if (bySession) return bySession
    }
    if (task.project) {
      const projectLead = free.find(c => c.isLead && c.placed.project.path === task.project)
      if (projectLead) return projectLead
    }
    const anyLead = free.find(c => c.isLead)
    if (anyLead) return anyLead
    if (task.project) {
      const inProject = free.find(c => c.placed.project.path === task.project)
      if (inProject) return inProject
    }
    return free[0]
  }

  const { from } = pref.message
  if (from) {
    const bySession = free.find(c => c.run?.agent === from.agent && c.run.id === from.session)
    if (bySession) return bySession
    if (from.role) {
      const fromKey = roleKey(mid, from.role)
      const byRole = free.find(c => c.key === fromKey)
      if (byRole) return byRole
    }
  }
  return free.find(c => c.isLead) ?? free[0]
}

const TASK_TAIL = 'Follow isbell-tools under "Work on a task".'
const MESSAGE_TAIL = 'Follow isbell-tools under "Tell the user".'

const SKILL_DIRECTIVE_LINE = /^Use skills?:\s*([^\r\n]+?)\.?\s*$/i

/** Separates a trailing `Use skill(s): …` line from `prompt`, leaving mid-text mentions untouched. */
export function extractChoicePromptSkills(prompt: string | undefined): ParsedChoicePrompt {
  const trimmed = prompt?.trim()
  if (!trimmed) return { body: undefined, skills: [] }
  const lastNl = trimmed.lastIndexOf('\n')
  const lastLine = (lastNl >= 0 ? trimmed.slice(lastNl + 1) : trimmed).trim()
  const match = SKILL_DIRECTIVE_LINE.exec(lastLine)
  if (!match?.[1]) return { body: trimmed, skills: [] }

  const seen = new Set<string>()
  const skills: string[] = []
  for (const part of match[1].split(',')) {
    const name = part.trim().replace(/\.+$/, '').trim()
    if (!name || /\s/.test(name)) return { body: trimmed, skills: [] }
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    skills.push(name)
  }
  if (!skills.length) return { body: trimmed, skills: [] }

  const before = lastNl >= 0 ? trimmed.slice(0, lastNl).trim() : ''
  return { body: before || undefined, skills }
}

/** Resolves recommended skills against `available` (case-insensitive). `missing` is populated only
 * once `ready` is true so loading/unsupported gateways never emit false warnings; `isbell-tools` is
 * ignored because prompts always reference it already. */
export function resolveChoiceSkills(
  recommended: readonly string[],
  available: readonly Pick<SkillEntry, 'name'>[],
  ready: boolean,
): ResolvedChoiceSkills {
  const byLower = new Map(available.map(s => [s.name.toLowerCase(), s.name]))
  const seen = new Set<string>()
  const valid: string[] = []
  const missing: string[] = []
  for (const raw of recommended) {
    const name = raw.trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (key === SYSTEM_SKILL || seen.has(key)) continue
    seen.add(key)
    const canonical = byLower.get(key)
    if (canonical) valid.push(canonical)
    else if (ready) missing.push(name)
  }
  return { valid, missing }
}

/** Prompt sent when the user picks a choice on a task. */
export function taskChoicePrompt(
  task: Pick<Task, 'id' | 'title'>,
  choice: Choice,
  note?: string,
  skills?: readonly string[],
): string {
  const head = `Task T${task.id} (${task.title}): ${choice.label}`
  const { body } = extractChoicePromptSkills(choice.prompt)
  const parts = [head, body, note?.trim(), formatSkillDirective(skills ?? []), TASK_TAIL]
  return parts.filter(Boolean).join('\n\n')
}

/** Fallback prompt sent when the user hands a task with no choices yet to an agent. */
export function taskWorkPrompt(
  task: Pick<Task, 'id' | 'title'>,
  note?: string,
  skills?: readonly string[],
): string {
  const extra = note?.trim()
  const head = extra ? `Work on T${task.id} (${task.title}): ${extra}` : `Work on T${task.id} (${task.title})`
  return [head, formatSkillDirective(skills ?? []), TASK_TAIL].filter(Boolean).join('\n\n')
}

/** Prompt sent when the user picks a choice on a standalone message. */
export function messageChoicePrompt(
  message: Pick<Message, 'id' | 'title'>,
  choice: Choice,
  note?: string,
  skills?: readonly string[],
): string {
  const ref = message.title ? `M${message.id} (${message.title})` : `M${message.id}`
  const head = `Re ${ref}: ${choice.label}`
  const { body } = extractChoicePromptSkills(choice.prompt)
  const parts = [head, body, note?.trim(), formatSkillDirective(skills ?? []), MESSAGE_TAIL]
  return parts.filter(Boolean).join('\n\n')
}
