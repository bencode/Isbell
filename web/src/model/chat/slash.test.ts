import { describe, expect, test } from 'vitest'
import type { SkillEntry } from '../skills'
import { chosen, routeSlash, slashItems } from './slash'

const skill = (name: string, description: string): SkillEntry => ({
  name,
  description,
  scope: 'global',
  dir: `/s/${name}`,
  path: `/s/${name}/SKILL.md`,
})
const SKILLS = [
  skill('defect-fix', 'Fix a reported defect'),
  skill('compactor', 'Packs things'),
  skill('compact', 'A skill named as a command'),
]

describe('slashItems', () => {
  test("offers the agent's commands, then its skills, those starting with what is typed first", () => {
    const items = slashItems('claude', SKILLS, '/comp')
    expect(items.map(i => i.label)).toEqual(['/compact', '/compactor'])
    expect(slashItems('claude', SKILLS, '/fix').map(i => i.label)).toEqual(['/defect-fix'])
  })

  test('offers nothing once a space is typed, nor for an agent without a table', () => {
    expect(slashItems('claude', SKILLS, '/compact ')).toEqual([])
    expect(slashItems('claude', SKILLS, 'hi /comp')).toEqual([])
    expect(slashItems('gemini', SKILLS, '/')).toEqual([])
  })

  test('names a skill as each agent is told to use it', () => {
    const fix = (kind: string) => slashItems(kind, SKILLS, '/defect').find(i => i.skill)?.insert
    expect([fix('claude'), fix('agy'), fix('pi'), fix('codex')]).toEqual([
      '/defect-fix',
      '/defect-fix',
      '/skill:defect-fix',
      '$defect-fix',
    ])
  })

  test('leaves a space after a command that takes words, and after a skill', () => {
    const [compact] = slashItems('codex', [], '/compact')
    const [rename] = slashItems('codex', [], '/rename')
    const [fix] = slashItems('codex', SKILLS, '/defect')
    expect([compact, rename, fix].map(i => i && chosen(i))).toEqual(['/compact', '/rename ', '$defect-fix '])
    expect(compact?.hintKey).toBe('slash.codex.compact')
    expect(rename?.argsKey).toBe('slash.args.name')
    expect(fix?.hintKey).toBeUndefined()
  })
})

describe('routeSlash', () => {
  test("shows the agent's models for /model, never sending a model that would become its default", () => {
    expect(routeSlash('claude', '/model glm-5.4')).toEqual({ send: '', show: 'models' })
    expect(routeSlash('claude', '/effort high')).toEqual({ send: '', show: 'models' })
    expect(routeSlash('agy', '/model')).toEqual({ send: '', show: 'models' })
    expect(routeSlash('codex', '/model ')).toEqual({ send: '', show: 'models' })
    expect(routeSlash('pi', '/model')).toEqual({ send: '', show: 'models' })
  })

  test('shows the Terminal for a command sent without the words it needs, where the agent asks', () => {
    expect(routeSlash('pi', '/thinking')).toEqual({ send: '/thinking', show: 'terminal' })
    expect(routeSlash('claude', '/compact')).toEqual({ send: '/compact' })
  })

  test("sends Codex's /model as typed, which keeps to this session, and what is not in the table", () => {
    const typed = ['/model glm-5.4 --reasoning=high', '/something-new now', 'what does /model do?']
    expect(typed.map(text => routeSlash('codex', text))).toEqual(typed.map(send => ({ send })))
  })
})
