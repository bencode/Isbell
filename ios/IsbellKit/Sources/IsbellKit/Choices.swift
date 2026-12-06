// Next-step choices offered on a task or a standalone message: parsing, single-source-of-truth
// resolution (task messages always show their task's choices), same-machine agent routing,
// per-choice skill extraction/resolution, and the prompt lines sent when a user picks one.
// As web/src/model/choices.ts.

import Foundation

/// One next-step option written by an agent via `isbell task|message --choice`.
public struct Choice: Sendable, Equatable, Decodable {
    public var label: String
    public var prompt: String?

    public init(label: String, prompt: String? = nil) {
        self.label = label
        self.prompt = prompt
    }
}

/// Clean body text and trailing `Use skill(s): …` recommendations extracted from a choice's prompt.
public struct ParsedChoicePrompt: Sendable, Equatable {
    public var body: String?
    public var skills: [String]

    public init(body: String?, skills: [String]) {
        self.body = body
        self.skills = skills
    }
}

/// Recommended skills partitioned against the target machine's installed skills.
public struct ResolvedChoiceSkills: Sendable, Equatable {
    /// Recommended skills present on the machine, canonicalized to their exact installed name.
    public var valid: [String]
    /// Recommended skills absent from the machine (always empty until `ready == true`).
    public var missing: [String]

    public init(valid: [String], missing: [String]) {
        self.valid = valid
        self.missing = missing
    }
}

/// A running non-blocked agent on a machine that can receive a choice prompt.
public struct TargetCandidate: Sendable, Equatable, Identifiable {
    /// `roleKey(mid, role)` when named; otherwise `placed.id`.
    public var key: String
    /// Role name when named, else the agent's pane name.
    public var label: String
    public var placed: Placed
    public var isLead: Bool
    /// Running session identity reported for this pane, if known.
    public var run: Run?

    public var id: String { key }

    public init(key: String, label: String, placed: Placed, isLead: Bool, run: Run? = nil) {
        self.key = key
        self.label = label
        self.placed = placed
        self.isLead = isLead
        self.run = run
    }
}

public enum EffectiveChoices: Sendable, Equatable {
    case task(TaskEntry, [Choice])
    case message(MessageEntry, [Choice])
    case none

    public var choices: [Choice] {
        switch self {
        case .task(_, let list), .message(_, let list): list
        case .none: []
        }
    }
}

public enum TargetPref: Sendable, Equatable {
    case task(TaskEntry)
    case message(MessageEntry)
}

public enum ChoiceScopeKind: String, Sendable {
    case task, message
}

/// Stable scope key for a choice batch (task-linked messages share the task's key as SSOT).
public func choiceScopeKey(mid: String, kind: ChoiceScopeKind, id: Int64) -> String {
    "\(kind.rawValue):\(mid):\(id)"
}

/// Fingerprint of a choice batch; changes when the agent clears or refreshes choices.
public func choicesFingerprint(_ choices: [Choice]) -> String {
    choices.map { "\($0.label)\0\($0.prompt ?? "")" }.joined(separator: "\n")
}

/// The choices to render for a message: a task-linked ask/warn message delegates to its open task
/// (SSOT), while done/info task messages show none; standalone messages use their own choices unless
/// already done.
public func effectiveChoices(_ message: MessageEntry, tasks: [TaskEntry]) -> EffectiveChoices {
    if let taskId = message.task {
        guard asksYou(message) else { return .none }
        if let task = tasks.first(where: { $0.id == taskId }), !task.state.ended, !task.choices.isEmpty {
            return .task(task, task.choices)
        }
        return .none
    }
    if message.kind != .done, !message.choices.isEmpty {
        return .message(message, message.choices)
    }
    return .none
}

/// Builds available (non-blocked) target candidates from live projects, reported runs, and role
/// books: leads first, then by label. A blocked session never masks another live session of the same
/// role, while its team relationship still marks its lead.
public func buildCandidates(
    projects: [Project],
    runs: [String: [String: Run]],
    roles: [String: Roles]
) -> [TargetCandidate] {
    let live = lanes(projects)
    let placed = live.asking + live.running + live.finished + live.standing
    let withRole = placed.map { p -> (placed: Placed, run: Run?, role: RoleOf?) in
        let run = runs[p.session.mid]?[p.session.paneId]
        let book = roles[p.session.mid]
        let role = run.flatMap { r in book.flatMap { roleOf($0, run: r) } }
        return (p, run, role)
    }
    let leadKeys = Set(withRole.compactMap { item in
        item.role?.lead.map { roleKey(item.placed.session.mid, $0) }
    })
    var seen = Set<String>()
    var list: [TargetCandidate] = []
    for item in withRole {
        if item.placed.session.status == .blocked { continue }
        let key = item.role.map { roleKey(item.placed.session.mid, $0.name) } ?? item.placed.id
        guard seen.insert(key).inserted else { continue }
        list.append(TargetCandidate(
            key: key,
            label: item.role?.name ?? item.placed.session.name,
            placed: item.placed,
            isLead: item.role != nil && leadKeys.contains(key),
            run: item.run))
    }
    return list.sorted { a, b in
        a.isLead != b.isLead
            ? a.isLead
            : a.label.localizedStandardCompare(b.label) == .orderedAscending
    }
}

/// Picks the default running non-blocked target on machine `mid` for a task or standalone message.
public func pickTarget(mid: String, candidates: [TargetCandidate], pref: TargetPref) -> TargetCandidate? {
    let free = candidates.filter { $0.placed.session.mid == mid && $0.placed.session.status != .blocked }
    guard !free.isEmpty else { return nil }

    switch pref {
    case .task(let task):
        if let owner = task.owner {
            let ownerKey = roleKey(mid, owner)
            if let byOwner = free.first(where: { $0.key == ownerKey }) { return byOwner }
        }
        for s in task.sessions.reversed() {
            if let bySession = free.first(where: { $0.run?.agent == s.agent && $0.run?.id == s.id }) {
                return bySession
            }
        }
        if let project = task.project,
           let projectLead = free.first(where: { $0.isLead && $0.placed.project.path == project }) {
            return projectLead
        }
        if let anyLead = free.first(where: \.isLead) { return anyLead }
        if let project = task.project,
           let inProject = free.first(where: { $0.placed.project.path == project }) {
            return inProject
        }
        return free.first

    case .message(let message):
        if let from = message.from {
            if let bySession = free.first(where: { $0.run?.agent == from.agent && $0.run?.id == from.session }) {
                return bySession
            }
            if let role = from.role {
                let fromKey = roleKey(mid, role)
                if let byRole = free.first(where: { $0.key == fromKey }) { return byRole }
            }
        }
        return free.first(where: \.isLead) ?? free.first
    }
}

private let taskTail = #"Follow isbell-tools under "Work on a task"."#
private let messageTail = #"Follow isbell-tools under "Tell the user"."#

/// Separates a trailing `Use skill(s): …` line from `prompt`, leaving mid-text mentions untouched.
public func extractChoicePromptSkills(_ prompt: String?) -> ParsedChoicePrompt {
    let trimmed = prompt?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !trimmed.isEmpty else { return ParsedChoicePrompt(body: nil, skills: []) }

    let lastNl = trimmed.lastIndex(of: "\n")
    let lastLine = (lastNl.map { String(trimmed[trimmed.index(after: $0)...]) } ?? trimmed)
        .trimmingCharacters(in: .whitespacesAndNewlines)

    guard let match = lastLine.wholeMatch(of: /^(?i:Use skills?):\s*([^\r\n]+?)\.?\s*$/) else {
        return ParsedChoicePrompt(body: trimmed, skills: [])
    }

    var seen = Set<String>()
    var skills: [String] = []
    for part in match.1.split(separator: ",", omittingEmptySubsequences: false) {
        var name = part.trimmingCharacters(in: .whitespacesAndNewlines)
        while name.hasSuffix(".") { name.removeLast() }
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty || name.contains(where: \.isWhitespace) {
            return ParsedChoicePrompt(body: trimmed, skills: [])
        }
        let key = name.lowercased()
        if seen.insert(key).inserted { skills.append(name) }
    }
    guard !skills.isEmpty else { return ParsedChoicePrompt(body: trimmed, skills: []) }

    let before = lastNl.map { String(trimmed[..<$0]).trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
    return ParsedChoicePrompt(body: before.isEmpty ? nil : before, skills: skills)
}

/// Resolves recommended skills against `available` (case-insensitive). `missing` is populated only
/// once `ready` is true so loading/unsupported gateways never emit false warnings; `isbell-tools` is
/// ignored because prompts always reference it already.
public func resolveChoiceSkills(
    recommended: [String],
    available: [SkillEntry],
    ready: Bool
) -> ResolvedChoiceSkills {
    let byLower = Dictionary(available.map { ($0.name.lowercased(), $0.name) }) { first, _ in first }
    var seen = Set<String>()
    var valid: [String] = []
    var missing: [String] = []
    for raw in recommended {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { continue }
        let key = name.lowercased()
        guard key != systemSkill, seen.insert(key).inserted else { continue }
        if let canonical = byLower[key] {
            valid.append(canonical)
        } else if ready {
            missing.append(name)
        }
    }
    return ResolvedChoiceSkills(valid: valid, missing: missing)
}

/// Prompt sent when the user picks a choice on a task.
public func taskChoicePrompt(
    task: TaskEntry,
    choice: Choice,
    note: String? = nil,
    skills: [String] = []
) -> String {
    let head = "Task T\(task.id) (\(task.title)): \(choice.label)"
    let body = extractChoicePromptSkills(choice.prompt).body
    let extra = note?.trimmingCharacters(in: .whitespacesAndNewlines)
    let parts = [head, body, extra.flatMap { $0.isEmpty ? nil : $0 }, formatSkillDirective(skills), taskTail]
    return parts.compactMap(\.self).joined(separator: "\n\n")
}

/// Fallback prompt sent when the user hands a task with no choices yet to an agent.
public func taskWorkPrompt(
    task: TaskEntry,
    note: String? = nil,
    skills: [String] = []
) -> String {
    let extra = note?.trimmingCharacters(in: .whitespacesAndNewlines)
    let head = extra.flatMap { $0.isEmpty ? nil : "Work on T\(task.id) (\(task.title)): \($0)" }
        ?? "Work on T\(task.id) (\(task.title))"
    return [head, formatSkillDirective(skills), taskTail].compactMap(\.self).joined(separator: "\n\n")
}

/// Prompt sent when the user picks a choice on a standalone message.
public func messageChoicePrompt(
    message: MessageEntry,
    choice: Choice,
    note: String? = nil,
    skills: [String] = []
) -> String {
    let ref = message.title.map { "M\(message.id) (\($0))" } ?? "M\(message.id)"
    let head = "Re \(ref): \(choice.label)"
    let body = extractChoicePromptSkills(choice.prompt).body
    let extra = note?.trimmingCharacters(in: .whitespacesAndNewlines)
    let parts = [head, body, extra.flatMap { $0.isEmpty ? nil : $0 }, formatSkillDirective(skills), messageTail]
    return parts.compactMap(\.self).joined(separator: "\n\n")
}
