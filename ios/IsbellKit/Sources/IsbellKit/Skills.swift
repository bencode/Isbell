// Machine skill discovery (`isbell.skills.list`), project-first filtering, and prompt directives.
// As web/src/model/skills.ts.

import Foundation
import os

public let skillsMethod = "isbell.skills.list"
public let systemSkill = "isbell-tools"

private let skillsTimeout: Duration = .seconds(20)

public enum SkillScope: String, Sendable, Equatable, Decodable {
    case project, global
}

/// One skill discovered under `<project>/.agents/skills` or `~/.agents/skills`.
public struct SkillEntry: Sendable, Equatable, Identifiable {
    public var name: String
    public var description: String
    public var scope: SkillScope
    /// Project root path when `scope == .project`.
    public var project: String?
    /// Absolute path to the skill directory.
    public var dir: String
    /// Absolute path to `SKILL.md`.
    public var path: String
    /// True when the skill directory contains non-hidden entries besides `SKILL.md` and `VERSION`.
    public var hasSubfiles: Bool
    /// Sibling `VERSION` file text when present.
    public var version: String?
    /// True when a project skill shadows a global skill of the same name.
    public var overridesGlobal: Bool

    public var id: String { "\(scope.rawValue):\(dir)" }

    public init(
        name: String,
        description: String,
        scope: SkillScope,
        project: String? = nil,
        dir: String,
        path: String,
        hasSubfiles: Bool = false,
        version: String? = nil,
        overridesGlobal: Bool = false
    ) {
        self.name = name
        self.description = description
        self.scope = scope
        self.project = project
        self.dir = dir
        self.path = path
        self.hasSubfiles = hasSubfiles
        self.version = version
        self.overridesGlobal = overridesGlobal
    }
}

extension SkillEntry: Decodable {
    private enum CodingKeys: String, CodingKey {
        case name, description, scope, project, dir, path, hasSubfiles, version, overridesGlobal
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let project = try c.decodeIfPresent(String.self, forKey: .project)
        let version = try c.decodeIfPresent(String.self, forKey: .version)
        self.init(
            name: try c.decode(String.self, forKey: .name),
            description: try c.decode(String.self, forKey: .description),
            scope: try c.decode(SkillScope.self, forKey: .scope),
            project: project.flatMap { $0.isEmpty ? nil : $0 },
            dir: try c.decode(String.self, forKey: .dir),
            path: try c.decode(String.self, forKey: .path),
            hasSubfiles: try c.decodeIfPresent(Bool.self, forKey: .hasSubfiles) ?? false,
            version: version.flatMap { $0.isEmpty ? nil : $0 },
            overridesGlobal: try c.decodeIfPresent(Bool.self, forKey: .overridesGlobal) ?? false)
    }
}

/// Whether a machine's gateway advertises `isbell.skills.list`.
public func supportsSkills(_ methods: [String]) -> Bool {
    methods.contains(skillsMethod)
}

/// Lists skills on machine `mid` for the given project roots (project-first) and `~/.agents/skills`.
@MainActor
public func listSkills(_ call: Caller, mid: String, projects: [String] = []) async throws(CallError) -> [SkillEntry] {
    let result = try await call(
        mid, skillsMethod, .object(["projects": .array(projects.map(JSON.string))]), skillsTimeout)
    return readSkills(result)
}

func readSkills(_ result: JSON) -> [SkillEntry] {
    guard case .array(let items)? = result["skills"] else { return [] }
    return items.compactMap { item in
        do {
            return try JSONDecoder().decode(SkillEntry.self, from: Data(jsonText(item).utf8))
        } catch {
            logger.warning("ignoring unreadable skill entry: \(error)")
            return nil
        }
    }
}

/// Skills effective for `project`: matching project skills first, followed by unshadowed global skills.
public func skillsForProject(_ skills: [SkillEntry], project: String? = nil) -> [SkillEntry] {
    let proj = project.map { path in skills.filter { $0.scope == .project && $0.project == path } } ?? []
    let shadowed = Set(proj.map { $0.name.lowercased() })
    let globals = skills.filter { $0.scope == .global && !shadowed.contains($0.name.lowercased()) }
    return proj + globals
}

/// Skills offered in task/message dispatch pickers (omits `isbell-tools`, already referenced by prompts).
public func skillsForDispatch(_ skills: [SkillEntry], project: String? = nil) -> [SkillEntry] {
    skillsForProject(skills, project: project).filter { $0.name.lowercased() != systemSkill }
}

/// Filters skills by case-insensitive substring match against `name` or `description`.
public func filterSkills(_ skills: [SkillEntry], query: String) -> [SkillEntry] {
    let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !q.isEmpty else { return skills }
    return skills.filter { $0.name.lowercased().contains(q) || $0.description.lowercased().contains(q) }
}

/// Formats the explicit skill instruction line appended to dispatched prompts; nil when empty.
public func formatSkillDirective(_ skills: [String]) -> String? {
    var seen = Set<String>()
    var names: [String] = []
    for raw in skills {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { continue }
        let key = name.lowercased()
        guard seen.insert(key).inserted else { continue }
        names.append(name)
    }
    guard !names.isEmpty else { return nil }
    return names.count == 1 ? "Use skill: \(names[0])." : "Use skills: \(names.joined(separator: ", "))."
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "skills")
