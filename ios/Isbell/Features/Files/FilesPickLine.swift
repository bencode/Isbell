// The line above a project's files: the project and the worktree shown, each picked from a sheet, and
// a search that takes the line over while it is wanted. As web/src/shell/mobile/files/tree.tsx.

import IsbellKit
import SwiftUI

struct FilesPickLine: View {
    let project: Project?
    let roots: [FilesRoot]
    /// nil while it is not known, or where the files cannot be read.
    let root: FilesRoot?
    @Binding var searching: Bool
    @Binding var text: String
    let pickProject: (String) -> Void
    let pickRoot: (FilesRoot) -> Void
    let readRoots: () async -> Void
    @State private var choosingProject = false
    @State private var choosingRoot = false
    @FocusState private var typing: Bool

    var body: some View {
        HStack(spacing: 8) {
            if searching { search } else { picks }
        }
        // Larger, the names would have no room left.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
        .background(Palette.bg)
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
        .sheet(isPresented: $choosingProject) { ProjectPicker(current: project?.id, pick: pickProject) }
        .sheet(isPresented: $choosingRoot) {
            WorktreeSheet(roots: roots, current: root?.key, choose: pickRoot).task { await readRoots() }
        }
    }

    @ViewBuilder private var picks: some View {
        Button { choosingProject = true } label: {
            chip { Text(verbatim: project?.name ?? String(localized: "Projects")) }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Switch project")
        if roots.count > 1, let root {
            Button { choosingRoot = true } label: {
                chip {
                    Image(systemName: "arrow.triangle.branch").foregroundStyle(.secondary)
                    Text(verbatim: root.branch ?? String(localized: "detached"))
                }
            }
            .buttonStyle(.plain)
            .accessibilityHint("Switch worktree")
        }
        Spacer(minLength: 0)
        if root != nil {
            Button("Find a file", systemImage: "magnifyingglass") { searching = true }
                .labelStyle(.iconOnly)
                .font(.system(size: 19))
                .foregroundStyle(Palette.accent)
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
    }

    private func chip(@ViewBuilder _ name: () -> some View) -> some View {
        HStack(spacing: 7) {
            name()
            Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
        }
        .font(.subheadline.weight(.semibold))
        .lineLimit(1)
        .padding(.horizontal, 11)
        .frame(minHeight: 44)
        .background(Palette.raised, in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.line, lineWidth: 1) }
        .contentShape(.rect)
    }

    @ViewBuilder private var search: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
            TextField("Find a file", text: $text)
                .focused($typing)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .submitLabel(.search)
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 44)
        .background(Palette.raised, in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(typing ? Palette.accent : Palette.line, lineWidth: 1) }
        .onAppear { typing = true }
        Button("Cancel") {
            text = ""
            searching = false
        }
        .foregroundStyle(Palette.accent)
        .frame(minHeight: 44)
    }
}
