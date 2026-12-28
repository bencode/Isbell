// A project's files: the tree of its directory, or of another worktree of its repository, either
// picked above it, and the files found by path as a search is typed. As web/src/shell/mobile/files/*.

import IsbellKit
import SwiftUI
import os

struct FilesRoute: Hashable {
    /// A `Project.id`.
    let projectId: String
    /// Opened to this directory: in the root holding it, its folders open down to it.
    var at: String? = nil
}

/// A project's files, pushed over where they were opened from.
struct FilesView: View {
    let route: FilesRoute
    /// Another project, picked since.
    @State private var picked: String?

    var body: some View {
        let id = picked ?? route.projectId
        FilesBrowser(projectId: id, at: picked == nil ? route.at : nil) { picked = $0 }.id(id)
    }
}

/// The files of one project, the same pushed and in the Files tab. What is looked at is kept, for the
/// tab to show it, and the project to come back to its worktree.
struct FilesBrowser: View {
    @Environment(SpaceStore.self) private var store
    let projectId: String
    /// Opened to this directory: in the root holding it, its folders open down to it.
    var at: String? = nil
    /// The root of the Files tab, which keeps the tab bar, rather than a page pushed over a tab.
    var asTab = false
    /// Another project is picked, by its `Project.id`.
    let pick: (String) -> Void
    /// nil until its machine said which worktrees there are, or failed to.
    @State private var roots: [FilesRoot]?
    @State private var tree = FileTree()
    @State private var opened: FileRoute?
    /// The path of the file opened last, marked where it is listed.
    @State private var seen: String?
    @State private var searching = false
    /// As typed, and searched for once typing pauses.
    @State private var text = ""
    @State private var query = ""
    @State private var found: Result<Found, CallError>?
    @State private var placed = false
    /// Listing the worktrees: as many asking at once ask once.
    @State private var listing = false

    private struct Search: Hashable {
        let root: String
        let query: String
    }

    var body: some View {
        let project = store.projects.first { $0.id == projectId }
        // Its own directory is known before the worktrees are; one gone gives way to it.
        let known = roots ?? project.map { at == nil ? rootsOf($0, []) : [] } ?? []
        let root = known.first { $0.key == store.prefs.filesRoots[projectId] } ?? roots?.first
        content(project, root)
            .safeAreaInset(edge: .top, spacing: 0) {
                FilesPickLine(project: project, roots: roots ?? [], root: root, searching: $searching, text: $text,
                              pickProject: pick, pickRoot: { store.prefs.filesRoots[projectId] = $0.key },
                              readRoots: { if let project { await readRoots(project) } })
            }
            .navigationTitle("Files")
            // As a tab, its title as the other tabs have theirs.
            .toolbarTitleDisplayMode(asTab ? .inlineLarge : .inline)
            .toolbarVisibility(asTab ? .automatic : .hidden, for: .tabBar)
            .task(id: text) {
                if await pause(.milliseconds(300)) { query = text.trimmingCharacters(in: .whitespaces) }
            }
            .task(id: project?.online) { if let project { await readRoots(project) } }
            .onChange(of: root?.key) {
                text = ""
                query = ""
                searching = false
            }
            .onAppear { if project != nil { store.prefs.filesProject = projectId } }
            .navigationDestination(item: $opened) { FileView(route: $0) }
    }

    @ViewBuilder private func content(_ project: Project?, _ root: FilesRoot?) -> some View {
        if let why = unavailable(project) {
            ContentUnavailableView { why }
        } else if let project, let root {
            List {
                Group {
                    if query.isEmpty {
                        FileLevel(tree: tree, mid: project.mid, root: root, rel: "", seen: seen, openFile: show)
                    } else {
                        FoundFiles(found: found, mid: project.mid, root: root, query: query, seen: seen, openFile: show)
                    }
                }
                .listRowBackground(Palette.bg)
            }
            .paletteList()
            .listStyle(.plain)
            .environment(\.defaultMinListRowHeight, 44)
            .refreshable {
                await readRoots(project)
                await tree.refresh(store.call, mid: project.mid, root: root)
            }
            .task(id: Search(root: root.path, query: query)) { await search(project.mid, root) }
            // Another worktree from its top.
            .id(root.key)
        } else {
            ProgressView()
        }
    }

    private func show(_ file: FileRoute) {
        seen = file.path
        opened = file
    }

    /// Why the files cannot be read, if they cannot; as web/src/features/files/notes.ts.
    private func unavailable(_ project: Project?) -> Label<Text, Image>? {
        guard let project else {
            return store.space.loaded ? Label("This project is gone", systemImage: "folder.badge.questionmark") : nil
        }
        if !project.online { return Label("The machine is offline", systemImage: "desktopcomputer") }
        let caps = store.space.machines.first { $0.id == project.mid }?.state.caps
        if caps.map({ !$0.methods.contains("isbell.file.list") }) == true {
            return Label("isbell on \(project.machine) is too old to browse files. Update it there.", systemImage: "arrow.up.circle")
        }
        if project.path.isEmpty { return Label("This project has no directory", systemImage: "folder") }
        return nil
    }

    /// The worktrees as the machine has them; a failure keeps those read before, or else leaves the
    /// project's own directory. The first time, the root it was opened to.
    private func readRoots(_ project: Project) async {
        guard project.online, !project.path.isEmpty, !listing else { return }
        listing = true
        defer { listing = false }
        do throws(CallError) {
            roots = rootsOf(project, try await worktrees(store.call, mid: project.mid, path: project.path))
        } catch {
            logger.warning("could not list the worktrees of \(project.path): \(error.msg)")
            if roots == nil { roots = rootsOf(project, []) }
        }
        guard !placed else { return }
        placed = true
        if let at, let held = rootHolding(roots ?? [], at) {
            store.prefs.filesRoots[projectId] = held.root.key
            if !held.rel.isEmpty { store.prefs.openDown(held.root.key, to: held.rel) }
        }
    }

    private func search(_ mid: String, _ root: FilesRoot) async {
        found = nil
        guard !query.isEmpty else { return }
        let result: Result<Found, CallError>
        do throws(CallError) {
            result = .success(try await searchFiles(store.call, mid: mid, root: root.path, query: String(query.prefix(200))))
        } catch {
            result = .failure(error)
        }
        // A search typed over since: what it found would show over what the newer one finds.
        if !Task.isCancelled { found = result }
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "files")
