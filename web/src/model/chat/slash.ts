// The slash commands the chat offers for each agent: only those a chat needs, as the agent itself
// takes them, sent as typed; no command of Isbell's own. The rest are the Terminal's, typed there.
// One sent without the words it needs has the Terminal shown, where the agent asks for them in its own
// way. One that opens the agent's models is not sent: the chat's own panel works that menu
// (model/model-menu). That goes, whatever is written after it, for one that would set it for every
// session (Claude Code's `/model x` and `/effort x`, agy's `/model x`). Hints are mostly the agents' own words.

import type { ChatAgent } from '../setup-check'
import type { SkillEntry } from '../skills'

export type SlashHintKey =
  | 'slash.claude.clear'
  | 'slash.claude.compact'
  | 'slash.claude.model'
  | 'slash.claude.effort'
  | 'slash.claude.rename'
  | 'slash.codex.new'
  | 'slash.codex.compact'
  | 'slash.codex.model'
  | 'slash.codex.rename'
  | 'slash.pi.new'
  | 'slash.pi.compact'
  | 'slash.pi.model'
  | 'slash.pi.thinking'
  | 'slash.pi.name'
  | 'slash.agy.clear'
  | 'slash.agy.compact'
  | 'slash.agy.model'
  | 'slash.agy.plan'

export type SlashArgsKey =
  | 'slash.args.instructions'
  | 'slash.args.name'
  | 'slash.args.codexModel'
  | 'slash.args.providerModel'
  | 'slash.args.level'
  | 'slash.args.task'

export type SlashCommand = {
  name: string
  hintKey: SlashHintKey
  /** What is written after it, where it takes words: `<…>` needed, `[…]` not. */
  args?: string
  /** Localized display placeholder for `args`; `args` itself drives required-argument routing. */
  argsKey?: SlashArgsKey
  /** Opens the chat's panel of the agent's models: when sent alone, or `always`, its words dropped,
   * which would set the agent's default. */
  models?: 'alone' | 'always'
}

const send = (name: string, hintKey: SlashHintKey, args?: string, argsKey?: SlashArgsKey): SlashCommand => ({
  name,
  hintKey,
  ...(args ? { args } : {}),
  ...(argsKey ? { argsKey } : {}),
})
const models = (
  name: string,
  hintKey: SlashHintKey,
  args?: string,
  argsKey?: SlashArgsKey,
): SlashCommand => ({
  ...send(name, hintKey, args, argsKey),
  models: args ? 'alone' : 'always',
})

export const SLASH: Readonly<Record<ChatAgent, readonly SlashCommand[]>> = {
  claude: [
    send('/clear', 'slash.claude.clear'),
    send('/compact', 'slash.claude.compact', '[instructions]', 'slash.args.instructions'),
    models('/model', 'slash.claude.model'),
    models('/effort', 'slash.claude.effort'),
    send('/rename', 'slash.claude.rename', '<name>', 'slash.args.name'),
  ],
  codex: [
    send('/new', 'slash.codex.new'),
    send('/compact', 'slash.codex.compact'),
    models('/model', 'slash.codex.model', '[model] [--reasoning=<level>]', 'slash.args.codexModel'),
    send('/rename', 'slash.codex.rename', '<name>', 'slash.args.name'),
  ],
  pi: [
    send('/new', 'slash.pi.new'),
    send('/compact', 'slash.pi.compact', '[instructions]', 'slash.args.instructions'),
    models('/model', 'slash.pi.model', '[provider/model]', 'slash.args.providerModel'),
    send('/thinking', 'slash.pi.thinking', '<level>', 'slash.args.level'),
    send('/name', 'slash.pi.name', '<name>', 'slash.args.name'),
  ],
  agy: [
    send('/clear', 'slash.agy.clear'),
    send('/compact', 'slash.agy.compact'),
    models('/model', 'slash.agy.model'),
    send('/plan', 'slash.agy.plan', '<task>', 'slash.args.task'),
  ],
}

const commandsOf = (kind: string | undefined): readonly SlashCommand[] =>
  kind && kind in SLASH ? SLASH[kind as ChatAgent] : []

/** Whether the chat offers commands for this kind of agent. */
export const hasSlash = (kind: string | undefined) => commandsOf(kind).length > 0

/** A skill as each agent is told to use it. */
const skillWord = (kind: string | undefined, name: string) =>
  kind === 'pi' ? `/skill:${name}` : kind === 'codex' ? `$${name}` : `/${name}`

export type SlashItem = {
  insert: string
  label: string
  hint?: string
  hintKey?: SlashHintKey
  args?: string
  argsKey?: SlashArgsKey
  terminal?: true
  skill?: true
}

/** What is being typed is a command's name: a slash, and no space yet. */
export const typingCommand = (text: string) => /^\/\S*$/.test(text)

const nameOf = (item: SlashItem) => item.label.replace(/^[/$]/, '').toLowerCase()

/** Whether an item's name starts with what is typed after the slash. */
export const startsWithTyped = (item: SlashItem | undefined, text: string) =>
  !!item && nameOf(item).startsWith(text.slice(1).toLowerCase())

/** What the menu offers for `text`: the agent's commands, then its skills, those whose names start
 * with what is typed before those that only have it in them. */
export function slashItems(
  kind: string | undefined,
  skills: readonly SkillEntry[],
  text: string,
): SlashItem[] {
  const table = commandsOf(kind)
  if (!typingCommand(text) || !table.length) return []
  const typed = text.slice(1).toLowerCase()
  const commands: SlashItem[] = table.map(c => ({
    insert: c.name,
    label: c.name,
    hintKey: c.hintKey,
    ...(c.args ? { args: c.args } : {}),
    ...(c.argsKey ? { argsKey: c.argsKey } : {}),
  }))
  // A skill named as a command is not offered: the command is what the agent takes.
  const offered: SlashItem[] = skills
    .map(s => ({ insert: skillWord(kind, s.name), hint: s.description }))
    .filter(s => !table.some(c => c.name === s.insert))
    .map(s => ({ ...s, label: s.insert, skill: true }))
  const starting = (items: SlashItem[]) => items.filter(i => startsWithTyped(i, text))
  const within = (items: SlashItem[]) =>
    items.filter(i => !startsWithTyped(i, text) && nameOf(i).includes(typed))
  return [...starting(commands), ...starting(offered), ...within(commands), ...within(offered)]
}

/** The words a chosen item leaves in the reply box: a space after it where more is written. */
export const chosen = (item: SlashItem) => (item.args || item.skill ? `${item.insert} ` : item.insert)

/** Where a reply goes: as typed, the Terminal shown after a command missing the words it needs; or,
 * for one that opens the agent's models, nowhere, the chat's panel of them shown instead. */
export function routeSlash(
  kind: string | undefined,
  text: string,
): { send: string; show?: 'terminal' | 'models' } {
  const word = text.trim().split(/\s/, 1)[0] ?? ''
  const command = commandsOf(kind).find(c => c.name === word)
  const alone = !!command && text.trim() === command.name
  if (command?.models === 'always' || (command?.models && alone)) return { send: '', show: 'models' }
  return alone && command.args?.startsWith('<') ? { send: text, show: 'terminal' } : { send: text }
}
