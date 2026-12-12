// What happened to a task, the latest first, in days: a state and an owner change made together
// show on one line, a note in full. The latest seven show; the rest, or the notes only, on asking.
// As web/src/features/task/timeline.tsx.

import IsbellKit
import SwiftUI

struct TaskTimeline: View {
    @Environment(SpaceStore.self) private var store
    let mid: String
    let detail: TaskDetail

    @State private var notesOnly = false
    @State private var all = false

    private static let shown = 7
    /// Fields short enough to show what they were and became.
    private static let short: Set<String> = ["title", "due", "priority", "goal", "project", "link"]

    var body: some View {
        let merged = mergeActivity(detail.activity)
        if !merged.isEmpty {
            let picked = notesOnly ? merged.filter { $0.items.contains { $0.kind == .note } } : merged
            let listed = notesOnly || all ? picked : Array(picked.prefix(Self.shown))
            Section {
                if notesOnly && picked.isEmpty {
                    Text("No notes yet.").font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(byDay(listed), id: \.day) { day in
                    dayLabel(day.day).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                    ForEach(day.entries, id: \.key) { linked($0) }
                }
                if !notesOnly && !all && picked.count > Self.shown {
                    Button("Show \(picked.count - Self.shown) earlier") { all = true }.font(.footnote)
                }
            } header: {
                HStack {
                    Text("Activity · \(merged.count)")
                    Spacer()
                    Button("Notes only") { notesOnly.toggle() }
                        .font(.caption)
                        .buttonStyle(.borderless)
                        .foregroundStyle(notesOnly ? .primary : Palette.accent)
                }
            }
        }
    }

    /// An entry, opening the session it was done in where that can be found.
    @ViewBuilder
    private func linked(_ entry: ActivityEntry) -> some View {
        if let id = entry.session, let s = detail.sessions.first(where: { $0.id == id }) {
            if let live = store.runningSession(mid: mid, agent: s.agent, id: s.id) {
                NavigationLink(value: SessionRoute(mid: live.session.mid, paneId: live.session.paneId)) { row(entry, linked: true) }
            } else if let project = projectHolding(store.projects, mid: mid, path: s.dir) {
                NavigationLink(value: RecordRoute(mid: mid, projectId: project.id, agent: s.agent, id: s.id)) {
                    row(entry, linked: true)
                }
            } else {
                row(entry, linked: false)
            }
        } else {
            row(entry, linked: false)
        }
    }

    private func row(_ entry: ActivityEntry, linked: Bool) -> some View {
        let note = entry.items.first { $0.kind == .note }
        let parts = entry.items.filter { $0.kind != .note }.map(part)
        return HStack(alignment: .top, spacing: 8) {
            icon(entry).frame(width: 16, height: 18)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(verbatim: who(entry.by)).fontWeight(.medium)
                    if let first = parts.first {
                        parts.dropFirst().reduce(first) { Text("\($0) · \($1)") }.foregroundStyle(.secondary)
                    } else if note != nil {
                        Text("Note").foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 4)
                    if linked { Text("Session ↗").font(.caption).foregroundStyle(Palette.accent) }
                    Text(clock(entry.at)).font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
                }
                .font(.footnote)
                if let text = note?.text {
                    Text(verbatim: text)
                        .font(.footnote)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Palette.raised2, in: RoundedRectangle(cornerRadius: 7))
                }
            }
        }
    }

    @ViewBuilder
    private func icon(_ entry: ActivityEntry) -> some View {
        if let state = entry.items.last(where: { $0.kind == .state })?.to.flatMap(TaskState.init) {
            StateRing(state: state, size: 14)
        } else {
            let symbol = switch entry.items.first?.kind {
            case .note: "text.bubble"
            case .owner: "person"
            case .change: "pencil"
            default: "plus"
            }
            Image(systemName: symbol).font(.caption).foregroundStyle(.secondary)
        }
    }

    private func part(_ a: Activity) -> Text {
        switch a.kind {
        case .created: return Text("Created")
        case .state:
            return Text("\(stateText(a.from)) → \(stateText(a.to))")
        case .owner:
            if let to = a.to, to == a.by { return Text("Claimed it") }
            return Text("Owner \(who(a.from)) → \(who(a.to))")
        case .change:
            let field = fieldName(a.field)
            guard let name = a.field, Self.short.contains(name) else { return Text("Changed \(field)") }
            let shown = { (v: String?) in v.map { name == "due" ? periodLabel($0) : $0 } ?? "—" }
            let from = a.from == nil ? Text(verbatim: "—") : Text(verbatim: shown(a.from)).strikethrough()
            return Text("\(field) \(from) → \(shown(a.to))")
        case .note: return Text("Note")
        }
    }

    private func stateText(_ value: String?) -> Text {
        if let state = value.flatMap(TaskState.init) { return Text(stateName(state)) }
        return Text(verbatim: value ?? "—")
    }

    private func fieldName(_ field: String?) -> String {
        switch field {
        case "title": String(localized: "Title")
        case "due": String(localized: "Due date")
        case "priority": String(localized: "Priority")
        case "goal": String(localized: "Goal")
        case "project": String(localized: "Project")
        case "link": String(localized: "Link")
        case "text": String(localized: "Notes")
        case "outcome": String(localized: "Done when")
        default: field ?? ""
        }
    }

    private func who(_ name: String?) -> String {
        guard let name else { return "—" }
        return name == USER ? String(localized: "You") : name
    }

    private func dayLabel(_ day: Date) -> Text {
        let calendar = Calendar.current
        if calendar.isDateInToday(day) { return Text("Today") }
        if calendar.isDateInYesterday(day) { return Text("Yesterday") }
        let sameYear = calendar.component(.year, from: day) == calendar.component(.year, from: .now)
        return Text(verbatim: sameYear ? day.formatted(.dateTime.month(.wide).day())
            : day.formatted(.dateTime.year().month(.wide).day()))
    }

    private func clock(_ ms: Int64) -> String {
        Date(timeIntervalSince1970: Double(ms) / 1000).formatted(.dateTime.hour().minute())
    }
}

private extension ActivityEntry {
    /// Who did what when: stays the same as newer entries come in above it.
    var key: String { "\(at)/\(by)/\(items.map(\.kind.rawValue).joined(separator: ","))" }
}
