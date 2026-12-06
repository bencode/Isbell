// A message in a list: what kind it is, what it says, the file it is about, who sent it, the task it
// is about, and when it was last active. It opens the chat of the agent that sent it, pinned there,
// while that agent runs; once it has ended, what the session recorded. As
// web/src/shell/mobile/inbox/message-row.tsx.

import IsbellKit
import SwiftUI

extension SpaceStore {
    /// The agent running the session `from` names, on machine `mid`.
    func sender(_ mid: String, _ from: Sender?) -> Placed? {
        from.flatMap { runningSession(mid: mid, agent: $0.agent, id: $0.session) }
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
    /// Listed on its task's page, which shows the task's choices and files already.
    var onTask = false

    @State private var pickedTarget: String?
    @State private var sending = false
    @State private var sendError: String?

    private var message: MessageEntry { posted.message }

    var body: some View {
        let sender = store.sender(posted.mid, message.from)
        let chat = sender.map { SessionRoute(mid: $0.session.mid, paneId: $0.session.paneId, message: message.id) }
        let record = chat == nil ? recordRoute : nil
        let tasks = store.space.goals[posted.mid]?.tasks ?? []
        let eff: EffectiveChoices = onTask ? .none : effectiveChoices(message, tasks: tasks)
        let skillProject = projectPath(for: eff)
        let skillProjects = skillProject.map { [$0] } ?? []
        let hasChoices = eff != .none
        Group {
            if let path, hasChoices {
                // Keep choice controls outside the row tap gesture so tapping cards/chips never opens chat.
                VStack(alignment: .leading, spacing: 8) {
                    tappableHeader(sender: sender, path: path, chat: chat, record: record)
                    choicesBlock(eff: eff, project: skillProject, skillProjects: skillProjects, path: path)
                        .padding(.leading, 30)
                }
                .padding(.vertical, 2)
            } else if let path, chat != nil || record != nil {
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
        .task(id: hasChoices ? store.skillsCacheKey(mid: posted.mid, projects: skillProjects) : nil) {
            if hasChoices { store.ensureSkills(mid: posted.mid, projects: skillProjects) }
        }
    }

    @ViewBuilder
    private func tappableHeader(
        sender: Placed?,
        path: Binding<NavigationPath>,
        chat: SessionRoute?,
        record: RecordRoute?
    ) -> some View {
        if chat != nil || record != nil {
            row(sender, path)
                .onTapGesture {
                    if let chat { path.wrappedValue.append(chat) } else if let record { path.wrappedValue.append(record) }
                }
                .accessibilityAddTraits(.isButton)
        } else {
            row(sender, path)
        }
    }

    private func projectPath(for eff: EffectiveChoices) -> String? {
        switch eff {
        case .task(let task, _):
            task.project
        case .message(let msg, _):
            msg.from.flatMap { projectHolding(store.projects, mid: posted.mid, path: $0.dir)?.path }
        case .none:
            nil
        }
    }

    private func choicesBlock(
        eff: EffectiveChoices,
        project: String?,
        skillProjects: [String],
        path: Binding<NavigationPath>
    ) -> some View {
        let scopeKey: String? = switch eff {
        case .task(let task, _): choiceScopeKey(mid: posted.mid, kind: .task, id: task.id)
        case .message(let msg, _): choiceScopeKey(mid: posted.mid, kind: .message, id: msg.id)
        case .none: nil
        }
        let fingerprint = choicesFingerprint(eff.choices)
        let picked = store.pickedChoice(scopeKey: scopeKey, fingerprint: fingerprint)
        let targets = store.targetCandidates(mid: posted.mid)
        let defaultTarget: TargetCandidate? = switch eff {
        case .task(let task, _): pickTarget(mid: posted.mid, candidates: targets, pref: .task(task))
        case .message(let msg, _): pickTarget(mid: posted.mid, candidates: targets, pref: .message(msg))
        case .none: nil
        }
        let activeTarget = targets.first { $0.key == pickedTarget } ?? defaultTarget
        let skillsState = store.skillsState(mid: posted.mid, projects: skillProjects, enabled: true)
        let availableSkills = skillsForDispatch(skillsState.skills, project: project)
        return ChoiceListView(
            choices: eff.choices,
            targets: targets,
            selectedTargetKey: activeTarget?.key,
            onSelectTarget: { pickedTarget = $0 },
            onPick: { choice, note, selectedSkills in
                guard let choice, let activeTarget else { return }
                Task {
                    await dispatch(
                        eff: eff, choice: choice, note: note, skills: selectedSkills,
                        target: activeTarget, scopeKey: scopeKey, fingerprint: fingerprint, path: path)
                }
            },
            picked: picked,
            onResetPicked: scopeKey.map { key in { store.clearPicked(scopeKey: key) } },
            sending: sending,
            error: sendError,
            compact: true,
            availableSkills: availableSkills,
            skillsReady: skillsState.status == .ready)
    }

    private func dispatch(
        eff: EffectiveChoices,
        choice: Choice,
        note: String,
        skills: [String],
        target: TargetCandidate,
        scopeKey: String?,
        fingerprint: String,
        path: Binding<NavigationPath>
    ) async {
        guard !sending else { return }
        let text: String
        switch eff {
        case .task(let task, _):
            text = taskChoicePrompt(task: task, choice: choice, note: note, skills: skills)
        case .message(let msg, _):
            text = messageChoicePrompt(message: msg, choice: choice, note: note, skills: skills)
        case .none:
            return
        }
        sending = true
        sendError = nil
        let session = target.placed.session
        do throws(CallError) {
            try await prompt(store.call, mid: session.mid, paneId: session.paneId, text: text)
            if let scopeKey {
                store.markPicked(
                    PickedChoice(fingerprint: fingerprint, choiceLabel: choice.label, targetLabel: target.label),
                    scopeKey: scopeKey)
            }
            sending = false
            path.wrappedValue.append(SessionRoute(mid: session.mid, paneId: session.paneId, message: message.id))
        } catch {
            sendError = error.msg
            sending = false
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
