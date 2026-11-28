// What the Tasks pages share: a task's line and a goal's, the marks they carry, and what they are read
// from. As web/src/shell/mobile/tasks/parts.tsx.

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
    case .todo: "To do"
    case .doing: "Doing"
    case .done: "Done"
    case .dropped: "Dropped"
    }
}

/// A task, opening its page: its state, title, id, priority, who follows it, and `under` it.
struct TaskRow: View {
    let mid: String
    let task: TaskEntry
    /// The goal it is a piece of, and the machine where there are several.
    let under: String?
    let agents: [String: Placed]

    var body: some View {
        NavigationLink(value: TaskRoute(mid: mid, id: task.id)) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                StateRing(state: task.state).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: task.title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(task.state.ended ? .secondary : .primary)
                        .lineLimit(2)
                    HStack(spacing: 6) {
                        Text(verbatim: "T\(task.id)").font(.caption.monospaced())
                        PriorityChip(priority: task.priority)
                        OwnerMark(owner: task.owner, agent: task.owner.flatMap { agents[roleKey(mid, $0)] })
                        if let under { Text(verbatim: "· \(under)").lineLimit(1) }
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
            }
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

/// To do, hollow; doing, half full; done, full; dropped, full and grey.
struct StateRing: View {
    let state: TaskState

    var body: some View {
        let color: Color = switch state {
        case .todo: .secondary
        case .doing: Palette.accent
        case .done: Palette.ok
        case .dropped: .secondary
        }
        Circle()
            .fill(fill(color))
            .overlay { Circle().strokeBorder(color, lineWidth: 1.5) }
            .frame(width: 12, height: 12)
            .accessibilityHidden(true)
    }

    private func fill(_ color: Color) -> AnyShapeStyle {
        switch state {
        case .todo: AnyShapeStyle(.clear)
        case .doing:
            AnyShapeStyle(AngularGradient(
                stops: [.init(color: color, location: 0), .init(color: color, location: 0.5),
                        .init(color: .clear, location: 0.5), .init(color: .clear, location: 1)],
                center: .center, startAngle: .degrees(-90), endAngle: .degrees(270)))
        case .done, .dropped: AnyShapeStyle(color)
        }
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
        if let owner {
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
