// A new task: a line of work handed to one of the roles agents run, a lead by default. It is sent to
// that agent as shown, for the agent to add the task and see to it as isbell-tools says; the sheet
// then opens its chat, to follow how it goes. As web/src/shell/mobile/tasks/new-task.tsx.

import IsbellKit
import SwiftUI

struct NewTaskSheet: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let onSent: (SessionRoute) -> Void
    @State private var picked: String?
    @State private var text = ""
    @State private var selectedSkills: [String] = []
    @State private var sending = false
    @State private var error: CallError?

    var body: some View {
        let choices = store.runningChoices
        // One asking the user would take the line for an answer to its question.
        let free = choices.filter { $0.placed.session.status != .blocked }
        let to = free.first { $0.key == picked } ?? free.first { $0.members > 0 } ?? free.first
        let toMid = to?.placed.session.mid
        let toProject = to?.placed.project.path
        let skillProjects = toProject.map { [$0] } ?? []
        let skillsState = store.skillsState(mid: toMid, projects: skillProjects, enabled: to != nil)
        let availableSkills = skillsForDispatch(skillsState.skills, project: toProject)
        let availableNames = Set(availableSkills.map(\.name))
        let validSkills = selectedSkills.filter { availableNames.contains($0) }
        let said = newTask(text, skills: validSkills)
        let ready = to != nil && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !sending
        NavigationStack {
            List {
                Group {
                    Section("Hand to") {
                        if choices.isEmpty {
                            Text("No agent has a role yet: start one from Agents first.").foregroundStyle(.secondary)
                        } else {
                            RolePicker(choices: choices, selection: Binding { to?.key } set: { picked = $0 },
                                       named: Set(choices.map(\.placed.session.mid)).count > 1, notAsking: true)
                        }
                    }
                    Section {
                        TextField("What to do", text: $text, axis: .vertical).lineLimit(4...8)
                        if !availableSkills.isEmpty {
                            SkillPicker(
                                skills: availableSkills,
                                selected: validSkills,
                                onChange: { selectedSkills = $0 },
                                disabled: sending)
                                .padding(.vertical, 2)
                        }
                    } header: {
                        Text("What to do")
                    } footer: {
                        if let to { SaidBox(label: Text("Sent to \(to.name):"), text: said).padding(.top, 8) }
                    }
                }
                .listRowBackground(Palette.raised)
            }
            .paletteList()
            .disabled(sending)
            .task(id: store.skillsCacheKey(mid: toMid, projects: skillProjects)) {
                store.ensureSkills(mid: toMid, projects: skillProjects)
            }
            .safeAreaInset(edge: .bottom) { footer(to, ready: ready, said: said) }
            .navigationTitle("New task")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }.disabled(sending)
                }
            }
        }
        .interactiveDismissDisabled(sending)
    }

    private func footer(_ to: RoleChoice?, ready: Bool, said: String) -> some View {
        VStack(spacing: 8) {
            if let error {
                Text(verbatim: error.msg).font(.footnote).foregroundStyle(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Button {
                if let to { Task { await send(to, said) } }
            } label: {
                Group {
                    if sending {
                        Text("Handing…")
                    } else if let to {
                        Text("Hand to \(to.name)")
                    } else {
                        Text("New task")
                    }
                }
                .font(.body.weight(.semibold))
                .lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 34)
            }
            .buttonStyle(.borderedProminent)
            .disabled(!ready)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private func send(_ to: RoleChoice, _ said: String) async {
        // A second tap can come before the button shows it is disabled.
        guard !sending else { return }
        sending = true
        error = nil
        let session = to.placed.session
        do throws(CallError) {
            try await prompt(store.call, mid: session.mid, paneId: session.paneId, text: said)
            dismiss()
            onSent(SessionRoute(mid: session.mid, paneId: session.paneId))
        } catch {
            self.error = error
            sending = false
        }
    }
}
