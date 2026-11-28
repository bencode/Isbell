// A live session in a list, opening its page: a card for one that asks, has finished or works, with
// those of its team under it when it leads one; a line for one standing by. Each is called by the role
// it took, else by its session, and says what it does now from what herdr knows of its agent: read
// once for each status, and every 5 s while it works.
// As web/src/shell/mobile/card.tsx and features/session/use-agent-note.ts.

import IsbellKit
import SwiftUI
import os

struct SessionCard: View {
    let placed: Placed
    /// Where it runs, short of what the screen already says.
    let place: String
    var role: String? = nil
    /// Those of its team, when it leads one.
    var members: [Named] = []

    private var session: Session { placed.session }
    private var asking: Bool { session.status == .blocked }
    private var ground: Color { asking ? Palette.ask : Palette.raised }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            NavigationLink(value: SessionRoute(mid: session.mid, paneId: session.paneId)) { head }
                .buttonStyle(.plain)
                .contentShape(.contextMenuPreview, .rect(cornerRadius: 12))
                .contextMenu { SessionMenu(placed: placed) }
            ForEach(members) { member in
                Divider().padding(.leading, 52)
                MemberRow(member: member, ground: ground)
            }
        }
        .background(ground, in: .rect(cornerRadius: 12))
        .overlay {
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(asking ? Palette.askLine : Palette.line, lineWidth: 0.5)
        }
    }

    private var head: some View {
        let name = role ?? placedTitle(placed)
        return HStack(alignment: .top, spacing: 10) {
            RoleAvatar(name: name, status: session.status, ground: ground)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(verbatim: name).font(.callout.weight(.semibold)).lineLimit(1)
                    if !members.isEmpty { LeadMark() }
                    Spacer(minLength: 8)
                    Elapsed(since: session.statusSince).font(.caption.monospaced()).foregroundStyle(.tertiary)
                }
                DoingLine(placed: placed, role: role)
                Text(place).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect(cornerRadius: 12))
    }
}

/// One of a lead's team, under its card.
private struct MemberRow: View {
    let member: Named
    let ground: Color

    var body: some View {
        let placed = member.placed
        let name = member.role ?? placedTitle(placed)
        NavigationLink(value: SessionRoute(mid: placed.session.mid, paneId: placed.session.paneId)) {
            HStack(spacing: 10) {
                RoleAvatar(name: name, status: placed.session.status, size: 22, ground: ground)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: name).font(.subheadline.weight(.semibold)).lineLimit(1)
                    DoingLine(placed: placed, role: member.role, lines: 1)
                }
                Spacer(minLength: 8)
            }
            .padding(.leading, 34)
            .padding(.trailing, 12)
            .padding(.vertical, 8)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .contextMenu { SessionMenu(placed: placed) }
    }
}

/// Marks the agent a team is led by.
private struct LeadMark: View {
    var body: some View {
        Text("Lead")
            .font(.system(size: 10, weight: .semibold))
            .textCase(.uppercase)
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(Palette.accentSoft, in: .rect(cornerRadius: 5))
    }
}

/// What the agent does now, the first that holds: the tool it waits on or uses, that it waits for an
/// answer, what it asked once done, or, called by its role, the task its session is titled with.
private struct DoingLine: View {
    @Environment(SpaceStore.self) private var store
    let placed: Placed
    let role: String?
    var lines = 2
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
    private var note: AgentNote? { read?.since == session.statusSince ? read?.note : nil }

    var body: some View {
        line
            .task(id: NoteKey(id: session.id, status: session.status, since: session.statusSince)) {
                await readNotes()
            }
    }

    @ViewBuilder private var line: some View {
        let asking = session.status == .blocked
        if let tool = asking ? note?.asking : session.status == .working ? note?.doing : nil {
            Text(toolLine(tool)).font(.caption.monospaced()).lineLimit(1)
                .foregroundStyle(asking ? AnyShapeStyle(Palette.warn) : AnyShapeStyle(.secondary))
        } else if asking {
            Text("Waiting for your answer").font(.footnote).foregroundStyle(Palette.warn)
        } else if session.status == .done, let asked = note?.asked {
            Text(asked).font(.footnote).foregroundStyle(.secondary).lineLimit(lines)
        } else if role != nil {
            Text(verbatim: placedTitle(placed)).font(.footnote).foregroundStyle(.secondary).lineLimit(lines)
        }
    }

    private func readNotes() async {
        let target = session
        while true {
            do {
                read = NoteRead(since: target.statusSince, note: try await agentNote(store.call, mid: target.mid, paneId: target.paneId))
            } catch {
                // The note only adds to the card: the last one stays.
                logger.warning("could not read what herdr knows of \(target.paneId): \(error.msg)")
            }
            guard target.status == .working, await pause(.seconds(5)) else { return }
        }
    }
}

/// A session standing by, in a line.
struct StandingRow: View {
    let placed: Placed
    var role: String? = nil

    var body: some View {
        NavigationLink(value: SessionRoute(mid: placed.session.mid, paneId: placed.session.paneId)) { row }
            .buttonStyle(.plain)
            .contextMenu { SessionMenu(placed: placed) }
    }

    private var row: some View {
        let name = role ?? placedTitle(placed)
        return HStack(spacing: 10) {
            RoleAvatar(name: name, status: placed.session.status, size: 22, ground: Palette.bg)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: name).lineLimit(1)
                Text(placedWhere(placed)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 8)
            Elapsed(since: placed.session.statusSince).font(.caption2.monospaced()).foregroundStyle(.tertiary)
        }
        .padding(.vertical, 6)
        .contentShape(.rect)
    }
}

struct StatusDot: View {
    let status: AgentStatus

    var body: some View {
        Group {
            switch status {
            case .blocked: Circle().fill(Palette.warn)
            case .done: Circle().fill(Palette.ok)
            case .working: Circle().fill(Palette.accent)
            case .idle, .unknown: Circle().strokeBorder(.secondary, lineWidth: 1.5)
            }
        }
        .frame(width: 8, height: 8)
        .accessibilityHidden(true)
    }
}

/// How long ago, by the gateway's clock, refreshed every 30 s.
struct Elapsed: View {
    let since: UInt64

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            Text(verbatim: elapsed(since, now: context.date))
        }
    }
}

/// As web/src/utils/time.ts `since`: 3s, 1m, 2h, 4d.
func elapsed(_ ms: UInt64, now: Date) -> String {
    let s = max(0, Int((now.timeIntervalSince1970 * 1000 - Double(ms)) / 1000))
    if s < 60 { return "\(s)s" }
    if s < 3600 { return "\(s / 60)m" }
    if s < 86_400 { return "\(s / 3600)h" }
    return "\(s / 86_400)d"
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "card")
