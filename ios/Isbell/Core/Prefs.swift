// What this iPhone remembers between launches: when sessions were looked at, the projects each
// machine last listed, what was last started where, the folders left open in each tree of files, the
// replies not sent, and how the screens were left. In UserDefaults; what cannot be read back starts
// over.

import Foundation
import IsbellKit
import Observation
import SwiftUI
import os

enum Theme: String, CaseIterable {
    case system, light, dark

    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// The parts of the Tasks tab: what is going on now, and the goals as trees.
enum TasksTab: String {
    case now, goals
}

@Observable
final class Prefs {
    /// When each session was last looked at; written once sessions open.
    private(set) var seen: Seen
    /// The directories each machine last listed, shown until it is read again.
    private(set) var keptPaths: [String: [String]]
    var theme: Theme { didSet { defaults.set(theme.rawValue, forKey: Key.theme) } }
    /// The projects started in lately, the latest first: `Project.id`s, three at most.
    private(set) var recentProjects: [String]
    /// The kind of agent last started.
    private(set) var lastAgent: String?
    /// The folders left open in each tree of files, by `FilesRoot.key`, from the root.
    private(set) var openDirs: [String: [String]]
    /// The project whose files were browsed last, a `Project.id`: the Files tab shows them.
    var filesProject: String? { didSet { defaults.set(filesProject, forKey: Key.filesProject) } }
    /// The worktree each project's files were last browsed in, a `FilesRoot.key`, by `Project.id`.
    var filesRoots: [String: String] { didSet { save(filesRoots, Key.filesRoots) } }
    /// The part of the Tasks tab shown.
    var tasksTab: TasksTab { didSet { defaults.set(tasksTab.rawValue, forKey: Key.tasksTab) } }
    /// Whether the backlog and what was done today are unfolded under Now.
    var tasksRestOpen: Bool { didSet { defaults.set(tasksRestOpen, forKey: Key.tasksRestOpen) } }
    /// The machines whose ended goals are unfolded under Goals, by id.
    var endedGoalsOpen: [String] { didSet { defaults.set(endedGoalsOpen, forKey: Key.endedGoalsOpen) } }
    /// The machines (`machine:<mid>`) and teams (`team:<mid>:<lead>`) folded away on the Agents tab.
    var agentFolds: [String] { didSet { defaults.set(agentFolds, forKey: Key.agentFolds) } }

    /// The replies written and not sent, by `Session.id`; the space's `draft` is what a page shows.
    @ObservationIgnored private(set) var drafts: [String: SavedDraft]

    @ObservationIgnored private let defaults: UserDefaults

    private enum Key {
        static let seen = "seen"
        static let drafts = "drafts"
        static let keptPaths = "keptPaths"
        static let agentFolds = "agentFolds"
        static let theme = "theme"
        static let recentProjects = "recentProjects"
        static let lastAgent = "lastAgent"
        static let openDirs = "openDirs"
        static let filesProject = "filesProject"
        static let filesRoots = "filesRoots"
        static let tasksTab = "tasksTab"
        static let tasksRestOpen = "tasksRestOpen"
        static let endedGoalsOpen = "endedGoalsOpen"
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        seen = Self.decoded(defaults, Key.seen) ?? [:]
        keptPaths = Self.decoded(defaults, Key.keptPaths) ?? [:]
        drafts = withoutOld(Self.decoded(defaults, Key.drafts) ?? [:], now: .now)
        agentFolds = defaults.stringArray(forKey: Key.agentFolds) ?? []
        theme = defaults.string(forKey: Key.theme).flatMap(Theme.init) ?? .system
        recentProjects = defaults.stringArray(forKey: Key.recentProjects) ?? []
        lastAgent = defaults.string(forKey: Key.lastAgent)
        openDirs = Self.decoded(defaults, Key.openDirs) ?? [:]
        filesProject = defaults.string(forKey: Key.filesProject)
        filesRoots = Self.decoded(defaults, Key.filesRoots) ?? [:]
        tasksTab = defaults.string(forKey: Key.tasksTab).flatMap(TasksTab.init) ?? .now
        tasksRestOpen = defaults.bool(forKey: Key.tasksRestOpen)
        endedGoalsOpen = defaults.stringArray(forKey: Key.endedGoalsOpen) ?? []
    }

    /// Session `id` is looked at under the status it has had since `since`.
    func markSeen(_ id: String, at since: UInt64) {
        guard seen[id] != since else { return }
        seen[id] = since
        save(seen, Key.seen)
    }

    func keepDraft(_ id: String, _ draft: SavedDraft?) {
        // Its files on their way change nothing of what is kept.
        guard draft?.text != drafts[id]?.text || draft?.files != drafts[id]?.files else { return }
        drafts[id] = draft
        save(drafts, Key.drafts)
    }

    func keep(_ listed: [String: [String]]) {
        guard listed != keptPaths else { return }
        keptPaths = listed
        save(listed, Key.keptPaths)
    }

    /// Started `agent` in project `project` (a `Project.id`).
    func used(project: String, agent: String) {
        recentProjects = Array(([project] + recentProjects.filter { $0 != project }).prefix(3))
        lastAgent = agent
        defaults.set(recentProjects, forKey: Key.recentProjects)
        defaults.set(agent, forKey: Key.lastAgent)
    }

    func setOpen(_ root: String, _ dir: String, _ open: Bool) {
        let others = (openDirs[root] ?? []).filter { $0 != dir }
        keepOpen(root, open ? others + [dir] : others)
    }

    /// Opens folder `dir` of `root`'s tree, and those it is in.
    func openDown(_ root: String, to dir: String) {
        let open = openDirs[root] ?? []
        keepOpen(root, open + (ancestors(dir) + [dir]).filter { !open.contains($0) })
    }

    private func keepOpen(_ root: String, _ dirs: [String]) {
        openDirs[root] = dirs.isEmpty ? nil : dirs
        save(openDirs, Key.openDirs)
    }

    /// Folds a machine or a team of the Agents tab away, or opens it again.
    func toggleAgentFold(_ key: String) {
        if let i = agentFolds.firstIndex(of: key) { agentFolds.remove(at: i) } else { agentFolds.append(key) }
    }

    /// Opens these machines and teams of the Agents tab.
    func openAgentFolds(_ keys: [String]) {
        agentFolds.removeAll { keys.contains($0) }
    }

    /// Forgets what belonged to the space left; how the screens look, and the agent liked, stay.
    func clearSpace() {
        seen = [:]
        drafts = [:]
        keptPaths = [:]
        recentProjects = []
        openDirs = [:]
        filesProject = nil
        filesRoots = [:]
        endedGoalsOpen = []
        agentFolds = []
        defaults.removeObject(forKey: Key.openDirs)
        defaults.removeObject(forKey: Key.seen)
        defaults.removeObject(forKey: Key.drafts)
        defaults.removeObject(forKey: Key.keptPaths)
        defaults.removeObject(forKey: Key.recentProjects)
    }

    private func save<T: Encodable>(_ value: T, _ key: String) {
        do {
            defaults.set(try JSONEncoder().encode(value), forKey: key)
        } catch {
            logger.error("could not keep \(key): \(error)")
        }
    }

    private static func decoded<T: Decodable>(_ defaults: UserDefaults, _ key: String) -> T? {
        guard let data = defaults.data(forKey: key) else { return nil }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            logger.error("could not read back \(key): \(error)")
            return nil
        }
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "prefs")
