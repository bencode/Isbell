// The tabs once joined: the agents at work, and the files of a project.

import SwiftUI

struct MainTabs: View {
    @Environment(SpaceStore.self) private var store

    var body: some View {
        TabView {
            Tab("Agents", systemImage: "person.2") { AgentsView() }
                .badge(store.lanes.asking.count)
            Tab("Files", systemImage: "folder") { FilesTab() }
        }
    }
}
