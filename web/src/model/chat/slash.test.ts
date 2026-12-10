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
    expect(slashItems('claude', SKILLS, '/view').map(i => i.label)).toEqual([
      '/code-review',
      '/security-review',
    ])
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
  })
})

describe('routeSlash', () => {
  test("sends Claude Code's /model alone, to its own picker in the Terminal, never with a model", () => {
    expect(routeSlash('claude', '/model glm-5.4')).toEqual({ send: '/model', terminal: true })
    expect(routeSlash('agy', '/model')).toEqual({ send: '/model', terminal: true })
  })

  test('sends a command shown in the Terminal with its words, as a side question', () => {
    expect(routeSlash('claude', '/btw why did it fail?')).toEqual({
      send: '/btw why did it fail?',
      terminal: true,
    })
  })

  test('shows the Terminal for a command sent without the words it needs, where the agent asks', () => {
    expect(routeSlash('codex', '/model')).toEqual({ send: '/model', terminal: true })
    expect(routeSlash('pi', '/thinking')).toEqual({ send: '/thinking', terminal: true })
    expect(routeSlash('claude', '/compact')).toEqual({ send: '/compact', terminal: false })
  })

  test("sends Codex's /model as typed, which keeps to this session, and what is not in the table", () => {
    expect(routeSlash('codex', '/model glm-5.4 --reasoning=high')).toEqual({
      send: '/model glm-5.4 --reasoning=high',
      terminal: false,
    })
    expect(routeSlash('claude', '/something-new now')).toEqual({
      send: '/something-new now',
      terminal: false,
    })
    expect(routeSlash('claude', 'what does /model do?')).toEqual({
      send: 'what does /model do?',
      terminal: false,
    })
  })
})
