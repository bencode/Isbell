// Which worktree a project's files are browsed in: found by branch or directory. As
// web/src/shell/mobile/files/worktree-sheet.tsx.

import IsbellKit
import SwiftUI

struct WorktreeSheet: View {
    let roots: [FilesRoot]
    let current: String?
    let choose: (FilesRoot) -> Void
    @State private var query = ""

    var body: some View {
        let needle = query.trimmingCharacters(in: .whitespaces)
        let found = matchRoots(roots, query)
        PickSheet(title: "Switch worktree", prompt: "Find a worktree", query: $query, current: current,
                  empty: found.isEmpty) {
            Section {
                ForEach(found) { r in
                    PickRow(name: r.branch ?? String(localized: "detached"), path: r.display, query: needle,
                            tag: r.own ? "here" : nil, current: r.key == current) { choose(r) }
                        .id(r.key)
                }
            } header: {
                needle.isEmpty ? Text("\(roots.count) worktrees") : Text(verbatim: "\(found.count) / \(roots.count)")
            }
        }
    }
}
