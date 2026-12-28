// The Files tab: the files of the project browsed last, wherever that was, or at first of the one
// last active.

import IsbellKit
import SwiftUI

struct FilesTab: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()

    var body: some View {
        let project = store.projects.first { $0.id == store.prefs.filesProject && !$0.path.isEmpty }
            ?? latestOnline(browsable(store.projects))
        NavigationStack(path: $path) {
            Group {
                if let project {
                    FilesBrowser(projectId: project.id, asTab: true) { store.prefs.filesProject = $0 }.id(project.id)
                } else if !store.space.loaded {
                    ProgressView("Connecting…").navigationTitle("Files")
                } else {
                    ContentUnavailableView("No projects yet", systemImage: "folder").navigationTitle("Files")
                }
            }
            .toolbarTitleDisplayMode(.inlineLarge)
            .moreMenu()
            .sessionDestinations(path: $path)
        }
    }
}
