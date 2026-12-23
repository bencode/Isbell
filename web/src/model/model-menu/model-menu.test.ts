import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { MenuIo } from '../menu-keys'
import { commitKey, type ModelMenu, readModelMenu, switched, tapOf } from '.'
import { adjust, commit, leave, more, openMenu, pickRow, search } from './drive'

const screen = (name: string) => readFileSync(new URL(`screens/${name}.txt`, import.meta.url), 'utf8')
const read = (name: string): ModelMenu => {
  const menu = readModelMenu(name.split('-')[0], screen(name))
  if (!menu) throw new Error(`no menu read in ${name}`)
  return menu
}
const at = (menu: ModelMenu) => menu.rows.find(r => r.at)?.label

describe('readModelMenu', () => {
  it("reads Claude Code's models, with the effort set beside them", () => {
    const menu = read('claude-2.1.355-models')
    expect(menu).toMatchObject({ step: 'models', effort: 'xhigh', above: 0, below: 0 })
    expect(menu.rows.map(r => r.label)).toEqual([
      'Default (recommended)',
      'glm-5.4[1m]',
      'Fable',
      'glm-5.4[1m]',
      'glm-5.4-flash[1m]',
    ])
    expect(menu.rows[0]).toMatchObject({ current: true, at: true })
    expect(menu.rows[4]?.note).toBe('Custom Haiku model')
  })

  it('reads it where a narrow window wraps its notes and its keys', () => {
    const menu = readModelMenu(
      'claude',
      [
        ' ⚠ claude.ai connectors are disabled because ANTHROPI… ▔',
        '  Select model',
        '  Your pick is the default for new sessions. For other',
        '  models, use --model.',
        '',
        '  ❯ 1. Default (recommended) ✔  Use the default model',
        '                                (currently',
        '                                glm-5.4[1m])',
        '    2. glm-5.4-flash[1m]        Custom Haiku model',
        '',
        '  ◉ xHigh effort ←/→ to adjust',
        '',
        '  s to use this session only · enter to save · esc to',
        '  cancel',
      ].join('\n'),
    )
    expect(menu?.rows[0]?.note).toBe('Use the default model (currently glm-5.4[1m])')
    expect(menu && commitKey(menu)).toBe('s')
  })

  it("reads Claude Code's asking whether to switch, with why", () => {
    const menu = read('claude-2.1.355-confirm')
    expect(menu.step).toBe('confirm')
    expect(menu.body).toContain('the full history gets re-read')
    expect(menu.rows.map(r => r.label)).toEqual(['Yes, switch to glm-5.4-flash[1m]', 'No, go back'])
  })

  it("reads Codex's models, and that there are more past an end of the list", () => {
    expect(read('codex-0.179.0-models')).toMatchObject({ step: 'models', above: 0, below: 1 })
    const end = read('codex-0.179.0-models-end')
    expect(end).toMatchObject({ above: 1, below: 0 })
    expect(at(end)).toBe('GPT-5.6-Luna')
  })

  it("reads Codex's levels, and those behind its last row", () => {
    const levels = read('codex-0.179.0-levels')
    expect(levels.step).toBe('levels')
    expect(levels.rows.find(r => r.current)?.label).toBe('High')
    expect(read('codex-0.179.0-more-levels').rows.map(r => r.label)).toEqual(['Max', 'Ultra'])
  })

  it("reads pi's part of a long list, how much more there is, and what narrows it", () => {
    const menu = read('pi-1.9.0-models')
    expect(menu).toMatchObject({ above: 0, below: 73, search: '' })
    expect(menu.rows).toHaveLength(10)
    expect(menu.rows[0]).toMatchObject({ label: 'deepseek-v4.1-flash', current: true, at: true })
    // The same model from two providers.
    expect(new Set(menu.rows.map(r => r.key)).size).toBe(10)
    expect(read('pi-1.9.0-search')).toMatchObject({ search: 'qwen', above: 0, below: 0 })
  })

  it("reads agy's rows without numbers, and where its slider stands", () => {
    const menu = read('agy-1.6.2-models')
    expect(menu).toMatchObject({ step: 'models', effort: 'high' })
    expect(menu.rows).toHaveLength(7)
    expect(menu.rows[0]).toMatchObject({ label: 'Gemini Neon', current: true, at: true })
  })

  it('takes no list in a reply for a menu', () => {
    const reply = ['⏺ Do this:', '', '  Select model', '', '  ❯ 1. One', '    2. Two', '', '❯ ', '']
    const footer = '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt'
    expect(readModelMenu('claude', [...reply, footer].join('\n'))).toBeUndefined()
    expect(readModelMenu('codex', screen('claude-2.1.355-models'))).toBeUndefined()
  })
})

describe('commitKey', () => {
  it('keeps the choice to this session', () => {
    expect(commitKey(read('claude-2.1.355-models'))).toBe('s')
    expect(commitKey(read('codex-0.179.0-levels'))).toBe('s')
    expect(commitKey(read('codex-0.179.0-models'))).toBe('enter')
    expect(commitKey(read('pi-1.9.0-models'))).toBe('enter')
    expect(commitKey(read('claude-2.1.355-confirm'))).toBe('enter')
  })

  it('has none where Enter would save it as the default', () => {
    const { s: _, ...keys } = read('claude-2.1.355-models').keys
    expect(commitKey({ ...read('claude-2.1.355-models'), keys })).toBeUndefined()
    expect(commitKey({ ...read('codex-0.179.0-levels'), keys: { enter: 'default' } })).toBeUndefined()
  })

  it('waits for the effort where the same menu sets it', () => {
    expect(tapOf('claude', read('claude-2.1.355-models'))).toBe('move')
    expect(tapOf('claude', read('claude-2.1.355-confirm'))).toBe('commit')
    expect(tapOf('codex', read('codex-0.179.0-models'))).toBe('commit')
  })
})

it('takes a menu of pi quoted over its reply box for no menu', () => {
  const quoted = `${screen('pi-1.9.0-models')}\n─────\n>\n─────\n~/project (main)\n`
  expect(readModelMenu('pi', quoted)).toBeUndefined()
})

describe('switched', () => {
  const said =
    '❯ /model\n  ⎿ \u00a0Set model to glm-5.4-flash[1m] for this session only with max effort\n\n❯ \n'
  it('tells what Claude Code was just set to, until it replies', () => {
    expect(switched('claude', said)).toEqual({ model: 'glm-5.4-flash[1m]', effort: 'max' })
    expect(switched('claude', `${said}⏺ ok\n`)).toBeUndefined()
    expect(
      switched('claude', '  ⎿ \u00a0Set model to glm-5.4[1m] (default) for this session only\n'),
    ).toEqual({
      model: 'glm-5.4[1m]',
    })
    const saved = '  ⎿ \u00a0Set model to Fable 5.2 and saved as your default for new sessions\n'
    expect(switched('claude', `${said}${saved}`)).toEqual({ model: 'Fable 5.2' })
  })
})

const IDLE = '› Ask Codex to do anything\n\n  gpt high · /project\n  ? for shortcuts'

/** Codex, with three models over two levels each, dropping the keys numbered in `drops`. */
function fakeCodex(drops: number[] = []) {
  const models = ['A', 'B', 'C']
  const levels = ['Low', 'High', 'More reasoning…']
  const state = { at: 0, level: undefined as number | undefined, up: false, chosen: '', sent: [] as string[] }
  const rows = (names: string[], cursor: number) =>
    names.map((n, i) => `${i === cursor ? '›' : ' '} ${i + 1}. ${n}  about ${n}`)
  const draw = () => {
    if (!state.up) return IDLE
    const { level } = state
    const [title, list, keys] =
      level === undefined
        ? ['Select Model and Effort', rows(models, state.at), 'enter select · esc back']
        : [
            `Select Reasoning Level for ${models[state.at]}`,
            rows(levels, level),
            // As Codex: the row that opens more has no `s`.
            level === 2 ? 'enter select · esc back' : 'enter default · s session · esc back',
          ]
    return [`  ${title}`, '', ...list, '', `  ${keys}`].join('\n')
  }
  const press = (key: string) => {
    state.sent.push(key)
    if (drops.includes(state.sent.length)) return
    const move = key === 'down' ? 1 : key === 'up' ? -1 : 0
    if (state.level === undefined) {
      if (move) state.at = (state.at + move + models.length) % models.length
      else if (key === 'enter') state.level = 0
      else if (key === 'esc') state.up = false
    } else if (move) state.level += move
    else if (key === 'esc') state.level = undefined
    else {
      state.chosen = `${models[state.at]} ${levels[state.level]} ${key}`
      state.up = false
    }
  }
  const io: MenuIo = {
    read: async () => draw(),
    send: async keys => keys.forEach(press),
    pause: async () => {},
    live: () => true,
  }
  const open = () => openMenu(io, 'codex', openIt(state))
  return { io, state, open }
}

const openIt = (state: { up: boolean }) => async () => {
  state.up = true
}

const menuOf = (end: object): ModelMenu => {
  if (!('menu' in end)) throw new Error(`no menu: ${JSON.stringify(end)}`)
  return end.menu as ModelMenu
}
const row = (menu: ModelMenu, label: string) => {
  const found = menu.rows.find(r => r.label === label)
  if (!found) throw new Error(`no row ${label}`)
  return found
}

describe('driving a menu', () => {
  it('chooses a model, then a level, for this session only', async () => {
    const { io, state, open } = fakeCodex()
    const models = menuOf(await open())
    const levels = menuOf(await pickRow(io, 'codex', models, row(models, 'C')))
    expect(levels.title).toBe('Select Reasoning Level for C')
    expect(await pickRow(io, 'codex', levels, row(levels, 'High'))).toEqual({ end: 'done' })
    expect(state.chosen).toBe('C High s')
  })

  it('chooses the row tapped though a key is dropped on the way', async () => {
    const { io, state, open } = fakeCodex([1, 3])
    const models = menuOf(await open())
    await pickRow(io, 'codex', models, row(models, 'C'))
    expect(state).toMatchObject({ at: 2, level: 0 })
  })

  it('presses nothing on a menu that has changed, and shows it instead', async () => {
    const { io, state, open } = fakeCodex()
    const models = menuOf(await open())
    state.at = 1
    expect(at(menuOf(await pickRow(io, 'codex', models, row(models, 'C'))))).toBe('B')
    expect(state.sent).toEqual([])
  })

  it('sends no /model where the agent shows no input box', async () => {
    const { io, state } = fakeCodex()
    const asking = { ...io, read: async () => 'Allow this? (y/n)' }
    const end = await openMenu(asking, 'codex', openIt(state))
    expect(end).toEqual({ end: 'lost' })
    expect(state.up).toBe(false)
  })

  it('backs out of every level, and presses nothing where no menu is up', async () => {
    const { io, state, open } = fakeCodex()
    const models = menuOf(await open())
    await pickRow(io, 'codex', models, row(models, 'A'))
    expect(await leave(io, 'codex')).toEqual({ end: 'done' })
    expect(state.up).toBe(false)
    const { length } = state.sent
    await leave(io, 'codex')
    expect(state.sent).toHaveLength(length)
  })

  /** Shows `screens` one after another, a key taking it to the next. */
  const shows = (screens: string[]) => {
    const sent: string[] = []
    let i = 0
    const io: MenuIo = {
      read: async () => screens[i] ?? '',
      send: async keys => {
        sent.push(...keys)
        i += 1
      },
      pause: async () => {},
      live: () => true,
    }
    return { io, sent }
  }

  it("moves to a model of Claude Code's and leaves taking it to a second press", async () => {
    const first = screen('claude-2.1.355-models')
    const second = first.replace('❯ 1.', '  1.').replace('  2.', '❯ 2.')
    const { io, sent } = shows([first, second, screen('claude-2.1.355-confirm')])
    const menu = read('claude-2.1.355-models')
    const moved = menuOf(await pickRow(io, 'claude', menu, menu.rows[1] as ModelMenu['rows'][number]))
    expect(sent).toEqual(['down'])
    expect(menuOf(await commit(io, 'claude', moved)).step).toBe('confirm')
    expect(sent).toEqual(['down', 's'])
  })

  it('does not take a screen blank between two menus for the end', async () => {
    const screens = [screen('claude-2.1.355-models'), '', '', '', screen('claude-2.1.355-confirm')]
    let sent = false
    const io: MenuIo = {
      read: async () => (sent && screens.length > 1 ? screens.shift() : screens[0]) ?? '',
      send: async () => {
        sent = true
      },
      pause: async () => {},
      live: () => true,
    }
    expect(menuOf(await commit(io, 'claude', read('claude-2.1.355-models'))).step).toBe('confirm')
  })

  it('steps the effort, narrows the list, and scrolls it', async () => {
    const claude = screen('claude-2.1.355-models')
    const stepped = shows([claude, claude.replace('◉ xHigh', '◈ Max')])
    const end = await adjust(stepped.io, 'claude', read('claude-2.1.355-models'), 'right')
    expect(menuOf(end).effort).toBe('max')

    const narrowed = shows([screen('pi-1.9.0-models'), screen('pi-1.9.0-search')])
    const found = await search(narrowed.io, 'pi', read('pi-1.9.0-models'), ' qwen ')
    expect(menuOf(found).rows).toHaveLength(4)
    expect(narrowed.sent).toEqual(['q', 'w', 'e', 'n'])

    const scrolled = shows([
      screen('codex-0.179.0-models'),
      ...Array(8).fill(screen('codex-0.179.0-models-end')),
    ])
    expect(menuOf(await more(scrolled.io, 'codex', read('codex-0.179.0-models'), 'down')).above).toBe(1)
    expect(scrolled.sent).toEqual(Array(8).fill('down'))
  })
})
