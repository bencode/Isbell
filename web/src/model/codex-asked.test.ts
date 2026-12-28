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

test('a dialog come up meanwhile gets no Enter; what else fails is left at that', async () => {
  const typed = ['agent.prompt', 'y e s']
  expect(await reply('codex', 'yes', [approval])).toEqual({ failed: 'agent_blocked', sent: typed })
  expect(await reply('codex', 'yes', [], 'timeout')).toEqual({ failed: 'timeout', sent: ['agent.prompt'] })
})

test.each(['claude', 'agy', 'pi'])('%s is replied to as ever, whatever its screen has', async kind => {
  expect(await reply(kind, 'yes', [])).toEqual({ failed: 'agent_blocked', sent: ['agent.prompt'] })
  expect(codexAsked(kind, 'blocked', waiting())).toBeUndefined()
  expect(codexTakesReply(kind, 'blocked', undefined)).toBe(false)
})
