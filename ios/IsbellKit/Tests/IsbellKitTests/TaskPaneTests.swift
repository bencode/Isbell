import Foundation
import Testing

@testable import IsbellKit

// As web/src/model/task-pane.test.ts.

private let m: Int64 = 60_000

private func at(_ minutes: Int64) -> Int64 {
    let start = Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 12, hour: 10))!
    return Int64(start.timeIntervalSince1970 * 1000) + minutes * m
}

private func act(_ kind: ActivityKind, _ minutes: Int64, _ by: String = "Ada", session: String? = nil,
                 from: String? = nil, to: String? = nil) -> Activity {
    Activity(at: at(minutes), by: by, session: session, kind: kind, from: from, to: to)
}

@Test func aStateAndAnOwnerChangeByOneActorInOneMinuteMakeOneEntryTheNewestFirst() {
    let entries = mergeActivity([
        act(.created, 0),
        act(.state, 5, from: "review", to: "doing"),
        act(.owner, 5, session: "s1", from: USER, to: "Bob"),
    ])
    #expect(entries.map { $0.items.map(\.kind) } == [[.state, .owner], [.created]])
    #expect(entries.first?.session == "s1")
}

@Test func anotherMinuteAnotherActorANoteOrAChangeStandApart() {
    let count = { (list: [Activity]) in mergeActivity(list).count }
    #expect(count([act(.state, 1), act(.owner, 2)]) == 2)
    #expect(count([act(.state, 1), act(.owner, 1, "Bob")]) == 2)
    #expect(count([act(.state, 1), act(.note, 1)]) == 2)
    #expect(count([act(.change, 1), act(.state, 1)]) == 2)
}

@Test func byDaySplitsAtMidnightTheLatestDayFirst() {
    let days = byDay(mergeActivity([act(.created, -11 * 60), act(.note, 0), act(.note, 1)]))
    #expect(days.map(\.entries.count) == [2, 1])
    #expect(days.first?.day == Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 12)))
}

@Test func handedByWhoeverLastMadeTheOwnerTheOwnerNotWhenTheyTookIt() {
    #expect(handedBy([act(.owner, 0, "Ada", to: USER), act(.owner, 1, "Bob", to: USER)], owner: USER) == "Bob")
    #expect(handedBy([act(.owner, 0, "Ada", to: "Ada")], owner: "Ada") == nil)
    #expect(handedBy([act(.created, 0)], owner: "Ada") == nil)
}

@Test func tookFromItsStartToItsEndOrToNow() {
    func task(_ start: Int64?, _ end: Int64?) -> TaskEntry {
        TaskEntry(id: 1, goal: 1, title: "T", state: .doing, createdAt: 0, startedAt: start, endedAt: end)
    }
    #expect(took(task(nil, nil), now: 0) == nil)
    #expect(took(task(0, nil), now: 30_000) == Took(n: 1, unit: .minute))
    #expect(took(task(0, nil), now: 5 * 60 * m) == Took(n: 5, unit: .hour))
    #expect(took(task(0, nil), now: 5 * 24 * 60 * m) == Took(n: 5, unit: .day))
    #expect(took(task(0, 2 * 60 * m), now: 9 * 24 * 60 * m) == Took(n: 2, unit: .hour))
}

@Test func outputsTheTaskLinkFirstThenTheMessagesNewestFirstAPathOnce() {
    func message(_ id: Int64, _ time: Int64, _ link: String? = nil) -> MessageEntry {
        MessageEntry(id: id, time: time, kind: .done, link: link)
    }
    let found = outputs(link: "file:/a.md", messages: [
        message(1, 1, "file:/b.md"), message(2, 2, "file:/c.md"), message(3, 3, "file:/a.md"),
        message(4, 4, "project:/p"), message(5, 5),
    ])
    #expect(found == [
        TaskOutput(path: "/a.md", from: .task),
        TaskOutput(path: "/c.md", from: .message(2)),
        TaskOutput(path: "/b.md", from: .message(1)),
    ])
}
