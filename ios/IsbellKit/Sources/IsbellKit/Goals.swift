// The user's goals, each machine's (`isbell goal`, `isbell task`), and the tasks agents take toward
// them, read from the book there; the agents write it, this client only reads it. As
// web/src/model/goals.ts and the Tasks tab of web/src/shell/mobile/tasks.

import Foundation

public let goalsPath = "~/.isbell/goals.json"

public enum GoalState: String, Sendable, Decodable {
    case open, done, dropped
}

public enum TaskState: String, Sendable, Decodable {
    case todo, doing, done, dropped

    public var ended: Bool { self == .done || self == .dropped }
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
    public var outcome: String?
    public var text: String?
    public var link: String?
    /// The project's directory.
    public var project: String?
    /// The role that follows it.
    public var owner: String?
    public var priority: Priority?
    public var createdAt: Int64
    /// When it first went doing.
    public var startedAt: Int64?
    public var endedAt: Int64?
    public var sessions: [TaskSession] = []
    /// Next-step choices proposed by an agent for the user to dispatch.
    public var choices: [Choice] = []
}

extension TaskEntry: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, goal, title, state, outcome, text, link, project, owner, priority, createdAt, startedAt, endedAt, sessions, choices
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
        return book.version == 1 ? Goals(goals: book.goals, tasks: book.tasks) : nil
    } catch {
        return nil
    }
}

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
    public var goal: GoalEntry?
    public var id: String { "\(mid)/\(task.id)" }
}

/// What is being done now: the tasks doing, the most pressing first, then the longest going; then
/// those done since `dayStart`, in the order they were.
func nowTasks(_ items: [ShelvedTask], dayStart: Int64) -> [ShelvedTask] {
    let doing = items.enumerated().filter { $0.element.task.state == .doing }.sorted { a, b in
        (rank(a.element.task), a.element.task.startedAt ?? 0, a.offset)
            < (rank(b.element.task), b.element.task.startedAt ?? 0, b.offset)
    }
    let doneToday = items.enumerated().filter { $0.element.task.state == .done && ($0.element.task.endedAt ?? 0) >= dayStart }
        .sorted { a, b in (a.element.task.endedAt ?? 0, a.offset) < (b.element.task.endedAt ?? 0, b.offset) }
    return (doing + doneToday).map(\.element)
}

/// The tasks to do, the most pressing first, else in the order the books have them.
func todoTasks(_ items: [ShelvedTask]) -> [ShelvedTask] {
    items.enumerated().filter { $0.element.task.state == .todo }
        .sorted { a, b in (rank(a.element.task), a.offset) < (rank(b.element.task), b.offset) }
        .map(\.element)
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
func openTree(_ book: Goals) -> [GoalNode] {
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

/// A machine's goals at the top, not ended, and how far each is.
public struct GoalsShown: Sendable, Equatable, Identifiable {
    public var shelf: Shelf
    public var top: [GoalEntry]
    public var progress: [Int64: GoalProgress]
    public var id: String { shelf.mid }
}

/// What the Tasks tab lists.
public struct TaskBoard: Sendable, Equatable {
    public var doing: [ShelvedTask]
    public var todo: [ShelvedTask]
    public var doneToday: [ShelvedTask]
    /// Those of each machine with a book, in the order given.
    public var goals: [GoalsShown]
}

/// The tasks of every shelf as one list, and each shelf's goals; `dayStart` is the local midnight, in
/// milliseconds.
public func taskBoard(_ shelves: [Shelf], dayStart: Int64) -> TaskBoard {
    let items = shelves.flatMap { shelf in
        let goals = Dictionary(shelf.book.goals.map { ($0.id, $0) }) { first, _ in first }
        return shelf.book.tasks.map { ShelvedTask(mid: shelf.mid, task: $0, goal: goals[$0.goal]) }
    }
    let now = nowTasks(items, dayStart: dayStart)
    return TaskBoard(
        doing: now.filter { $0.task.state == .doing },
        todo: todoTasks(items),
        doneToday: now.filter { $0.task.state == .done },
        goals: shelves.map { GoalsShown(shelf: $0, top: openTree($0.book).map(\.goal), progress: progressOf($0.book)) })
}
