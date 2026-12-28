// The menu `@` opens above the reply box: the files of the agent's directory and the other roles on
// its machine, to name to it. As web/src/features/session/mention-menu.tsx.

import IsbellKit
import Observation
import OSLog
import SwiftUI

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "mention")

/// The files last listed and found in an agent's directory. Kept from one `@` to the next, so that
/// the menu does not come up empty each time.
@Observable
final class MentionFiles {
    private var root: String?
    private var entries: [DirEntry]?
    private var found: (query: String, paths: [String])?

    /// What `query` offers in `root`: what the directory holds, or what was found, that of an earlier
    /// query meanwhile.
    func items(_ query: String, root: String) -> [MentionItem] {
        guard root == self.root else { return [] }
        return query.isEmpty ? rootFileItems(entries ?? []) : fileItems(found?.paths ?? [], query: query)
    }

    /// Whether what `query` offers is still on its way.
    func waits(_ query: String, root: String) -> Bool {
        root != self.root || (query.isEmpty ? entries == nil : found?.query != query)
    }

    /// Asks machine `mid` for `query`, once the typing stops; cancelled as it goes on.
    func load(_ query: String, call: Caller, mid: String, root: String) async {
        if root != self.root {
            self.root = root
            entries = nil
            found = nil
        }
        do {
            if query.isEmpty {
                let listed = try await listDir(call, mid: mid, path: root).entries
                if !Task.isCancelled { entries = listed }
            } else {
                try await Task.sleep(for: .milliseconds(150))
                let paths = try await searchFiles(call, mid: mid, root: root, query: query).paths
                if !Task.isCancelled { found = (query, paths) }
            }
        } catch {
            guard !Task.isCancelled else { return }
            logger.warning("could not list the files to name: \(error)")
            if query.isEmpty { entries = entries ?? [] } else { found = (query, []) }
        }
    }
}

struct MentionList: View {
    @Environment(SpaceStore.self) private var store
    let session: Session
    let query: String
    let files: MentionFiles
    let pick: (MentionItem) -> Void
    @State private var scope = MentionScope.all

    var body: some View {
        let root = filesRoot
        let roles = roleItems(roles, query: query, me: myRole)
        let view = mentionView(scope: scope, query: query, roles: roles,
                               files: root.map { files.items(query, root: $0) } ?? [])
        let waits = root.map { files.waits(query, root: $0) } ?? false
        // Nothing can be offered: no menu, rather than one that never has anything.
        if root != nil || !query.isEmpty || !roles.isEmpty {
            ComposerMenu(key: "\(view.scope.rawValue)\n\(query)") {
                tabs(view)
                Palette.line.frame(height: 1)
            } rows: {
                ForEach(view.sections, id: \.kind) { section in
                    heading(section, first: section.kind == view.sections.first?.kind)
                    ForEach(section.items) { item in
                        ComposerMenuRow { pick(item) } content: { row(item) }
                    }
                }
                if view.sections.isEmpty {
                    empty(view.scope, waits: waits)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(10)
                }
            } foot: {
                Palette.line.frame(height: 1)
                Text("Type to filter · tap a folder to open it")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            }
            .task(id: "\(root ?? "")\n\(query)") {
                if let root { await files.load(query, call: store.call, mid: session.mid, root: root) }
            }
        }
    }

    /// Where its files are asked for; nil where its machine cannot tell them.
    private var filesRoot: String? {
        guard let cwd = session.cwd, !cwd.isEmpty,
              let machine = store.space.machines.first(where: { $0.id == session.mid }), machine.online,
              ["isbell.file.list", "isbell.file.search"].allSatisfy(machine.state.caps.methods.contains) else { return nil }
        return cwd
    }

    private var here: Project? {
        session.cwd.flatMap { projectHolding(store.projects, mid: session.mid, path: $0) }
    }

    private var myRole: String? {
        store.projects.lazy.flatMap { p in p.sessions.map { Placed(session: $0, project: p) } }
            .first { $0.id == session.id }
            .flatMap { store.space.roleOf($0)?.name }
    }

    /// The roles in the book of its machine, running or not, with where each runs or ran.
    private var roles: [MentionRole] {
        let here = here?.id
        let lanes = store.lanes
        var running = Set<String>()
        let live = (lanes.asking + lanes.running + lanes.finished.reversed() + lanes.standing).compactMap { p -> MentionRole? in
            guard p.session.mid == session.mid, let name = store.space.roleOf(p)?.name,
                  running.insert(name.lowercased()).inserted else { return nil }
            return MentionRole(name: name, live: true, here: p.project.id == here, kind: p.session.kind,
                               place: p.project.display)
        }
        guard let book = store.space.roles[session.mid] else { return live }
        return live + awayRoles(book, running: running).map { away in
            guard let last = away.last else { return MentionRole(name: away.name, live: false) }
            let project = last.dir.flatMap { projectHolding(store.projects, mid: session.mid, path: $0) }
            return MentionRole(name: away.name, live: false, here: project != nil && project?.id == here,
                               kind: last.agent, place: project?.display ?? last.dir, at: last.at)
        }
    }

    // MARK: Its parts

    private func tabs(_ view: MentionView) -> some View {
        HStack(spacing: 4) {
            tab(.all, "All", nil, view)
            tab(.files, "Files", query.isEmpty ? nil : view.fileCount, view)
            tab(.roles, "Roles", view.roleCount, view)
            Spacer(minLength: 0)
            if !query.isEmpty {
                Text(verbatim: "@\(query)")
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.head)
                    .layoutPriority(-1)
            }
        }
        .padding(.horizontal, 8)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    private func tab(_ to: MentionScope, _ name: LocalizedStringKey, _ count: Int?, _ view: MentionView) -> some View {
        let on = view.scope == to
        return Button { scope = to } label: {
            HStack(spacing: 4) {
                Text(name)
                if let count, count > 0 { Text(verbatim: "\(count)").font(.caption2.monospaced()) }
            }
            .font(.footnote.weight(on ? .semibold : .medium))
            .foregroundStyle(on ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.secondary))
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 11)
            .padding(.vertical, 4)
            .background(on ? Palette.accentSoft : .clear, in: .capsule)
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(to != .files && query.contains("/"))
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func heading(_ section: MentionSection, first: Bool) -> some View {
        VStack(spacing: 0) {
            if !first { Palette.line.frame(height: 1).padding(.top, 4) }
            HStack(spacing: 6) {
                if section.kind == .files {
                    Text("Files")
                    if let within { Text(verbatim: "· \(within)").font(.caption.monospaced()).truncationMode(.head) }
                } else {
                    Text("Roles")
                }
                Spacer(minLength: 0)
                if section.truncated {
                    Button { scope = section.kind } label: {
                        Group {
                            if section.kind == .roles {
                                Text("All \(section.total) roles →")
                            } else if query.isEmpty {
                                Text("Browse all →")
                            } else {
                                Text("All \(section.total) files →")
                            }
                        }
                        .foregroundStyle(Palette.accent)
                        .frame(minHeight: 36)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .fixedSize()
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .frame(minHeight: 28)
            // Large, its two ends would leave each other no room.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        }
    }

    /// The directory the files shown are in, where they are all in one.
    private var within: String? {
        if query.hasSuffix("/") { return query }
        guard query.isEmpty, let cwd = session.cwd else { return nil }
        return here.map { $0.display + cwd.dropFirst($0.path.count) } ?? cwd
    }

    @ViewBuilder private func empty(_ scope: MentionScope, waits: Bool) -> some View {
        switch scope {
        case .roles: Text("No matching role")
        case _ where waits: Text("Searching files…")
        case .files: Text("No matching file or folder")
        case .all: Text("No role or file matches")
        }
    }

    @ViewBuilder private func row(_ item: MentionItem) -> some View {
        switch item {
        case .role(let role): roleRow(role)
        case .file(let path): fileRow(path, dir: false)
        case .dir(let path): fileRow(path, dir: true)
        }
    }

    @ViewBuilder private func roleRow(_ role: MentionRole) -> some View {
        Circle()
            .strokeBorder(role.live ? .clear : .secondary, lineWidth: 1.5)
            .background(role.live ? Palette.ok : .clear, in: .circle)
            .frame(width: 8, height: 8)
        Text(lit(AttributedString(role.name))).font(.subheadline.weight(.medium)).layoutPriority(2)
        if let kind = role.kind { Text(verbatim: kind).font(.caption.monospaced()).foregroundStyle(.secondary) }
        if role.live, role.here {
            Text("this project")
                .font(.caption2)
                .foregroundStyle(Palette.accent)
                .padding(.horizontal, 6)
                .padding(.vertical, 1)
                .background(Palette.accentSoft, in: .rect(cornerRadius: 4))
                .layoutPriority(1)
        }
        Spacer(minLength: 0)
        Text(verbatim: [when(role), role.place].compactMap(\.self).joined(separator: " · "))
            .font(.caption)
            .foregroundStyle(.secondary)
    }

    private func when(_ role: MentionRole) -> String? {
        role.live ? String(localized: "running") : role.at.map { String(localized: "last \(bookDay($0))") }
    }

    @ViewBuilder private func fileRow(_ path: String, dir: Bool) -> some View {
        Image(systemName: dir ? "folder" : "doc.text")
            .font(.footnote)
            .foregroundStyle(dir ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.secondary))
            .frame(minWidth: 20)
        Text(shown(path, dir: dir)).font(.footnote.monospaced()).truncationMode(.middle)
        Spacer(minLength: 0)
        if dir {
            Image(systemName: "chevron.right")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .accessibilityLabel("Folder: pick to go into it")
        }
    }

    /// A path, the directories before its name faint.
    private func shown(_ path: String, dir: Bool) -> AttributedString {
        let cut = path.lastIndex(of: "/").map(path.index(after:)) ?? path.startIndex
        var before = AttributedString(path[..<cut])
        before.foregroundColor = .secondary
        var end = AttributedString(dir ? "/" : "")
        end.foregroundColor = .secondary
        return lit(before + AttributedString(path[cut...])) + end
    }

    /// `text` with what was typed marked where it is found first.
    private func lit(_ text: AttributedString) -> AttributedString {
        var text = text
        if !query.isEmpty, let found = text.range(of: query, options: .caseInsensitive) {
            text[found].foregroundColor = Palette.accent
            text[found].inlinePresentationIntent = .stronglyEmphasized
        }
        return text
    }
}
