import { describe, expect, it } from 'vitest'
import { type Footer, type FooterIo, readFooter, reportedFooter, stepOnce, withReported } from '.'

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

  it('reads agy with subagents and tasks in the background', () => {
    const tasks = ' · 1 task(s) · /tasks'
    const both = ` · 1 subagent · /agents${tasks}`
    expect(readFooter('agy', agy(`auto · Gemini Neon · high${tasks}`))).toEqual({
      mode: 'auto',
      model: 'Gemini Neon',
      effort: 'high',
    })
    expect(readFooter('agy', agy(`Gemini Neon · high${tasks}`))?.mode).toBe('normal')
    expect(readFooter('agy', agy(`auto · Gemini Neon · high${both}`))).toEqual({
      mode: 'auto',
      model: 'Gemini Neon',
      effort: 'high',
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

/** An agent whose ⇧Tab steps through `cycle`, a screen for each step; `drops` presses do nothing;
 * `asks`: a question is up after the first press. */
function fakeAgent(cycle: string[], { drops = 0, asks = false } = {}) {
  let at = 0
  let presses = 0
  const io: FooterIo = {
    read: async () => (asks && presses > 0 ? 'Do you want to proceed?' : (cycle[at] ?? '')),
    press: async () => {
      presses += 1
      if (presses > drops) at = (at + 1) % cycle.length
    },
    pause: async () => {},
    live: () => true,
  }
  return { io, presses: () => presses }
}

const CLAUDE = [claude('⏸ manual mode on'), claude('⏵⏵ accept edits on (shift+tab to cycle)')]

describe('stepOnce', () => {
  it('presses ⇧Tab once and reads the step taken', async () => {
    const agent = fakeAgent(CLAUDE)
    expect(await stepOnce(agent.io, 'claude')).toEqual({ end: 'done', footer: { mode: 'edits' } })
    expect(agent.presses()).toBe(1)
  })

  it("takes pi's next thinking level as a step", async () => {
    const agent = fakeAgent([
      pi('0.9%/1.0M (auto)', 'deepseek-v4.1-flash • high'),
      pi('0.9%/1.0M (auto)', 'deepseek-v4.1-flash • xhigh'),
    ])
    expect(await stepOnce(agent.io, 'pi')).toEqual({
      end: 'done',
      footer: { context: { used: 0.9, window: '1.0M' }, model: 'deepseek-v4.1-flash', effort: 'xhigh' },
    })
  })

  it("sees pi's step in its report, the screen's footer and the report given apart", async () => {
    const agent = fakeAgent([pi('0.9%/1.0M (auto)', 'deepseek-v4.1-flash • high')])
    let level = 'high'
    const reported = async () => ({ model: 'deepseek-v4.1-flash', effort: level })
    const press = async () => {
      level = 'xhigh'
      return agent.io.press()
    }
    const stepped = await stepOnce({ ...agent.io, reported, press }, 'pi')
    expect(stepped.end).toBe('done')
    expect([stepped.footer?.effort, stepped.reported?.effort]).toEqual(['high', 'xhigh'])
  })

  it("takes pi's step from its screen where the report lags, the report then dropped as behind", async () => {
    const agent = fakeAgent([
      pi('0.9%/1.0M (auto)', 'deepseek-v4.1-flash • high'),
      pi('0.9%/1.0M (auto)', 'deepseek-v4.1-flash • xhigh'),
    ])
    const reported = async () => ({ model: 'deepseek-v4.1-flash', effort: 'high' })
    const stepped = await stepOnce({ ...agent.io, reported }, 'pi')
    expect(stepped).toMatchObject({ end: 'done', footer: { effort: 'xhigh' }, reported: null })
  })

  it('presses nothing for a report while the screen shows no footer: a question may be up', async () => {
    const asking = fakeAgent(['Do you want to proceed?'])
    const reported = async () => ({ mode: 'auto' as const })
    expect((await stepOnce({ ...asking.io, reported }, 'claude')).end).toBe('stuck')
    expect(asking.presses()).toBe(0)
  })

  it('presses nothing where no footer is on the screen, lest a ⇧Tab answer a question', async () => {
    const agent = fakeAgent(['Do you want to proceed?'])
    expect((await stepOnce(agent.io, 'claude')).end).toBe('stuck')
    expect(agent.presses()).toBe(0)
  })

  it('ends stuck when the footer is gone after the press', async () => {
    const agent = fakeAgent(CLAUDE, { asks: true })
    expect(await stepOnce(agent.io, 'claude')).toEqual({ end: 'stuck', footer: undefined })
  })

  it('ends stuck when the press is not taken', async () => {
    const agent = fakeAgent(CLAUDE, { drops: 1 })
    expect(await stepOnce(agent.io, 'claude')).toEqual({ end: 'stuck', footer: { mode: 'normal' } })
    expect(agent.presses()).toBe(1)
  })
})

const tokens = (given: Record<string, string>) => (name: string) => given[name]

describe('reportedFooter', () => {
  it("takes Claude Code's permission mode as its hook reports it", () => {
    const mode = (m: string) => reportedFooter('claude', tokens({ isbell_mode: m }))?.mode
    expect(['default', 'auto', 'plan', 'acceptEdits', 'bypassPermissions', 'dontAsk'].map(mode)).toEqual([
      'normal',
      'auto',
      'plan',
      'edits',
      'bypass',
      undefined,
    ])
  })

  it("takes pi's model, thinking level and context, the window written as pi writes it", () => {
    const told = { isbell_model: 'deepseek-v4.1-flash', isbell_effort: 'low', isbell_context: '0.9/1000000' }
    expect(reportedFooter('pi', tokens(told))).toEqual({
      model: 'deepseek-v4.1-flash',
      effort: 'low',
      context: { used: 0.9, window: '1.0M' },
    })
    expect(reportedFooter('pi', tokens({ isbell_model: 'm', isbell_context: '?/200000' }))).toEqual({
      model: 'm',
      context: { window: '200k' },
    })
    expect(reportedFooter('pi', tokens({}))).toBeUndefined()
    expect(reportedFooter('codex', tokens(told))).toBeUndefined()
  })
})

describe('withReported', () => {
  const screen: Footer = { model: 'old', effort: 'high', context: { used: 3, window: '1.0M' } }

  it("puts pi's reports over its screen, and shows them where its screen is not read", () => {
    expect(withReported('pi', screen, { model: 'new', effort: 'low' })).toEqual({
      model: 'new',
      effort: 'low',
      context: { used: 3, window: '1.0M' },
    })
    expect(withReported('pi', undefined, { model: 'new' })).toEqual({ model: 'new' })
    // A model that does not think has no level, whatever the screen last showed.
    expect(withReported('pi', screen, { model: 'plain' })).toEqual({
      model: 'plain',
      context: { used: 3, window: '1.0M' },
    })
  })

  it("keeps Claude Code's screen, which a ⇧Tab changes at once, and its hook's mode only without it", () => {
    expect(withReported('claude', { mode: 'plan' }, { mode: 'auto' })).toEqual({ mode: 'plan' })
    expect(withReported('claude', undefined, { mode: 'auto' })).toEqual({ mode: 'auto' })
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
// pi's ⇧Tab steps its thinking level: it has no modes.
const moded = (agent: string | undefined) => agent !== 'pi'

describe('the screens recorded from each version of each agent', () => {
  it.each(recorded)('reads $path', ({ agent, footer }) => {
    expect(footer).toBeDefined()
    if (moded(agent)) expect(footer?.mode).toBeDefined()
    if (agent !== 'claude') expect(footer?.model).toBeTruthy()
    // An effort word not known to the reader would be taken as part of the model.
    if (agent === 'codex') expect(footer?.model).not.toContain(' ')
    if (agent === 'pi') expect(footer?.context).toBeDefined()
  })

  it.each(versions)('tells the modes of %s apart, Plan among them', name => {
    const [agent] = name.split(' ')
    const modes = recorded.filter(r => `${r.agent} ${r.version}` === name).map(r => r.footer?.mode)
    if (!moded(agent)) return
    expect(new Set(modes).size).toBe(modes.length)
    expect(modes).toContain('plan')
  })
})
