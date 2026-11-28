// Picking one of the roles agents run now: each by its face and name, a lead marked so, its project,
// and its machine where there are several. The team a new agent joins and the role a task is handed to
// are both picked here, and what it is told shown. As web/src/shell/mobile/role-picker.tsx.

import IsbellKit
import SwiftUI

/// A role an agent runs, by `roleKey`; `members`, the running roles it leads.
struct RoleChoice: Identifiable {
    let key: String
    let name: String
    let placed: Placed
    let members: Int
    var id: String { key }
}

extension SpaceStore {
    /// The roles agents run now, on every machine: leads first, then by name.
    var runningChoices: [RoleChoice] {
        let running = roleAgents.compactMap { key, placed in space.roleOf(placed).map { (key, placed, $0) } }
        let leads = running.compactMap { _, placed, role in role.lead.map { roleKey(placed.session.mid, $0) } }
        return running
            .map { key, placed, role in
                RoleChoice(key: key, name: role.name, placed: placed, members: leads.filter { $0 == key }.count)
            }
            .sorted { a, b in
                (a.members > 0) != (b.members > 0)
                    ? a.members > 0
                    : a.name.localizedStandardCompare(b.name) == .orderedAscending
            }
    }
}

/// The rows of a list section to pick a role in, the one picked ticked.
struct RolePicker: View {
    let choices: [RoleChoice]
    /// The key of the one picked; nil for the row `none` names.
    @Binding var selection: String?
    /// A first row picking none, as "Don't join".
    var none: LocalizedStringKey? = nil
    /// Whether to say which machine each is on.
    let named: Bool
    /// Whether one asking the user is left out of the picking: what it is sent lands on its question.
    var notAsking = false

    var body: some View {
        if let none {
            Button { selection = nil } label: {
                HStack {
                    Text(none).foregroundStyle(.secondary)
                    Spacer()
                    if selection == nil { tick }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
        ForEach(choices) { choice in
            let asking = choice.placed.session.status == .blocked
            Button { selection = choice.key } label: { row(choice, asking: notAsking && asking) }
                .buttonStyle(.plain)
                .disabled(notAsking && asking)
        }
    }

    private var tick: some View { Image(systemName: "checkmark").foregroundStyle(.tint) }

    private func row(_ choice: RoleChoice, asking: Bool) -> some View {
        let place = [choice.placed.project.name, named ? choice.placed.project.machine : nil].compactMap(\.self)
            .joined(separator: " · ")
        return HStack(spacing: 10) {
            RoleAvatar(name: choice.name, status: choice.placed.session.status)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(verbatim: choice.name).font(.body.weight(.medium)).lineLimit(1)
                    if choice.members > 0 { LeadMark() }
                }
                Group {
                    if asking { Text("Asking you · \(place)") } else { Text(verbatim: place) }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }
            Spacer()
            if choice.key == selection { tick }
        }
        .opacity(asking ? 0.5 : 1)
        .contentShape(.rect)
    }
}

/// What a role will be told, word for word, under what `label` says of it.
struct SaidBox: View {
    let label: Text
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            label.font(.caption).foregroundStyle(.secondary)
            Text(verbatim: text)
                .font(.caption.monospaced())
                .foregroundStyle(.secondary)
                .textSelection(.enabled)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.raised, in: .rect(cornerRadius: 11))
    }
}
