import Foundation
import Testing

@testable import IsbellKit

// Samples from web/src/model/goals.test.ts.

private func goal(_ id: Int64, parent: Int64? = nil, state: GoalState = .open) -> GoalEntry {
    GoalEntry(id: id, parent: parent, title: "G\(id)", outcome: "done", state: state, createdAt: 1)
}

private func task(_ id: Int64, goal: Int64 = 1, _ state: TaskState = .todo, priority: Priority? = nil,
                  owner: String? = nil, startedAt: Int64? = nil, endedAt: Int64? = nil) -> TaskEntry {
    TaskEntry(id: id, goal: goal, title: "T\(id)", state: state, owner: owner, priority: priority, createdAt: 1,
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

@Test func aTasksDetailIsReadAsTheCLIWritesItAnEntryOfAnUnknownKindPassedOver() {
    let text = #"""
    {"outcome":"it holds",
     "activity":[{"at":1,"by":"Ada","kind":"created"},{"at":2,"by":"Ada","kind":"later"},
                 {"at":3,"by":"Ada","kind":"state","from":"todo","to":"doing","session":"s1"},{"by":"Ada","kind":"note"}],
     "sessions":[{"agent":"claude","id":"s1","dir":"/","at":2}]}
    """#
    let detail = parseTaskDetail(text)
    #expect(detail?.outcome == "it holds")
    #expect(detail?.sessions.count == 1)
    #expect(detail?.activity == [
        Activity(at: 1, by: "Ada", kind: .created),
        Activity(at: 3, by: "Ada", session: "s1", kind: .state, from: "todo", to: "doing"),
    ])
    #expect(parseTaskDetail("{}") == TaskDetail())
    #expect(parseTaskDetail(#"{"outcome":1}"#) == nil)
}

@Test func reviewIsUnderWay() {
    let items = shelved([task(1, .backlog, priority: .p0), task(2), task(3, .review, startedAt: 1)])
    #expect(nowTasks(items, dayStart: 0).map(\.task.id) == [3])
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

// As web/src/model/goals.test.ts, nowBoard.
@Test func nowPutsEachTaskNotEndedInOnePartTheUsersOwnFirst() {
    let shelf = Shelf(mid: "m", machine: "m", book: Goals(goals: [goal(1)], tasks: [
        task(1, .doing, owner: USER, startedAt: 1),
        task(2, .doing, startedAt: 5),
        task(3, .review, priority: .p0, startedAt: 9),
        task(4, priority: .p1),
        task(5),
        task(6, .backlog),
        task(7, .todo, priority: .p0, owner: USER),
        task(8, .done, endedAt: 120),
        task(9, .done, endedAt: 50),
        task(10, .dropped, endedAt: 130),
    ]))
    let board = nowBoard([shelf], dayStart: 100)
    let ids = { (list: [ShelvedTask]) in list.map(\.task.id) }
    #expect(ids(board.mine) == [7, 1])
    #expect(ids(board.underWay) == [3, 2])
    #expect(ids(board.todo) == [4, 5])
    #expect(ids(board.backlog) == [6])
    #expect(ids(board.doneToday) == [8])
    let parts = [board.mine, board.underWay, board.todo, board.backlog].flatMap(ids)
    #expect(Set(parts).count == parts.count && Set(parts) == [1, 2, 3, 4, 5, 6, 7])
}

@Test func groupsByGoalComeInTheOrderOfTheTreesMachineByMachine() {
    let mac = Shelf(mid: "mac", machine: "Mac", book: Goals(
        goals: [goal(1), goal(2), goal(3, parent: 1)],
        tasks: [task(1, goal: 2), task(2, goal: 3), task(3, goal: 2), task(4, goal: 9)]))
    let mini = Shelf(mid: "mini", machine: "mini", book: Goals(goals: [goal(1)], tasks: [task(5, goal: 1)]))
    #expect(goalOrder(mac.book) == [1: 0, 3: 1, 2: 2])
    let groups = byGoal(nowBoard([mac, mini], dayStart: 0).todo)
    #expect(groups.map(\.id) == ["mac/G9", "mac/G3", "mac/G2", "mini/G1"])
    #expect(groups.map { $0.items.map(\.task.id) } == [[4], [2], [1, 3], [5]])
    #expect(groups.map(\.title) == [nil, "G3", "G2", "G1"])
}

@Test func aGoalsChainRunsFromTheTopAndStopsAtALoopOrAGap() {
    let goals = [goal(1), goal(2, parent: 1), goal(3, parent: 2), goal(8, parent: 9), goal(9, parent: 8), goal(5, parent: 7)]
    #expect(goalChain(goals, 3).map(\.id) == [1, 2, 3])
    #expect(goalChain(goals, 8).map(\.id) == [9, 8])
    #expect(goalChain(goals, 5).map(\.id) == [5])
    #expect(goalChain(goals, 4).isEmpty)
}

@Test func aDueDayIsOverSoonWithinThreeDaysOrLater() {
    #expect(dueState("2026-12-10", today: "2026-12-12") == Due(kind: .over, days: -2))
    #expect(dueState("2026-12-12", today: "2026-12-12") == Due(kind: .soon, days: 0))
    #expect(dueState("2026-12-15", today: "2026-12-12") == Due(kind: .soon, days: 3))
    #expect(dueState("2027-01-01", today: "2026-12-31") == Due(kind: .soon, days: 1))
    #expect(dueState("2026-12-16", today: "2026-12-12") == Due(kind: .later, days: 4))
    var utc = Calendar(identifier: .gregorian)
    utc.timeZone = TimeZone(identifier: "UTC")!
    #expect(localDay(1_796_000_000_000, calendar: utc) == "2026-11-30")
}

@Test func aRoleDoesTheMostPressingOfItsTasksUnderWayWhateverTheCase() {
    let book = Goals(goals: [goal(1)], tasks: [
        task(1, .doing, owner: "Euler", startedAt: 1),
        task(2, .review, priority: .p0, owner: "euler", startedAt: 5),
        task(3, .todo, priority: .p0, owner: "Euler"),
        task(4, .doing, priority: .p0, owner: "Gauss", startedAt: 1),
    ])
    #expect(doingFor(book, role: "EULER")?.task.id == 2)
    #expect(doingFor(book, role: "EULER")?.more == 1, "one more under way")
    #expect(doingFor(book, role: "Noether") == nil)
    #expect(doingFor(nil, role: "Euler") == nil)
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
