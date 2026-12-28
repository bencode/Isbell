// The `/` menu, checked against the cases web/src/model/chat/slash-cases.json gives both ends.

import Foundation
import Testing

@testable import IsbellKit

private struct Cases: Decodable {
    struct Offered: Decodable {
        let about: String, kind: String, text: String, skills: Bool
        let labels: [String], puts: [String]
    }
    struct Routed: Decodable { let kind: String; let text: String; let send: String; let show: String? }
    let commands: [String: [String]]
    let skills: [String]
    let offered: [Offered]
    let routed: [Routed]
}

private let cases: Cases = {
    let root = (0..<5).reduce(URL(filePath: #filePath)) { url, _ in url.deletingLastPathComponent() }
    let data = try! Data(contentsOf: root.appending(path: "web/src/model/chat/slash-cases.json"))
    return try! JSONDecoder().decode(Cases.self, from: data)
}()

private let skills = cases.skills.map {
    SkillEntry(name: $0, description: "About \($0)", scope: .global, dir: "/s/\($0)", path: "/s/\($0)/SKILL.md")
}

@Test func eachAgentHasTheWebsTableOfCommands() {
    for (kind, commands) in cases.commands {
        let items = slashItems(kind, skills: [], text: "/")
        #expect(items.map { [$0.label, $0.args].compactMap(\.self).joined(separator: " ") } == commands, "\(kind)")
        #expect(hasSlash(kind) == !commands.isEmpty)
    }
}

@Test func commandsAndSkillsAreOfferedInTheWebsOrder() {
    for c in cases.offered {
        let items = slashItems(c.kind, skills: c.skills ? skills : [], text: c.text)
        #expect(items.map(\.label) == c.labels, "\(c.about)")
        #expect(items.map(\.chosen) == c.puts, "\(c.about)")
    }
    #expect(slashItems("codex", skills: skills, text: "/defect").first?.hint == "About defect-fix")
}

@Test func aReplyGoesWhereTheWebSendsIt() {
    for c in cases.routed {
        #expect(routeSlash(c.kind, c.text) == SlashRoute(send: c.send, show: c.show.flatMap(SlashRoute.Show.init)),
                "\(c.kind) \(c.text)")
    }
}
