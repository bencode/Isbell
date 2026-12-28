import { expect, test, vi } from 'vitest'
import { codexAsked, codexTakesReply, replyTo } from './codex-asked'
import type { Caller } from './herdr'
import { CallError } from './streams'

const rule = '─'.repeat(45)
// From Codex 0.180.0.
const waiting = (typed = 'Ask Codex to do anything', mark = '›') =>
  `• Queued follow-up inputs\n  ? 3 questions\n    ⇧← to answer\n\n${rule}\n${mark} ${typed}\n${rule}\n  GPT-6.3 Astra`
const approval =
  '? Which color?\n\n  Would you like to run the following command?\n\n  $ make\n\n› 1. Yes, proceed (y)\n  2. No (esc)'

test('Codex takes a reply while its questions wait, not while a dialog is up', () => {
  const at = (screen: string) => codexAsked('codex', 'blocked', screen)
  expect(at(waiting())).toEqual({ reply: true, rereadMs: 2_000 })
  expect(at(waiting('echo hi', '!'))).toEqual({ reply: true, rereadMs: 2_000 })
  // Answered, before herdr sees it work.
  expect(at(waiting().replace(/.*question[\s\S]*answer/, ''))).toMatchObject({ reply: true })
  expect(at(approval)).toEqual({ reply: false })
  // Its screen could not be read.
  expect(at('')).toEqual({ reply: false })
  expect(codexAsked('codex', 'working', waiting())).toBeUndefined()
  const takes = [undefined, at(waiting()), at(approval)].map(a => codexTakesReply('codex', 'blocked', a))
  expect(takes).toEqual([true, true, false])
})

/** Sends `text` to an agent of `kind` whose screen turns to `then[i]` at the i-th sending of keys;
 * the first reading after comes upon it half drawn. */
async function reply(kind: string, text: string, then: string[], code = 'agent_blocked') {
  vi.useFakeTimers()
  let screen = waiting()
  let reads = 0
  const sent: string[] = []
  const call: Caller = async (_mid, _method, p) => {
    const { method, params } = p as { method: string; params: { keys?: string[] } }
    if (method === 'agent.read') return { read: { text: reads++ === 1 ? '' : screen } }
    sent.push(params.keys?.join(' ') ?? method)
    if (method === 'agent.prompt') throw new CallError(code, '')
    screen = then[sent.length - 2] ?? screen
  }
  const failed = replyTo(kind)(call, 'm', 'p', text).then(
    () => '',
    (e: CallError) => e.code,
  )
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  return { failed: await failed, sent }
}

test('the reply is typed at once, after a draft too, and sent once all there', async () => {
  expect(await reply('codex', '绿 y\nok', [waiting('a draft绿 y\n  ok')])).toEqual({
    failed: '',
    sent: ['agent.prompt', '绿 space y shift+enter o k', 'enter'],
  })
})

test('what Codex folds as it is typed counts by how much it folded', async () => {
  const long = 'word '.repeat(240)
  const sent = async (text: string, box: string) => (await reply('codex', text, [box])).sent.length === 3
  expect(await sent(long, waiting('[Pasted Content 1200 chars] #2'))).toBe(true)
  expect(await sent(`看：\n${long}`, waiting('a draft看：\n  [Pasted Content 1200 chars]'))).toBe(true)
  // Not all there yet, or not what was typed.
  expect(await sent(long, waiting('[Pasted Content 1100 chars]'))).toBe(false)
  expect(await sent(long, waiting('[Pasted Content 1300 chars]'))).toBe(false)
  const image = waiting('[Image #1]').replace('\n›', '\n\n\n\n\n›')
  expect(await sent('/w/a.png', image)).toBe(true)
  expect(codexAsked('codex', 'blocked', image)?.reply).toBe(true)
})

test('a dialog come up meanwhile gets no Enter; what else fails is left at that', async () => {
  const typed = ['agent.prompt', 'y e s']
  expect(await reply('codex', 'yes', [approval])).toEqual({ failed: 'agent_blocked', sent: typed })
  expect(await reply('codex', 'yes', [], 'timeout')).toEqual({ failed: 'timeout', sent: ['agent.prompt'] })
})

test.each(['claude', 'agy', 'pi'])('%s is replied to as ever, whatever its screen has', async kind => {
  expect(await reply(kind, 'yes', [])).toEqual({ failed: 'agent_blocked', sent: ['agent.prompt'] })
  expect(codexAsked(kind, 'blocked', waiting())).toBeUndefined()
  expect(codexAsked(kind, 'blocked', '')).toBeUndefined()
  expect(codexTakesReply(kind, 'blocked', undefined)).toBe(false)
})
