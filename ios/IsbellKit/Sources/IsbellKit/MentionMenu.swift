// What `@` offers in the reply box: the files of the agent's project and the other roles on its
// machine. `@` is only a way to find them: a role goes in as `[isbell role: <name>]`, which
// isbell-tools tells an agent how to look up, and a file as its path from the agent's directory.
// As web/src/model/chat/mention.ts; both are checked against mention-menu-cases.json beside it.

import Foundation

/// A role offered: running now (`live`) or not, whether it belongs to the current project (`here`),
/// the agent that runs or ran it, where, and when it ran last, in milliseconds.
public struct MentionRole: Sendable, Equatable {
    public var name: String
    public var live: Bool
    public var here: Bool
    public var kind: String?
    public var place: String?
    public var at: Int64?

    public init(name: String, live: Bool, here: Bool = false, kind: String? = nil, place: String? = nil, at: Int64? = nil) {
        self.name = name
        self.live = live
        self.here = here
        self.kind = kind
        self.place = place
        self.at = at
    }
}

public enum MentionItem: Sendable, Equatable, Identifiable {
    case role(MentionRole)
    case file(String)
    case dir(String)

    public var id: String {
        switch self {
        case .role(let role): "role\n\(role.name)"
        case .file(let path): "file\n\(path)"
        case .dir(let path): "dir\n\(path)"
        }
    }
}

/// What the menu shows: all together, files only, or roles only.
public enum MentionScope: String, Sendable, CaseIterable {
    case all, files, roles
}

/// Where `@` and what follows it stand, as the caret leaves them: `start` is where the `@` is, in
/// UTF-16 units.
public struct MentionTyping: Sendable, Equatable {
    public var start: Int
    public var query: String
}

private let maxFilesInAll = 4
private let maxSearchFilesInAll = 6
private let maxRolesInAll = 3
private let maxFound = 16
/// So that a very large directory stays responsive.
private let maxRootFiles = 100

/// The `@` being typed before `caret`, in UTF-16 units: one at the start of a word, with no space
/// after it.
public func typingMention(_ text: String, caret: Int) -> MentionTyping? {
    let units = text.utf16
    guard caret >= 0, caret <= units.count else { return nil }
    let before = text[..<String.Index(utf16Offset: caret, in: text)]
    guard let at = before.lastIndex(of: "@") else { return nil }
    let query = before[before.index(after: at)...]
    guard !query.contains(where: \.isWhitespace), at == before.startIndex || before[before.index(before: at)].isWhitespace
    else { return nil }
    return MentionTyping(start: at.utf16Offset(in: text), query: String(query))
}

/// The roles whose names have `query` in them, `me` left out: those running first, then those in the
/// current project, then those whose names start with `query`.
public func roleItems(_ roles: [MentionRole], query: String, me: String? = nil) -> [MentionItem] {
    let q = query.lowercased()
    let me = me?.lowercased()
    return roles.enumerated()
        .compactMap { i, role -> (role: MentionRole, order: [Int])? in
            let name = role.name.lowercased()
            guard name != me, q.isEmpty || name.contains(q) else { return nil }
            return (role, [role.live ? 0 : 1, role.here ? 0 : 1, name.hasPrefix(q) ? 0 : 1, i])
        }
        .sorted { $0.order.lexicographicallyPrecedes($1.order) }
        .map { .role($0.role) }
}

/// What is right inside the agent's directory: dotfiles last, directories before files, then by name.
public func rootFileItems(_ entries: [DirEntry], limit: Int? = nil) -> [MentionItem] {
    entries
        .filter { $0.kind != .other }
        .sorted { a, b in
            let rank = { (e: DirEntry) in (e.name.hasPrefix(".") ? 2 : 0) + (e.kind == .dir ? 0 : 1) }
            let (x, y) = (a.name.lowercased(), b.name.lowercased())
            return (rank(a), x, a.name) < (rank(b), y, b.name)
        }
        .prefix(limit ?? maxRootFiles)
        .map { $0.kind == .dir ? .dir($0.name) : .file($0.name) }
}

/// The files and directories for `query` among the paths a search found (files only, shallow first).
/// Ending in `/`, the query names a directory: what is right inside it. Otherwise the directories it
/// is in the name of (in the path of, when it has a '/') come with the files, the shallow first.
public func fileItems(_ paths: [String], query: String, limit: Int? = nil) -> [MentionItem] {
    let q = query.lowercased()
    var dirs: [String] = []
    var seen = Set<String>()
    var files: [String] = []
    let add = { (dir: String) in if seen.insert(dir).inserted { dirs.append(dir) } }
    if q.hasSuffix("/") {
        for path in paths where path.lowercased().hasPrefix(q) {
            let rest = path.dropFirst(q.count)
            if let cut = rest.firstIndex(of: "/") { add(String(path[..<cut])) } else { files.append(path) }
        }
    } else {
        // With a '/' in it, the query is part of a path; without, of a directory's own name.
        let slashed = q.contains("/")
        for path in paths {
            let parts = path.split(separator: "/", omittingEmptySubsequences: false)
            for i in parts.indices.dropFirst() {
                let dir = parts[..<i].joined(separator: "/")
                if (slashed ? dir : String(parts[i - 1])).lowercased().contains(q) { add(dir) }
            }
            if path.lowercased().contains(q) { files.append(path) }
        }
    }
    let depth = { (path: String) in path.count { $0 == "/" } }
    let items = dirs.map { (depth($0), MentionItem.dir($0)) } + files.map { (depth($0), MentionItem.file($0)) }
    // At the same depth directories stay before files, each in the order found.
    return items.enumerated()
        .sorted { ($0.element.0, $0.offset) < ($1.element.0, $1.offset) }
        .prefix(limit ?? maxFound)
        .map(\.element.1)
}

public struct MentionSection: Sendable, Equatable {
    /// `files` or `roles`.
    public var kind: MentionScope
    public var items: [MentionItem]
    public var total: Int
    public var truncated: Bool { items.count < total }
}

public struct MentionView: Sendable, Equatable {
    /// What is shown, whichever was chosen: a path being typed shows files alone.
    public var scope: MentionScope
    public var sections: [MentionSection]
    public var fileCount: Int
    public var roleCount: Int
}

/// The sections shown for `scope` and `query`, files first. A query with a `/` narrows to files.
public func mentionView(scope: MentionScope, query: String, roles: [MentionItem], files: [MentionItem]) -> MentionView {
    let path = query.contains("/")
    let roles = path ? [] : roles
    let scope = path ? .files : scope
    let all = scope == .all
    let shown = [
        MentionSection(kind: .files,
                       items: scope == .roles ? []
                           : Array(files.prefix(all ? (query.isEmpty ? maxFilesInAll : maxSearchFilesInAll) : files.count)),
                       total: files.count),
        MentionSection(kind: .roles,
                       items: scope == .files ? [] : Array(roles.prefix(all ? maxRolesInAll : roles.count)),
                       total: roles.count),
    ]
    return MentionView(scope: scope, sections: shown.filter { !$0.items.isEmpty },
                       fileCount: files.count, roleCount: roles.count)
}

/// The words with `item` put where `@query` is, and where the caret goes, in UTF-16 units. A directory
/// stays an `@` being typed, to go on into it, unless a space or `@` in its path would end that: then
/// it goes in as a path.
public func applyMention(_ text: String, at typing: MentionTyping, item: MentionItem) -> (text: String, caret: Int) {
    // Quoted when it has spaces, for an agent to read it whole.
    let path = { (path: String) in path.contains(where: \.isWhitespace) ? "\"\(path)\"" : path }
    let put = switch item {
    case .dir(let dir) where !dir.contains(where: { $0.isWhitespace || $0 == "@" }): "@\(dir)/"
    case .dir(let dir): path("\(dir)/") + " "
    case .file(let file): path(file) + " "
    case .role(let role): "[isbell role: \(role.name)] "
    }
    let start = String.Index(utf16Offset: typing.start, in: text)
    let after = text[String.Index(utf16Offset: typing.start + 1 + typing.query.utf16.count, in: text)...]
    // A space already after it is not doubled.
    let words = put.hasSuffix(" ") && after.hasPrefix(" ") ? String(put.dropLast()) : put
    return (text[..<start] + words + after, typing.start + put.utf16.count)
}

/// A run of what was sent: plain words, or a role or a message (`M12`) named in them.
public enum RefPiece: Sendable, Equatable {
    case text(String)
    case role(String)
    case message(String)
}

/// `text` cut into its plain runs and the roles and messages named in it.
public func splitRefs(_ text: String) -> [RefPiece] {
    var pieces: [RefPiece] = []
    var from = text.startIndex
    for match in text.matches(of: /\[isbell (role|message): ([^\]\n]+)\]/) {
        if match.range.lowerBound > from { pieces.append(.text(String(text[from..<match.range.lowerBound]))) }
        let name = match.2.trimmingCharacters(in: .whitespaces)
        pieces.append(match.1 == "role" ? .role(name) : .message(name))
        from = match.range.upperBound
    }
    if from < text.endIndex { pieces.append(.text(String(text[from...]))) }
    return pieces
}
