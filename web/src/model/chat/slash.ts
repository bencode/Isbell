// The slash commands the chat offers for each agent, as the agent itself takes them: sent as typed,
// no command of Isbell's own. One that opens the agent's own interface (a picker, a panel), or
// whose output its record does not keep for the chat to show, is sent and the Terminal shown, as
// is one sent without the words it needs, where the agent asks for them in its own way. One
// that, given what to set, would set it for good rather than for this session (Claude Code's
// `/model x` and `/effort x`, agy's `/model x`) is sent bare, to open the agent's own picker there.
// What is not here is still sent as typed. Hints are mostly the agents' own words, like skills'.

import type { ChatAgent } from '../setup-check'
import type { SkillEntry } from '../skills'

export type SlashCommand = {
  name: string
  hint: string
  /** What is written after it, where it takes words: `<…>` needed, `[…]` not. */
  args?: string
  /** Shows what it does in the agent's own interface: the Terminal is shown once it is sent. */
  terminal?: true
  /** Sent without the words after it, which would set the agent's default. */
  bare?: true
}

const send = (name: string, hint: string, args?: string): SlashCommand => ({
  name,
  hint,
  ...(args ? { args } : {}),
})
const terminal = (name: string, hint: string, args?: string): SlashCommand => ({
  ...send(name, hint, args),
  terminal: true,
})
/** The agent's own picker, where this session alone can be chosen. */
const picker = (name: string, hint: string): SlashCommand => ({ name, hint, terminal: true, bare: true })

export const SLASH: Readonly<Record<ChatAgent, readonly SlashCommand[]>> = {
  claude: [
    send('/clear', 'Start a new session with empty context'),
    send('/compact', 'Free up context by summarizing the conversation so far', '[instructions]'),
    send('/init', 'Initialize a new CLAUDE.md file with codebase documentation'),
    send('/goal', 'Set a goal Claude checks before stopping', '<goal>'),
    send('/rename', 'Rename the current conversation', '<name>'),
    send('/code-review', 'Review the current changes'),
    send('/simplify', 'Clean up the changed code without changing behavior'),
    send('/security-review', 'Complete a security review of the pending changes on the current branch'),
    picker('/model', 'Switch model; s keeps it to this session'),
    picker('/effort', "Set the model's effort level; s keeps it to this session"),
    terminal('/context', 'Show what fills the context'),
    terminal('/recap', 'Generate a one-line session recap now'),
    terminal('/btw', 'Ask a side question without interrupting Claude', '<question>'),
    terminal('/resume', 'Resume a previous session'),
    terminal('/rewind', 'Restore earlier code, conversation, or both'),
    terminal('/config', 'Open settings'),
    terminal('/permissions', 'Manage allow and deny tool permission rules'),
    terminal('/mcp', 'Manage MCP servers'),
    terminal('/memory', 'Edit CLAUDE.md files and memory settings'),
    terminal('/tasks', "View and manage this session's background work"),
    terminal('/usage', 'Show session cost, plan usage, and activity stats'),
    terminal('/status', 'Show version, account, model, MCP servers, and setup warnings'),
  ],
  codex: [
    send('/new', 'Start a new chat during a conversation'),
    send('/compact', 'Summarize conversation to prevent hitting the context limit'),
    send('/init', 'Create an AGENTS.md file with instructions for Codex'),
    send('/goal', 'Set or view the goal for a long-running task', '<goal>'),
    send('/rename', 'Rename the current thread', '<name>'),
    send('/model', 'Choose the model and reasoning effort for this session', '<model> [--reasoning=<level>]'),
    terminal('/status', 'Show current session configuration and token usage'),
    terminal('/recap', 'Summarize the current conversation now'),
    terminal('/resume', 'Resume a saved chat'),
    terminal('/fork', 'Fork the current chat'),
    terminal('/review', 'Review my current changes and find issues'),
    terminal('/diff', 'Show git diff (including untracked files)'),
    terminal('/permissions', 'Choose what Codex is allowed to do'),
    terminal('/config', 'Configure Codex preferences'),
    terminal('/mcp', 'List MCP tools'),
  ],
  pi: [
    send('/new', 'Start a new session'),
    send('/compact', 'Summarize the conversation to free up context', '[instructions]'),
    send('/name', 'Name this session', '<name>'),
    send('/model', 'Select model for this session', '<provider/model>'),
    send('/thinking', 'Set thinking level', '<level>'),
    terminal('/session', 'Show session info and stats'),
    terminal('/resume', 'Resume another session'),
    terminal('/tree', 'Navigate session tree (switch branches)'),
    terminal('/fork', 'Create a new fork from a previous user message'),
    terminal('/settings', 'Open settings menu'),
    terminal('/login', 'Configure provider authentication'),
  ],
  agy: [
    send('/clear', 'Start a new conversation'),
    send('/compact', 'Summarize the conversation to free up context'),
    send('/plan', 'Plan carefully before executing a task', '<task>'),
    send('/goal', 'Run until the specified goal is completely finished', '<goal>'),
    send('/rename', 'Rename the current conversation', '<name>'),
    send('/codesearch', 'Search code in the workspace', '<query>'),
    send('/grill-me', 'Interview me to align on a plan'),
    picker('/model', 'Set a model; it stays the default'),
    terminal('/btw', 'Ask a side question without interrupting the current task', '<question>'),
    terminal('/resume', 'Browse and resume past conversations'),
    terminal('/rewind', 'Restore an earlier point of the conversation'),
    terminal('/config', 'Open settings panel'),
    terminal('/permissions', 'Manage tool permissions'),
    terminal('/mcp', 'Manage MCP servers'),
    terminal('/diff', 'View uncommitted changes and per-turn diffs'),
    terminal('/usage', 'View model quota usage'),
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

/** Where a reply goes: as typed, the Terminal shown after a command shown there or one missing the
 * words it needs; a command that would set the agent's default goes alone, any words after it
 * dropped. */
export function routeSlash(kind: string | undefined, text: string): { send: string; terminal: boolean } {
  const word = text.trim().split(/\s/, 1)[0] ?? ''
  const command = commandsOf(kind).find(c => c.name === word)
  const missing = !!command?.args?.startsWith('<') && text.trim() === command.name
  return { send: command?.bare ? command.name : text, terminal: !!command?.terminal || missing }
}
