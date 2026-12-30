// An agent on the Agents tab, as a computer's right column has it in two lines, a finger's size: its
// face with where it stands at its corner, its name and its label, else the task it does, over
// where it runs, the role it reports to and the tool it runs. On the right, how long it has stood as it
// does; one that asks stands out and can be answered in its terminal; a lead folds its team. The row
// opens its session. Rows sit in their machine's card, a line between them.
// As web/src/shell/mobile/agent-row.tsx and features/session/agent-line.tsx.

import IsbellKit
import SwiftUI
import os

/// The team a lead leads: how many are in it, whether they show, whether one hidden asks, and how many
/// hidden work, 0 where that is not said.
struct TeamFold {
    let count: Int
    let open: Bool
    let asking: Bool
    let running: Int
    let toggle: () -> Void
}

struct AgentRow: View {
    @Environment(SpaceStore.self) private var store
    /// Its terminal opens from the list, which stays as the row goes once answered.
    @Environment(SessionActions.self) private var actions
    let placed: Placed
    var role: String? = nil
    /// What its role does, by the tasks it follows.
    var doing: Doing? = nil
    /// The role it reports to, where that is not its team's lead, listed too.
    var reportsTo: String? = nil
    var team: TeamFold? = nil
    /// Led by the row above it: set in under its lead's face, on the line down from it.
    var led = false
    /// In a squad, on its ground: its lead, or one set in under that.
    var squad: Squad? = nil
    /// A line above it, from its face on: every row of a card but its first.
    var rule = false
    @State private var read: NoteRead?

    enum Squad { case lead, member }

    private struct NoteRead {
        let since: UInt64
        let note: AgentNote
    }

    /// A note is read again when the status changes, and what was read under one is not shown under the next.
    private struct NoteKey: Hashable {
        let id: String
        let status: AgentStatus
        let since: UInt64
    }

    private var session: Session { placed.session }
    private var blocked: Bool { session.status == .blocked }
    private var working: Bool { session.status == .working }
    /// With no role and no title, what it was asked names it.
    private var untitled: Bool { role == nil && session.title == nil }
    /// A step darker on a squad's ground, to stay readable.
    private var faint: HierarchicalShapeStyle { squad == nil ? .tertiary : .secondary }
    private var note: AgentNote? { read?.since == session.statusSince ? read?.note : nil }
    private var name: String { role ?? session.title ?? note?.asked ?? session.name }
    /// As web/src/model/projects.ts `laneStatus`: one finished and seen stands by.
    private var status: AgentStatus { session.status == .done && !session.unread ? .idle : session.status }

    var body: some View {
        HStack(spacing: 8) {
            NavigationLink(value: SessionRoute(mid: session.mid, paneId: session.paneId)) { main }
                .buttonStyle(.plain)
                .contextMenu { SessionMenu(placed: placed) }
            if blocked {
                Button { actions.terminal = placed } label: {
                    Label("Answer", systemImage: "apple.terminal")
                        .font(.subheadline.weight(.semibold))
                        .labelStyle(.titleAndIcon)
                        .padding(.horizontal, 14)
                        .frame(height: 40)
                        .background(Palette.raised, in: .rect(cornerRadius: 10))
                        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.askLine, lineWidth: 1) }
                }
                .buttonStyle(.plain)
            }
            if let team { TeamToggle(team: team) }
        }
        .padding(.trailing, squad == nil ? 12 : 6)
        .frame(minHeight: squad == .member ? 50 : 56)
        .background(blocked ? Palette.ask : .clear)
        .overlay(alignment: .topLeading) {
            if led { Rectangle().fill(Palette.lineStrong).frame(width: 1).frame(maxHeight: .infinity).padding(.leading, 27) }
        }
        .overlay(alignment: .top) {
            if rule { Rectangle().fill(Palette.line).frame(height: 0.5).padding(.leading, led ? 82 : 52) }
        }
        .task(id: NoteKey(id: session.id, status: session.status, since: session.statusSince)) {
            if untitled || working { await readNotes() }
        }
    }

    private var main: some View {
        HStack(spacing: 10) {
            RoleAvatar(name: role ?? agentName(session.kind).ifEmpty("·"), status: status, size: squad == .member ? 24 : 30,
                       ground: blocked ? Palette.ask : squad == nil ? Palette.raised : Palette.raised2, muted: role == nil)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    // Beside what it does, at most about half the row, for that to show too.
                    AtMost(width: blocked || session.label != nil || doing != nil ? 170 : .infinity) {
                        Text(verbatim: name)
                            .font(.system(size: 15, weight: role == nil ? .medium : .semibold))
                            .foregroundStyle(role == nil ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
                            .lineLimit(1)
                    }
                    // Beside the answer button a long name gives way, for the row to say that it waits.
                    .layoutPriority(blocked ? 0 : 1)
                    task.lineLimit(1)
                }
                meta
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            StateTime(session: session, faint: faint).font(.caption.monospaced()).fixedSize()
        }
        // The whole row but its buttons opens it, the line down a team too.
        .padding(.leading, squad == .member ? 32 : squad == .lead ? 8 : led ? 42 : 12)
        .padding(.vertical, squad == .member ? 5 : 8)
        .frame(maxHeight: .infinity)
        .contentShape(.rect)
    }

    /// What it does beside its name: that it waits for you, else its label, else its task.
    @ViewBuilder private var task: some View {
        if blocked {
            Text("Waiting for your answer").font(.footnote.weight(.medium)).foregroundStyle(Palette.warn)
        } else if let label = session.label {
            Text(verbatim: label).font(.footnote).foregroundStyle(.secondary)
        } else if let doing {
            Text("\(Text(verbatim: "T\(doing.task.id) ").font(.caption2.monospaced()).foregroundStyle(.tertiary))\(Text(verbatim: doing.task.title))\(Text(verbatim: doing.more > 0 ? " +\(doing.more)" : "").font(.caption2.monospaced()).foregroundStyle(.tertiary))")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    /// Where it runs, short of its machine, which heads its card; who it reports to; the tool it runs.
    /// For want of room the tool goes first, then the end of the project.
    private var meta: some View {
        let agent = agentName(session.kind)
        return HStack(spacing: 7) {
            Text(verbatim: placed.project.name).foregroundStyle(.primary).layoutPriority(1)
            if !agent.isEmpty { Text(verbatim: agent).layoutPriority(2) }
            if let reportsTo { Text(verbatim: "↳ \(reportsTo)").layoutPriority(2) }
            if working, let tool = note?.doing {
                Text(verbatim: toolLine(tool)).font(.caption.monospaced()).lineLimit(1)
            }
        }
        .font(.caption)
        .foregroundStyle(faint)
        .lineLimit(1)
    }

    private func readNotes() async {
        let target = session
        while true {
            do {
                read = NoteRead(since: target.statusSince,
                                note: try await agentNote(store.call, mid: target.mid, paneId: target.paneId))
            } catch {
                // The note only adds to the row: the last one stays.
                logger.warning("could not read what herdr knows of \(target.paneId): \(error.msg)")
            }
            guard target.status == .working, await pause(.seconds(5)) else { return }
        }
    }
}

/// Its content at its own width, up to `width`; a frame's `maxWidth` would fill up to it.
private struct AtMost: Layout {
    let width: CGFloat

    private func fitted(_ proposal: ProposedViewSize) -> ProposedViewSize {
        ProposedViewSize(width: min(proposal.width ?? .infinity, width), height: proposal.height)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(fitted(proposal)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}

/// The fold of the team a lead leads, saying how many are in it, and how many of those hidden work, a
/// finger's size.
private struct TeamToggle: View {
    let team: TeamFold

    var body: some View {
        Button(action: { withAnimation { team.toggle() } }) {
            HStack(spacing: 1) {
                if team.running > 0 {
                    HStack(spacing: 3) {
                        Circle().fill(Palette.accent).frame(width: 6, height: 6)
                        Text(verbatim: "\(team.running)").fontWeight(.semibold).foregroundStyle(Palette.accent)
                    }
                    .padding(.trailing, 6)
                }
                Image(systemName: team.open ? "chevron.down" : "chevron.right").font(.system(size: 11, weight: .semibold))
                Text(verbatim: "\(team.count)")
            }
            .fixedSize()
            .font(.system(size: 12.5, weight: team.asking ? .semibold : .regular, design: .monospaced))
            .foregroundStyle(team.asking ? AnyShapeStyle(Palette.warn) : AnyShapeStyle(.tertiary))
            .padding(.horizontal, 6)
            .frame(minWidth: 32, minHeight: 32)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(team.running > 0
            ? Text("\(Text("\(team.count) in the team")) · \(Text("\(Text("Running")) \(Text(verbatim: "\(team.running)"))"))")
            : Text("\(team.count) in the team"))
    }
}

private extension String {
    func ifEmpty(_ other: String) -> String { isEmpty ? other : self }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "agent-row")
