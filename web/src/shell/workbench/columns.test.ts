import { expect, test } from 'vitest'
import { givenBack, openedList, regained, withoutAgents, withWidth } from './columns'

test('a column opens out of the workspace alone', () => {
  // 1000 pixels: the workspace 500, the tasks 300, the messages 200.
  const layout = { list: 0, main: 50, tasks: 30, messages: 20 }
  const open = withWidth(layout, 'list', 250, 1000)
  expect(open).toEqual({ list: 25, main: 25, tasks: 30, messages: 20 })
  expect(withWidth(open, 'list', 0, 1000)).toEqual(layout)
})

test.each([
  ['with room, as wide as wanted, out of the workspace', [0, 500, 300, 200], [250, 250, 300, 200]],
  ['with less, narrower', [0, 350, 350, 300], [150, 200, 350, 300]],
  ['with too little, at their least, the widest giving', [0, 250, 390, 360], [100, 200, 340, 360]],
  ['with too little and one narrow, folding none', [0, 200, 120, 680], [100, 200, 120, 580]],
  ['with two that have to give', [0, 200, 150, 170], [100, 200, 120, 100]],
])('opened by hand, %s; folded, all is as before', (_, before, after) => {
  const total = before.reduce((a, b) => a + b)
  const layout = (px: number[]) =>
    Object.fromEntries(
      ['list', 'main', 'tasks', 'messages'].map((id, i) => [id, ((px[i] ?? 0) / total) * 100]),
    )
  const px = (of: Record<string, number>) => Object.values(of).map(v => Math.round((v * total) / 100))
  const opened = openedList(layout(before), 250, total)
  expect(px(opened.layout)).toEqual(after)
  expect(px(givenBack(withWidth(opened.layout, 'list', 0, total), opened.taken, total))).toEqual(before)
})

test("what was taken goes back only to a column still open, and never the workspace's least", () => {
  const back = givenBack({ list: 0, main: 24, tasks: 0, messages: 76 }, { tasks: 50, messages: 50 }, 1000)
  expect(back).toEqual({ list: 0, main: 20, tasks: 0, messages: 80 })
})

test.each([
  ['squeezed, as wide as before', [180, 400], [268, 312]],
  ['stretched, as wide as before', [400, 180], [268, 312]],
  ['folded for want of room, as before too', [0, 500], [268, 232]],
  ['with less room, as far as the workspace has it', [120, 280], [200, 200]],
  ['with no room, not at all', [0, 290], [0, 290]],
])('the sessions %s', (_, [list = 0, main = 0], after) => {
  const total = list + main
  const layout = { list: (list / total) * 100, main: (main / total) * 100 }
  const back = regained(layout, 268, total)
  expect([back.list, back.main].map(v => Math.round(((v ?? 0) * total) / 100))).toEqual(after)
  // One that stands as it was is told by being the same.
  expect(back === layout).toBe(list === after[0])
})

test('columns kept beside the agents keep their widths without them', () => {
  expect(withoutAgents({ list: 20, main: 40, agents: 25, tasks: 15, messages: 0 })).toEqual({
    list: 20,
    main: 65,
    tasks: 15,
    messages: 0,
  })
})
