// The sessions of a project, those running and those that ended, behind ⋯: the project looked at
// last, or another picked.

import IsbellKit
import SwiftUI

struct SessionsRoute: Hashable {}

struct SessionsView: View {
    @Environment(SpaceStore.self) private var store
    let open: (SessionRoute) -> Void
    let resume: (EndedRoute) -> Void
    @State private var picking = false

    var body: some View {
        let project = pickedProject(store.projects, store.prefs.sessionsProject)
        Group {
            if let project {
                // Its own page for each project: what was searched and read there stays with it.
                ProjectView(id: project.id, open: open, resume: resume).id(project.id)
            } else {
                ContentUnavailableView("No projects yet", systemImage: "folder")
                    .navigationTitle("Past sessions")
                    .toolbarVisibility(.hidden, for: .tabBar)
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Switch project", systemImage: "arrow.left.arrow.right") { picking = true }
            }
        }
        .sheet(isPresented: $picking) { ProjectPicker(current: project?.id) { store.prefs.sessionsProject = $0 } }
    }
}
