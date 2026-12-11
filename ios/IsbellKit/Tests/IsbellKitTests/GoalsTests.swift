import Foundation
import Testing

@testable import IsbellKit

// Samples from web/src/model/goals.test.ts.

private func goal(_ id: Int64, parent: Int64? = nil, state: GoalState = .open) -> GoalEntry {
    GoalEntry(id: id, parent: parent, title: "G\(id)", outcome: "done", state: state, createdAt: 1)
}

private func task(_ id: Int64, goal: Int64 = 1, _ state: TaskState = .todo, priority: Priority? = nil,
                  startedAt: Int64? = nil, endedAt: Int64? = nil) -> TaskEntry {
    TaskEntry(id: id, goal: goal, title: "T\(id)", state: state, priority: priority, createdAt: 1,
              startedAt: startedAt, endedAt: endedAt)
}

private func shelved(_ tasks: [TaskEntry]) -> [ShelvedTask] { tasks.map { ShelvedTask(mid: "m", task: $0) } }

@Test func theGoalsAreReadAsTheCLIWritesThemATaskWithNoSessionsHavingNone() {
    let text = #"""
    {"version":1,"lastGoal":1,"lastTask":1,
     "goals":[{"id":1,"title":"Ship","outcome":"shipped","state":"open","createdAt":1}],
     "tasks":[{"id":1,"goal":1,"title":"Build","state":"doing","priority":"P0","createdAt":1,"startedAt":2,
               "choices":[{"label":"Review","prompt":"Use skill: bcd-review."}]}]}
    """#
    #expect(parseGoals(text) == Goals(
        goals: [GoalEntry(id: 1, title: "Ship", outcome: "shipped", state: .open, createdAt: 1)],
        tasks: [TaskEntry(id: 1, goal: 1, title: "Build", state: .doing, priority: .p0, createdAt: 1, startedAt: 2,
                          choices: [Choice(label: "Review", prompt: "Use skill: bcd-review.")])]))
    let refused = [
        "{",
        #"{"version":3,"goals":[],"tasks":[]}"#,
        #"{"version":1,"goals":[{"id":1,"title":"a","state":"open"}],"tasks":[]}"#,
        #"{"version":1,"goals":[{"id":1,"title":"a","outcome":"b","state":"open"}],"tasks":[]}"#,
        #"{"version":1,"goals":[],"tasks":[{"id":1,"goal":1,"title":"a","state":"later"}]}"#,
    ]
    #expect(refused.allSatisfy { parseGoals($0) == nil })
}

@Test func version2KeepsEachTasksDetailInItsOwnFileAndKnowsTheNewStates() {
    let text = #"""
    {"version":2,"lastGoal":1,"lastTask":2,
     "goals":[{"id":1,"title":"Ship","outcome":"shipped","state":"open","createdAt":1}],
     "tasks":[{"id":1,"goal":1,"title":"Note","state":"backlog","createdAt":1},
              {"id":2,"goal":1,"title":"Check","state":"review","owner":"@user","due":"2026-12-20","createdAt":1,"startedAt":2}]}
    """#
    let book = parseGoals(text)
    #expect(book?.tasks.map(\.state) == [.backlog, .review])
    #expect(book?.tasks.map(\.detailed) == [false, false])
    #expect(book?.tasks.last?.due == "2026-12-20")
    #expect(book?.tasks.last?.owner == USER)
}

@Test func aTasksDetailIsReadAsTheCLIWritesItItsActivityLeftOut() {
    let text = #"""
    {"outcome":"it holds","activity":[{"at":1,"by":"Ada","kind":"created"}],
     "sessions":[{"agent":"claude","id":"s1","dir":"/","at":2}]}
    """#
    let detail = parseTaskDetail(text)
    #expect(detail?.outcome == "it holds")
    #expect(detail?.sessions.count == 1)
    #expect(parseTaskDetail("{}") == TaskDetail())
    #expect(parseTaskDetail(#"{"outcome":1}"#) == nil)
}

@Test func reviewIsUnderWayAndTheBacklogComesAfterWhatIsToDo() {
    let items = shelved([task(1, .backlog, priority: .p0), task(2), task(3, .review, startedAt: 1)])
    #expect(nowTasks(items, dayStart: 0).map(\.task.id) == [3])
    #expect(todoTasks(items).map(\.task.id) == [2, 1])
}

@Test func nowTheTasksDoingTheMostPressingThenTheLongestGoingThenThoseDoneToday() {
    let items = shelved([
        task(1, .doing, startedAt: 1),
        task(2, .doing, priority: .p1, startedAt: 5),
        task(3, .doing, priority: .p0, startedAt: 9),
        task(4, .done, endedAt: 120),
        task(5, .done, endedAt: 50),
        task(6, .dropped, endedAt: 130),
        task(7),
        task(8, .doing, priority: .p1, startedAt: 2),
    ])
    #expect(nowTasks(items, dayStart: 100).map(\.task.id) == [3, 8, 2, 1, 4])
}

@Test func toDoTheMostPressingFirstElseInTheOrderOfTheBook() {
    let items = shelved([task(1), task(2, priority: .p1), task(3, .doing, priority: .p0), task(4),
                         task(5, priority: .p0), task(6, priority: .p1)])
    #expect(todoTasks(items).map(\.task.id) == [5, 2, 6, 1, 4])
}

private struct Shape: Equatable {
    let id: Int64
    let tasks: [Int64]
    let children: [Shape]
}

private func shape(_ n: GoalNode) -> Shape { Shape(id: n.goal.id, tasks: n.tasks.map(\.id), children: n.children.map(shape)) }

@Test func theGoalsNotEndedWithTheirTasksNotEndedOneUnderAnEndedOrMissingGoalAtTheTop() {
    let book = Goals(
        goals: [goal(1), goal(2, parent: 1), goal(3, parent: 1, state: .done), goal(4, parent: 3), goal(5, parent: 9)],
        tasks: [task(1, goal: 1), task(2, goal: 2, .doing), task(3, goal: 2, .done), task(4, goal: 4)])
    #expect(openTree(book).map(shape) == [
        Shape(id: 1, tasks: [1], children: [Shape(id: 2, tasks: [2], children: [])]),
        Shape(id: 4, tasks: [4], children: []),
        Shape(id: 5, tasks: [], children: []),
    ])
}

@Test func progressCountsTheTasksUnderEveryLevelWhateverEnded() {
    let book = Goals(
        goals: [goal(1), goal(2, parent: 1), goal(3, state: .done)],
        tasks: [task(1, goal: 2), task(2, goal: 2, .done), task(3, goal: 3, .done), task(4, goal: 3, .dropped)])
    let progress = progressOf(book)
    #expect([1, 2, 3].map { progress[$0] } == Array(repeating: GoalProgress(done: 1, total: 2), count: 3))
}

@Test func aPeriodIsShownShort() {
    let en = Locale(identifier: "en")
    #expect(["2026-11", "2026-W48", "2026-11-23", "soon"].map { periodLabel($0, locale: en) } == ["Nov", "W48", "11/23", "soon"])
}

@Test func theBoardListsEveryMachinesTasksAsOneAndEachMachinesGoalsAtTheTop() {
    let mac = Shelf(mid: "mac", machine: "Mac", book: Goals(
        goals: [goal(1), goal(2, parent: 1), goal(3, state: .done)],
        tasks: [task(1, .doing, startedAt: 5), task(2, goal: 2), task(3, .done, endedAt: 200)]))
    let mini = Shelf(mid: "mini", machine: "mini", book: Goals(
        goals: [goal(1)],
        tasks: [task(1, .doing, priority: .p0, startedAt: 9), task(2, priority: .p1), task(3, .done, endedAt: 50)]))
    let board = taskBoard([mac, mini], dayStart: 100)
    #expect(board.doing.map(\.id) == ["mini/1", "mac/1"])
    #expect(board.todo.map(\.id) == ["mini/2", "mac/2"])
    #expect(board.doneToday.map(\.id) == ["mac/3"])
    #expect(board.doing.map(\.goal?.id) == [1, 1])
    #expect(board.goals.map { $0.top.map(\.id) } == [[1], [1]])
    #expect(board.goals[0].progress[1] == GoalProgress(done: 1, total: 3))
}

@Test func aRoleRunsInTheAgentThatTookItOnItsOwnMachineWhateverItsCase() {
    let project = Project(mid: "mac", machine: "mac", online: true, path: "/w", display: "/w", name: "w",
                          configured: true, sessions: [], shells: [])
    let placed = ["a", "b"].map {
        Placed(session: Session(mid: "mac", paneId: $0, name: $0, status: .working, statusSince: 0, unread: false), project: project)
    }
    let running = runningRoles(placed) { $0.session.paneId == "a" ? RoleOf(name: "Euler") : nil }
    #expect(running.mapValues { $0.session.paneId } == [roleKey("mac", "euler"): "a"])
}
