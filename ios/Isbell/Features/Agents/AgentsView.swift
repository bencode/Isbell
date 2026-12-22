// The first tab: the agents running on every machine online, under their machine, each called by
// the role it took, each keeping its place whatever it does, each team together, and a new one
// started from it.
// Reconnecting, the list stays as it was. As a computer's right column and the Agents tab of
// web/src/shell/mobile/home.tsx: the same list, in a phone's cards.

import IsbellKit
import SwiftUI

struct AgentsView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var creating = false

    var body: some View {
        let space = store.space
        let online = space.machines.filter(\.online).map { (id: $0.id, name: $0.state.machine.name) }
        let listing = agentListing(store.lanes, online: online, roleFor: { space.roleOf($0) },
                                   folds: Set(store.prefs.agentFolds))
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    // In the page, not the subtitle, which drops its colors.
                    statusLine(online: online.count, asking: listing.asking).font(.footnote).foregroundStyle(.secondary)
                    ForEach(listing.machines) { machine in
                        if listing.named { MachineHeading(machine: machine) }
                        if !machine.shut {
                            MachineCard(machine: machine, reportsTo: listing.reportsTo)
                        }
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
        } else if listing.machines.isEmpty {
            ContentUnavailableView(
                "No sessions running", systemImage: "moon.zzz",
                description: Text("The sessions your agents run on your machines show up here."))
        }
    }

    /// The link while it is down, else how many machines are online and how many agents ask.
    private func statusLine(online: Int, asking: Int) -> Text {
        if let line = linkLine(store.space.status) { return line }
        let dot = Text(verbatim: "● ").foregroundStyle(online > 0 ? Palette.ok : Palette.lineStrong)
        let machines = Text("Machines online · \(online)")
        guard asking > 0 else { return Text("\(dot)\(machines)") }
        return Text("\(dot)\(machines)\(Text(verbatim: " · "))\(Text("\(asking) asking you").foregroundStyle(Palette.warn))")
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

/// A machine's name over its card, folding it away, saying while it is how many of it ask.
private struct MachineHeading: View {
    @Environment(SpaceStore.self) private var store
    let machine: ListedMachine

    var body: some View {
        Button {
            withAnimation { store.prefs.toggleAgentFold("machine:\(machine.mid)") }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: machine.shut ? "chevron.right" : "chevron.down").font(.system(size: 11, weight: .semibold))
                Text(verbatim: machine.name).lineLimit(1)
                Text(verbatim: "· \(machine.keys.count)").fontWeight(.medium).monospaced()
                if machine.shut && machine.asking > 0 {
                    Text("\(machine.asking) asking").foregroundStyle(Palette.warn)
                }
            }
            .font(.system(size: 12.5, weight: .semibold))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 4)
            .frame(minHeight: 32)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .padding(.top, 4)
    }
}

/// A machine's agents in a card, team by team: a lead, then those it leads unless folded away.
private struct MachineCard: View {
    @Environment(SpaceStore.self) private var store
    let machine: ListedMachine
    let reportsTo: [String: String]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(machine.blocks.enumerated()), id: \.element.id) { i, block in
                if let lead = block.lead {
                    row(lead, team: fold(block), lead: !block.members.isEmpty, rule: i > 0)
                }
                if !block.shut {
                    ForEach(Array(block.members.enumerated()), id: \.element.id) { j, member in
                        row(member, led: block.lead != nil, rule: block.lead != nil || i > 0 || j > 0)
                    }
                }
            }
        }
        .background(Palette.raised, in: .rect(cornerRadius: 14))
        .clipShape(.rect(cornerRadius: 14))
    }

    private func row(_ named: Named, team: TeamFold? = nil, lead: Bool = false, led: Bool = false,
                     rule: Bool) -> some View {
        AgentRow(placed: named.placed, role: named.role,
                 doing: named.role.flatMap { doingFor(store.space.goals[machine.mid], role: $0) },
                 reportsTo: reportsTo[named.id], team: team, lead: lead, led: led, rule: rule)
    }

    /// A team's fold, on its lead, while it leads others and has a role to keep the fold by.
    private func fold(_ block: ListedBlock) -> TeamFold? {
        guard let key = block.foldKey, !block.members.isEmpty else { return nil }
        return TeamFold(count: block.members.count, open: !block.shut,
                        asking: block.shut && block.members.contains { $0.placed.session.status == .blocked },
                        toggle: { store.prefs.toggleAgentFold(key) })
    }
}
