// The tabs once joined: the agents at work, the tasks toward the user's goals, what agents tell the
// user, and the files of a project.

import IsbellKit
import SwiftUI

struct MainTabs: View {
    @Environment(SpaceStore.self) private var store

    var body: some View {
        TabView {
            Tab("Agents", systemImage: "person.2") { AgentsView() }
            Tab("Tasks", systemImage: "checklist") { TasksView() }
            Tab("Inbox", systemImage: "tray") { InboxView() }
                .badge(store.posted.filter { asksYou($0.message) }.count)
            Tab("Files", systemImage: "folder") { FilesTab() }
        }
    }
}
