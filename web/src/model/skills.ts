// Machine skill discovery (`isbell.skills.list`), project-first filtering, and prompt directives.

import type { Caller } from './herdr'

export type SkillScope = 'project' | 'global'

/** One skill discovered under `<project>/.agents/skills` or `~/.agents/skills`. */
export type SkillEntry = {
  name: string
  description: string
  scope: SkillScope
  /** Project root path when `scope === 'project'`. */
  project?: string
  /** Absolute path to the skill directory (`FilesRoot.path`). */
  dir: string
  /** Absolute path to `SKILL.md`. */
  path: string
  /** True when the skill directory contains non-hidden entries besides `SKILL.md` and `VERSION`. */
  hasSubfiles?: boolean
  /** Sibling `VERSION` file text when present. */
  version?: string
  /** True when a project skill shadows a global skill of the same name. */
  overridesGlobal?: boolean
}

export const SKILLS_METHOD = 'isbell.skills.list'
export const SYSTEM_SKILL = 'isbell-tools'

const CALL_TIMEOUT_MS = 20_000

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const optionalString = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined)

function parseSkill(v: unknown): SkillEntry | undefined {
  if (!isObject(v)) return undefined
  if (
    typeof v.name !== 'string' ||
    typeof v.description !== 'string' ||
    (v.scope !== 'project' && v.scope !== 'global') ||
    typeof v.dir !== 'string' ||
    typeof v.path !== 'string'
  )
    return undefined
  const project = optionalString(v.project)
  const version = optionalString(v.version)
  return {
    name: v.name,
    description: v.description,
    scope: v.scope,
    ...(project ? { project } : {}),
    dir: v.dir,
    path: v.path,
    ...(v.hasSubfiles === true ? { hasSubfiles: true } : {}),
    ...(version ? { version } : {}),
    ...(v.overridesGlobal === true ? { overridesGlobal: true } : {}),
  }
}

/** Whether a machine's gateway advertises `isbell.skills.list`. */
export const supportsSkills = (methods: readonly string[]) => methods.includes(SKILLS_METHOD)

/** Lists skills on machine `mid` for the given project roots (project-first) and `~/.agents/skills`. */
export async function listSkills(
  call: Caller,
  mid: string,
  projects: readonly string[] = [],
): Promise<SkillEntry[]> {
  const res = (await call(mid, SKILLS_METHOD, { projects: [...projects] }, CALL_TIMEOUT_MS)) as {
    skills?: unknown
  }
  if (!Array.isArray(res?.skills)) return []
  return res.skills.flatMap(entry => {
    const parsed = parseSkill(entry)
    return parsed ? [parsed] : []
  })
}

/** Skills effective for `project`: matching project skills first, followed by unshadowed global skills. */
export function skillsForProject(skills: readonly SkillEntry[], project?: string): SkillEntry[] {
  const proj = project ? skills.filter(s => s.scope === 'project' && s.project === project) : []
  const shadowed = new Set(proj.map(s => s.name.toLowerCase()))
  const globals = skills.filter(s => s.scope === 'global' && !shadowed.has(s.name.toLowerCase()))
  return [...proj, ...globals]
}

/** Skills offered in task/message dispatch pickers (omits `isbell-tools`, already referenced by prompts). */
export function skillsForDispatch(skills: readonly SkillEntry[], project?: string): SkillEntry[] {
  return skillsForProject(skills, project).filter(s => s.name.toLowerCase() !== SYSTEM_SKILL)
}

/** Filters skills by case-insensitive substring match against `name` or `description`. */
export function filterSkills(skills: readonly SkillEntry[], query: string): SkillEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...skills]
  return skills.filter(s => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
}

/** Formats the explicit skill instruction line appended to dispatched prompts; undefined when empty. */
export function formatSkillDirective(skills: readonly string[]): string | undefined {
  const seen = new Set<string>()
  const names: string[] = []
  for (const raw of skills) {
    const name = raw.trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  if (!names.length) return undefined
  return names.length === 1 ? `Use skill: ${names[0]}.` : `Use skills: ${names.join(', ')}.`
}
