// The first tab: the agents running on every machine online, under their machine, each called by
// the role it took, each keeping its place whatever it does, each team together, and a new one
// started from it. Over them, how many stand in each state; a tap on one lists those alone.
// Reconnecting, the list stays as it was. As a computer's right column and the Agents tab of
// web/src/shell/mobile/home.tsx: the same list, in a phone's cards.

import IsbellKit
import SwiftUI

struct AgentsView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var creating = false
    /// The state whose agents alone are listed; none lists all, as when the app is opened.
    @State private var lane: Lane?

    var body: some View {
        let space = store.space
        let online = space.machines.filter(\.online).map { (id: $0.id, name: $0.state.machine.name) }
        let listing = agentListing(store.lanes, online: online, roleFor: { space.roleOf($0) },
                                   folds: Set(store.prefs.agentFolds), only: lane)
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    // In the page, not the subtitle, which drops its colors.
                    if let line = linkLine(store.space.status) { line.font(.footnote) }
                    if !listing.counts.isEmpty { LaneFilters(counts: listing.counts, lane: $lane) }
                    ForEach(listing.machines) { machine in
                        if listing.named { MachineHeading(machine: machine, folds: lane == nil) }
                        if !machine.shut {
                            MachineCard(machine: machine, reportsTo: listing.reportsTo)
                        }
                    }
                    if !listing.counts.isEmpty && listing.machines.isEmpty {
                        Text("Nothing right now.").font(.subheadline).foregroundStyle(.secondary).padding(.horizontal, 4)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .background(Palette.bg)
            .sessionActions()
            .overlay { placeholder(listing) }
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

    @ViewBuilder private func placeholder(_ listing: AgentListing) -> some View {
        if !store.space.loaded {
            ProgressView("Connecting…")
        } else if store.space.machines.isEmpty {
            ContentUnavailableView(
                "No machines in this space yet", systemImage: "desktopcomputer",
                description: Text("Run `isbell gateway` on a machine to bring it here."))
        } else if !store.space.machines.contains(where: \.online) {
            ContentUnavailableView(
                "No computer is online", systemImage: "desktopcomputer",
                description: Text("Once one with Isbell is on and connected, its agents show here."))
        } else if listing.counts.isEmpty {
            ContentUnavailableView(
                "No sessions running", systemImage: "moon.zzz",
                description: Text("The sessions your agents run on your machines show up here."))
        }
    }
}

/// What a page says of the relay link while it is down; nil while it is up.
func linkLine(_ status: ConnStatus) -> Text? {
    switch status {
    case .connecting: Text("Connecting…").foregroundStyle(Palette.warn)
    case .reconnecting: Text("Reconnecting…").foregroundStyle(Palette.warn)
    case .open: nil
    }
}

/// A machine's name over its card, folding it away, saying while it is how many of it ask and work.
private struct MachineHeading: View {
    @Environment(SpaceStore.self) private var store
    let machine: ListedMachine
    /// Not while one state's agents alone are listed.
    let folds: Bool

    var body: some View {
        if folds {
            Button {
                withAnimation { store.prefs.toggleAgentFold("machine:\(machine.mid)") }
            } label: {
                label
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
        } else {
            label.accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader).padding(.top, 4)
        }
    }

    private var label: some View {
        HStack(spacing: 4) {
            if folds {
                Image(systemName: machine.shut ? "chevron.right" : "chevron.down").font(.system(size: 11, weight: .semibold))
            }
            Text(verbatim: machine.name)
            Text(verbatim: "· \(machine.keys.count)").fontWeight(.medium).monospaced().layoutPriority(1)
            if machine.shut {
                state("Waiting", machine.asking, Palette.warn)
                state("Running", machine.running, Palette.accent)
            }
        }
        .lineLimit(1)
        .font(.system(size: 12.5, weight: .semibold))
        .foregroundStyle(.secondary)
        .padding(.horizontal, 4)
        .frame(minHeight: 32)
        .contentShape(.rect)
    }

    @ViewBuilder private func state(_ name: LocalizedStringKey, _ count: Int, _ color: Color) -> some View {
        if count > 0 {
            HStack(spacing: 4) {
                Circle().fill(color).frame(width: 7, height: 7)
                Text("\(Text(name)) \(Text(verbatim: "\(count)"))").foregroundStyle(color)
            }
            .padding(.leading, 4)
            .layoutPriority(1)
        }
    }
}

/// A machine's agents in a card, team by team: a lead, then those it leads unless folded away.
private struct MachineCard: View {
    @Environment(SpaceStore.self) private var store
    let machine: ListedMachine
    let reportsTo: [String: String]

    /// All but the card's first have a line above.
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(machine.blocks.enumerated()), id: \.element.id) { i, block in
                let led = block.lead != nil
                if let lead = block.lead { row(lead, team: fold(block), rule: i > 0) }
                ForEach(Array((block.shut ? [] : block.squads).enumerated()), id: \.element[0].id) { j, squad in
                    if squad.count == 1 {
                        row(squad[0], led: led, rule: led || i > 0 || j > 0)
                    } else {
                        ground(squad, led: led)
                    }
                }
            }
        }
        .background(Palette.raised, in: .rect(cornerRadius: 14))
        .clipShape(.rect(cornerRadius: 14))
    }

    /// A lead under the team's and those below it, on a ground of their own.
    private func ground(_ squad: [Named], led: Bool) -> some View {
        VStack(spacing: 0) {
            ForEach(squad) { row($0, squad: $0.id == squad[0].id ? .lead : .member) }
        }
        .background(Palette.raised2)
        .clipShape(.rect(cornerRadius: 10))
        .padding(EdgeInsets(top: 2, leading: led ? 34 : 4, bottom: 6, trailing: 6))
        .overlay(alignment: .leading) {
            if led { Rectangle().fill(Palette.lineStrong).frame(width: 1).padding(.leading, 27) }
        }
    }

    private func row(_ named: Named, team: TeamFold? = nil, led: Bool = false, squad: AgentRow.Squad? = nil,
                     rule: Bool = false) -> some View {
        AgentRow(placed: named.placed, role: named.role,
                 doing: named.role.flatMap { doingFor(store.space.goals[machine.mid], role: $0) },
                 reportsTo: reportsTo[named.id], team: team, led: led, squad: squad, rule: rule)
    }

    /// A team's fold, on its lead, while it leads others and has a role to keep the fold by.
    private func fold(_ block: ListedBlock) -> TeamFold? {
        guard let key = block.foldKey, !block.members.isEmpty else { return nil }
        let hidden = block.shut ? block.members.map(\.placed.session.status) : []
        // Not beside a lead that asks: its row has no room to spare.
        let asks = block.lead?.placed.session.status == .blocked
        return TeamFold(count: block.members.count, open: !block.shut, asking: hidden.contains(.blocked),
                        running: asks ? 0 : hidden.count { $0 == .working },
                        toggle: { store.prefs.toggleAgentFold(key) })
    }
}
