// The user's goals, each machine's (`isbell goal`, `isbell task`), and the tasks agents take toward
// them, read from the book there; the agents write it, this client only reads it. As
// web/src/model/goals.ts and the Tasks tab of web/src/shell/mobile/tasks.

import Foundation
import os

public let goalsPath = "~/.isbell/goals.json"

/// Where a task's detail is, from version 2 of the book on: what counts as done, its text and link,
/// and the sessions that touched it.
public func taskDetailPath(_ id: Int64) -> String { "~/.isbell/tasks/T\(id).json" }

/// How an owner names the user; an agent's name never starts with `@`.
public let USER = "@user"

public enum GoalState: String, Sendable, Decodable {
    case open, done, dropped
}

/// Backlog: noted, not yet decided on. Review: handed in, waiting to be accepted.
public enum TaskState: String, Sendable, Decodable {
    case backlog, todo, doing, review, done, dropped

    public var ended: Bool { self == .done || self == .dropped }
    /// Doing, or handed in and waiting to be accepted.
    public var underWay: Bool { self == .doing || self == .review }
}

/// P2, the rest, is none.
public enum Priority: String, Sendable, Decodable {
    case p0 = "P0", p1 = "P1"
}

public struct GoalEntry: Sendable, Equatable, Decodable, Identifiable {
    public var id: Int64
    public var parent: Int64?
    public var title: String
    /// What counts as done.
    public var outcome: String
    public var state: GoalState
    public var text: String?
    public var link: String?
    /// A day, as 2026-11-28.
    public var due: String?
    /// A month, a week or a day, as 2026-11, 2026-W48 or 2026-11-23.
    public var period: String?
    public var createdAt: Int64
    public var endedAt: Int64?
}

/// A session that added or changed a task.
public struct TaskSession: Sendable, Equatable, Decodable {
    public var role: String?
    public var agent: String
    public var id: String
    public var dir: String
    public var at: Int64
}

public struct TaskEntry: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var goal: Int64
    public var title: String
    public var state: TaskState
    /// In the task with version 1 only (`detailed`); else in its `TaskDetail`.
    public var outcome: String?
    public var text: String?
    public var link: String?
    /// The project's directory.
    public var project: String?
    /// Who handles it now: a role's name, or `USER`.
    public var owner: String?
    public var priority: Priority?
    /// A day, as 2026-11-28.
    public var due: String?
    public var createdAt: Int64
    /// When it first went doing.
    public var startedAt: Int64?
    public var endedAt: Int64?
    public var sessions: [TaskSession] = []
    /// Next-step choices proposed by an agent for the user to dispatch.
    public var choices: [Choice] = []
    /// Whether its detail is here, as version 1 had it, rather than at `taskDetailPath`.
    public var detailed: Bool = true
}

/// What a task's history records: made, a state or owner changed, a field changed, a note.
public enum ActivityKind: String, Sendable, Decodable {
    case created, state, owner, change, note
}

/// One thing that happened to a task, by whom and when; the rest as its kind has it. As
/// web/src/model/goals.ts `Activity`.
public struct Activity: Sendable, Equatable, Decodable {
    public var at: Int64
    /// A role, or `USER`.
    public var by: String
    /// The session it was done in, among the task's `sessions`.
    public var session: String?
    public var kind: ActivityKind
    public var from: String?
    public var to: String?
    public var field: String?
    public var text: String?

    public init(at: Int64, by: String, session: String? = nil, kind: ActivityKind, from: String? = nil,
                to: String? = nil, field: String? = nil, text: String? = nil) {
        self.at = at
        self.by = by
        self.session = session
        self.kind = kind
        self.from = from
        self.to = to
        self.field = field
        self.text = text
    }
}

/// The rest of a task, read when it is opened.
public struct TaskDetail: Sendable, Equatable, Decodable {
    public var outcome: String?
    public var text: String?
    public var link: String?
    /// What happened to it, the oldest first.
    public var activity: [Activity] = []
    public var sessions: [TaskSession] = []

    public init(outcome: String? = nil, text: String? = nil, link: String? = nil, activity: [Activity] = [],
                sessions: [TaskSession] = []) {
        self.outcome = outcome
        self.text = text
        self.link = link
        self.activity = activity
        self.sessions = sessions
    }

    private enum CodingKeys: String, CodingKey { case outcome, text, link, activity, sessions }

    /// An entry of `activity`, or nothing where it is not one this app reads.
    private struct Lenient: Decodable {
        var activity: Activity?
        init(from decoder: any Decoder) { activity = try? Activity(from: decoder) }
    }

    // The CLI leaves `activity` and `sessions` out while there are none. An entry of a kind added
    // later is passed over rather than lose the whole detail.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            outcome: try c.decodeIfPresent(String.self, forKey: .outcome),
            text: try c.decodeIfPresent(String.self, forKey: .text),
            link: try c.decodeIfPresent(String.self, forKey: .link),
            activity: (try c.decodeIfPresent([Lenient].self, forKey: .activity) ?? []).compactMap(\.activity),
            sessions: try c.decodeIfPresent([TaskSession].self, forKey: .sessions) ?? [])
    }
}

extension TaskEntry {
    /// The detail a task of version 1 holds itself.
    public var inlineDetail: TaskDetail { TaskDetail(outcome: outcome, text: text, link: link, sessions: sessions) }
}

extension TaskEntry: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, goal, title, state, outcome, text, link, project, owner, priority, due, createdAt, startedAt, endedAt, sessions, choices
    }

    // The CLI leaves `sessions` and `choices` out while there are none.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try c.decode(Int64.self, forKey: .id), goal: try c.decode(Int64.self, forKey: .goal),
            title: try c.decode(String.self, forKey: .title), state: try c.decode(TaskState.self, forKey: .state),
            outcome: try c.decodeIfPresent(String.self, forKey: .outcome),
            text: try c.decodeIfPresent(String.self, forKey: .text),
            link: try c.decodeIfPresent(String.self, forKey: .link),
            project: try c.decodeIfPresent(String.self, forKey: .project),
            owner: try c.decodeIfPresent(String.self, forKey: .owner),
            priority: try c.decodeIfPresent(Priority.self, forKey: .priority),
            due: try c.decodeIfPresent(String.self, forKey: .due),
            createdAt: try c.decode(Int64.self, forKey: .createdAt),
            startedAt: try c.decodeIfPresent(Int64.self, forKey: .startedAt),
            endedAt: try c.decodeIfPresent(Int64.self, forKey: .endedAt),
            sessions: try c.decodeIfPresent([TaskSession].self, forKey: .sessions) ?? [],
            choices: try c.decodeIfPresent([Choice].self, forKey: .choices) ?? [])
    }
}

/// One machine's goals and tasks, each in the order of the book: goals of one parent by how much
/// they matter, tasks of one goal in the order to do them.
public struct Goals: Sendable, Equatable {
    public var goals: [GoalEntry]
    public var tasks: [TaskEntry]
}

/// The goals and tasks in `text`; nil when it is no such book, or any entry in it is not one.
public func parseGoals(_ text: String) -> Goals? {
    struct Book: Decodable {
        var version: Int64
        var goals: [GoalEntry]
        var tasks: [TaskEntry]
    }
    do {
        let book = try JSONDecoder().decode(Book.self, from: Data(text.utf8))
        // 1 held each task's detail in the book; 2 keeps it at `taskDetailPath`.
        guard book.version == 1 || book.version == 2 else { return nil }
        let tasks = book.tasks.map { t in
            var t = t
            t.detailed = book.version == 1
            return t
        }
        return Goals(goals: book.goals, tasks: tasks)
    } catch {
        return nil
    }
}

/// The detail `text` holds; nil when it is no such file.
public func parseTaskDetail(_ text: String) -> TaskDetail? {
    try? JSONDecoder().decode(TaskDetail.self, from: Data(text.utf8))
}

/// The detail of `task` on machine `mid`: its own with version 1, else read from its file; empty
/// when it cannot be read.
@MainActor
public func readTaskDetail(_ open: Opener, mid: String, task: TaskEntry) async -> TaskDetail {
    if task.detailed { return task.inlineDetail }
    let path = taskDetailPath(task.id)
    do throws(CallError) {
        let found = try await readFile(open, mid: mid, path: path, limit: 1 << 20)
        if let bytes = found.bytes, let detail = parseTaskDetail(String(decoding: bytes, as: UTF8.self)) {
            return detail
        }
        logger.warning("\(path) on \(mid) cannot be read")
    } catch where error.code == "not_found" {
    } catch {
        logger.warning("could not read \(path) on \(mid): \(error.msg)")
    }
    return TaskDetail()
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "goals")

private func rank(_ task: TaskEntry) -> Int {
    switch task.priority {
    case .p0: 0
    case .p1: 1
    case nil: 2
    }
}

/// A task from one machine's book.
public struct ShelvedTask: Sendable, Equatable, Identifiable {
    public var mid: String
    public var task: TaskEntry
    /// The goal it is a piece of.
    public var goal: GoalEntry? = nil
    /// Where its goal comes in the goal trees, machine by machine: what `byGoal` orders groups by.
    public var at: Int = 0
    public var id: String { "\(mid)/\(task.id)" }
}

/// What is being done now: the tasks under way, the most pressing first, then the longest going;
/// then those done since `dayStart`, in the order they were.
func nowTasks(_ items: [ShelvedTask], dayStart: Int64) -> [ShelvedTask] {
    let doing = items.enumerated().filter { $0.element.task.state.underWay }.sorted { a, b in
        (rank(a.element.task), a.element.task.startedAt ?? 0, a.offset)
            < (rank(b.element.task), b.element.task.startedAt ?? 0, b.offset)
    }
    let doneToday = items.enumerated().filter { $0.element.task.state == .done && ($0.element.task.endedAt ?? 0) >= dayStart }
        .sorted { a, b in (a.element.task.endedAt ?? 0, a.offset) < (b.element.task.endedAt ?? 0, b.offset) }
    return (doing + doneToday).map(\.element)
}

public struct GoalNode: Sendable, Equatable {
    public var goal: GoalEntry
    public var tasks: [TaskEntry]
    public var children: [GoalNode]
}

/// `goals` as a tree in their order, each with its own of `tasks`; one whose parent is not among
/// them stands at the top.
private func treeOf(_ goals: [GoalEntry], _ tasks: [TaskEntry]) -> [GoalNode] {
    let ids = Set(goals.map(\.id))
    let top = { (g: GoalEntry) in g.parent.map { !ids.contains($0) } ?? true }
    // Grouping keeps the order of the book.
    let tasksOf = Dictionary(grouping: tasks, by: \.goal)
    let childrenOf = Dictionary(grouping: goals.filter { !top($0) }) { $0.parent ?? 0 }
    func nodeOf(_ goal: GoalEntry) -> GoalNode {
        GoalNode(goal: goal, tasks: tasksOf[goal.id] ?? [], children: (childrenOf[goal.id] ?? []).map(nodeOf))
    }
    return goals.filter(top).map(nodeOf)
}

/// The goals not ended, as a tree in their order, each with its tasks not ended. One whose parent
/// has ended, or is gone, stands at the top.
public func openTree(_ book: Goals) -> [GoalNode] {
    treeOf(book.goals.filter { $0.state == .open }, book.tasks.filter { !$0.state.ended })
}

public struct GoalProgress: Sendable, Equatable {
    public var done: Int
    public var total: Int
}

/// How far each goal is, by its id: its own tasks and those of the goals under it, whatever ended.
public func progressOf(_ book: Goals) -> [Int64: GoalProgress] {
    var progress: [Int64: GoalProgress] = [:]
    func walk(_ node: GoalNode) -> GoalProgress {
        let own = GoalProgress(done: node.tasks.filter { $0.state == .done }.count, total: node.tasks.count)
        let sum = node.children.map(walk).reduce(own) { GoalProgress(done: $0.done + $1.done, total: $0.total + $1.total) }
        progress[node.goal.id] = sum
        return sum
    }
    treeOf(book.goals, book.tasks).forEach { _ = walk($0) }
    return progress
}

/// A goal's period or due day, short: Nov, W48, 11/23; anything else as it is.
public func periodLabel(_ value: String, locale: Locale = .current) -> String {
    let parts = value.split(separator: "-").map(String.init)
    if parts.count == 2, let year = Int(parts[0]), let month = Int(parts[1]), parts[1].count == 2,
       let date = Calendar(identifier: .gregorian).date(from: DateComponents(year: year, month: month)) {
        return date.formatted(.dateTime.month(.abbreviated).locale(locale))
    }
    if parts.count == 2, parts[1].hasPrefix("W") { return parts[1] }
    if parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]) { return "\(month)/\(day)" }
    return value
}

/// One machine's goals and tasks.
public struct Shelf: Sendable, Equatable, Identifiable {
    public var mid: String
    public var machine: String
    public var book: Goals
    public var id: String { mid }

    public init(mid: String, machine: String, book: Goals) {
        self.mid = mid
        self.machine = machine
        self.book = book
    }
}

/// Each goal's place when the tree is walked depth first, parents before children, by its id.
public func goalOrder(_ book: Goals) -> [Int64: Int] {
    var order: [Int64: Int] = [:]
    func walk(_ nodes: [GoalNode]) {
        for node in nodes {
            order[node.goal.id] = order.count
            walk(node.children)
        }
    }
    walk(treeOf(book.goals, []))
    return order
}

/// The Now part of the Tasks tab. Each task not ended is in exactly one of the first four: the
/// user's own, then by state; `doneToday` holds those done since the day began. As
/// web/src/model/goals.ts `nowBoard`.
public struct NowBoard: Sendable, Equatable {
    public var mine: [ShelvedTask]
    public var underWay: [ShelvedTask]
    public var todo: [ShelvedTask]
    public var backlog: [ShelvedTask]
    public var doneToday: [ShelvedTask]
}

/// The tasks of every shelf, each where its goal comes in its machine's tree, sorted into Now;
/// `dayStart` is the local midnight, in milliseconds.
public func nowBoard(_ shelves: [Shelf], dayStart: Int64) -> NowBoard {
    let items = shelves.enumerated().flatMap { n, shelf in
        let goals = Dictionary(shelf.book.goals.map { ($0.id, $0) }) { first, _ in first }
        let order = goalOrder(shelf.book)
        return shelf.book.tasks.map {
            ShelvedTask(mid: shelf.mid, task: $0, goal: goals[$0.goal], at: n * 1_000_000 + (order[$0.goal] ?? 0))
        }
    }
    let open = items.filter { !$0.task.state.ended }
    let others = open.filter { $0.task.owner != USER }
    func byRank(_ list: [ShelvedTask]) -> [ShelvedTask] {
        list.enumerated().sorted { a, b in (rank(a.element.task), a.offset) < (rank(b.element.task), b.offset) }
            .map(\.element)
    }
    return NowBoard(
        mine: byRank(open.filter { $0.task.owner == USER }),
        underWay: others.enumerated().filter { $0.element.task.state.underWay }.sorted { a, b in
            (rank(a.element.task), a.element.task.startedAt ?? 0, a.offset)
                < (rank(b.element.task), b.element.task.startedAt ?? 0, b.offset)
        }.map(\.element),
        todo: byRank(others.filter { $0.task.state == .todo }),
        backlog: others.filter { $0.task.state == .backlog },
        doneToday: items.enumerated().filter { $0.element.task.state == .done && ($0.element.task.endedAt ?? 0) >= dayStart }
            .sorted { a, b in (a.element.task.endedAt ?? 0, a.offset) < (b.element.task.endedAt ?? 0, b.offset) }
            .map(\.element))
}

/// Tasks of one goal on one machine, in their order.
public struct GoalGroup: Sendable, Equatable, Identifiable {
    public var mid: String
    public var goal: Int64
    /// Its goal's title, while the goal is in the book.
    public var title: String?
    public var items: [ShelvedTask]
    public var id: String { "\(mid)/G\(goal)" }
}

/// `items` in groups by their machine and goal, the groups in the order of their first item's `at`,
/// each keeping its items' order.
public func byGoal(_ items: [ShelvedTask]) -> [GoalGroup] {
    var groups: [GoalGroup] = []
    var index: [String: Int] = [:]
    for item in items {
        let key = "\(item.mid)/G\(item.task.goal)"
        if let i = index[key] {
            groups[i].items.append(item)
        } else {
            index[key] = groups.count
            groups.append(GoalGroup(mid: item.mid, goal: item.task.goal, title: item.goal?.title, items: [item]))
        }
    }
    let at = Dictionary(groups.map { ($0.id, $0.items[0].at) }) { first, _ in first }
    return groups.enumerated().sorted { a, b in (at[a.element.id] ?? 0, a.offset) < (at[b.element.id] ?? 0, b.offset) }
        .map(\.element)
}

/// Goal `id` and those above it, the top one first; it stops at one missing or seen before.
public func goalChain(_ goals: [GoalEntry], _ id: Int64) -> [GoalEntry] {
    var chain: [GoalEntry] = []
    var seen = Set<Int64>()
    var at: Int64? = id
    while let current = at, !seen.contains(current), let goal = goals.first(where: { $0.id == current }) {
        seen.insert(current)
        chain.insert(goal, at: 0)
        at = goal.parent
    }
    return chain
}

/// A due day against today: past it, within three days, or later; `days` is due less today.
public struct Due: Sendable, Equatable {
    public enum Kind: Sendable { case over, soon, later }
    public var kind: Kind
    public var days: Int
}

/// How near `due` is to `today`, both YYYY-MM-DD.
public func dueState(_ due: String, today: String) -> Due {
    func number(_ day: String) -> Int {
        let p = day.split(separator: "-").map { Int($0) ?? 0 }
        var c = DateComponents()
        c.year = p.count > 0 ? p[0] : 0
        c.month = p.count > 1 ? p[1] : 1
        c.day = p.count > 2 ? p[2] : 1
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let date = utc.date(from: c) ?? .distantPast
        return Int((date.timeIntervalSince1970 / 86_400).rounded())
    }
    let days = number(due) - number(today)
    return Due(kind: days < 0 ? .over : days <= 3 ? .soon : .later, days: days)
}

/// The day `ms` falls on, as YYYY-MM-DD in `calendar`'s time zone.
public func localDay(_ ms: Int64, calendar: Calendar = .current) -> String {
    let c = calendar.dateComponents([.year, .month, .day], from: Date(timeIntervalSince1970: Double(ms) / 1000))
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

/// What a role does now: its most pressing task under way, and how many more it has under way.
public struct Doing: Sendable, Equatable {
    public var task: TaskEntry
    public var more: Int
}

/// What `role` does in `book`, whatever the case of its name. As web/src/model/goals.ts `doingFor`.
public func doingFor(_ book: Goals?, role: String) -> Doing? {
    let name = role.lowercased()
    let mine = (book?.tasks ?? []).filter { $0.state.underWay && $0.owner?.lowercased() == name }
    let ordered = nowTasks(mine.map { ShelvedTask(mid: "", task: $0) }, dayStart: .max)
    return ordered.first.map { Doing(task: $0.task, more: ordered.count - 1) }
}
