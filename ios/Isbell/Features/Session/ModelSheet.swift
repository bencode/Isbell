// The agent's /model menu as a panel from the bottom, as tall as what it shows: what the menu shows,
// one step of it after another, each tap pressing the agent's own keys. As
// web/src/features/session/model-panel.tsx.

import IsbellKit
import SwiftUI

struct ModelSheet: View {
    @Environment(SpaceStore.self) private var store
    let kind: String?
    let model: MenuModel
    /// The screen's height.
    let height: CGFloat
    let openTerminal: () -> Void
    @State private var words = ""
    /// The words last given to the agent, which may take them otherwise.
    @State private var given = ""
    @FocusState private var searching: Bool
    /// How tall its parts are: what is over the rows, they, and what is under them.
    @State private var top: CGFloat = 44
    @State private var rowsHeight: CGFloat = 60
    @State private var bottom: CGFloat = 20

    var body: some View {
        let menu = model.shown
        VStack(spacing: 12) {
            VStack(spacing: 12) {
                heading(menu)
                if let body = menu?.body, menu?.step != .models {
                    Text(verbatim: body).font(.footnote).foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if menu?.search != nil { search }
            }
            // Larger, they would leave the rows no room.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { top = $0 }
            if let menu {
                ScrollView {
                    rows(menu).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { rowsHeight = $0 }
                }
                .scrollBounceBehavior(.basedOnSize)
                // Another part of the list is shown from its top.
                .id(menu.rows.first?.id)
            } else if model.problem == nil {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Opening the agent's models…")
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { rowsHeight = $0 }
            }
            foot(menu)
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { bottom = $0 }
        }
        .padding(.horizontal, 16)
        .padding(.top, 16)
        .padding(.bottom, 8)
        .frame(maxHeight: .infinity, alignment: .top)
        .presentationDetents([.height(min(height * 0.85, top + bottom + 48 + (menu == nil && model.problem != nil ? 0 : rowsHeight)))])
        .presentationDragIndicator(.visible)
        .presentationBackground(Palette.bg)
    }

    private func heading(_ menu: ModelMenu?) -> some View {
        Text(title(menu))
            .font(.headline)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 48)
            .frame(maxWidth: .infinity, minHeight: 44)
            .overlay(alignment: .trailing) {
                Button { model.close(store.space) } label: {
                    Label("Close", systemImage: "xmark")
                        .labelStyle(.iconOnly)
                        .font(.system(size: 15, weight: .semibold))
                        .frame(width: 44, height: 44)
                        .contentShape(.circle)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
            }
    }

    private func title(_ menu: ModelMenu?) -> LocalizedStringKey {
        switch menu?.step {
        case .models: "Choose a model"
        case .levels: "How hard it thinks"
        case .confirm: "Switch models?"
        case nil: model.problem == nil ? "Choose a model" : "Model"
        }
    }

    private var search: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
            TextField("Search models", text: $words)
                .focused($searching)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .submitLabel(.done)
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 44)
        .background(Palette.raised, in: .rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(searching ? Palette.accent : Palette.line, lineWidth: 1) }
        .onAppear {
            words = model.shown?.search ?? ""
            given = words
        }
        // Given once they are no longer being typed, and nothing else is on its way.
        .task(id: Typed(words: words, working: model.working)) {
            guard !model.working, words != given, await pause(.milliseconds(300)), let menu = model.shown else { return }
            given = words
            model.move(store.space, .search(words), on: menu)
        }
    }

    private struct Typed: Hashable {
        let words: String
        let working: Bool
    }

    private func rows(_ menu: ModelMenu) -> some View {
        VStack(spacing: 6) {
            if menu.above > 0 { more(menu, up: true, count: menu.above) }
            ForEach(menu.rows) { row in
                let taking = model.doing == .pick(row.id) && !movesOnly(kind, menu)
                Button { model.move(store.space, .pick(row.id), on: menu) } label: { label(row, taking: taking) }
                    .buttonStyle(Still())
                    .opacity(busy && !taking ? 0.5 : 1)
                    .accessibilityAddTraits(row.current ? .isSelected : [])
            }
            if menu.rows.isEmpty {
                Text("None match").font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 60)
            }
            if menu.below > 0 { more(menu, up: false, count: menu.below) }
        }
        .disabled(model.working)
    }

    /// Something other than the search is on its way, which leaves the list as it is until found.
    private var busy: Bool {
        if case .search = model.doing { false } else { model.working }
    }

    private func label(_ row: ModelRow, taking: Bool) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: row.label).font(.subheadline)
                if taking || row.note != nil {
                    // As tall as before, for the panel to keep still.
                    Text(verbatim: row.note ?? "").opacity(taking ? 0 : 1)
                        .overlay(alignment: .topLeading) { if taking { Text("Switching…").fixedSize() } }
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if taking {
                ProgressView()
            } else if row.current {
                Image(systemName: "checkmark").fontWeight(.medium).foregroundStyle(Palette.accent).accessibilityLabel("Now")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(Palette.raised, in: .rect(cornerRadius: 10))
        .overlay {
            RoundedRectangle(cornerRadius: 10)
                .strokeBorder(row.at || taking ? Palette.accent.opacity(0.6) : Palette.line, lineWidth: 1)
        }
        .contentShape(.rect)
    }

    private func more(_ menu: ModelMenu, up: Bool, count: Int) -> some View {
        Button { model.move(store.space, .more(up: up), on: menu) } label: {
            // The menu may only say that there are more.
            Group {
                if count > 1 {
                    if up { Text("\(count) more above") } else { Text("\(count) more below") }
                } else {
                    if up { Text("More above") } else { Text("More below") }
                }
            }
            .font(.subheadline)
            .foregroundStyle(.tint)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(Still())
        .opacity(busy ? 0.5 : 1)
    }

    private func foot(_ menu: ModelMenu?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if kind == "agy", menu != nil {
                Text("This becomes agy's default model too")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.warn)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.ask, in: .rect(cornerRadius: 10))
                    .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.askLine, lineWidth: 1) }
            }
            if let menu, movesOnly(kind, menu) { setting(menu) }
            switch model.problem {
            case .lost, .stillUp:
                TerminalHint(text: "Its menu cannot be read here; choose in the", openTerminal: openTerminal)
                    .foregroundStyle(Palette.danger)
            case .failed(let error):
                TerminalHint(text: failure(error), openTerminal: openTerminal).foregroundStyle(Palette.danger)
            case nil:
                if kind != "agy" {
                    Text("For this session only; new ones keep the default").font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// How hard the model under the cursor is to think, and taking both.
    private func setting(_ menu: ModelMenu) -> some View {
        let taking = model.doing == .take
        return HStack(spacing: 10) {
            if let effort = menu.effort {
                step("Less effort", systemImage: "chevron.left") { model.move(store.space, .effort(up: false), on: menu) }
                Text("Effort: \(Text(effortName(effort)))").font(.subheadline).lineLimit(2).minimumScaleFactor(0.8)
                step("More effort", systemImage: "chevron.right") { model.move(store.space, .effort(up: true), on: menu) }
            }
            Spacer(minLength: 0)
            Button { model.move(store.space, .take, on: menu) } label: {
                HStack(spacing: 8) {
                    if taking { ProgressView().tint(Palette.bg) }
                    Text(taking ? "Switching…" : "Switch").fixedSize()
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Palette.bg)
                .padding(.horizontal, 14)
                .frame(minWidth: 88, minHeight: 44)
                .background(Palette.accent, in: .rect(cornerRadius: 10))
                .contentShape(.rect)
            }
            .buttonStyle(Still())
            .opacity(busy && !taking ? 0.5 : 1)
        }
        .disabled(model.working)
    }

    private func step(_ label: LocalizedStringKey, systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(label, systemImage: systemImage)
                .labelStyle(.iconOnly)
                .font(.system(size: 14, weight: .semibold))
                .frame(width: 44, height: 44)
                .background(Palette.raised, in: .rect(cornerRadius: 10))
                .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.line, lineWidth: 1) }
                .contentShape(.rect)
        }
        .buttonStyle(Still())
        .opacity(busy ? 0.5 : 1)
    }

    private func failure(_ error: CallError) -> LocalizedStringKey {
        switch error.code {
        case "timeout": "The machine did not answer in time."
        case "disconnected": "Not connected to the relay."
        case "machine_offline": "The machine is offline."
        default: "\(error.msg)"
        }
    }
}

/// Not dimmed while disabled: what is on its way stays clear, and the rest is dimmed here.
private struct Still: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.6 : 1)
    }
}
