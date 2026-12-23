import { describe, expect, test } from 'vitest'
import { awayLoops, type Loop, loopOf, parseLoops, scheduleText, serializeLoops, withLoop } from './loops'

const loop = (id: string, paneId: string, project = '/w/a'): Loop => ({
  id,
  project,
  paneId,
  schedule: { dailyAt: '08:00' },
  message: 'go',
  enabled: true,
})

describe('parseLoops', () => {
  test('reads back what is written', () => {
    const loops = [loop('a', 'w1:p1'), { ...loop('b', 'w1:p2'), role: 'Hertz', clearEvery: 3 }]
    expect(parseLoops(serializeLoops(loops))).toEqual(loops)
  })

  test.each([
    ['not JSON', '{'],
    ['JSON of no object', 'null'],
    ['another version', '{"version":2,"loops":[]}'],
    ['an entry with no schedule', '{"version":1,"loops":[{"id":"a"}]}'],
  ])('%s is no list, so it is never written over', (_, text) => {
    expect(parseLoops(text)).toBeUndefined()
  })
})

describe('whose a loop is', () => {
  const hertz = { ...loop('hertz', 'w1:p1'), role: 'Hertz' }
  const bare = loop('bare', 'w1:p2')

  test('it follows its agent’s name from pane to pane', () => {
    expect(loopOf([bare, hertz], { paneId: 'w5:p1', role: 'hertz' })).toBe(hertz)
    expect(loopOf([hertz], { paneId: 'w1:p1', role: 'Euler' })).toBeUndefined()
    expect(loopOf([hertz], { paneId: 'w1:p1' })).toBeUndefined()
  })

  test('set with no name, it is for the agent in its pane, named since or not', () => {
    expect(loopOf([bare], { paneId: 'w1:p2', role: 'Euler' })).toBe(bare)
    expect(withLoop([bare, hertz], { paneId: 'w1:p2', role: 'Euler' }, { ...bare, role: 'Euler' })).toEqual([
      hertz,
      { ...bare, role: 'Euler' },
    ])
  })

  test('those of the project whose agent does not run are away', () => {
    const other = loop('other', 'w1:p3', '/w/b')
    const running = [{ paneId: 'w1:p1', role: 'Euler' }]
    expect(awayLoops([hertz, bare, other], '/w/a', running).map(l => l.id)).toEqual(['hertz', 'bare'])
    expect(awayLoops([hertz], '/w/a', [{ paneId: 'w9:p1', role: 'Hertz' }])).toEqual([])
  })
})

describe('scheduleText', () => {
  test('says how often, short, or the time of day', () => {
    expect(scheduleText({ everyMinutes: 30 })).toBe('30m')
    expect(scheduleText({ everyMinutes: 120 })).toBe('2h')
    expect(scheduleText({ everyMinutes: 90 })).toBe('1h30m')
    expect(scheduleText({ dailyAt: '09:00' })).toBe('09:00')
  })
})
