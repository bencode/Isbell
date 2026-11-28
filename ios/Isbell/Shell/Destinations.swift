// The pages a tab's stack opens over its root, the same in every tab: a session, a project's files,
// past sessions, and a task, a goal or a file a task or a message points to.

import SwiftUI

extension View {
    func sessionDestinations(path: Binding<NavigationPath>) -> some View {
        let resume = { (live: SessionRoute) in
            // Resumed, its live page takes the ended one's place.
            path.wrappedValue.removeLast()
            path.wrappedValue.append(live)
        }
        return navigationDestination(for: SessionRoute.self) { SessionView(route: $0) }
            .navigationDestination(for: FilesRoute.self) { FilesView(route: $0) }
            .navigationDestination(for: EndedRoute.self) { EndedView(route: $0, resumed: resume) }
            .navigationDestination(for: RecordRoute.self) { FoundRecordView(route: $0, resumed: resume) }
            .navigationDestination(for: SessionsRoute.self) { _ in
                SessionsView(open: { path.wrappedValue.append($0) }, resume: { path.wrappedValue.append($0) })
            }
            .navigationDestination(for: TaskRoute.self) { TaskPage(route: $0) }
            .navigationDestination(for: GoalRoute.self) { GoalPage(route: $0) }
            .navigationDestination(for: FileRoute.self) { FileView(route: $0) }
    }
}
