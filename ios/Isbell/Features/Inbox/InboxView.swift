// The Inbox tab: what agents told the user, every machine's as one list, the latest active first.
// What asks the user, or warns, comes first, and is counted on the tab; an agent changing its kind
// settles it. Read only. As web/src/shell/mobile/inbox/inbox.tsx.

import IsbellKit
import SwiftUI

extension SpaceStore {
    /// The messages of the machines online, as one list, the latest active first.
    var posted: [Posted] {
        feed(space.machines.filter(\.online).compactMap { entry in
            space.messages[entry.id].map { (mid: entry.id, book: $0) }
        })
    }
}

struct InboxView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()

    var body: some View {
        let posted = store.posted
        let forYou = posted.filter { asksYou($0.message) }
        let recent = posted.filter { !asksYou($0.message) }
        // The machine is said only where messages come from several.
        let named = Set(posted.map(\.mid)).count > 1
        NavigationStack(path: $path) {
            List {
                // Each one asking is a card of its own.
                ForEach(Array(forYou.enumerated()), id: \.element.id) { i, p in
                    Section {
                        line(p, named: named)
                            .listRowBackground(p.message.kind == .ask ? Palette.ask : Palette.raised)
                    } header: {
                        if i == 0 { Text("For you · \(forYou.count)").foregroundStyle(Palette.warn) }
                    }
                }
                if !recent.isEmpty {
                    Section("Recent · \(recent.count)") {
                        ForEach(recent) { line($0, named: named) }
                    }
                    .listRowBackground(Palette.raised)
                }
            }
            .paletteList()
            .listSectionSpacing(.compact)
            .refreshable { await store.space.refreshBooks() }
            .overlay {
                if !store.space.loaded {
                    ProgressView("Connecting…")
                } else if posted.isEmpty {
                    ContentUnavailableView(
                        "No messages yet", systemImage: "tray",
                        description: Text("Agents send them with `isbell message send`."))
                }
            }
            .navigationTitle("Inbox")
            .toolbarTitleDisplayMode(.inlineLarge)
            .sessionDestinations(path: $path)
            .moreMenu()
        }
    }

    /// In a stack of its own, which tells the list it is one row: else the list makes every message,
    /// seen or not, to count its rows, again at each refresh.
    private func line(_ posted: Posted, named: Bool) -> some View {
        VStack(alignment: .leading) { MessageRow(posted: posted, named: named, path: $path) }
    }
}
