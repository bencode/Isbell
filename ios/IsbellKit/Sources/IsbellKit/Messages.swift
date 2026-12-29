// What agents tell the user, each machine's (`isbell message`), read from the book there: a question
// or a warning waits on the user until an agent changes its kind; this client only reads it. As
// web/src/model/messages.ts.

import Foundation

public let messagesPath = "~/.isbell/messages.json"

public enum MessageKind: String, Sendable, Decodable {
    case ask, warn, done, info
}

public struct MessageReply: Sendable, Equatable, Decodable {
    public var time: Int64
    public var text: String
    public var role: String?
}

/// The session a message came from.
public struct Sender: Sendable, Equatable, Decodable {
    public var agent: String
    public var session: String
    public var role: String?
    public var dir: String
}

public struct MessageEntry: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var time: Int64
    public var kind: MessageKind
    public var title: String?
    public var text: String?
    /// `session:<agent>:<id>`, `file:<path>` or `project:<path>`.
    public var link: String?
    /// The task it is about.
    public var task: Int64?
    public var from: Sender?
    /// The oldest first.
    public var replies: [MessageReply] = []
    /// Next-step choices proposed on a standalone message.
    public var choices: [Choice] = []
}

extension MessageEntry: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, time, kind, title, text, link, task, from, replies, choices
    }

    // The CLI leaves `replies` and `choices` out while there are none.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try c.decode(Int64.self, forKey: .id), time: try c.decode(Int64.self, forKey: .time),
            kind: try c.decode(MessageKind.self, forKey: .kind),
            title: try c.decodeIfPresent(String.self, forKey: .title),
            text: try c.decodeIfPresent(String.self, forKey: .text),
            link: try c.decodeIfPresent(String.self, forKey: .link),
            task: try c.decodeIfPresent(Int64.self, forKey: .task),
            from: try c.decodeIfPresent(Sender.self, forKey: .from),
            replies: try c.decodeIfPresent([MessageReply].self, forKey: .replies) ?? [],
            choices: try c.decodeIfPresent([Choice].self, forKey: .choices) ?? [])
    }
}

/// One machine's messages.
public struct Messages: Sendable, Equatable {
    public var messages: [MessageEntry]
}

/// The messages in `text`; nil when it is no such book, or any entry in it is not one.
public func parseMessages(_ text: String) -> Messages? {
    struct Book: Decodable {
        var version: Int64
        var messages: [MessageEntry]
    }
    do {
        let book = try JSONDecoder().decode(Book.self, from: Data(text.utf8))
        return book.version == 1 ? Messages(messages: book.messages) : nil
    } catch {
        return nil
    }
}

/// When it was last active: its latest reply, or when it was sent.
public func lastActive(_ m: MessageEntry) -> Int64 { m.replies.last?.time ?? m.time }

/// Whether it waits on the user: a question, or a warning.
public func asksYou(_ m: MessageEntry) -> Bool { m.kind == .ask || m.kind == .warn }

/// The words written in answer to message `id`, none with files alone, as the agent is told them: after
/// the message, named as a role is; an agent's own command (`/`, `!`) as it is, which it knows by
/// how it starts. As the web's aboutMessage.
public func aboutMessage(_ id: Int64, _ words: String) -> String {
    if words.hasPrefix("/") || words.hasPrefix("!") { return words }
    return words.isEmpty ? "[isbell message: M\(id)]" : "[isbell message: M\(id)] \(words)"
}

/// A message from one machine's book.
public struct Posted: Sendable, Equatable, Identifiable {
    public var mid: String
    public var message: MessageEntry
    public var id: String { "\(mid)/M\(message.id)" }
}

/// The messages of every machine's book, in the order given, as one list: the latest active first.
public func feed(_ books: [(mid: String, book: Messages)]) -> [Posted] {
    books.flatMap { b in b.book.messages.map { Posted(mid: b.mid, message: $0) } }
        .enumerated()
        .sorted { a, b in (-lastActive(a.element.message), a.offset) < (-lastActive(b.element.message), b.offset) }
        .map(\.element)
}

public enum MessageLink: Sendable, Equatable {
    case session(agent: String, id: String)
    case file(String)
    case project(String)
}

/// A message's link, as the CLI lets it be; nil when it is none of them.
public func parseLink(_ link: String) -> MessageLink? {
    let parts = link.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
    guard let kind = parts.first else { return nil }
    let rest = parts.dropFirst().joined(separator: ":")
    switch kind {
    case "file": return rest.hasPrefix("/") ? .file(rest) : nil
    case "project": return rest.hasPrefix("/") ? .project(rest) : nil
    case "session":
        let id = parts.dropFirst(2).joined(separator: ":")
        guard parts.count > 2, !parts[1].isEmpty, !id.isEmpty else { return nil }
        return .session(agent: parts[1], id: id)
    default: return nil
    }
}
