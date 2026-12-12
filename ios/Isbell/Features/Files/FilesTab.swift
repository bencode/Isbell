// The Files tab: the files of the project looked at last, or of the one online used last, and
// another picked from the top.

import IsbellKit
import SwiftUI

struct FilesTab: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var picking = false

    var body: some View {
        let project = pickedProject(store.projects, store.prefs.filesProject)
        NavigationStack(path: $path) {
            Group {
                if let project {
                    // Each project from its own default root.
                    FilesView(route: FilesRoute(projectId: project.id), asTab: true).id(project.id)
                } else if !store.space.loaded {
                    ProgressView("Connecting…").navigationTitle("Files")
                } else {
                    ContentUnavailableView("No projects yet", systemImage: "folder").navigationTitle("Files")
                }
            }
            .toolbarTitleDisplayMode(.inlineLarge)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Switch project", systemImage: "arrow.left.arrow.right") { picking = true }
                }
            }
            .moreMenu()
            .sessionDestinations(path: $path)
            .sheet(isPresented: $picking) { ProjectPicker(current: project?.id) { store.prefs.filesProject = $0 } }
        }
    }
}
