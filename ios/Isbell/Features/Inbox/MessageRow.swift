// A message in a list: what kind it is, what it says, the file it is about, who sent it, the task it
// is about, and when it was last active. It opens the chat of the agent that sent it, pinned there,
// while that agent runs; once it has ended, what the session recorded. As
// web/src/shell/mobile/inbox/message-row.tsx.

import IsbellKit
import SwiftUI

extension SpaceStore {
    /// The agent running the session `from` names, on machine `mid`.
    func sender(_ mid: String, _ from: Sender?) -> Placed? {
        guard let from, let runs = space.runs[mid] else { return nil }
        let lanes = lanes
        return (lanes.asking + lanes.running + lanes.finished + lanes.standing).first { p in
            guard p.session.mid == mid, let run = runs[p.session.paneId] else { return false }
            return run.agent == from.agent && run.id == from.session
        }
    }
}

struct MessageRow: View {
    @Environment(SpaceStore.self) private var store
    let posted: Posted
    /// Whether to say which machine it is on.
    let named: Bool
    /// The stack it opens in, the row and its task and file each on its own; with none, as on a task's
    /// page, the row is one link to the chat, with no task or file of its own to open.
    var path: Binding<NavigationPath>? = nil

    private var message: MessageEntry { posted.message }

    var body: some View {
        let sender = store.sender(posted.mid, message.from)
        let chat = sender.map { SessionRoute(mid: $0.session.mid, paneId: $0.session.paneId, message: message.id) }
        let record = chat == nil ? recordRoute : nil
        if let path, chat != nil || record != nil {
            // A tap, not a button: a button round the row would take the taps of its task and file.
            row(sender, path)
                .onTapGesture {
                    if let chat { path.wrappedValue.append(chat) } else if let record { path.wrappedValue.append(record) }
                }
                .accessibilityAddTraits(.isButton)
        } else if let path {
            // From no session found in a project: its task and file still open.
            row(sender, path)
        } else if let chat {
            NavigationLink(value: chat) { row(sender, nil) }
        } else if let record {
            NavigationLink(value: record) { row(sender, nil) }
        } else {
            row(sender, nil)
        }
    }

    /// The record of the session it came from, in the project it was sent from.
    private var recordRoute: RecordRoute? {
        guard let from = message.from,
              let project = projectHolding(store.projects, mid: posted.mid, path: from.dir) else { return nil }
        return RecordRoute(mid: posted.mid, projectId: project.id, agent: from.agent, id: from.session)
    }

    private func row(_ sender: Placed?, _ path: Binding<NavigationPath>?) -> some View {
        HStack(alignment: .top, spacing: 10) {
            KindMark(kind: message.kind)
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: message.title ?? message.text ?? "")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(2)
                if let more = message.replies.last?.text ?? (message.title == nil ? nil : message.text) {
                    Text(verbatim: more).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
                if let path, let file = message.link.flatMap(filePath) { fileChip(file, path) }
                meta(sender, path)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .multilineTextAlignment(.leading)
        .padding(.vertical, 2)
        .contentShape(.rect)
    }

    private func fileChip(_ file: String, _ path: Binding<NavigationPath>) -> some View {
        let at = fileAt(store.projects, mid: posted.mid, path: file)
        return HStack(spacing: 8) {
            FileLabel(text: at.label)
            if let open = at.route {
                Spacer(minLength: 4)
                Button("Open file") { path.wrappedValue.append(open) }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.borderless)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(Palette.bg, in: .rect(cornerRadius: 8))
    }

    private func meta(_ sender: Placed?, _ path: Binding<NavigationPath>?) -> some View {
        HStack(spacing: 6) {
            if let from = message.from {
                let name = from.role ?? agentName(from.agent)
                RoleAvatar(name: name, status: sender?.session.status ?? .unknown, size: 16)
                Text(verbatim: name).lineLimit(1)
            }
            if let task = message.task, let path {
                Button { path.wrappedValue.append(TaskRoute(mid: posted.mid, id: task)) } label: {
                    Text(verbatim: "T\(task)").font(.caption.monospaced())
                }
                .buttonStyle(.borderless)
            }
            Elapsed(since: UInt64(max(0, lastActive(message))))
            if named, let machine = store.space.machines.first(where: { $0.id == posted.mid }) {
                Text(verbatim: "· \(machine.state.machine.name)").lineLimit(1)
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }
}

/// A question, a warning, something done, or news.
struct KindMark: View {
    let kind: MessageKind

    var body: some View {
        let (mark, color): (String, Color) = switch kind {
        case .ask: ("?", Palette.warn)
        case .warn: ("!", Palette.danger)
        case .done: ("✓", Palette.ok)
        case .info: ("i", .secondary)
        }
        Text(verbatim: mark)
            .font(.system(size: 12, weight: .bold))
            .foregroundStyle(color)
            .frame(width: 20, height: 20)
            .background(color.opacity(0.15), in: .circle)
            .accessibilityHidden(true)
    }
}
