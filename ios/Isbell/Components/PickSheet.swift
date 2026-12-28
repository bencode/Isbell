// A sheet to find one of many by name or path: the project and the worktree files are browsed in. It
// opens at the one shown now. As web/src/shell/mobile/pick-sheet.tsx.

import SwiftUI

struct PickSheet<Rows: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: LocalizedStringKey
    let prompt: LocalizedStringKey
    @Binding var query: String
    /// The id of the row shown now.
    let current: String?
    let empty: Bool
    @ViewBuilder let rows: Rows

    var body: some View {
        NavigationStack {
            ScrollViewReader { list in
                List { rows.listRowBackground(Palette.raised) }
                    .paletteList()
                    .onAppear { if let current { list.scrollTo(current, anchor: .center) } }
            }
            .overlay { if empty { ContentUnavailableView.search(text: query) } }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text(prompt))
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button(role: .close) { dismiss() } }
            }
        }
        .presentationDetents([.fraction(0.75), .large])
    }
}

/// One to pick; picked, its sheet closes.
struct PickRow: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.isEnabled) private var enabled
    let name: String
    let path: String
    let query: String
    var tag: LocalizedStringKey? = nil
    let current: Bool
    let pick: () -> Void

    var body: some View {
        Button {
            pick()
            dismiss()
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(marked(name, query)).font(.subheadline.weight(.semibold))
                    Text(marked(path, query))
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.head)
                }
                Spacer(minLength: 8)
                if let tag { Text(tag).font(.caption2).foregroundStyle(.secondary) }
                if current { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
            }
            .opacity(enabled ? 1 : 0.45)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}
