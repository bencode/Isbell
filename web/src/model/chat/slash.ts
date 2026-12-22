// The slash commands the chat offers for each agent: only those a chat needs, as the agent itself
// takes them, sent as typed; no command of Isbell's own. The rest are the Terminal's, typed there.
// One sent without the words it needs has the Terminal shown, where the agent asks for them in its own
// way. One that opens the agent's models is not sent: the chat's own panel works that menu
// (model/model-menu). That goes, whatever is written after it, for one that would set it for every
// session (Claude Code's `/model x` and `/effort x`, agy's `/model x`). Hints are mostly the agents' own words.

import type { ChatAgent } from '../setup-check'
import type { SkillEntry } from '../skills'

export type SlashCommand = {
  name: string
  hint: string
  /** What is written after it, where it takes words: `<…>` needed, `[…]` not. */
  args?: string
  /** Opens the chat's panel of the agent's models: when sent alone, or `always`, its words dropped,
   * which would set the agent's default. */
  models?: 'alone' | 'always'
}

const send = (name: string, hint: string, args?: string): SlashCommand => ({
  name,
  hint,
  ...(args ? { args } : {}),
})
const models = (name: string, hint: string, args?: string): SlashCommand => ({
  ...send(name, hint, args),
  models: args ? 'alone' : 'always',
})

export const SLASH: Readonly<Record<ChatAgent, readonly SlashCommand[]>> = {
  claude: [
    send('/clear', 'Start a new session with empty context'),
    send('/compact', 'Free up context by summarizing the conversation so far', '[instructions]'),
    models('/model', 'Switch model, for this session'),
    models('/effort', "Set the model's effort level, for this session"),
    send('/rename', 'Rename the current conversation', '<name>'),
  ],
  codex: [
    send('/new', 'Start a new chat during a conversation'),
    send('/compact', 'Summarize conversation to prevent hitting the context limit'),
    models(
      '/model',
      'Choose the model and reasoning effort for this session',
      '[model] [--reasoning=<level>]',
    ),
    send('/rename', 'Rename the current thread', '<name>'),
  ],
  pi: [
    send('/new', 'Start a new session'),
    send('/compact', 'Summarize the conversation to free up context', '[instructions]'),
    models('/model', 'Select model for this session', '[provider/model]'),
    send('/thinking', 'Set thinking level', '<level>'),
    send('/name', 'Name this session', '<name>'),
  ],
  agy: [
    send('/clear', 'Start a new conversation'),
    send('/compact', 'Summarize the conversation to free up context'),
    models('/model', 'Set a model; it stays the default'),
    send('/plan', 'Plan carefully before executing a task', '<task>'),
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
  hint: string
  args?: string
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
    hint: c.hint,
    ...(c.args ? { args: c.args } : {}),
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
