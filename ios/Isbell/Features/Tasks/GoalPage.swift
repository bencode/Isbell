// A goal's page: how far it is, what it is for and when, the goals under it, and its own tasks. As
// web/src/shell/mobile/tasks/goal-page.tsx.

import IsbellKit
import SwiftUI

struct GoalPage: View {
    @Environment(SpaceStore.self) private var store
    let route: GoalRoute

    var body: some View {
        let book = store.space.goals[route.mid]
        let goal = book?.goals.first { $0.id == route.id }
        Group {
            if let book, let goal {
                page(book, goal)
            } else {
                ContentUnavailableView(book == nil ? LocalizedStringKey("Loading") : "This goal is no longer in the book",
                                       systemImage: "target")
            }
        }
        .navigationTitle(Text(verbatim: "G\(route.id)"))
        .navigationSubtitle(subtitle(book, goal))
        .navigationBarTitleDisplayMode(.inline)
        .toolbarVisibility(.hidden, for: .tabBar)
    }

    private func subtitle(_ book: Goals?, _ goal: GoalEntry?) -> Text {
        let parent = goal?.parent.flatMap { id in book?.goals.first { $0.id == id }?.title }
        let machine = store.shelves.count > 1 ? store.space.machines.first { $0.id == route.mid }?.state.machine.name : nil
        return Text(verbatim: [parent, machine].compactMap { $0 }.joined(separator: " · "))
    }

    private func page(_ book: Goals, _ goal: GoalEntry) -> some View {
        let progress = progressOf(book)
        let children = book.goals.filter { $0.parent == goal.id }
        let own = book.tasks.filter { $0.goal == goal.id }
        let agents = store.roleAgents
        let today = localDay(Int64(Date.now.timeIntervalSince1970 * 1000))
        return List {
            Group {
                Section {
                    Text(verbatim: goal.title).font(.title3.weight(.semibold))
                }
                Section {
                    if let p = progress[goal.id] { LabeledContent("Progress") { Meter(progress: p) } }
                    if goal.state != .open {
                        LabeledContent("State") { Text(goal.state == .done ? LocalizedStringKey("Done") : "Dropped") }
                    }
                    LabeledContent("Done when") { Text(verbatim: goal.outcome) }
                    if let period = goal.period { LabeledContent("Period") { Text(verbatim: periodLabel(period)) } }
                    if let due = goal.due { LabeledContent("Due") { Text(verbatim: periodLabel(due)) } }
                    if let text = goal.text { LabeledContent("Notes") { Text(verbatim: text) } }
                    if let link = goal.link {
                        LabeledContent("Link") { Text(verbatim: link).font(.caption.monospaced()).textSelection(.enabled) }
                    }
                }
                if !children.isEmpty {
                    Section("Under it") {
                        ForEach(children) { GoalRow(mid: route.mid, goal: $0, progress: progress[$0.id]) }
                    }
                }
                if !own.isEmpty {
                    Section("Tasks") {
                        // Those not ended first, each part in the order of the book.
                        ForEach(own.filter { !$0.state.ended } + own.filter(\.state.ended)) {
                            TaskRow(mid: route.mid, task: $0, agents: agents, today: today)
                        }
                    }
                }
            }
            .listRowBackground(Palette.raised)
        }
        .paletteList()
    }
}
