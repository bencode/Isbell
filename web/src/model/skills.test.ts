import { describe, expect, test } from 'vitest'
import {
  filterSkills,
  formatSkillDirective,
  listSkills,
  SKILLS_METHOD,
  type SkillEntry,
  skillsForDispatch,
  skillsForProject,
  supportsSkills,
} from './skills'

const projReview: SkillEntry = {
  name: 'bcd-review',
  description: 'Project custom review',
  scope: 'project',
  project: '/w/app',
  dir: '/w/app/.agents/skills/bcd-review',
  path: '/w/app/.agents/skills/bcd-review/SKILL.md',
  overridesGlobal: true,
}

const otherProj: SkillEntry = {
  name: 'other-only',
  description: 'Another project skill',
  scope: 'project',
  project: '/w/other',
  dir: '/w/other/.agents/skills/other-only',
  path: '/w/other/.agents/skills/other-only/SKILL.md',
}

const globalReview: SkillEntry = {
  name: 'bcd-review',
  description: 'Global review',
  scope: 'global',
  dir: '/u/.agents/skills/bcd-review',
  path: '/u/.agents/skills/bcd-review/SKILL.md',
}

const globalTools: SkillEntry = {
  name: 'isbell-tools',
  description: 'Work with Isbell',
  scope: 'global',
  dir: '/u/.agents/skills/isbell-tools',
  path: '/u/.agents/skills/isbell-tools/SKILL.md',
  hasSubfiles: true,
  version: '0.15.0',
}

const globalMermaid: SkillEntry = {
  name: 'mermaid',
  description: 'Check Mermaid diagrams with sumi',
  scope: 'global',
  dir: '/u/.agents/skills/mermaid',
  path: '/u/.agents/skills/mermaid/SKILL.md',
}

describe('skillsForProject and skillsForDispatch', () => {
  const all = [projReview, otherProj, globalReview, globalTools, globalMermaid]

  test('orders matching project skills first, shadows same-named global skills, and ignores other projects', () => {
    expect(skillsForProject(all, '/w/app').map(s => [s.scope, s.name])).toEqual([
      ['project', 'bcd-review'],
      ['global', 'isbell-tools'],
      ['global', 'mermaid'],
    ])
    expect(skillsForProject(all).map(s => [s.scope, s.name])).toEqual([
      ['global', 'bcd-review'],
      ['global', 'isbell-tools'],
      ['global', 'mermaid'],
    ])
  })

  test('excludes isbell-tools from dispatch pickers', () => {
    expect(skillsForDispatch(all, '/w/app').map(s => [s.scope, s.name])).toEqual([
      ['project', 'bcd-review'],
      ['global', 'mermaid'],
    ])
  })
})

describe('filterSkills', () => {
  test('matches name or description case-insensitively while preserving order', () => {
    const items = [projReview, globalMermaid]
    expect(filterSkills(items, '')).toEqual(items)
    expect(filterSkills(items, 'SUMI')).toEqual([globalMermaid])
    expect(filterSkills(items, 'BCD')).toEqual([projReview])
    expect(filterSkills(items, 'nope')).toEqual([])
  })
})

describe('formatSkillDirective', () => {
  test('returns undefined when empty and formats singular/plural deduplicated names', () => {
    expect(formatSkillDirective([])).toBeUndefined()
    expect(formatSkillDirective(['  '])).toBeUndefined()
    expect(formatSkillDirective(['bcd-review'])).toBe('Use skill: bcd-review.')
    expect(formatSkillDirective([' bcd-review ', 'mermaid', 'BCD-REVIEW'])).toBe(
      'Use skills: bcd-review, mermaid.',
    )
  })
})

describe('supportsSkills and listSkills', () => {
  test('detects capability and normalizes gateway response entries', async () => {
    expect(supportsSkills(['isbell.file.list'])).toBe(false)
    expect(supportsSkills(['isbell.file.list', SKILLS_METHOD])).toBe(true)

    const skills = await listSkills(
      async (_mid, method, params) => {
        expect(method).toBe(SKILLS_METHOD)
        expect(params).toEqual({ projects: ['/w/app'] })
        return {
          skills: [
            {
              name: 'isbell-tools',
              description: 'Work with Isbell',
              scope: 'global',
              dir: '/u/.agents/skills/isbell-tools',
              path: '/u/.agents/skills/isbell-tools/SKILL.md',
              hasSubfiles: true,
              version: '0.15.0',
            },
            { invalid: true },
          ],
        }
      },
      'm1',
      ['/w/app'],
    )
    expect(skills).toEqual([globalTools])
  })
})
