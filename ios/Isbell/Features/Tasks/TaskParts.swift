// What the Tasks pages share: a task's line and a goal's, the marks they carry, the files they put
// out, and what they are read from. As web/src/shell/mobile/tasks/parts.tsx.

import IsbellKit
import SwiftUI

struct TaskRoute: Hashable {
    let mid: String
    let id: Int64
}

struct GoalRoute: Hashable {
    let mid: String
    let id: Int64
}

extension SpaceStore {
    /// The goals and tasks of each machine online with a book, in the machines' order.
    var shelves: [Shelf] {
        space.machines.filter(\.online).compactMap { entry in
            space.goals[entry.id].map { Shelf(mid: entry.id, machine: entry.state.machine.name, book: $0) }
        }
    }

    /// The agent running each role, by `roleKey`.
    var roleAgents: [String: Placed] {
        let lanes = lanes
        return runningRoles(lanes.asking + lanes.running + lanes.finished + lanes.standing) { space.roleOf($0) }
    }
}

/// A time in the books, as the day it was.
func bookDay(_ ms: Int64) -> String {
    Date(timeIntervalSince1970: Double(ms) / 1000).formatted(.dateTime.month().day())
}

func stateName(_ state: TaskState) -> LocalizedStringKey {
    switch state {
    case .backlog: "Backlog"
    case .todo: "To do"
    case .doing: "Doing"
    case .review: "In review"
    case .done: "Done"
    case .dropped: "Dropped"
    }
}

/// A task, opening its page: its state, number and title; then who handles it, or its state and
/// goal where it is the user's own, its due day unless ended, and its priority.
struct TaskRow: View {
    let mid: String
    let task: TaskEntry
    let agents: [String: Placed]
    /// The day it is, YYYY-MM-DD, for the due day.
    let today: String
    /// The user's own: it says its state and goal rather than who handles it.
    var mine = false
    /// The machine it is on, where there are several.
    var machine: String? = nil

    var body: some View {
        NavigationLink(value: TaskRoute(mid: mid, id: task.id)) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                StateRing(state: task.state).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(verbatim: "T\(task.id)").font(.caption.monospaced()).foregroundStyle(.secondary)
                        Text(verbatim: task.title)
                            .font(.subheadline)
                            .foregroundStyle(task.state.ended ? .secondary : .primary)
                            .lineLimit(2)
                    }
                    HStack(spacing: 6) {
                        if mine {
                            Text(stateName(task.state)).foregroundStyle(task.state == .review ? Palette.warn : .secondary)
                            Text(verbatim: "· " + [machine, "G\(task.goal)"].compactMap { $0 }.joined(separator: " · "))
                                .lineLimit(1)
                        } else {
                            if task.state == .review {
                                Text(stateName(.review)).foregroundStyle(Palette.warn)
                                Text(verbatim: "·")
                            }
                            OwnerMark(owner: task.owner, agent: task.owner.flatMap { agents[roleKey(mid, $0)] })
                        }
                        if let due = task.due, !task.state.ended { DueTag(due: due, today: today) }
                        PriorityChip(priority: task.priority)
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
            }
        }
    }
}

/// A due day: red once past, amber within three days, grey after.
struct DueTag: View {
    let due: String
    let today: String

    var body: some View {
        let state = dueState(due, today: today)
        switch state.kind {
        case .over: Text("\(-state.days)d overdue").fontWeight(.semibold).foregroundStyle(Palette.danger)
        case .soon:
            (state.days == 0 ? Text("Today") : Text(verbatim: periodLabel(due)))
                .fontWeight(.semibold).foregroundStyle(Palette.warn)
        case .later: Text(verbatim: periodLabel(due))
        }
    }
}

/// A task's head: its state (waiting on you when in review and yours), its due day unless ended,
/// its priority. As web/src/features/task/task-bits.tsx `TaskBadges`.
struct TaskBadges: View {
    let task: TaskEntry
    let today: String

    var body: some View {
        HStack(spacing: 6) {
            let (ground, ink) = stateColors
            badge(ground: ground, ink: ink, bold: task.state.underWay || task.state == .done) {
                HStack(spacing: 5) {
                    StateRing(state: task.state)
                    if task.state == .review && task.owner == USER {
                        Text("In review · waiting on you")
                    } else {
                        Text(stateName(task.state))
                    }
                }
            }
            if let due = task.due, !task.state.ended {
                let state = dueState(due, today: today)
                switch state.kind {
                case .over:
                    badge(ground: Palette.danger.opacity(0.15), ink: Palette.danger, bold: true) {
                        Text("\(-state.days)d overdue")
                    }
                case .soon:
                    badge(ground: Palette.ask, ink: Palette.warn, bold: true) {
                        state.days == 0 ? Text("Due today") : Text("Due \(periodLabel(due)) · \(state.days)d left")
                    }
                case .later:
                    badge(ground: Palette.raised2, ink: .secondary, bold: false) {
                        Text("Due \(periodLabel(due)) · \(state.days)d left")
                    }
                }
            }
            if let priority = task.priority {
                let color = priority == .p0 ? Palette.danger : Palette.warn
                Text(verbatim: priority.rawValue)
                    .font(.caption.monospaced().weight(.bold))
                    .foregroundStyle(color)
                    .padding(.horizontal, 9)
                    .frame(height: 24)
                    .overlay { Capsule().strokeBorder(color, lineWidth: 1) }
            }
        }
    }

    private var stateColors: (Color, Color) {
        switch task.state {
        case .backlog, .todo: (Palette.raised2, .secondary)
        case .doing: (Palette.accentSoft, Palette.accent)
        case .review: (Palette.ask, Palette.warn)
        case .done: (Palette.ok.opacity(0.15), Palette.ok)
        case .dropped: (Palette.raised2, .secondary)
        }
    }

    private func badge(ground: Color, ink: Color, bold: Bool, @ViewBuilder _ content: () -> some View) -> some View {
        content()
            .font(.caption.weight(bold ? .semibold : .regular))
            .foregroundStyle(ink)
            .padding(.horizontal, 9)
            .frame(height: 24)
            .background(ground, in: Capsule())
    }
}

/// A machine's goals not ended as trees: each goal with how far it is, then its tasks not ended in
/// the order to do them, then the goals under it, further in.
struct GoalTreeRows: View {
    let mid: String
    let nodes: [GoalNode]
    let progress: [Int64: GoalProgress]
    let agents: [String: Placed]
    let today: String
    var depth = 0

    var body: some View {
        ForEach(nodes, id: \.goal.id) { node in
            NavigationLink(value: GoalRoute(mid: mid, id: node.goal.id)) {
                HStack(spacing: 8) {
                    Text(verbatim: "G\(node.goal.id)").font(.caption.monospaced()).foregroundStyle(.secondary)
                    Text(verbatim: node.goal.title)
                        .font(.subheadline.weight(depth == 0 ? .semibold : .medium))
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    if let p = progress[node.goal.id] { Meter(progress: p) }
                }
                .padding(.leading, CGFloat(depth) * 16)
            }
            ForEach(node.tasks) { task in
                TaskRow(mid: mid, task: task, agents: agents, today: today)
                    .padding(.leading, CGFloat(depth + 1) * 16)
            }
            GoalTreeRows(mid: mid, nodes: node.children, progress: progress, agents: agents, today: today, depth: depth + 1)
        }
    }
}

/// A goal, opening its page: its title, when it is for, and how far it is.
struct GoalRow: View {
    let mid: String
    let goal: GoalEntry
    let progress: GoalProgress?

    var body: some View {
        NavigationLink(value: GoalRoute(mid: mid, id: goal.id)) {
            HStack(spacing: 10) {
                Image(systemName: "target").foregroundStyle(Palette.accent)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: goal.title).font(.subheadline.weight(.semibold)).lineLimit(2)
                    let when = [goal.period, goal.due].compactMap { $0 }.map { periodLabel($0) }
                    if !when.isEmpty {
                        Text(verbatim: when.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 8)
                if let progress { Meter(progress: progress) }
            }
        }
    }
}

/// A task's state as a ring: the backlog dashed, to do empty, doing and in review half full, done
/// full with a tick, dropped full with a cross. As web/src/features/task/task-bits.tsx `StateRing`.
struct StateRing: View {
    let state: TaskState
    var size: CGFloat = 13

    var body: some View {
        let color: Color = switch state {
        case .backlog, .todo, .dropped: .secondary
        case .doing: Palette.accent
        case .review: Palette.warn
        case .done: Palette.ok
        }
        ZStack {
            switch state {
            case .done, .dropped:
                Circle().fill(color)
                Image(systemName: state == .done ? "checkmark" : "xmark")
                    .font(.system(size: size * 0.5, weight: .bold))
                    .foregroundStyle(.white)
            case .doing, .review:
                Circle().strokeBorder(color, lineWidth: 1.5)
                HalfDisc().fill(color).padding(size * 0.11)
            case .backlog:
                Circle().strokeBorder(color, style: StrokeStyle(lineWidth: 1.5, dash: [2, 2.2]))
            case .todo:
                Circle().strokeBorder(color, lineWidth: 1.5)
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel(Text(stateName(state)))
    }
}

/// The right half of a disc: how far along a task under way is drawn.
private nonisolated struct HalfDisc: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let center = CGPoint(x: rect.midX, y: rect.midY)
        path.move(to: center)
        path.addArc(center: center, radius: min(rect.width, rect.height) / 2,
                    startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
        path.closeSubpath()
        return path
    }
}

/// P0 and P1; nothing for the rest.
struct PriorityChip: View {
    let priority: Priority?

    var body: some View {
        if let priority {
            let color = priority == .p0 ? Palette.danger : Palette.warn
            Text(verbatim: priority.rawValue)
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(color)
                .padding(.horizontal, 4)
                .padding(.vertical, 1)
                .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(color.opacity(0.6), lineWidth: 1) }
        }
    }
}

/// The role that follows a task, with the status of the agent running it, or that none does.
struct OwnerMark: View {
    let owner: String?
    let agent: Placed?

    var body: some View {
        if owner == USER {
            Text("Me")
        } else if let owner {
            HStack(spacing: 4) {
                RoleAvatar(name: owner, status: agent?.session.status ?? .unknown, size: 16)
                Text(verbatim: owner).lineLimit(1)
            }
        } else {
            Text("Unassigned")
        }
    }
}

/// How many of a goal's tasks are done, as a bar and a count.
struct Meter: View {
    let progress: GoalProgress

    var body: some View {
        HStack(spacing: 6) {
            Capsule()
                .fill(Palette.raised2)
                .frame(width: 40, height: 4)
                .overlay(alignment: .leading) {
                    Capsule().fill(Palette.ok)
                        .frame(width: progress.total > 0 ? 40 * CGFloat(progress.done) / CGFloat(progress.total) : 0)
                }
            Text(verbatim: "\(progress.done)/\(progress.total)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        }
    }
}

/// The path a `file:` link names.
func filePath(_ link: String) -> String? {
    guard case .file(let path)? = parseLink(link) else { return nil }
    return path
}

/// The deepest of machine `mid`'s projects that `path` is, or is in.
func projectHolding(_ projects: [Project], mid: String, path: String) -> Project? {
    projects
        .filter { $0.mid == mid && !$0.path.isEmpty && (path == $0.path || path.hasPrefix($0.path + "/")) }
        .max { $0.path.count < $1.path.count }
}

/// How a file is shown: from the deepest of the machine's projects holding it, else whole; and the
/// route to read it, while that project's machine is online.
func fileAt(_ projects: [Project], mid: String, path: String) -> (label: String, route: FileRoute?) {
    guard let project = projectHolding(projects, mid: mid, path: path), project.path != path else { return (path, nil) }
    let rel = String(path.dropFirst(project.path.count + 1))
    return (rel, project.online ? FileRoute(mid: mid, path: path, rel: rel, projectId: project.id) : nil)
}

/// A file a task or a message put out.
struct FileLabel: View {
    let text: String

    var body: some View {
        Label { Text(verbatim: text).font(.caption.monospaced()).lineLimit(2) } icon: {
            Image(systemName: "doc.text").foregroundStyle(Palette.accent)
        }
    }
}
