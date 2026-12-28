// The menu `/` opens above the reply box: the agent's commands, then the skills it has. Picking one
// writes it, and sends nothing. As web/src/features/session/slash-menu.tsx.

import IsbellKit
import SwiftUI

struct SlashList: View {
    @Environment(SpaceStore.self) private var store
    let session: Session
    let project: String
    let text: String
    /// Given the words the box is left with.
    let pick: (String) -> Void

    var body: some View {
        let skills = skillsForProject(store.skillsState(mid: session.mid, projects: [project]).skills, project: project)
        let items = slashItems(session.kind, skills: skills, text: text)
        Group {
            if !items.isEmpty {
                ComposerMenu(key: text) {} rows: {
                    ForEach(items) { item in
                        ComposerMenuRow { pick(item.chosen) } content: { row(item) }
                    }
                } foot: {}
            }
        }
        // Asked for once a command's name is being typed, not before.
        .onAppear { if hasSlash(session.kind) { store.ensureSkills(mid: session.mid, projects: [project]) } }
    }

    @ViewBuilder private func row(_ item: SlashItem) -> some View {
        Text(verbatim: item.label).font(.footnote.monospaced()).layoutPriority(2)
        // Larger, what is said of it would leave no room for itself.
        Group {
            if let args = item.args {
                Text(LocalizedStringKey(args)).font(.caption.monospaced()).layoutPriority(1)
            }
            Group {
                if item.skill { Text(verbatim: item.hint) } else { Text(LocalizedStringKey(item.hint)) }
            }
            .font(.footnote)
        }
        .foregroundStyle(.secondary)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        Spacer(minLength: 0)
        if item.skill { Text(verbatim: "Skill").font(.caption2).foregroundStyle(.secondary).fixedSize() }
    }
}
