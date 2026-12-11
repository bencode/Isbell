// The slash commands the chat offers for each agent: only those a chat needs, as the agent itself
// takes them, sent as typed; no command of Isbell's own. The rest are the Terminal's, typed there.
// One that opens the agent's own picker is sent and the Terminal shown, as is one sent without the
// words it needs, where the agent asks for them in its own way. One that, given what to set, would
// set it for every session (Claude Code's `/model x` and `/effort x`, agy's `/model x`) is sent bare,
// to the agent's own picker, where what is chosen is seen: Claude Code's keeps it to this session by
// `s`; agy's sets the default either way. Hints are mostly the agents' own words.

import type { ChatAgent } from '../setup-check'
import type { SkillEntry } from '../skills'

export type SlashCommand = {
  name: string
  hint: string
  /** What is written after it, where it takes words: `<…>` needed, `[…]` not. */
  args?: string
  /** Opens the agent's own picker: the Terminal is shown once it is sent. */
  terminal?: true
  /** Sent without the words after it, which would set the agent's default. */
  bare?: true
}

const send = (name: string, hint: string, args?: string): SlashCommand => ({
  name,
  hint,
  ...(args ? { args } : {}),
})
/** The agent's own picker, answered in the Terminal. */
const picker = (name: string, hint: string): SlashCommand => ({ name, hint, terminal: true, bare: true })

export const SLASH: Readonly<Record<ChatAgent, readonly SlashCommand[]>> = {
  claude: [
    send('/clear', 'Start a new session with empty context'),
    send('/compact', 'Free up context by summarizing the conversation so far', '[instructions]'),
    picker('/model', 'Switch model; s keeps it to this session'),
    picker('/effort', "Set the model's effort level; s keeps it to this session"),
    send('/rename', 'Rename the current conversation', '<name>'),
  ],
  codex: [
    send('/new', 'Start a new chat during a conversation'),
    send('/compact', 'Summarize conversation to prevent hitting the context limit'),
    send('/model', 'Choose the model and reasoning effort for this session', '<model> [--reasoning=<level>]'),
    send('/rename', 'Rename the current thread', '<name>'),
  ],
  pi: [
    send('/new', 'Start a new session'),
    send('/compact', 'Summarize the conversation to free up context', '[instructions]'),
    send('/model', 'Select model for this session', '<provider/model>'),
    send('/thinking', 'Set thinking level', '<level>'),
    send('/name', 'Name this session', '<name>'),
  ],
  agy: [
    send('/clear', 'Start a new conversation'),
    send('/compact', 'Summarize the conversation to free up context'),
    picker('/model', 'Set a model; it stays the default'),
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
    ...(c.terminal ? { terminal: true as const } : {}),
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

/** Where a reply goes: as typed, the Terminal shown after a picker or a command missing the words it
 * needs; a command that would set the agent's default goes alone, any words after it
 * dropped. */
export function routeSlash(kind: string | undefined, text: string): { send: string; terminal: boolean } {
  const word = text.trim().split(/\s/, 1)[0] ?? ''
  const command = commandsOf(kind).find(c => c.name === word)
  const missing = !!command?.args?.startsWith('<') && text.trim() === command.name
  return { send: command?.bare ? command.name : text, terminal: !!command?.terminal || missing }
}
