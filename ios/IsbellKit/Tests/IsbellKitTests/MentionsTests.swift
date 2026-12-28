// The paths an agent writes, checked against the cases web/src/model/files/mention-cases.json gives
// both ends.

import Foundation
import Testing

@testable import IsbellKit

private let project = FilesRoot(key: "app-1", path: "/Users/me/work/app", display: "~/work/app", branch: "main",
                                own: true)

private func worktree(_ path: String, _ branch: String) -> FilesRoot {
    FilesRoot(key: "app-1@\(branch)", path: path, display: path.replacingOccurrences(of: "/Users/me", with: "~"),
              branch: branch, own: false)
}

struct WordCase: Decodable, Sendable, CustomTestStringConvertible {
    let text: String
    let cwd: String?
    let found: String
    var testDescription: String { text }
}

struct LinkCase: Decodable, Sendable, CustomTestStringConvertible {
    let href: String
    let cwd: String?
    let to: String?
    var testDescription: String { href }
}

struct OutsideCase: Decodable, Sendable, CustomTestStringConvertible {
    let text: String
    let cwd: String?
    let asked: [[[String]]]
    let open: [String]
    var testDescription: String { text }
}

private struct Cases: Decodable {
    let outside: [OutsideCase]
    let words: [WordCase]
    let links: [LinkCase]
}

private let cases: Cases = {
    let root = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent()
    let data = try! Data(contentsOf: root.appending(path: "web/src/model/files/mention-cases.json"))
    return try! JSONDecoder().decode(Cases.self, from: data)
}()

/// A mention as the cases write it: [rel], [rel/] for a directory, [rel:from-to] with its lines.
private func written(_ m: Mention) -> String {
    guard case .inside(_, let rel, let dir) = m.to else { return m.text }
    return "[\(rel)\(dir ? "/" : "")\(m.line.map { ":\($0.from)-\($0.to)" } ?? "")]"
}

/// What a mention leads to: a path in the project, or a whole one.
private func target(_ m: Mention) -> String {
    switch m.to {
    case .inside(_, let rel, _): rel
    case .outside(let path): path
    }
}

@Test(arguments: cases.words)
func findsThePathsInWordsAsTheCasesSay(_ c: WordCase) {
    let pieces = mentions(c.text, roots: [project], cwd: c.cwd ?? project.path)
    let found = pieces.map { piece in
        switch piece {
        case .text(let text): text
        case .path(let m): written(m)
        // One outside the project stands as it was; a name alone, as where it is looked for first.
        case .perhaps(_, let places): written(places[0].to)
        }
    }.joined()
    #expect(found == c.found)
}

@Test(arguments: cases.outside)
func asksForTheFilesAsTheCasesSay(_ c: OutsideCase) {
    let pieces = mentions(c.text, roots: [project], cwd: c.cwd ?? project.path)
    #expect(pieces.compactMap { piece -> [[String]]? in
        guard case .perhaps(_, let places) = piece else { return nil }
        return places.map { [$0.dir, $0.name, target($0.to)] }
    } == c.asked)
    #expect(pieces.compactMap { piece -> String? in
        guard case .path(let m) = piece else { return nil }
        return target(m)
    } == c.open)
}

@Test func leadsToTheFirstPlaceThatHasTheFileOnceThoseBeforeAreKnownNotTo() {
    let to = { Mention(text: "x", to: .outside(path: $0)) }
    let places = ["/a", "/b"].map { Place(dir: $0, name: "x", to: to($0)) }
    let known = { (at: [String: Bool]) in decide(places) { at[$0.dir] } }
    #expect(known(["/a": true, "/b": true]) == to("/a"))
    #expect(known(["/a": false, "/b": true]) == to("/b"))
    #expect(known(["/b": true]) == nil)
    #expect(known(["/a": false, "/b": false]) == nil)
}

@Test func leadsALinkToAFileOutsideTheProjectByItsWholePath() {
    let at = { linked($0, roots: [project], cwd: project.path) }
    #expect(at("/tmp/a%20b.md#L3") == Mention(text: "/tmp/a%20b.md#L3", to: .outside(path: "/tmp/a b.md"), line: Lines(3, 3)))
    #expect(at("/tmp/") == nil)
    #expect(at("//host/a.md") == nil)
}

@Test(arguments: cases.links)
func leadsALinkWhereTheCasesSay(_ c: LinkCase) {
    #expect(linked(c.href, roots: [project], cwd: c.cwd ?? project.path).flatMap { mention in
        if case .inside = mention.to { written(mention) } else { nil }
    } == c.to)
}

@Test func keepsTheTextWholeAndTheLineApartFromThePath() {
    #expect(mentions("at src/a.ts:12:3.", roots: [project], cwd: project.path) == [
        .text("at "), .path(Mention(text: "src/a.ts:12:3", to: .inside(root: "app-1", rel: "src/a.ts", dir: false), line: Lines(12, 12))),
        .text("."),
    ])
    #expect(mentions("src/a.ts", roots: [project], cwd: project.path) == [
        .path(Mention(text: "src/a.ts", to: .inside(root: "app-1", rel: "src/a.ts", dir: false))),
    ])
}

@Test func leadsIntoTheOtherWorktreesTooTheDeepestWhereTheyNest() {
    let roots = [project, worktree("/Users/me/work/app.wt/feat", "feat"), worktree("\(project.path)/.wt/fix", "fix")]
    let at = mentions("/Users/me/work/app.wt/feat/a.ts ~/work/app/.wt/fix/b.md /Users/me/work/app/c.ts",
                      roots: roots, cwd: project.path).compactMap { piece -> String? in
        guard case .path(let m) = piece, case .inside(let root, let rel, _) = m.to else { return nil }
        return "\(root):\(rel)"
    }
    #expect(at == ["app-1@feat:a.ts", "app-1@fix:b.md", "app-1:c.ts"])
}

@Test func readsLinesWithTheirColumnsLeftOutAndInOrder() {
    #expect(linesAfter("a.ts:42:7") == Lines(42, 42))
    #expect(linesAfter("a.ts#L3C1-L9C4") == Lines(3, 9))
    #expect(linesAfter("a.ts#L9-L3") == Lines(3, 9))
    #expect(linesAfter("a.ts:0") == nil)
    #expect(linesAfter("a.ts") == nil)
}

@Test func writesLinesIntoALinkAndReadsThemBack() {
    #expect(Lines(42, 42)?.param == "42")
    #expect(Lines(3, 9)?.param == "3-9")
    #expect(Lines(param: "3-9") == Lines(3, 9))
    #expect(Lines(param: "42") == Lines(42, 42))
    #expect(Lines(param: nil) == nil)
    #expect(Lines(param: "x") == nil)
    #expect(Lines(param: "0") == nil)
}
