// The Tasks tab, from every machine's book, in two parts, the one last chosen shown: Now, what waits
// for the user first, then what is under way and what is to do, each in groups by goal, with the
// backlog and what was done today folded at the end; Goals, each machine's goals not ended as trees
// with their tasks not ended under them, the goals ended folded at the end. Read only; agents keep
// the books. As web/src/shell/mobile/tasks/tasks-tab.tsx.

import IsbellKit
import SwiftUI

struct TasksView: View {
    @Environment(SpaceStore.self) private var store
    @State private var path = NavigationPath()
    @State private var creating = false

    var body: some View {
        @Bindable var prefs = store.prefs
        let shelves = store.shelves
        let now = Date.now
        let dayStart = Int64(Calendar.current.startOfDay(for: now).timeIntervalSince1970 * 1000)
        let today = localDay(Int64(now.timeIntervalSince1970 * 1000))
        let board = nowBoard(shelves, dayStart: dayStart)
        let agents = store.roleAgents
        // The machine is said only where there are several.
        let several = shelves.count > 1
        let machineOf = Dictionary(shelves.map { ($0.mid, $0.machine) }) { first, _ in first }
        let nowCount = board.mine.count + board.underWay.count + board.todo.count
        let openGoals = shelves.flatMap(\.book.goals).filter { $0.state == .open }.count
        NavigationStack(path: $path) {
            List {
                Group {
                    if store.space.loaded && !shelves.isEmpty {
                        Picker("Tasks", selection: $prefs.tasksTab) {
                            Text("Now \(nowCount)").tag(TasksTab.now)
                            Text("Goals \(openGoals)").tag(TasksTab.goals)
                        }
                        .pickerStyle(.segmented)
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets())
                        if prefs.tasksTab == .now {
                            nowPart(board, today: today, agents: agents, several: several, machineOf: machineOf,
                                    count: nowCount, restOpen: $prefs.tasksRestOpen)
                        } else {
                            goalsPart(shelves, today: today, agents: agents, several: several)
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
            .moreMenu()
            .sheet(isPresented: $creating) { NewTaskSheet { path.append($0) } }
        }
    }

    @ViewBuilder
    private func nowPart(_ board: NowBoard, today: String, agents: [String: Placed], several: Bool,
                         machineOf: [String: String], count: Int, restOpen: Binding<Bool>) -> some View {
        let summary = [
            board.mine.isEmpty ? nil : String(localized: "\(board.mine.count) waiting on you"),
            board.underWay.isEmpty ? nil : String(localized: "\(board.underWay.count) doing"),
            board.todo.isEmpty ? nil : String(localized: "\(board.todo.count) to do"),
            board.backlog.isEmpty ? nil : String(localized: "\(board.backlog.count) in the backlog"),
        ].compactMap { $0 }
        if !summary.isEmpty {
            Text(verbatim: summary.joined(separator: " · "))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        if !board.mine.isEmpty {
            Section {
                ForEach(board.mine) {
                    TaskRow(mid: $0.mid, task: $0.task, agents: agents, today: today, mine: true,
                            machine: several ? machineOf[$0.mid] : nil)
                        .listRowBackground(Palette.ask)
                }
            } header: {
                Text("Waiting on you · \(board.mine.count)").foregroundStyle(Palette.warn)
            }
        }
        grouped("Doing", board.underWay, today: today, agents: agents, several: several, machineOf: machineOf)
        grouped("To do", board.todo, today: today, agents: agents, several: several, machineOf: machineOf)
        if count == 0 {
            Text("Nothing under way.").foregroundStyle(.secondary).listRowBackground(Color.clear)
        }
        if !board.backlog.isEmpty || !board.doneToday.isEmpty {
            Button {
                restOpen.wrappedValue.toggle()
            } label: {
                Label {
                    Text("Backlog \(board.backlog.count) · done today \(board.doneToday.count)")
                } icon: {
                    Image(systemName: "chevron.right").rotationEffect(.degrees(restOpen.wrappedValue ? 90 : 0))
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
            .listRowBackground(Color.clear)
            if restOpen.wrappedValue {
                grouped("Backlog", board.backlog, today: today, agents: agents, several: several, machineOf: machineOf)
                grouped("Done today", board.doneToday, today: today, agents: agents, several: several, machineOf: machineOf)
            }
        }
    }

    /// A part of Now, its tasks in groups by goal, each under a line naming its goal.
    @ViewBuilder
    private func grouped(_ title: LocalizedStringKey, _ items: [ShelvedTask], today: String, agents: [String: Placed],
                         several: Bool, machineOf: [String: String]) -> some View {
        if !items.isEmpty {
            Section {
                ForEach(byGoal(items)) { group in
                    Text(verbatim: [several ? machineOf[group.mid] : nil, (["G\(group.goal)", group.title].compactMap { $0 }).joined(separator: " ")]
                            .compactMap { $0 }.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .listRowSeparator(.hidden, edges: .bottom)
                    ForEach(group.items) { TaskRow(mid: $0.mid, task: $0.task, agents: agents, today: today) }
                }
            } header: {
                Text("\(Text(title)) · \(items.count)")
            }
        }
    }

    @ViewBuilder
    private func goalsPart(_ shelves: [Shelf], today: String, agents: [String: Placed], several: Bool) -> some View {
        ForEach(shelves) { shelf in
            let nodes = openTree(shelf.book)
            let ended = shelf.book.goals.filter { $0.state != .open }
            let progress = progressOf(shelf.book)
            if !nodes.isEmpty || !ended.isEmpty {
                Section {
                    GoalTreeRows(mid: shelf.mid, nodes: nodes, progress: progress, agents: agents, today: today)
                    if !ended.isEmpty {
                        DisclosureGroup(isExpanded: endedOpen(shelf.mid)) {
                            ForEach(ended) { GoalRow(mid: shelf.mid, goal: $0, progress: progress[$0.id]) }
                        } label: {
                            Text("Ended \(ended.count)").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                } header: {
                    if several {
                        Text(verbatim: "\(shelf.machine) · \(shelf.book.tasks.filter { !$0.state.ended }.count)")
                    }
                }
            }
        }
    }

    /// Whether machine `mid`'s ended goals are unfolded, kept on this device.
    private func endedOpen(_ mid: String) -> Binding<Bool> {
        Binding {
            store.prefs.endedGoalsOpen.contains(mid)
        } set: { open in
            let others = store.prefs.endedGoalsOpen.filter { $0 != mid }
            store.prefs.endedGoalsOpen = open ? others + [mid] : others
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
