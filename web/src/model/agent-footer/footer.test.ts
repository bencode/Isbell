import { describe, expect, it } from 'vitest'
import { type FooterIo, type Mode, modesOf, readFooter, stepToMode } from '.'

const RULE = '─'.repeat(119)
const pad = (left: string, right: string) => `${left}${' '.repeat(119 - left.length - right.length)}${right}`

// The bottoms of screens as each agent drew them on 2026-12-10, 119 columns wide, trailing spaces
// as herdr leaves them.
const claude = (mode: string) =>
  [
    '❯ ',
    RULE,
    '  ➜ chat-probe git:(main) | glm-5.4[1m] | tokens:0k | ac14cabb   ',
    `  ${mode} · ← 1 agent   `,
    '',
  ].join('\n')

const codex = (status: string, plan: boolean) =>
  [
    '› Ask Codex to do anything',
    '',
    `  ${status}`,
    plan
      ? pad('  ← for agents · ? for shortcuts', 'Plan mode (⇧tab to cycle)')
      : '  ← for agents · ? for shortcuts',
  ].join('\n')

const agy = (right: string) => ['> ', RULE, pad('? for shortcuts', right), ''].join('\n')

const pi = (left: string, right: string) =>
  [RULE, '/private/tmp/chat-probe (main)', pad(left, right)].join('\n')

describe('readFooter', () => {
  it('reads the mode Claude Code shows under its input box, and nothing it does not', () => {
    expect(readFooter('claude', claude('⏵⏵ auto mode on (shift+tab to cycle)'))).toEqual({ mode: 'auto' })
    expect(readFooter('claude', claude('⏸ manual mode on'))).toEqual({ mode: 'normal' })
    expect(readFooter('claude', claude('⏵⏵ accept edits on (shift+tab to cycle)'))).toEqual({ mode: 'edits' })
    expect(readFooter('claude', claude('⏸ plan mode on (shift+tab to cycle)'))).toEqual({ mode: 'plan' })
    expect(readFooter('claude', claude('? for shortcuts'))).toEqual({ mode: 'normal' })
  })

  it("reads Codex's model and effort, and whether it is in Plan mode", () => {
    expect(readFooter('codex', codex('glm-5.4 low · /private/tmp/chat-probe', false))).toEqual({
      mode: 'normal',
      model: 'glm-5.4',
      effort: 'low',
    })
    expect(
      readFooter('codex', codex('glm-5.4 medium · /private/tmp/chat-probe · Reply with ok', true)),
    ).toEqual({
      mode: 'plan',
      model: 'glm-5.4',
      effort: 'medium',
    })
    expect(readFooter('codex', codex('gpt-5.5 · ~/work', false))).toEqual({
      mode: 'normal',
      model: 'gpt-5.5',
    })
  })

  it("reads agy's mode, model and effort, the default mode written as none", () => {
    expect(readFooter('agy', agy('auto · Gemini 4 Neon · high'))).toEqual({
      mode: 'auto',
      model: 'Gemini 4 Neon',
      effort: 'high',
    })
    expect(readFooter('agy', agy('plan · Gemini 4 Neon · high'))?.mode).toBe('plan')
    expect(readFooter('agy', agy('accept-edits · Gemini 4 Neon · high'))?.mode).toBe('edits')
    expect(readFooter('agy', agy('Gemini 4 Neon · high'))).toEqual({
      mode: 'normal',
      model: 'Gemini 4 Neon',
      effort: 'high',
    })
  })

  it("reads pi's context, model and thinking level", () => {
    expect(readFooter('pi', pi('0.0%/1.0M (auto)', '(codeplan) deepseek-v4.1-flash • high'))).toEqual({
      model: 'deepseek-v4.1-flash',
      effort: 'high',
      context: { used: 0, window: '1.0M' },
    })
    expect(readFooter('pi', pi('42.5%/200k (auto)', 'gpt-4.1'))).toEqual({
      model: 'gpt-4.1',
      context: { used: 42.5, window: '200k' },
    })
  })

  it("reads pi's footer once it has stats before the context, and as it changes after", () => {
    expect(
      readFooter('pi', pi('↑1.2k ↓345 R12k $0.012 72.4%/1.0M (auto)', 'deepseek-v4.1-flash • thinking off')),
    ).toEqual({
      model: 'deepseek-v4.1-flash',
      effort: 'off',
      context: { used: 72.4, window: '1.0M' },
    })
    expect(
      readFooter('pi', pi('↑40k ↓2k ?/1.0M', 'auto-router • high → deepseek-v4.1-flash • high')),
    ).toEqual({
      model: 'auto-router',
      effort: 'high',
      context: { window: '1.0M' },
    })
    // An extension's status on a line of its own below.
    expect(readFooter('pi', `${pi('5.0%/1.0M (auto)', 'gpt-4.1')}\nlsp: ready`)?.context).toEqual({
      used: 5,
      window: '1.0M',
    })
  })

  it('reads nothing while something else has taken the place under the input box', () => {
    const asking = [
      '  Implement this plan?',
      '› 1. Yes, implement this plan          Switch to Default and start coding',
      '  3. No, stay in Plan mode             Continue planning with the model',
      '  enter select · esc back',
    ].join('\n')
    expect(readFooter('codex', asking)).toBeUndefined()
    expect(
      readFooter('claude', [RULE, ' Would you like to proceed?', ' Esc to cancel'].join('\n')),
    ).toBeUndefined()
    expect(readFooter('agy', 'enter Select · esc Cancel')).toBeUndefined()
    expect(readFooter('pi', '')).toBeUndefined()
    expect(readFooter('gemini', claude('⏸ plan mode on'))).toBeUndefined()
  })
})

/** An agent whose ⇧Tab steps through `cycle` from `start`; `drops` presses do nothing. */
function fakeAgent(kind: 'claude' | 'codex', cycle: Mode[], start: Mode, { drops = 0, lose = false } = {}) {
  let at = cycle.indexOf(start)
  let dropped = 0
  let presses = 0
  const screens: Record<Mode, string> = {
    auto: claude('⏵⏵ auto mode on (shift+tab to cycle)'),
    normal: kind === 'claude' ? claude('⏸ manual mode on') : codex('glm-5.4 high · ~/p', false),
    edits: claude('⏵⏵ accept edits on (shift+tab to cycle)'),
    bypass: claude('⏵⏵ bypass permissions on (shift+tab to cycle)'),
    plan:
      kind === 'claude' ? claude('⏸ plan mode on (shift+tab to cycle)') : codex('glm-5.4 medium · ~/p', true),
  }
  const io: FooterIo = {
    read: async () => (lose && presses > 0 ? 'Do you want to proceed?' : screens[cycle[at] as Mode]),
    press: async () => {
      presses += 1
      if (dropped < drops) dropped += 1
      else at = (at + 1) % cycle.length
    },
    pause: async () => {},
    live: () => true,
  }
  return { io, presses: () => presses }
}

describe('stepToMode', () => {
  it('presses ⇧Tab until the footer shows the mode asked for', async () => {
    const agent = fakeAgent('claude', ['auto', 'normal', 'edits', 'plan'], 'normal')
    expect((await stepToMode(agent.io, 'claude', 'plan')).end).toBe('done')
    expect(agent.presses()).toBe(2)
  })

  it('presses nothing when already there', async () => {
    const agent = fakeAgent('codex', ['normal', 'plan'], 'plan')
    expect((await stepToMode(agent.io, 'codex', 'plan')).end).toBe('done')
    expect(agent.presses()).toBe(0)
  })

  it('gives up back where it started when a cycle has not the mode, as when Claude Code has auto off', async () => {
    const agent = fakeAgent('claude', ['normal', 'edits', 'plan'], 'normal')
    expect(await stepToMode(agent.io, 'claude', 'auto')).toEqual({ end: 'stuck', footer: { mode: 'normal' } })
    expect(agent.presses()).toBe(3)
  })

  it('steps through a mode it does not offer, such as bypassing permissions', async () => {
    const agent = fakeAgent('claude', ['normal', 'edits', 'plan', 'bypass'], 'plan')
    expect(await stepToMode(agent.io, 'claude', 'normal')).toEqual({
      end: 'done',
      footer: { mode: 'normal' },
    })
    expect(agent.presses()).toBe(2)
  })

  it('stops pressing once the mode is gone from the screen, lest a ⇧Tab answer a question', async () => {
    const agent = fakeAgent('claude', ['normal', 'edits', 'plan'], 'normal', { lose: true })
    expect((await stepToMode(agent.io, 'claude', 'plan')).end).toBe('stuck')
    expect(agent.presses()).toBe(1)
  })

  it('gives up when a press is not taken', async () => {
    const agent = fakeAgent('codex', ['normal', 'plan'], 'normal', { drops: 1 })
    expect((await stepToMode(agent.io, 'codex', 'plan')).end).toBe('stuck')
    expect(agent.presses()).toBe(1)
  })
})

// Screens recorded from the agents themselves by scripts/capture-footers.sh, a ⇧Tab apart:
// <agent>-<version>-<step>.txt.
const SCREENS = import.meta.glob<string>('./screens/*.txt', { query: '?raw', import: 'default', eager: true })
const recorded = Object.entries(SCREENS).map(([path, screen]) => {
  const [, agent = '', version = ''] = /\/([a-z]+)-([\d.]+)-\d+\.txt$/.exec(path) ?? []
  return { path, agent, version, footer: readFooter(agent, screen) }
})
const versions = [...new Set(recorded.map(r => `${r.agent} ${r.version}`))]

describe('the screens recorded from each version of each agent', () => {
  it.each(recorded)('reads $path', ({ agent, footer }) => {
    expect(footer).toBeDefined()
    if (modesOf(agent).length) expect(footer?.mode).toBeDefined()
    if (agent !== 'claude') expect(footer?.model).toBeTruthy()
    // An effort word not known to the reader would be taken as part of the model.
    if (agent === 'codex') expect(footer?.model).not.toContain(' ')
    if (agent === 'pi') expect(footer?.context).toBeDefined()
  })

  it.each(versions)('tells the modes of %s apart, Plan among them', name => {
    const [agent] = name.split(' ')
    const modes = recorded.filter(r => `${r.agent} ${r.version}` === name).map(r => r.footer?.mode)
    if (!modesOf(agent).length) return
    expect(new Set(modes).size).toBe(modes.length)
    expect(modes).toContain('plan')
  })
})
