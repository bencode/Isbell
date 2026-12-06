// What a tab keeps behind ⋯ at the top: each machine's info, and the settings.

import SwiftUI

extension View {
    func moreMenu() -> some View {
        modifier(MoreMenu())
    }
}

private struct MoreMenu: ViewModifier {
    @Environment(SpaceStore.self) private var store
    @Environment(\.colorScheme) private var scheme
    @State private var shown: ShownMachine?
    @State private var settings = false

    private struct ShownMachine: Identifiable {
        let id: String
    }

    func body(content: Content) -> some View {
        content
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("More", systemImage: "ellipsis") {
                        Menu("Machines", systemImage: "desktopcomputer") {
                            ForEach(store.space.machines) { entry in
                                Button {
                                    shown = ShownMachine(id: entry.id)
                                } label: {
                                    Label(entry.state.machine.name, systemImage: entry.online ? "circle.fill" : "circle")
                                }
                            }
                        }
                        .disabled(store.space.machines.isEmpty)
                        Button("Settings", systemImage: "gearshape") { settings = true }
                    }
                }
            }
            .sheet(item: $shown) { MachineInfoSheet(mid: $0.id) }
            .sheet(isPresented: $settings) {
                // As this page is: a sheet open does not follow the theme set back to the system's.
                NavigationStack { SettingsView() }.preferredColorScheme(scheme)
            }
    }
}
