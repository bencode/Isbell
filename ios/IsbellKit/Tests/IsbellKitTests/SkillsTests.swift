import Foundation
import Testing

@testable import IsbellKit

private func skill(
    _ name: String,
    scope: SkillScope = .global,
    project: String? = nil,
    description: String = ""
) -> SkillEntry {
    let dir = scope == .project ? "\(project ?? "/w")/.agents/skills/\(name)" : "/Users/me/.agents/skills/\(name)"
    return SkillEntry(
        name: name,
        description: description,
        scope: scope,
        project: project,
        dir: dir,
        path: "\(dir)/SKILL.md")
}

@Test func skillsForProjectPutsMatchingProjectFirstAndShadowsGlobalByCase() {
    let entries = [
        skill("bcd-review", scope: .project, project: "/w/app", description: "project review"),
        skill("other-proj", scope: .project, project: "/w/other"),
        skill("BCD-Review", scope: .global, description: "global review"),
        skill("isbell-tools", scope: .global),
        skill("defect-fix", scope: .global, description: "fix bugs"),
    ]
    let scoped = skillsForProject(entries, project: "/w/app")
    #expect(scoped.map(\.name) == ["bcd-review", "isbell-tools", "defect-fix"])

    let dispatch = skillsForDispatch(entries, project: "/w/app")
    #expect(dispatch.map(\.name) == ["bcd-review", "defect-fix"])
}

@Test func filterSkillsMatchesNameOrDescriptionCaseInsensitively() {
    let entries = [
        skill("bcd-review", description: "Check correctness"),
        skill("defect-fix", description: "Investigate root cause"),
    ]
    #expect(filterSkills(entries, query: "  ").count == 2)
    #expect(filterSkills(entries, query: "FIX").map(\.name) == ["defect-fix"])
    #expect(filterSkills(entries, query: "correct").map(\.name) == ["bcd-review"])
    #expect(filterSkills(entries, query: "missing").isEmpty)
}

@Test func formatSkillDirectiveDeduplicatesAndFormatsSingularOrPlural() {
    #expect(formatSkillDirective([]) == nil)
    #expect(formatSkillDirective(["  ", ""]) == nil)
    #expect(formatSkillDirective(["bcd-review"]) == "Use skill: bcd-review.")
    #expect(formatSkillDirective(["bcd-review", "BCD-REVIEW", "defect-fix"]) == "Use skills: bcd-review, defect-fix.")
}

@Test func readSkillsIgnoresMalformedEntriesAndNormalizesEmptyOptionals() throws {
    let text = #"""
    {"skills":[
      {"name":"bcd-review","description":"Review","scope":"project","project":"/w/a","dir":"/w/a/.agents/skills/bcd-review","path":"/w/a/.agents/skills/bcd-review/SKILL.md","version":"","hasSubfiles":true,"overridesGlobal":true},
      {"name":"broken"},
      {"name":"defect-fix","description":"Fix","scope":"global","dir":"/u/.agents/skills/defect-fix","path":"/u/.agents/skills/defect-fix/SKILL.md","version":"1.2.0"}
    ]}
    """#
    let json = try JSONDecoder().decode(JSON.self, from: Data(text.utf8))
    let parsed = readSkills(json)
    #expect(parsed.count == 2)
    #expect(parsed[0].version == nil)
    #expect(parsed[0].hasSubfiles == true)
    #expect(parsed[0].overridesGlobal == true)
    #expect(parsed[1].version == "1.2.0")
    #expect(supportsSkills(["isbell.file.read", "isbell.skills.list"]))
    #expect(!supportsSkills(["isbell.file.read"]))
}
