// Picks the project whose files are browsed: those each machine lists, the machines online first, then
// those not listed but with agents in them; found by name or path. A project offline cannot be picked.
// As web/src/shell/mobile/project-sheet.tsx.

import IsbellKit
import SwiftUI

struct ProjectPicker: View {
    @Environment(SpaceStore.self) private var store
    let current: String?
    let pick: (String) -> Void
    @State private var query = ""

    var body: some View {
        let needle = query.trimmingCharacters(in: .whitespaces)
        let found = browsable(store.projects).filter {
            needle.isEmpty || $0.name.localizedCaseInsensitiveContains(needle) || $0.display.localizedCaseInsensitiveContains(needle)
        }
        let machines = store.space.machines
        PickSheet(title: "Switch project", prompt: "Find a project", query: $query, current: current,
                  empty: found.isEmpty) {
            ForEach(machines.filter(\.online) + machines.filter { !$0.online }) { entry in
                let theirs = found.filter { $0.mid == entry.id }
                let listed = theirs.filter(\.configured)
                let unlisted = Text("Not added to Isbell, with agents running")
                section(machine(entry), listed, needle)
                // Without its machine's section above it, the same path may be on several.
                section(listed.isEmpty ? Text("\(machine(entry)) · \(unlisted)") : unlisted,
                        theirs.filter { !$0.configured }, needle)
            }
        }
    }

    private func machine(_ entry: MachineEntry) -> Text {
        let dot = Text(Image(systemName: "circle.fill")).font(.system(size: 7)).baselineOffset(2)
            .foregroundStyle(entry.online ? Palette.ok : Palette.lineStrong)
        let name = Text(verbatim: entry.state.machine.name)
        return entry.online ? Text("\(dot) \(name)") : Text("\(dot) \(name) · \(Text("Offline"))")
    }

    @ViewBuilder private func section(_ title: Text, _ projects: [Project], _ needle: String) -> some View {
        if !projects.isEmpty {
            Section {
                ForEach(projects) { project in
                    PickRow(name: project.name, path: project.display, query: needle, current: project.id == current) {
                        pick(project.id)
                    }
                    .disabled(!project.online)
                    .id(project.id)
                }
            } header: { title }
        }
    }
}
