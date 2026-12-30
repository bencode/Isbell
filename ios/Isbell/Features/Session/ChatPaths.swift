// The paths a session's chat mentions, made links that open them in Files: found in the agent's words
// and in what was asked, as web/src/features/session/mention-text.tsx; a file opens to be read, a
// folder in the tree. Those that are links only where the machine has the file are words until it
// says so; whether another is there is left to opening it.

import IsbellKit
import SwiftUI
import os

/// The paths a chat can open: those into the roots of its project, and files elsewhere on its machine.
struct ChatPaths: Equatable {
    /// The machine that may be asked for its files, and what it said.
    struct Machine: Equatable {
        let mid: String
        let held: FilesHeld

        static func == (a: Self, b: Self) -> Bool { a.mid == b.mid && a.held === b.held }
    }

    let roots: [FilesRoot]
    /// The directory its agent works in.
    let cwd: String
    /// nil while it cannot be asked: it is offline, or only its agents are shared with the user.
    let machine: Machine?

    enum Piece {
        case text(String)
        case path(Mention)
    }

    /// What is found in some words, and the directories to ask the machine for (`ask`) to know the rest.
    struct Found<Value> {
        var value: Value
        var asks: Set<String> = []
    }

    func find(_ text: String) -> Found<[Piece]> {
        var asks: Set<String> = []
        let pieces = mentions(text, roots: roots, cwd: cwd).map { piece -> Piece in
            switch piece {
            case .text(let text): return .text(text)
            case .path(let mention): return opens(mention) ? .path(mention) : .text(mention.text)
            case .perhaps(let text, let places):
                guard let machine else { return .text(text) }
                asks.formUnion(places.map(\.dir))
                return decide(places) { machine.held.holds(machine.mid, $0) }.map(Piece.path) ?? .text(text)
            }
        }
        return Found(value: pieces, asks: asks)
    }

    func ask(_ dirs: Set<String>) {
        guard let machine else { return }
        for dir in dirs { machine.held.ask(machine.mid, dir) }
    }

    /// `text` with each path in it a link, but in code blocks; a link whose address is a path opens it.
    func linked(_ text: AttributedString) -> Found<AttributedString> {
        var linked = Found(value: text)
        let found = text.runs.flatMap { run -> [(Range<AttributedString.Index>, URL)] in
            if let href = run.link {
                guard let mention = IsbellKit.linked(href.absoluteString, roots: roots, cwd: cwd), opens(mention) else { return [] }
                return pathURL(mention).map { [(run.range, $0)] } ?? []
            }
            guard run.presentationIntent?.components.contains(where: { if case .codeBlock = $0.kind { true } else { false } }) != true
            else { return [] }
            var at = run.range.lowerBound
            let found = find(String(text[run.range].characters))
            linked.asks.formUnion(found.asks)
            return found.value.compactMap { piece in
                let (length, url): (Int, URL?) = switch piece {
                case .text(let plain): (plain.count, nil)
                case .path(let mention): (mention.text.count, pathURL(mention))
                }
                let end = text.characters.index(at, offsetBy: length)
                defer { at = end }
                return url.map { (at..<end, $0) }
            }
        }
        for (range, url) in found {
            linked.value[range].link = url
            linked.value[range].foregroundColor = Palette.accent
            linked.value[range].underlineStyle = .single
        }
        return linked
    }

    /// The path `text` is, where it is wholly one.
    func whole(_ text: String) -> Found<Mention?> {
        let found = find(text)
        guard found.value.count == 1, case .path(let mention) = found.value[0], mention.text == text else {
            return Found(value: nil, asks: found.asks)
        }
        return Found(value: mention, asks: found.asks)
    }

    /// A file outside the roots is read only from a machine that gives its files.
    private func opens(_ mention: Mention) -> Bool {
        if case .outside = mention.to { machine != nil } else { true }
    }
}

extension EnvironmentValues {
    @Entry var chatPaths: ChatPaths? = nil
}

private let scheme = "isbell-path"

/// Where a mention leads, as a link that keeps it: `isbell-path:?root=<key>&rel=<rel>[&dir=1][&line=3-9]`,
/// or `isbell-path:?path=<path>[&line=3-9]` for a file outside the roots.
func pathURL(_ mention: Mention) -> URL? {
    var url = URLComponents()
    url.scheme = scheme
    let line = mention.line.map { [URLQueryItem(name: "line", value: $0.param)] } ?? []
    url.queryItems = switch mention.to {
    case .inside(let root, let rel, let dir):
        [URLQueryItem(name: "root", value: root), URLQueryItem(name: "rel", value: rel)]
            + (dir ? [URLQueryItem(name: "dir", value: "1")] : line)
    case .outside(let path):
        [URLQueryItem(name: "path", value: path)] + line
    }
    return url.url
}

extension View {
    /// Finds the paths in the chat under it, and opens one tapped.
    func chatPaths(_ project: Project?, cwd: String?, held: FilesHeld?) -> some View {
        modifier(ChatPathsHost(project: project?.path.isEmpty == false ? project.map(steady) : nil, cwd: cwd, held: held))
    }
}

/// Without what changes of a project as its agents work: with it, their news would draw the whole chat again.
private func steady(_ project: Project) -> Project {
    var project = project
    (project.sessions, project.shells, project.updated) = ([], [], nil)
    return project
}

private struct ChatPathsHost: ViewModifier {
    @Environment(SpaceStore.self) private var store
    let project: Project?
    let cwd: String?
    /// Handed in: read from the store here, any machine's news would draw the whole chat again.
    let held: FilesHeld?
    /// Its own directory alone until the machine says which worktrees there are.
    @State private var roots: [FilesRoot]?
    @State private var opened: Opened?

    private enum Opened: Hashable {
        case file(FileRoute)
        case folder(FilesRoute)
    }

    func body(content: Content) -> some View {
        let roots = project.map { roots ?? rootsOf($0, []) } ?? []
        content
            .environment(\.chatPaths, project.map { project in
                ChatPaths(roots: roots, cwd: cwd ?? project.path, machine: held.map { .init(mid: project.mid, held: $0) })
            })
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == scheme else { return .systemAction }
                opened = openedOf(url, roots)
                return opened == nil ? .discarded : .handled
            })
            .navigationDestination(item: $opened) { opened in
                switch opened {
                case .file(let route): FileView(route: route)
                case .folder(let route): FilesView(route: route)
                }
            }
            .task(id: project?.id) { await readRoots() }
    }

    private func openedOf(_ url: URL, _ roots: [FilesRoot]) -> Opened? {
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let value = { (name: String) in query.first { $0.name == name }?.value }
        guard let project else { return nil }
        if let path = value("path") {
            return .file(FileRoute(mid: project.mid, path: path, rel: nameOf(path), outside: true, line: Lines(param: value("line"))))
        }
        guard let key = value("root"), let rel = value("rel"),
              let root = roots.first(where: { $0.key == key }) else { return nil }
        let path = joinPath(root.path, rel)
        return value("dir") == nil
            ? .file(FileRoute(mid: project.mid, path: path, rel: rel, projectId: project.id, line: Lines(param: value("line"))))
            : .folder(FilesRoute(projectId: project.id, at: path))
    }

    /// The worktrees as the machine has them; a failure keeps the project's own directory.
    private func readRoots() async {
        guard let project, project.online else { return }
        do throws(CallError) {
            roots = rootsOf(project, try await worktrees(store.call, mid: project.mid, path: project.path))
        } catch {
            logger.warning("could not list the worktrees of \(project.path): \(error.msg)")
        }
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "chat-paths")
