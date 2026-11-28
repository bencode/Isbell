// A task's page: where it stands, who follows it, what it is for and when it is done, what it put
// out, and the sessions that worked on it. As web/src/shell/mobile/tasks/task-page.tsx; the
// messages about it come with the inbox.

import IsbellKit
import SwiftUI

struct TaskPage: View {
    @Environment(SpaceStore.self) private var store
    let route: TaskRoute

    var body: some View {
        let book = store.space.goals[route.mid]
        let task = book?.tasks.first { $0.id == route.id }
        let goal = task.flatMap { t in book?.goals.first { $0.id == t.goal } }
        Group {
            if let task {
                page(task, goal)
            } else {
                ContentUnavailableView(book == nil ? LocalizedStringKey("Loading") : "This task is no longer in the book",
                                       systemImage: "checklist")
            }
        }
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

    private func page(_ task: TaskEntry, _ goal: GoalEntry?) -> some View {
        let agent = task.owner.flatMap { store.roleAgents[roleKey(route.mid, $0)] }
        let output = task.link.flatMap(filePath)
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
                    if let outcome = task.outcome { LabeledContent("Done when") { Text(verbatim: outcome) } }
                    if let text = task.text { LabeledContent("Notes") { Text(verbatim: text) } }
                    if let link = task.link, output == nil {
                        LabeledContent("Link") { Text(verbatim: link).font(.caption.monospaced()).textSelection(.enabled) }
                    }
                    LabeledContent("Times") { Text(verbatim: times(task)) }
                }
                if let output {
                    Section("Output") { OutputRow(mid: route.mid, path: output) }
                }
                if !task.sessions.isEmpty {
                    Section("Worked on by") {
                        ForEach(Array(task.sessions.enumerated()), id: \.offset) { _, s in
                            Text(verbatim: [s.role, s.agent, bookDay(s.at)].compactMap { $0 }.joined(separator: " · "))
                                .font(.subheadline)
                        }
                    }
                }
            }
            .listRowBackground(Palette.raised)
        }
        .paletteList()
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

/// The path a `file:` link names.
private func filePath(_ link: String) -> String? {
    link.hasPrefix("file:") ? String(link.dropFirst("file:".count)) : nil
}

/// A file a task put out: opened to read where it is in one of the machine's projects; elsewhere,
/// only where it is.
private struct OutputRow: View {
    @Environment(SpaceStore.self) private var store
    let mid: String
    let path: String

    var body: some View {
        // The deepest project holding it.
        let project = store.projects
            .filter { $0.mid == mid && !$0.path.isEmpty && path.hasPrefix($0.path + "/") }
            .max { $0.path.count < $1.path.count }
        let rel = project.map { String(path.dropFirst($0.path.count + 1)) }
        let label = Label { Text(verbatim: rel ?? path).font(.caption.monospaced()) } icon: {
            Image(systemName: "doc.text").foregroundStyle(Palette.accent)
        }
        if let rel, project?.online == true {
            NavigationLink(value: FileRoute(mid: mid, path: path, rel: rel)) { label }
        } else {
            label
        }
    }
}
