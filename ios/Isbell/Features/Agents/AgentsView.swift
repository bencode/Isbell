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
    /// The agent to scroll to, until there.
    @State private var jump: Ask?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let space = store.space
        let online = space.machines.filter(\.online).map { (id: $0.id, name: $0.state.machine.name) }
        let listing = agentListing(store.lanes, online: online, roleFor: { space.roleOf($0) },
                                   folds: Set(store.prefs.agentFolds))
        NavigationStack(path: $path) {
            ScrollViewReader { scroll in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        // In the page, not the subtitle, which drops its colors.
                        statusLine(online: online.count, listing).font(.footnote).foregroundStyle(.secondary)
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
                .onChange(of: jump) { if let jump { go(to: jump, scroll) } }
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

    /// The link while it is down, else how many machines are online and how many agents ask, which
    /// goes to the first of them.
    @ViewBuilder private func statusLine(online: Int, _ listing: AgentListing) -> some View {
        if let line = linkLine(store.space.status) {
            line
        } else {
            let dot = Text(verbatim: "● ").foregroundStyle(online > 0 ? Palette.ok : Palette.lineStrong)
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text("\(dot)\(Text("Machines online · \(online)"))")
                if let ask = listing.firstAsk {
                    Button {
                        store.prefs.openAgentFolds(ask.folds)
                        jump = ask
                    } label: {
                        Text("\(Text(verbatim: " · "))\(Text("\(listing.asking) asking you"))")
                            .fontWeight(.semibold)
                            .foregroundStyle(Palette.warn)
                            // A finger's size, in a line that stays as low as its words.
                            .padding(.vertical, 14)
                            .padding(.trailing, 12)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .padding(.vertical, -14)
                }
            }
        }
    }

    /// Its machine first: a row in a card not drawn yet cannot be scrolled to.
    private func go(to ask: Ask, _ scroll: ScrollViewProxy) {
        scroll.scrollTo(ask.mid, anchor: .top)
        Task {
            withAnimation(reduceMotion ? nil : .default) { scroll.scrollTo(ask.key, anchor: .center) }
            jump = nil
        }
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

    private struct Row {
        let named: Named
        var team: TeamFold? = nil
        var led = false
    }

    /// In one ForEach for the whole card: with one in each team too, `scrollTo` does not find the rows.
    private var rows: [Row] {
        machine.blocks.flatMap { block in
            (block.lead.map { [Row(named: $0, team: fold(block))] } ?? [])
                + (block.shut ? [] : block.members.map { Row(named: $0, led: block.lead != nil) })
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.named.id) { i, row in
                let named = row.named
                AgentRow(placed: named.placed, role: named.role,
                         doing: named.role.flatMap { doingFor(store.space.goals[machine.mid], role: $0) },
                         reportsTo: reportsTo[named.id], team: row.team, led: row.led, rule: i > 0)
                    .id(named.id)
            }
        }
        .background(Palette.raised, in: .rect(cornerRadius: 14))
        .clipShape(.rect(cornerRadius: 14))
    }

    /// A team's fold, on its lead, while it leads others and has a role to keep the fold by.
    private func fold(_ block: ListedBlock) -> TeamFold? {
        guard let key = block.foldKey, !block.members.isEmpty else { return nil }
        return TeamFold(count: block.members.count, open: !block.shut,
                        asking: block.shut && block.members.contains { $0.placed.session.status == .blocked },
                        toggle: { store.prefs.toggleAgentFold(key) })
    }
}
