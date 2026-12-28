// The paths an agent mentions in what it says, found in the text so they can be opened. A word is a
// path only when it reads unmistakably as one. One leading into the project, or another of its
// worktrees, counts as it is: whether the file is there is left to opening it. A whole path leading
// elsewhere, or a name alone, counts once its machine is known to have the file; but one into the
// user's own directories on a Mac counts as it is, where its name is a file's. A link's address is
// already meant as one: any path in it counts. As web/src/model/files/mentions.ts, but for
// Windows paths.

import Foundation

/// `line`: the lines written after it, if any.
public struct Mention: Sendable, Hashable {
    public enum Target: Sendable, Hashable {
        /// `root`: the key of the root the path leads into; `rel`, where it leads in it.
        case inside(root: String, rel: String, dir: Bool)
        /// A file outside every root, by its whole path, `~/` for its machine's home.
        case outside(path: String)
    }

    public var text: String
    public var to: Target
    public var line: Lines? = nil
}

/// A file that may be on the machine: `name` in the directory `dir`, and what it is there.
public struct Place: Sendable, Hashable {
    public var dir: String
    public var name: String
    public var to: Mention
}

public enum MentionPiece: Sendable, Equatable {
    case text(String)
    case path(Mention)
    /// A path where the machine has the file, looked for in `places` in their order.
    case perhaps(String, places: [Place])
}

/// What `places` lead to: the first that holds the file; nil when none does, or while that is not known.
public func decide(_ places: [Place], holds: (Place) -> Bool?) -> Mention? {
    guard let at = places.first(where: { holds($0) != false }), holds(at) == true else { return nil }
    return at.to
}

// What words are cut at, the separators kept: spaces, quotes, brackets and the punctuation around a
// path in English or Chinese.
private nonisolated(unsafe) let separator = #/[\s"'`()\[\]{}<>,;，。；：、（）「」《》“”‘’]+/#
private nonisolated(unsafe) let trailing = #/[.:!?]+$/#
// A path is often written up against other words, with no space between. Before it: a label and its
// colon (one before digits is a line's, before '//' an address's), then Chinese. After it: Chinese,
// once its name has an extension.
private nonisolated(unsafe) let label = #/^[^\/]*:(?!\d|\/\/)/#.asciiOnlyDigits()
private nonisolated(unsafe) let chinese = #/^[^\x{0}-\x{7F}]+/#
private nonisolated(unsafe) let tail = #/[^\x{0}-\x{7F}][^\/.]*$/#
private nonisolated(unsafe) let fileExtension = #/\.[A-Za-z][A-Za-z\d]{0,7}$/#.asciiOnlyDigits()
// A word without a '/' is a file only with an extension that is plainly one.
private nonisolated(unsafe) let known =
    #/^[\w.-]*\w\.(?:tsx?|jsx?|mjs|cjs|json|mdx?|py|rs|go|java|kt|swift|c|h|cpp|hpp|cs|rb|php|sh|zsh|toml|ya?ml|lock|css|scss|html|sql|txt|csv|vue|svelte|png|jpe?g|gif|webp|avif|svg)$/#
        .asciiOnlyWordCharacters()
// Files known by a name with no extension.
private nonisolated(unsafe) let named =
    #/^(?:Dockerfile|Containerfile|Makefile|GNUmakefile|Justfile|Rakefile|Gemfile|Procfile|Brewfile|Vagrantfile|Jenkinsfile|LICENSE|CODEOWNERS)$/#
// Library names such as Node.js read as files otherwise.
private nonisolated(unsafe) let library = #/^[A-Z][a-z]+\.js$/#
private nonisolated(unsafe) let leading = #/^(?:\.{1,2}|~)?\//#
// The user's own directories in a Mac's home: to list one has macOS ask the user for leave, which
// words that only name a file in it must not do.
private nonisolated(unsafe) let ownDirectory =
    #/^(?:~|\/Users\/[^\/]+)\/(?:Desktop|Documents|Downloads|Library|Movies|Music|Pictures)\//#.ignoresCase()

/// `text` cut into plain runs and the paths in it, as read from `cwd`.
public func mentions(_ text: String, roots: [FilesRoot], cwd: String) -> [MentionPiece] {
    var pieces: [MentionPiece] = []
    func add(_ piece: MentionPiece) {
        if case .text(let more) = piece {
            if more.isEmpty { return }
            if case .text(let last) = pieces.last { return pieces[pieces.count - 1] = .text(last + more) }
        }
        pieces.append(piece)
    }
    func word(_ word: Substring) {
        guard let found = inWord(word, roots: roots, cwd: cwd) else { return add(.text(String(word))) }
        found.forEach(add)
    }
    var from = text.startIndex
    for cut in text.matches(of: separator) {
        word(text[from..<cut.range.lowerBound])
        add(.text(String(text[cut.range])))
        from = cut.range.upperBound
    }
    word(text[from...])
    return pieces
}

/// The path in `word` and the words around it, where there is one, read in steps: the punctuation
/// that ends it, Chinese after the name, a label before it, then Chinese before it. Chinese before a
/// '/' may be a directory's name: it is kept unless what follows is an absolute path into a root.
private func inWord(_ word: Substring, roots: [FilesRoot], cwd: String) -> [MentionPiece]? {
    let ending = word.firstMatch(of: trailing).map { String($0.output) } ?? ""
    let rest = word.dropLast(ending.count)
    let after = rest.firstMatch(of: tail).flatMap { tail in
        rest[..<tail.range.lowerBound].replacing(lineSuffix, with: "").firstMatch(of: fileExtension) != nil
            ? String(tail.output) : nil
    } ?? ""
    let body = String(rest.dropLast(after.count))
    let labeled = body.firstMatch(of: label).map { String($0.output) } ?? ""
    let unlabeled = body.dropFirst(labeled.count)
    let written = unlabeled.firstMatch(of: chinese).map { String($0.output) } ?? ""
    let leads = written.isEmpty ? [labeled]
        : unlabeled.dropFirst(written.count).hasPrefix("/") ? [labeled + written, labeled]
        : [labeled + written]
    let read = leads.compactMap { lead in
        mentionOf(String(body.dropFirst(lead.count)), roots: roots, cwd: cwd).map { (lead: lead, at: $0) }
    }
    // One that is a path as it is comes before one the machine would be asked for.
    guard let found = read.first(where: { if case .path = $0.at { true } else { false } }) ?? read.first else { return nil }
    return [.text(found.lead), found.at, .text(after + ending)]
}

private func mentionOf(_ text: String, roots: [FilesRoot], cwd: String) -> MentionPiece? {
    let bare = text.replacing(lineSuffix, with: "")
    let address = bare.replacing(fileURL, with: "")
    let path = address == bare ? bare : address.removingPercentEncoding ?? address
    guard looksLikePath(path) else { return nil }
    let line = linesAfter(text)
    guard let slash = path.lastIndex(of: "/") else { return nameAlone(text, path, line, roots: roots, cwd: cwd) }
    let dir = path.hasSuffix("/")
    if let at = resolve(withoutSlashes(path), roots: roots, cwd: cwd) {
        return at.rel.isEmpty ? nil : .path(Mention(text: text, to: .inside(root: at.root.key, rel: at.rel, dir: dir), line: line))
    }
    guard !dir, isWhole(path) else { return nil }
    let to = Mention(text: text, to: .outside(path: path), line: line)
    let name = String(path[path.index(after: slash)...])
    // Not asked for, one that may be a directory, or cut short at a space, stays words.
    if path.firstMatch(of: ownDirectory) != nil { return namesFile(name) ? .path(to) : nil }
    return .perhaps(text, places: [Place(dir: trimSlash(String(path[...slash])), name: name, to: to)])
}

/// A file's name alone: one in the agent's directory, else at the top of the root that holds it.
private func nameAlone(_ text: String, _ name: String, _ line: Lines?, roots: [FilesRoot], cwd: String) -> MentionPiece? {
    guard let from = rootHolding(roots, cwd) else { return nil }
    let place = { (dir: String, rel: String) in
        Place(dir: dir, name: name, to: Mention(text: text, to: .inside(root: from.root.key, rel: rel, dir: false), line: line))
    }
    let top = place(from.root.path, name)
    return .perhaps(text, places: from.rel.isEmpty ? [top] : [place(cwd, "\(from.rel)/\(name)"), top])
}

/// Whether `path` says by itself where it is. One on another host (`//host/x`) does not count.
private func isWhole(_ path: String) -> Bool {
    path.hasPrefix("~/") || path.hasPrefix("/") && !path.hasPrefix("//")
}

private func withoutSlashes(_ path: String) -> String {
    String(path.reversed().drop { $0 == "/" }.reversed())
}

/// Where a link's address leads, written as a path or a `file:` URL: into one of `roots`, or to a file
/// elsewhere by its whole path. Unlike a path in words, it needs no extension: one with none may be a
/// directory, which opening it tells.
public func linked(_ href: String, roots: [FilesRoot], cwd: String) -> Mention? {
    let address = href.replacing(fileURL, with: "")
    let bare = String(address.replacing(lineSuffix, with: "").prefix { $0 != "?" && $0 != "#" })
    if bare.isEmpty || bare.firstMatch(of: scheme) != nil { return nil }
    // An address is written with its spaces and its Chinese escaped; a relative one is read so anyway.
    let path = bare.hasPrefix("/") || bare.hasPrefix("~/") ? bare.removingPercentEncoding ?? bare : bare
    let dir = bare.hasSuffix("/"), line = linesAfter(address)
    if let at = resolve(withoutSlashes(path), roots: roots, cwd: cwd) {
        return at.rel.isEmpty ? nil : Mention(text: href, to: .inside(root: at.root.key, rel: at.rel, dir: dir), line: line)
    }
    return !dir && isWhole(path) ? Mention(text: href, to: .outside(path: path), line: line) : nil
}

// A `file:` URL on this machine, before the path it names.
private nonisolated(unsafe) let fileURL = #/^file:\/\/(?:localhost)?(?=\/)/#.ignoresCase()
private nonisolated(unsafe) let scheme = #/^[a-zA-Z][a-zA-Z\d+.\-]*:/#

private func namesFile(_ name: String) -> Bool {
    name.firstMatch(of: fileExtension) != nil || name.wholeMatch(of: named) != nil
}

private func looksLikePath(_ path: String) -> Bool {
    if path.isEmpty || path.contains("://") { return false }
    guard let slash = path.lastIndex(of: "/") else {
        return (path.wholeMatch(of: known) != nil && path.wholeMatch(of: library) == nil) || path.wholeMatch(of: named) != nil
    }
    return namesFile(String(path[path.index(after: slash)...])) || path.hasSuffix("/") || path.firstMatch(of: leading) != nil
}

/// The root `path` leads into and where in it, or nil when it leads outside them all.
private func resolve(_ path: String, roots: [FilesRoot], cwd: String) -> (root: FilesRoot, rel: String)? {
    if path.hasPrefix("/") { return rootHolding(roots, path) }
    if path.hasPrefix("~/") { return rootHolding(roots, path, at: \.display) }
    // From outside the roots, a relative path cannot be told to lead into one; nor above its own.
    guard let from = rootHolding(roots, cwd) else { return nil }
    guard case .file(let rel) = resolveLink(from.rel.isEmpty ? "_" : "\(from.rel)/_", path) else { return nil }
    return (from.root, rel)
}
