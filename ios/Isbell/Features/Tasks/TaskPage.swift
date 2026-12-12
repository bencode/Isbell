// A task's page: where it stands, who follows it, what it is for and when it is done, what it put
// out, the messages about it, and the sessions that worked on it. As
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

    var body: some View {
        let book = store.space.goals[route.mid]
        let task = book?.tasks.first { $0.id == route.id }
        let goal = task.flatMap { t in book?.goals.first { $0.id == t.goal } }
        let skillProjects = task?.project.map { [$0] } ?? []
        let skillsEnabled = task.map { !$0.state.ended } ?? false
        Group {
            if let task {
                page(task, goal, skillProjects: skillProjects)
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
        let parts = [goal.map { String(localized: "Goal: \($0.title)") }, machine].compactMap { $0 }
        return Text(verbatim: parts.joined(separator: " · "))
    }

    private func page(_ task: TaskEntry, _ goal: GoalEntry?, skillProjects: [String]) -> some View {
        let agent = task.owner.flatMap { store.roleAgents[roleKey(route.mid, $0)] }
        // The last read of the same task stands until the new one comes, rather than flash empty.
        let detail = task.detailed ? task.inlineDetail : loaded.flatMap { $0.mid == route.mid && $0.id == task.id ? $0.detail : nil } ?? TaskDetail()
        let book = store.space.messages[route.mid].map { [(mid: route.mid, book: $0)] } ?? []
        let messages = feed(book).filter { $0.message.task == task.id }
        // What it put out: its own file, and those its messages are about, each once.
        let files = ([detail.link] + messages.map { $0.message.link }).compactMap { $0.flatMap(filePath) }
        let output = files.enumerated().filter { files.firstIndex(of: $0.element) == $0.offset }.map { $0.element }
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
                    Text(verbatim: task.title).font(.title3.weight(.semibold))
                }
                Section {
                    LabeledContent("State") {
                        HStack(spacing: 6) {
                            StateRing(state: task.state)
                            Text(stateName(task.state))
                            PriorityChip(priority: task.priority)
                        }
                    }
                    owner(task.owner, agent)
                    if let goal {
                        NavigationLink(value: GoalRoute(mid: route.mid, id: goal.id)) {
                            LabeledContent("Goal") { Text(verbatim: goal.title) }
                        }
                    }
                    if let project = task.project {
                        LabeledContent("Project") { Text(verbatim: projectName(project)) }
                    }
                    if let due = task.due { LabeledContent("Due") { Text(verbatim: periodLabel(due)) } }
                    if let outcome = detail.outcome { LabeledContent("Done when") { Text(verbatim: outcome) } }
                    if let text = detail.text { LabeledContent("Notes") { Text(verbatim: text) } }
                    if let link = detail.link, filePath(link) == nil {
                        LabeledContent("Link") { Text(verbatim: link).font(.caption.monospaced()).textSelection(.enabled) }
                    }
                    LabeledContent("Times") { Text(verbatim: times(task)) }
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
                if !output.isEmpty {
                    Section("Output · \(output.count)") {
                        ForEach(output, id: \.self) { path in
                            let file = fileAt(store.projects, mid: route.mid, path: path)
                            if let open = file.route {
                                NavigationLink(value: open) { FileLabel(text: file.label) }
                            } else {
                                FileLabel(text: file.label)
                            }
                        }
                    }
                }
                if !messages.isEmpty {
                    Section("Messages · \(messages.count)") {
                        ForEach(messages) { MessageRow(posted: $0, named: false, onTask: true) }
                    }
                }
                if !detail.sessions.isEmpty {
                    Section("Worked on by · \(detail.sessions.count)") {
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
        let label = [s.role, agentName(s.agent), bookDay(s.at)].compactMap { $0 }.joined(separator: " · ")
        if let live = store.runningSession(mid: route.mid, agent: s.agent, id: s.id) {
            NavigationLink(value: SessionRoute(mid: live.session.mid, paneId: live.session.paneId)) {
                HStack(spacing: 8) {
                    StatusDot(status: live.session.status)
                    Text(verbatim: label).font(.subheadline)
                }
            }
        } else if let project = projectHolding(store.projects, mid: route.mid, path: s.dir) {
            NavigationLink(value: RecordRoute(mid: route.mid, projectId: project.id, agent: s.agent, id: s.id)) {
                Text(verbatim: label).font(.subheadline)
            }
        } else {
            Text(verbatim: label).font(.subheadline).foregroundStyle(.secondary)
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

    /// Who follows it, opening the agent running that role, if one does.
    @ViewBuilder private func owner(_ owner: String?, _ agent: Placed?) -> some View {
        let mark = LabeledContent("Owner") { OwnerMark(owner: owner, agent: agent) }
        if let agent {
            NavigationLink(value: SessionRoute(mid: agent.session.mid, paneId: agent.session.paneId)) { mark }
        } else {
            mark
        }
    }

    private func projectName(_ path: String) -> String {
        store.projects.first { $0.mid == route.mid && $0.path == path }?.name ?? path
    }

    private func times(_ task: TaskEntry) -> String {
        let ended: String? = task.endedAt.map { at in
            task.state == .dropped ? String(localized: "Dropped \(bookDay(at))") : String(localized: "Done \(bookDay(at))")
        }
        return [String(localized: "Added \(bookDay(task.createdAt))"),
                task.startedAt.map { String(localized: "Started \(bookDay($0))") }, ended]
            .compactMap { $0 }.joined(separator: " · ")
    }
}
