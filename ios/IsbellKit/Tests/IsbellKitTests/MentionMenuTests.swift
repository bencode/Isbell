// The `@` menu, checked against the cases web/src/model/chat/mention-menu-cases.json gives both ends.

import Foundation
import Testing

@testable import IsbellKit

private struct At: Decodable, Equatable {
    let start: Int
    let query: String
}

private struct Cases: Decodable {
    struct Typing: Decodable { let text: String; let caret: Int?; let found: At? }
    struct Role: Decodable { let name: String; let live: Bool; let here: Bool? }
    struct Roles: Decodable { let about: String; let roles: [Role]; let query: String; let `self`: String?; let names: [String] }
    struct Entry: Decodable { let name: String; let kind: String }
    struct Root: Decodable { let entries: [Entry]; let limit: Int?; let items: [String] }
    struct Files: Decodable { let query: String; let limit: Int?; let items: [String] }
    struct Section: Decodable, Equatable { let kind: String; let shown: Int; let total: Int; let truncated: Bool }
    struct View: Decodable {
        let scope: String, query: String, files: Int, roles: Int, shows: String
        let sections: [Section]
    }
    struct Apply: Decodable { let text: String; let at: At; let role: String?; let path: String?; let gives: String; let caret: Int }
    enum Piece: Decodable {
        case text(String), role(String), message(String)
        init(from decoder: Decoder) throws {
            if let text = try? decoder.singleValueContainer().decode(String.self) {
                self = .text(text)
            } else {
                let named = try decoder.singleValueContainer().decode([String: String].self)
                self = named["message"].map { .message($0) } ?? .role(named["role"] ?? "")
            }
        }
    }
    struct Refs: Decodable { let text: String; let pieces: [Piece] }

    let typing: [Typing]
    let roles: [Roles]
    let root: [Root]
    let paths: [String]
    let files: [Files]
    let view: [View]
    let apply: [Apply]
    let refs: [Refs]
}

private let cases: Cases = {
    let root = (0..<5).reduce(URL(filePath: #filePath)) { url, _ in url.deletingLastPathComponent() }
    let data = try! Data(contentsOf: root.appending(path: "web/src/model/chat/mention-menu-cases.json"))
    return try! JSONDecoder().decode(Cases.self, from: data)
}()

/// An item as the cases write it: a directory ends in '/'.
private func written(_ item: MentionItem) -> String {
    switch item {
    case .role(let role): role.name
    case .file(let path): path
    case .dir(let path): path + "/"
    }
}

@Test func theMenuOpensForAnAtAtTheStartOfAWord() {
    for c in cases.typing {
        let found = typingMention(c.text, caret: c.caret ?? c.text.utf16.count)
        #expect(found.map { At(start: $0.start, query: $0.query) } == c.found, "\(c.text)")
    }
    #expect(typingMention("@a", caret: 3) == nil)
}

@Test func theRolesAreOfferedInTheWebsOrder() {
    for c in cases.roles {
        let roles = c.roles.map { MentionRole(name: $0.name, live: $0.live, here: $0.here ?? false) }
        #expect(roleItems(roles, query: c.query, me: c.`self`).map(written) == c.names, "\(c.about)")
    }
}

@Test func theFilesAreOfferedInTheWebsOrder() {
    for c in cases.root {
        let entries = c.entries.map { DirEntry(name: $0.name, kind: DirEntry.Kind(rawValue: $0.kind)!) }
        #expect(rootFileItems(entries, limit: c.limit).map(written) == c.items)
    }
    for c in cases.files {
        #expect(fileItems(cases.paths, query: c.query, limit: c.limit).map(written) == c.items, "\(c.query)")
    }
}

@Test func theSectionsAreCutAsTheWebCutsThem() {
    for c in cases.view {
        let view = mentionView(
            scope: MentionScope(rawValue: c.scope)!, query: c.query,
            roles: (0..<c.roles).map { .role(MentionRole(name: "角色\($0)", live: true)) },
            files: (0..<c.files).map { .file("file\($0).ts") })
        #expect(view.scope.rawValue == c.shows)
        #expect(view.sections.map {
            Cases.Section(kind: $0.kind.rawValue, shown: $0.items.count, total: $0.total, truncated: $0.truncated)
        } == c.sections, "\(c.scope) \(c.query)")
        #expect(view.fileCount == c.files)
        #expect(view.roleCount == (c.query.contains("/") ? 0 : c.roles))
    }
}

@Test func aPickGoesInAsTheWebPutsIt() {
    for c in cases.apply {
        let item: MentionItem = if let role = c.role {
            .role(MentionRole(name: role, live: false))
        } else if let path = c.path, path.hasSuffix("/") {
            .dir(String(path.dropLast()))
        } else {
            .file(c.path ?? "")
        }
        let put = applyMention(c.text, at: MentionTyping(start: c.at.start, query: c.at.query), item: item)
        #expect(put.text == c.gives)
        #expect(put.caret == c.caret, "\(c.gives)")
    }
}

@Test func theRolesAndMessagesNamedAreCutOutOfWhatWasSent() {
    for c in cases.refs {
        let pieces = c.pieces.map { piece -> RefPiece in
            switch piece {
            case .text(let text): .text(text)
            case .role(let name): .role(name)
            case .message(let name): .message(name)
            }
        }
        #expect(splitRefs(c.text) == pieces)
    }
}
