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

private struct Cases: Decodable {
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
    "[\(m.rel)\(m.dir ? "/" : "")\(m.line.map { ":\($0.from)-\($0.to)" } ?? "")]"
}

@Test(arguments: cases.words)
func findsThePathsInWordsAsTheCasesSay(_ c: WordCase) {
    let pieces = mentions(c.text, roots: [project], cwd: c.cwd ?? project.path)
    let found = pieces.map { piece in
        switch piece {
        case .text(let text): text
        case .path(let m): written(m)
        }
    }.joined()
    #expect(found == c.found)
}

@Test(arguments: cases.links)
func leadsALinkWhereTheCasesSay(_ c: LinkCase) {
    #expect(linked(c.href, roots: [project], cwd: c.cwd ?? project.path).map(written) == c.to)
}

@Test func keepsTheTextWholeAndTheLineApartFromThePath() {
    #expect(mentions("at src/a.ts:12:3.", roots: [project], cwd: project.path) == [
        .text("at "), .path(Mention(text: "src/a.ts:12:3", root: "app-1", rel: "src/a.ts", dir: false, line: Lines(12, 12))),
        .text("."),
    ])
    #expect(mentions("src/a.ts", roots: [project], cwd: project.path) == [
        .path(Mention(text: "src/a.ts", root: "app-1", rel: "src/a.ts", dir: false)),
    ])
}

@Test func leadsIntoTheOtherWorktreesTooTheDeepestWhereTheyNest() {
    let roots = [project, worktree("/Users/me/work/app.wt/feat", "feat"), worktree("\(project.path)/.wt/fix", "fix")]
    let at = mentions("/Users/me/work/app.wt/feat/a.ts ~/work/app/.wt/fix/b.md /Users/me/work/app/c.ts",
                      roots: roots, cwd: project.path).compactMap { piece -> String? in
        guard case .path(let m) = piece else { return nil }
        return "\(m.root):\(m.rel)"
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
