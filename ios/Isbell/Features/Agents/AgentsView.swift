// The first tab: the agents of every machine online, called by the roles they took, each team
// together under the most urgent lane of any in it, and a new one started from it. Reconnecting, the
// list stays as it was. As the Agents tab of web/src/shell/mobile/home.tsx.

import IsbellKit
import SwiftUI

struct AgentsView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var creating = false

    var body: some View {
        let space = store.space
        let board = agentBoard(store.lanes, roleFor: { space.roleOf($0) }, now: UInt64(Date.now.timeIntervalSince1970 * 1000))
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    // In the page, not the subtitle, which drops its colors.
                    statusLine.font(.footnote).foregroundStyle(.secondary)
                    ForEach(board.sections) { section in
                        LaneHeader(title: title(section.lane), count: section.count,
                                   color: section.lane == .asking ? Palette.warn : nil)
                        ForEach(section.blocks) { block in
                            // A team keeps to one lane, so its lead is here; were it not, each of the
                            // others stands alone.
                            if let lead = block.lead {
                                SessionCard(placed: lead.placed, place: placedWhere(lead.placed), role: lead.role,
                                            members: block.members)
                            } else {
                                ForEach(block.members) {
                                    SessionCard(placed: $0.placed, place: placedWhere($0.placed), role: $0.role)
                                }
                            }
                        }
                    }
                    if !board.recent.isEmpty || !board.stale.isEmpty {
                        StandingLane(recent: board.recent, stale: board.stale)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .background(Palette.bg)
            .sessionActions()
            .overlay { placeholder(board) }
            .navigationTitle("Agents")
            .toolbarTitleDisplayMode(.inlineLarge)
            .sessionDestinations(path: $path)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New agent", systemImage: "plus") { creating = true }.disabled(!store.space.loaded)
                }
            }
            .moreMenu()
            .sheet(isPresented: $creating) { NewSessionSheet { path.append($0) } }
        }
    }

    private func title(_ lane: Lane) -> LocalizedStringKey {
        switch lane {
        case .asking: "Asking you"
        case .running: "Working"
        case .finished: "Just finished"
        case .standing: "Standing by"
        }
    }

    @ViewBuilder private func placeholder(_ board: AgentBoard) -> some View {
        if !store.space.loaded {
            ProgressView("Connecting…")
        } else if store.space.machines.isEmpty {
            ContentUnavailableView(
                "No machines in this space yet", systemImage: "desktopcomputer",
                description: Text("Run `isbell gateway` on a machine to bring it here."))
        } else if board.sections.isEmpty && board.recent.isEmpty && board.stale.isEmpty {
            ContentUnavailableView(
                "No sessions running", systemImage: "moon.zzz",
                description: Text("The sessions your agents run on your machines show up here."))
        }
    }

    private var statusLine: Text {
        linkLine(store.space.status)
            ?? Text("\(Text(verbatim: "● ").foregroundStyle(Palette.ok))\(Text("\(store.space.machines.filter(\.online).count) machines online"))")
    }
}

/// What a page says of the relay link while it is down; nil while it is up.
func linkLine(_ status: ConnStatus) -> Text? {
    switch status {
    case .connecting: Text("Connecting…").foregroundStyle(Palette.warn)
    case .reconnecting: Text("Reconnecting…").foregroundStyle(Palette.warn)
    case .open, .rejected: nil
    }
}

struct LaneHeader: View {
    let title: LocalizedStringKey
    let count: Int
    var color: Color? = nil

    var body: some View {
        HStack(spacing: 6) {
            Text(title)
            Text(verbatim: "· \(count)").fontWeight(.regular)
        }
        .foregroundStyle(color.map(AnyShapeStyle.init) ?? AnyShapeStyle(.secondary))
        .font(.subheadline.weight(.semibold))
        .padding(.top, 12)
    }
}

/// The agents standing by, folded into a line until opened: those still for a day put after the rest.
private struct StandingLane: View {
    @Environment(SpaceStore.self) private var store
    let recent: [Named]
    let stale: [Named]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation { store.prefs.idleOpen.toggle() }
            } label: {
                HStack(spacing: 6) {
                    if !recent.isEmpty { LaneHeader(title: "Standing by", count: recent.count) }
                    if !recent.isEmpty && !stale.isEmpty {
                        Text(verbatim: "·").font(.subheadline).foregroundStyle(.tertiary).padding(.top, 12)
                    }
                    if !stale.isEmpty { LaneHeader(title: "Inactive", count: stale.count) }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.tertiary)
                        .rotationEffect(.degrees(store.prefs.idleOpen ? 90 : 0))
                        .padding(.top, 12)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            if store.prefs.idleOpen {
                ForEach(recent + stale) { StandingRow(placed: $0.placed, role: $0.role) }
            }
        }
    }
}
