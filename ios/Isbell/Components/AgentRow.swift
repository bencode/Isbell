// An agent on the Agents tab, as a computer's right column has it in two lines, a finger's size: its
// face with where it stands at its corner, its name (a lead marked so) and the task it does, over
// where it runs, the role it reports to and the tool it runs. On the right, how long it has stood as it
// does; one that asks stands out and can be answered in its terminal; a lead folds its team. The row
// opens its session. Rows sit in their machine's card, a line between them.
// As web/src/shell/mobile/agent-row.tsx and features/session/agent-line.tsx.

import IsbellKit
import SwiftUI
import os

/// The team a lead leads: how many are in it, whether they show, and whether one hidden asks.
struct TeamFold {
    let count: Int
    let open: Bool
    let asking: Bool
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
    /// The role it reports to, where that is not its team's lead.
    var reportsTo: String? = nil
    var team: TeamFold? = nil
    /// It leads others, who show under it.
    var lead = false
    /// Led by the row above it: set in under its lead's face, on the line down from it.
    var led = false
    /// A line above it, from its face on: every row of a card but its first.
    var rule = false
    @State private var read: NoteRead?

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
        .padding(.trailing, 12)
        .frame(minHeight: 56)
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
            RoleAvatar(name: role ?? agentName(session.kind).ifEmpty("·"), status: status,
                       ground: blocked ? Palette.ask : Palette.raised, muted: role == nil)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    Text(verbatim: name)
                        .font(.system(size: 15, weight: role == nil ? .medium : .semibold))
                        .foregroundStyle(role == nil ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
                        .lineLimit(1)
                        // Beside a task, at most about half the row, for the task to show too.
                        .frame(maxWidth: blocked || doing != nil ? 170 : nil, alignment: .leading)
                        .layoutPriority(1)
                    if lead { LeadMark().fixedSize() }
                    task.lineLimit(1)
                }
                meta
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Elapsed(since: session.statusSince).font(.caption.monospaced()).foregroundStyle(.tertiary)
        }
        // The whole row but its buttons opens it, the line down a team too.
        .padding(.leading, led ? 42 : 12)
        .padding(.vertical, 8)
        .frame(maxHeight: .infinity)
        .contentShape(.rect)
    }

    /// What it does beside its name: that it waits for you, else its task.
    @ViewBuilder private var task: some View {
        if blocked {
            Text("Waiting for your answer").font(.footnote.weight(.medium)).foregroundStyle(Palette.warn)
        } else if let doing {
            Text("\(Text(verbatim: "T\(doing.task.id) ").font(.caption2.monospaced()).foregroundStyle(.tertiary))\(Text(verbatim: doing.task.title))\(Text(verbatim: doing.more > 0 ? " +\(doing.more)" : "").font(.caption2.monospaced()).foregroundStyle(.tertiary))")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    /// Where it runs, short of its machine, which heads its card; who it reports to; the tool it runs.
    private var meta: some View {
        let shown = placed.project.configured ? placed.project.name : placed.project.display
        let place = [shown, agentName(session.kind)].filter { !$0.isEmpty }.joined(separator: " · ")
        return HStack(spacing: 7) {
            Text(verbatim: place).layoutPriority(2)
            if let reportsTo { Text(verbatim: "↳ \(reportsTo)").layoutPriority(1) }
            if working, let tool = note?.doing {
                Text(verbatim: toolLine(tool)).font(.caption.monospaced()).lineLimit(1)
            }
        }
        .font(.caption)
        .foregroundStyle(.tertiary)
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

/// The fold of the team a lead leads, saying how many are in it, a finger's size.
private struct TeamToggle: View {
    let team: TeamFold

    var body: some View {
        Button(action: { withAnimation { team.toggle() } }) {
            HStack(spacing: 1) {
                Image(systemName: team.open ? "chevron.down" : "chevron.right").font(.system(size: 11, weight: .semibold))
                Text(verbatim: "\(team.count)")
            }
            .font(.system(size: 12.5, weight: team.asking ? .semibold : .regular, design: .monospaced))
            .foregroundStyle(team.asking ? AnyShapeStyle(Palette.warn) : AnyShapeStyle(.tertiary))
            .padding(.horizontal, 6)
            .frame(minWidth: 32, minHeight: 32)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("\(team.count) in the team"))
    }
}

private extension String {
    func ifEmpty(_ other: String) -> String { isEmpty ? other : self }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "agent-row")
