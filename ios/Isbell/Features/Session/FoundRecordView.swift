// A session that has ended, known only by its id, as a message names the one it came from: found in
// its project's records, the latest first, then month by month back, and shown as one picked from the
// project's history is. As the web's ended page, opened by id.

import IsbellKit
import SwiftUI

struct RecordRoute: Hashable {
    let mid: String
    /// A `Project.id`.
    let projectId: String
    let agent: String
    let id: String
}

struct FoundRecordView: View {
    @Environment(SpaceStore.self) private var store
    let route: RecordRoute
    /// Opens the session resumed, or found running, in this page's place.
    let resumed: (SessionRoute) -> Void
    @State private var found: Result<SessionRecord?, CallError>?

    var body: some View {
        Group {
            switch found {
            case nil:
                ProgressView("Finding the session…")
            case .success(let record?):
                EndedView(route: EndedRoute(mid: route.mid, projectId: route.projectId, record: record), resumed: resumed)
            case .success(nil):
                ContentUnavailableView("The session can't be found", systemImage: "questionmark.bubble",
                                       description: Text("Its project keeps no record of it."))
            case .failure(let error):
                ContentUnavailableView("The session can't be found", systemImage: "exclamationmark.triangle",
                                       description: Text(verbatim: error.msg))
            }
        }
        .toolbarVisibility(.hidden, for: .tabBar)
        .task(id: route) { found = await find() }
    }

    /// The record of the session, from the latest records, else the months back to the first.
    private func find() async -> Result<SessionRecord?, CallError> {
        let space = store.space
        guard let project = store.projects.first(where: { $0.id == route.projectId }),
              let roots = space.recorded[route.mid] else { return .success(nil) }
        let sources = recordSources(roots, path: project.path)
        let key = sessionKey(agent: route.agent, id: route.id)
        do throws(CallError) {
            let recent = try await readRecent(space.open, mid: route.mid, sources: sources)
            if let record = recent.records.first(where: { $0.key == key }) { return .success(record) }
            guard recent.full else { return .success(nil) }
            for month in try await listMonths(space.call, mid: route.mid, sources: sources) {
                let records = try await readMonth(space.open, mid: route.mid, sources: sources, month: month)
                if let record = records.first(where: { $0.key == key }) { return .success(record) }
            }
            return .success(nil)
        } catch {
            return .failure(error)
        }
    }
}
