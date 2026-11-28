// The pages a tab's stack opens over its root, the same in every tab.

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
            .navigationDestination(for: SessionsRoute.self) { _ in
                SessionsView(open: { path.wrappedValue.append($0) }, resume: { path.wrappedValue.append($0) })
            }
    }
}
