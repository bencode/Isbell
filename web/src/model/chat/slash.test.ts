import { describe, expect, test } from 'vitest'
import type { SkillEntry } from '../skills'
import { chosen, routeSlash, slashItems } from './slash'
// The iPhone app checks its own against the same cases.
import cases from './slash-cases.json'

const SKILLS = cases.skills.map(
  (name): SkillEntry => ({
    name,
    description: `About ${name}`,
    scope: 'global',
    dir: `/s/${name}`,
    path: `/s/${name}/SKILL.md`,
  }),
)

describe('slashItems', () => {
  test.each(Object.entries(cases.commands))("offers the whole of %s's table", (kind, commands) => {
    const items = slashItems(kind, [], '/')
    expect(items.map(i => (i.args ? `${i.label} ${i.args}` : i.label))).toEqual(commands)
    expect(items.every(i => i.hintKey?.startsWith(`slash.${kind}.`))).toBe(true)
  })

  test.each(cases.offered)('$about: $kind $text', ({ kind, text, skills, labels, puts }) => {
    const items = slashItems(kind, skills ? SKILLS : [], text)
    expect(items.map(i => i.label)).toEqual(labels)
    expect(items.map(chosen)).toEqual(puts)
  })

  test('says of a skill what it says of itself', () => {
    const [fix] = slashItems('codex', SKILLS, '/defect')
    expect(fix).toMatchObject({ skill: true, hint: 'About defect-fix' })
    expect(fix?.hintKey).toBeUndefined()
  })
})

describe('routeSlash', () => {
  // /model never sends a model that would become the agent's default; Codex's keeps to this session.
  test.each(cases.routed)('$kind $text', ({ kind, text, send, show }) => {
    expect(routeSlash(kind, text)).toEqual({ send, ...(show ? { show } : {}) })
  })
})
