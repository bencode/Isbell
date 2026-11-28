// Picks the project a tab shows: those of each machine, the machines online first, searched by name
// or path. A project offline cannot be picked.

import IsbellKit
import SwiftUI

/// The projects a tab can show: those a machine lists, with a directory.
func pickable(_ projects: [Project]) -> [Project] {
    projects.filter { $0.configured && !$0.path.isEmpty }
}

/// The project `id` while it is listed, else the one online used last.
func pickedProject(_ projects: [Project], _ id: String?) -> Project? {
    let listed = pickable(projects)
    return listed.first { $0.id == id } ?? listed.first(where: \.online)
}

struct ProjectPicker: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let current: String?
    let pick: (String) -> Void
    @State private var query = ""

    var body: some View {
        let needle = query.trimmingCharacters(in: .whitespaces).lowercased()
        let found = pickable(store.projects).filter {
            needle.isEmpty || $0.name.lowercased().contains(needle) || $0.display.lowercased().contains(needle)
        }
        let machines = store.space.machines
        NavigationStack {
            List {
                Group {
                    ForEach(machines.filter(\.online) + machines.filter { !$0.online }) { entry in
                        let theirs = found.filter { $0.mid == entry.id }
                        if !theirs.isEmpty {
                            Section(entry.state.machine.name) { ForEach(theirs) { row($0) } }
                        }
                    }
                }
                .listRowBackground(Palette.raised)
            }
            .paletteList()
            .overlay {
                if found.isEmpty { ContentUnavailableView.search(text: query) }
            }
            .searchable(text: $query, prompt: Text("Find a project"))
            .navigationTitle("Projects")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func row(_ project: Project) -> some View {
        Button {
            pick(project.id)
            dismiss()
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(project.name).font(.subheadline.weight(.semibold))
                    Text(verbatim: project.display)
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                Spacer(minLength: 8)
                if project.id == current { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(!project.online)
    }
}
