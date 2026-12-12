// What a task's page shows, worked out from the task, its detail and its messages: the timeline in
// entries and days, who handed the task over, how long it took and the files it produced. As
// web/src/model/task-pane.ts.

import Foundation

/// One row of the timeline: what one actor did in one minute. A state change and an owner change
/// together show on one line, as when a task is sent back.
public struct ActivityEntry: Sendable, Equatable {
    public var at: Int64
    public var by: String
    public var session: String?
    public var items: [Activity]
}

private let minute: Int64 = 60_000

private func joins(_ a: Activity, _ b: Activity) -> Bool {
    let paired: Set<ActivityKind> = [.state, .owner]
    return a.by == b.by && a.at / minute == b.at / minute && paired.contains(a.kind) && paired.contains(b.kind)
}

/// `activity`, oldest first, as entries, the newest first; notes, changes and the creation each
/// stand alone.
public func mergeActivity(_ activity: [Activity]) -> [ActivityEntry] {
    var entries: [ActivityEntry] = []
    for a in activity {
        if var last = entries.last, let prev = last.items.last, joins(prev, a) {
            last.items.append(a)
            last.at = a.at
            if last.session == nil { last.session = a.session }
            entries[entries.count - 1] = last
        } else {
            entries.append(ActivityEntry(at: a.at, by: a.by, session: a.session, items: [a]))
        }
    }
    return entries.reversed()
}

/// The entries of one local day; `day` is its start.
public struct ActivityDay: Sendable, Equatable {
    public var day: Date
    public var entries: [ActivityEntry]
}

/// Entries by the day they fall on in `calendar`, the latest day first.
public func byDay(_ entries: [ActivityEntry], calendar: Calendar = .current) -> [ActivityDay] {
    var days: [ActivityDay] = []
    for entry in entries {
        let day = calendar.startOfDay(for: Date(timeIntervalSince1970: Double(entry.at) / 1000))
        if days.last?.day == day {
            days[days.count - 1].entries.append(entry)
        } else {
            days.append(ActivityDay(day: day, entries: [entry]))
        }
    }
    return days.sorted { $0.day > $1.day }
}

/// Who handed the task to `owner`: whoever last made them its owner, unless they took it themselves.
public func handedBy(_ activity: [Activity], owner: String) -> String? {
    guard let last = activity.last(where: { $0.kind == .owner && $0.to == owner }), last.by != owner else { return nil }
    return last.by
}

/// How long a task has taken, in the unit that reads best.
public struct Took: Sendable, Equatable {
    public enum Unit: Sendable { case minute, hour, day }
    public var n: Int
    public var unit: Unit
}

/// How long `task` has taken: from its start to its end, or to `now`; nothing before it starts.
public func took(_ task: TaskEntry, now: Int64) -> Took? {
    guard let start = task.startedAt else { return nil }
    let ms = Double(max(0, (task.endedAt ?? now) - start))
    let m = Double(minute)
    if ms < 60 * m { return Took(n: max(1, Int((ms / m).rounded())), unit: .minute) }
    if ms < 24 * 60 * m { return Took(n: Int((ms / (60 * m)).rounded()), unit: .hour) }
    return Took(n: Int((ms / (24 * 60 * m)).rounded()), unit: .day)
}

/// A file a task produced, and where it was given.
public struct TaskOutput: Sendable, Equatable {
    public enum From: Sendable, Equatable {
        case task
        case message(Int64)
    }
    public var path: String
    public var from: From
}

/// The files a task produced: its own link's, then those of its messages, the newest first; a path once.
public func outputs(link: String?, messages: [MessageEntry]) -> [TaskOutput] {
    var found: [TaskOutput] = []
    func add(_ link: String?, _ from: TaskOutput.From) {
        guard let link, case .file(let path)? = parseLink(link), !found.contains(where: { $0.path == path }) else { return }
        found.append(TaskOutput(path: path, from: from))
    }
    add(link, .task)
    for m in messages.enumerated().sorted(by: { ($1.element.time, $0.offset) < ($0.element.time, $1.offset) }).map(\.element) {
        add(m.link, .message(m.id))
    }
    return found
}
