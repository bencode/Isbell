// A task's page, in the order a computer's task pane has it: what it is, where it stands and who
// handles it; what counts as done, its notes and link; what to do next; what happened to it; its
// messages, the files it produced and the sessions that worked on it. Only the next step acts. As
// web/src/shell/mobile/tasks/task-page.tsx.

import IsbellKit
import SwiftUI

struct TaskPage: View {
    @Environment(SpaceStore.self) private var store
    let route: TaskRoute
    var path: Binding<NavigationPath>? = nil

    @State private var pickedTarget: String?
    @State private var sending = false
    @State private var sendError: String?
    @State private var dispatchedSession: SessionRoute?
    /// The detail last read, and of which task: read again whenever the task changes in the book.
    @State private var loaded: (mid: String, id: Int64, detail: TaskDetail)?
    @State private var textOpen = false

    var body: some View {
        let book = store.space.goals[route.mid]
        let task = book?.tasks.first { $0.id == route.id }
        let chain = task.map { goalChain(book?.goals ?? [], $0.goal) } ?? []
        let goal = chain.last
        let skillProjects = task?.project.map { [$0] } ?? []
        let skillsEnabled = task.map { !$0.state.ended } ?? false
        Group {
            if let task {
                page(task, chain, skillProjects: skillProjects)
            } else {
                ContentUnavailableView(book == nil ? LocalizedStringKey("Loading") : "This task is no longer in the book",
                                       systemImage: "checklist")
            }
        }
        .task(id: task) {
            guard let task else { return }
            loaded = (route.mid, task.id, await readTaskDetail(store.space.open, mid: route.mid, task: task))
        }
        .task(id: skillsEnabled ? store.skillsCacheKey(mid: route.mid, projects: skillProjects) : nil) {
            if skillsEnabled { store.ensureSkills(mid: route.mid, projects: skillProjects) }
        }
        .navigationDestination(item: $dispatchedSession) { SessionView(route: $0) }
        .navigationTitle(Text(verbatim: "T\(route.id)"))
        .navigationSubtitle(subtitle(goal))
        .navigationBarTitleDisplayMode(.inline)
        .toolbarVisibility(.hidden, for: .tabBar)
    }

    private func subtitle(_ goal: GoalEntry?) -> Text {
        let machine = store.shelves.count > 1 ? store.space.machines.first { $0.id == route.mid }?.state.machine.name : nil
        let parts = [goal.map { "G\($0.id) \($0.title)" }, machine].compactMap { $0 }
        return Text(verbatim: parts.joined(separator: " · "))
    }

    private func page(_ task: TaskEntry, _ chain: [GoalEntry], skillProjects: [String]) -> some View {
        let now = Int64(Date.now.timeIntervalSince1970 * 1000)
        let agent = task.owner.flatMap { $0 == USER ? nil : store.roleAgents[roleKey(route.mid, $0)] }
        // The last read of the same task stands until the new one comes, rather than flash empty.
        let detail = task.detailed ? task.inlineDetail : loaded.flatMap { $0.mid == route.mid && $0.id == task.id ? $0.detail : nil } ?? TaskDetail()
        let book = store.space.messages[route.mid].map { [(mid: route.mid, book: $0)] } ?? []
        let messages = feed(book).filter { $0.message.task == task.id }
        let output = outputs(link: detail.link, messages: messages.map(\.message))
        let scopeKey = choiceScopeKey(mid: route.mid, kind: .task, id: task.id)
        let fingerprint = choicesFingerprint(task.choices)
        let picked = store.pickedChoice(scopeKey: scopeKey, fingerprint: fingerprint)
        let targets = store.targetCandidates(mid: route.mid)
        let defaultTarget = pickTarget(mid: route.mid, candidates: targets, pref: .task(task))
        let activeTarget = targets.first { $0.key == pickedTarget } ?? defaultTarget
        let skillsState = store.skillsState(mid: route.mid, projects: skillProjects, enabled: !task.state.ended)
        let availableSkills = skillsForDispatch(skillsState.skills, project: task.project)
        return List {
            Group {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(verbatim: task.title).font(.title3.weight(.semibold))
                        TaskBadges(task: task, today: localDay(now))
                    }
                    .padding(.vertical, 2)
                }
                Section {
                    if task.owner != nil { owner(task, detail, agent) }
                    if !chain.isEmpty {
                        LabeledContent("Goal") {
                            VStack(alignment: .trailing, spacing: 4) {
                                ForEach(Array(chain.enumerated()), id: \.element.id) { depth, g in
                                    NavigationLink(value: GoalRoute(mid: route.mid, id: g.id)) {
                                        Text(verbatim: "G\(g.id) \(g.title)")
                                            .foregroundStyle(Palette.accent)
                                            .multilineTextAlignment(.trailing)
                                            .padding(.leading, CGFloat(depth) * 12)
                                    }
                                    .buttonStyle(.borderless)
                                }
                            }
                        }
                    }
                    if let project = task.project {
                        LabeledContent("Project") { Text(verbatim: projectName(project)) }
                    }
                    LabeledContent("Times") { Text(verbatim: times(task, now: now)) }
                }
                if let outcome = detail.outcome {
                    Section("Done when") {
                        Text(verbatim: outcome)
                            .font(.subheadline)
                            .padding(.leading, 10)
                            .overlay(alignment: .leading) { Rectangle().fill(Palette.ok).frame(width: 3) }
                    }
                }
                if let text = detail.text {
                    let long = text.split(separator: "\n", omittingEmptySubsequences: false).count > 4 || text.count > 240
                    Section("Notes") {
                        Text(verbatim: text).font(.subheadline).lineLimit(long && !textOpen ? 4 : nil)
                        if long && !textOpen {
                            Button("Show all") { textOpen = true }.font(.footnote)
                        }
                    }
                }
                if let link = detail.link, filePath(link) == nil {
                    Section("Link") {
                        Text(verbatim: link).font(.caption.monospaced()).textSelection(.enabled)
                    }
                }
                if !task.state.ended {
                    Section {
                        ChoiceListView(
                            choices: task.choices,
                            fallbackLabel: "Work on this task",
                            targets: targets,
                            selectedTargetKey: activeTarget?.key,
                            onSelectTarget: { pickedTarget = $0 },
                            onPick: { choice, note, selectedSkills in
                                guard let activeTarget else { return }
                                Task {
                                    await dispatch(
                                        task: task, choice: choice, note: note, skills: selectedSkills,
                                        target: activeTarget, scopeKey: scopeKey, fingerprint: fingerprint)
                                }
                            },
                            picked: picked,
                            onResetPicked: { store.clearPicked(scopeKey: scopeKey) },
                            sending: sending,
                            error: sendError,
                            showNote: true,
                            availableSkills: availableSkills,
                            skillsReady: skillsState.status == .ready)
                    } header: {
                        if task.choices.isEmpty {
                            Text("Next")
                        } else {
                            Text("Next · \(task.choices.count)")
                        }
                    }
                }
                TaskTimeline(mid: route.mid, detail: detail)
                if !messages.isEmpty {
                    Section("Messages · \(messages.count)") {
                        ForEach(messages) { MessageRow(posted: $0, named: false, onTask: true) }
                    }
                }
                if !output.isEmpty {
                    Section("Output · \(output.count)") {
                        ForEach(output, id: \.path) { out in
                            let file = fileAt(store.projects, mid: route.mid, path: out.path)
                            let row = HStack(spacing: 8) {
                                FileLabel(text: file.label)
                                Spacer(minLength: 8)
                                Group {
                                    switch out.from {
                                    case .task: Text("From the task")
                                    case .message(let id): Text("Message M\(id)")
                                    }
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .fixedSize()
                            }
                            if let open = file.route {
                                NavigationLink(value: open) { row }
                            } else {
                                row
                            }
                        }
                    }
                }
                if !detail.sessions.isEmpty {
                    Section("Sessions · \(detail.sessions.count)") {
                        ForEach(Array(detail.sessions.enumerated()), id: \.offset) { _, s in
                            sessionRow(s)
                        }
                    }
                }
            }
            .listRowBackground(Palette.raised)
        }
        .paletteList()
    }

    @ViewBuilder
    private func sessionRow(_ s: TaskSession) -> some View {
        let label = [s.role, agentName(s.agent)].compactMap { $0 }.joined(separator: " · ")
        let live = store.runningSession(mid: route.mid, agent: s.agent, id: s.id)
        let row = HStack(spacing: 8) {
            RoleAvatar(name: s.role ?? agentName(s.agent), status: live?.session.status ?? .unknown, size: 20)
            Text(verbatim: label).font(.subheadline).lineLimit(1)
            Spacer(minLength: 8)
            if live != nil {
                Text("Running").font(.caption).foregroundStyle(Palette.ok)
            } else {
                Text(verbatim: bookDay(s.at)).font(.caption).foregroundStyle(.secondary)
            }
        }
        if let live {
            NavigationLink(value: SessionRoute(mid: live.session.mid, paneId: live.session.paneId)) { row }
        } else if let project = projectHolding(store.projects, mid: route.mid, path: s.dir) {
            NavigationLink(value: RecordRoute(mid: route.mid, projectId: project.id, agent: s.agent, id: s.id)) { row }
        } else {
            row.foregroundStyle(.secondary)
        }
    }

    private func dispatch(
        task: TaskEntry,
        choice: Choice?,
        note: String,
        skills: [String],
        target: TargetCandidate,
        scopeKey: String,
        fingerprint: String
    ) async {
        guard !sending else { return }
        sending = true
        sendError = nil
        let text = choice.map { taskChoicePrompt(task: task, choice: $0, note: note, skills: skills) }
            ?? taskWorkPrompt(task: task, note: note, skills: skills)
        let session = target.placed.session
        do throws(CallError) {
            try await prompt(store.call, mid: session.mid, paneId: session.paneId, text: text)
            store.markPicked(
                PickedChoice(
                    fingerprint: fingerprint,
                    choiceLabel: choice?.label ?? String(localized: "Work on this task"),
                    targetLabel: target.label),
                scopeKey: scopeKey)
            sending = false
            let route = SessionRoute(mid: session.mid, paneId: session.paneId)
            if let path {
                path.wrappedValue.append(route)
            } else {
                dispatchedSession = route
            }
        } catch {
            sendError = error.msg
            sending = false
        }
    }

    /// Who handles it: the user, with who handed it over; or a role, opening the agent running it.
    @ViewBuilder private func owner(_ task: TaskEntry, _ detail: TaskDetail, _ agent: Placed?) -> some View {
        let handed = task.owner.flatMap { handedBy(detail.activity, owner: $0) }
        let mark = LabeledContent("Owner") {
            HStack(spacing: 4) {
                OwnerMark(owner: task.owner, agent: agent)
                if task.owner == USER, let handed {
                    Text("· Handed over by \(handed == USER ? String(localized: "You") : handed)")
                        .foregroundStyle(.secondary)
                }
                if agent != nil { Text("· Running").foregroundStyle(Palette.ok) }
            }
        }
        if let agent {
            NavigationLink(value: SessionRoute(mid: agent.session.mid, paneId: agent.session.paneId)) { mark }
        } else {
            mark
        }
    }

    private func projectName(_ path: String) -> String {
        store.projects.first { $0.mid == route.mid && $0.path == path }?.name ?? path
    }

    private func times(_ task: TaskEntry, now: Int64) -> String {
        let ended: String? = task.endedAt.map { at in
            task.state == .dropped ? String(localized: "Dropped \(bookDay(at))") : String(localized: "Done \(bookDay(at))")
        }
        let spent: String? = took(task, now: now).map { t in
            let amount = switch t.unit {
            case .minute: String(localized: "\(t.n) min")
            case .hour: String(localized: "\(t.n) h")
            case .day: String(localized: "\(t.n) d")
            }
            return task.endedAt == nil ? String(localized: "Under way \(amount)") : String(localized: "Took \(amount)")
        }
        return [String(localized: "Added \(bookDay(task.createdAt))"),
                task.startedAt.map { String(localized: "Started \(bookDay($0))") }, ended, spent]
            .compactMap { $0 }.joined(separator: " · ")
    }
}
