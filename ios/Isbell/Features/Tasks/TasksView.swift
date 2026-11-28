// The Tasks tab: the tasks of every machine's book as one list, those doing, to do and done today, and
// each machine's goals with how far they are. Read only; agents keep the books. As
// web/src/shell/mobile/tasks/tasks-tab.tsx.

import IsbellKit
import SwiftUI

struct TasksView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var creating = false

    var body: some View {
        let shelves = store.shelves
        let dayStart = Int64(Calendar.current.startOfDay(for: .now).timeIntervalSince1970 * 1000)
        let board = taskBoard(shelves, dayStart: dayStart)
        let agents = store.roleAgents
        // The machine is said only where there are several.
        let several = shelves.count > 1
        let machineOf = Dictionary(shelves.map { ($0.mid, $0.machine) }) { first, _ in first }
        let under = { (item: ShelvedTask) -> String? in
            let parts = [item.goal?.title, several ? machineOf[item.mid] : nil].compactMap { $0 }
            return parts.isEmpty ? nil : parts.joined(separator: " · ")
        }
        NavigationStack(path: $path) {
            List {
                Group {
                    tasks("Doing", board.doing, under, agents)
                    tasks("To do", board.todo, under, agents)
                    tasks("Done today", board.doneToday, under, agents)
                    ForEach(board.goals.filter { !$0.top.isEmpty }) { shown in
                        Section {
                            ForEach(shown.top) { GoalRow(mid: shown.shelf.mid, goal: $0, progress: shown.progress[$0.id]) }
                        } header: {
                            if several { Text("Goals · \(shown.shelf.machine)") } else { Text("Goals") }
                        }
                    }
                }
                .listRowBackground(Palette.raised)
            }
            .paletteList()
            .refreshable { await store.space.refreshBooks() }
            .overlay { placeholder(shelves) }
            .navigationTitle("Tasks")
            .sessionDestinations(path: $path)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New task", systemImage: "plus") { creating = true }.disabled(!store.space.loaded)
                }
            }
            .moreMenu { path.append(SessionsRoute()) }
            .sheet(isPresented: $creating) { NewTaskSheet { path.append($0) } }
        }
    }

    @ViewBuilder private func tasks(_ title: LocalizedStringKey, _ items: [ShelvedTask],
                                    _ under: @escaping (ShelvedTask) -> String?, _ agents: [String: Placed]) -> some View {
        if !items.isEmpty {
            Section {
                ForEach(items) { TaskRow(mid: $0.mid, task: $0.task, under: under($0), agents: agents) }
            } header: {
                Text("\(Text(title)) · \(items.count)")
            }
        }
    }

    @ViewBuilder private func placeholder(_ shelves: [Shelf]) -> some View {
        if !store.space.loaded {
            ProgressView("Connecting…")
        } else if shelves.allSatisfy({ $0.book.goals.isEmpty && $0.book.tasks.isEmpty }) {
            ContentUnavailableView(
                "No goals yet", systemImage: "checklist",
                description: Text("Agents add them with `isbell goal add`."))
        }
    }
}
