import { expect, test } from 'vitest'
import { roomFor, withoutAgents, withWidth } from './columns'

test('a column opens out of the workspace alone', () => {
  // 1000 pixels: the workspace 500, the tasks 300, the messages 200.
  const layout = { list: 0, main: 50, tasks: 30, messages: 20 }
  const main = { asPercentage: 50, inPixels: 500 }
  const open = withWidth(layout, 'list', 250, main)
  expect(open).toEqual({ list: 25, main: 25, tasks: 30, messages: 20 })
  expect(withWidth(open, 'list', 0, { asPercentage: 25, inPixels: 250 })).toEqual(layout)
})

test.each([
  ['as wide as wanted', 268, 0, 500, 268],
  ['narrower, leaving the workspace its least', 268, 0, 380, 180],
  ['wider again, where it was cut short', 268, 180, 400, 268],
  ['not at all, where little is left', 268, 0, 290, undefined],
])('the sessions open %s', (_, want, now, main, width) => {
  expect(roomFor(want, now, main)).toBe(width)
})

test('columns kept beside the agents keep their widths without them', () => {
  expect(withoutAgents({ list: 20, main: 40, agents: 25, tasks: 15, messages: 0 })).toEqual({
    list: 20,
    main: 65,
    tasks: 15,
    messages: 0,
  })
})
