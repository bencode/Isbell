// The slash commands the chat offers for each agent: only those a chat needs, as the agent itself
// takes them, sent as typed. The rest are the terminal's. One sent without the words it needs has the
// terminal shown, where the agent asks for them. One that opens the agent's models is not sent: the
// chat's own panel works that menu; whatever is written after it, for one that would set it for every
// session. As web/src/model/chat/slash.ts; both are checked against slash-cases.json beside it.

import Foundation

private struct Command {
    enum Models { case alone, always }
    var name: String
    var hint: String
    /// What is written after it, where it takes words: `<…>` needed, `[…]` not.
    var args: String?
    /// Opens the chat's panel of the agent's models: when sent alone, or always, its words dropped.
    var models: Models?

    init(_ name: String, _ hint: String, _ args: String? = nil, models: Models? = nil) {
        self.name = name
        self.hint = hint
        self.args = args
        self.models = models
    }
}

private let commands: [String: [Command]] = [
    "claude": [
        Command("/clear", "Start a new session with empty context"),
        Command("/compact", "Free up context by summarizing the conversation so far", "[instructions]"),
        Command("/model", "Switch model, for this session", models: .always),
        Command("/effort", "Set the model's effort level, for this session", models: .always),
        Command("/rename", "Rename the current conversation", "<name>"),
    ],
    "codex": [
        Command("/new", "Start a new chat during a conversation"),
        Command("/compact", "Summarize conversation to prevent hitting the context limit"),
        Command("/model", "Choose the model and reasoning effort for this session", "[model] [--reasoning=<level>]",
                models: .alone),
        Command("/rename", "Rename the current thread", "<name>"),
    ],
    "pi": [
        Command("/new", "Start a new session"),
        Command("/compact", "Summarize the conversation to free up context", "[instructions]"),
        Command("/model", "Select model for this session", "[provider/model]", models: .alone),
        Command("/thinking", "Set thinking level", "<level>"),
        Command("/name", "Name this session", "<name>"),
    ],
    "agy": [
        Command("/clear", "Start a new conversation"),
        Command("/compact", "Summarize the conversation to free up context"),
        Command("/model", "Set a model; it stays the default", models: .always),
        Command("/plan", "Plan carefully before executing a task", "<task>"),
    ],
]

private func table(_ kind: String?) -> [Command] { kind.flatMap { commands[$0] } ?? [] }

/// Whether the chat offers commands for this kind of agent.
public func hasSlash(_ kind: String?) -> Bool { !table(kind).isEmpty }

/// What is being typed is a command's name: a slash, and no space yet.
public func typingCommand(_ text: String) -> Bool { text.hasPrefix("/") && !text.contains(where: \.isWhitespace) }

/// A command or a skill offered, by the word its agent takes it by.
public struct SlashItem: Sendable, Equatable, Identifiable {
    public var label: String
    /// What it does: a command's in English, to be translated; a skill's in its own words.
    public var hint: String
    public var args: String?
    public var skill = false

    public var id: String { "\(skill) \(label)" }
    /// The words it leaves in the reply box: a space after it where more is written.
    public var chosen: String { args != nil || skill ? label + " " : label }
    var name: String { label.dropFirst().lowercased() }
}

/// What the menu offers for `text`: the agent's commands, then its skills, those whose names start
/// with what is typed before those that only have it in them.
public func slashItems(_ kind: String?, skills: [SkillEntry], text: String) -> [SlashItem] {
    let table = table(kind)
    guard typingCommand(text), !table.isEmpty else { return [] }
    let typed = text.dropFirst().lowercased()
    // As each agent is told to use a skill.
    let mark = switch kind {
    case "pi": "/skill:"
    case "codex": "$"
    default: "/"
    }
    let commands = table.map { SlashItem(label: $0.name, hint: $0.hint, args: $0.args) }
    // A skill named as a command is not offered: the command is what the agent takes.
    let offered = skills.map { SlashItem(label: mark + $0.name, hint: $0.description, skill: true) }
        .filter { s in !table.contains { $0.name == s.label } }
    let starts = { (item: SlashItem) in item.name.hasPrefix(typed) }
    let within = { (item: SlashItem) in !starts(item) && item.name.contains(typed) }
    return commands.filter(starts) + offered.filter(starts) + commands.filter(within) + offered.filter(within)
}

/// Where a reply goes: `send` as typed, if anything, and what is shown.
public struct SlashRoute: Sendable, Equatable {
    public enum Show: String, Sendable { case terminal, models }
    public var send: String
    public var show: Show?

    public init(send: String, show: Show? = nil) {
        self.send = send
        self.show = show
    }
}

/// A reply goes as typed, the terminal shown after a command missing the words it needs; one that opens
/// the agent's models goes nowhere, the chat's panel of them shown instead.
public func routeSlash(_ kind: String?, _ text: String) -> SlashRoute {
    let words = text.split(whereSeparator: \.isWhitespace)
    guard let command = table(kind).first(where: { $0.name == words.first.map(String.init) }) else {
        return SlashRoute(send: text)
    }
    let alone = words.count == 1
    if command.models == .always || (command.models == .alone && alone) { return SlashRoute(send: "", show: .models) }
    return SlashRoute(send: text, show: alone && command.args?.hasPrefix("<") == true ? .terminal : nil)
}
