// The paths an agent mentions in what it says, found in the text so they can be opened. A word is a
// path only when it reads unmistakably as one, and only one leading into the project, or another of
// its worktrees, counts; whether the file is there is left to opening it. A link's address is
// already meant as one: any path in it that leads into them counts. As
// web/src/model/files/mentions.ts.

import Foundation

/// `root`: the key of the root the path leads into; `rel`, where it leads in it.
public struct Mention: Sendable, Equatable {
    public var text: String
    public var root: String
    public var rel: String
    public var dir: Bool
}

public enum MentionPiece: Sendable, Equatable {
    case text(String)
    case path(Mention)
}

// What words are cut at, the separators kept: spaces, quotes, brackets and the punctuation around a
// path in English or Chinese.
private nonisolated(unsafe) let separator = #/[\s"'`()\[\]{}<>,;，。；：、（）「」《》“”‘’]+/#
private nonisolated(unsafe) let trailing = #/[.:!?]+$/#
// A path written up against other words, with no space between: a label and its colon, or Chinese,
// before it; Chinese after its name. A colon before digits is a line's, before '//' an address's.
// Chinese before a '/' may be a directory's name: it is left out only where the path is then an
// absolute one leading into a root.
private nonisolated(unsafe) let lead = #/^(?:[^\/]*:(?!\d|\/\/)|[^\x{0}-\x{7F}\/]+(?=[!-.0-~]))/#.asciiOnlyDigits()
private nonisolated(unsafe) let beforeAbsolute = #/^[^\x{0}-\x{7F}]+(?=\/)/#
private nonisolated(unsafe) let tail = #/[^\x{0}-\x{7F}][^\/.]*$/#
// A line, or a range of lines, after a path: `:12`, `:12:3`, or as GitHub writes it, `#L12-L20`.
private nonisolated(unsafe) let line = #/(?::\d+){1,2}$|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/#.asciiOnlyDigits()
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

/// `text` cut into plain runs and the paths in it that lead into one of `roots`, as read from `cwd`.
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

/// The path in `word` and the words around it, where there is one.
private func inWord(_ word: Substring, roots: [FilesRoot], cwd: String) -> [MentionPiece]? {
    let ending = word.firstMatch(of: trailing).map { String($0.output) } ?? ""
    let rest = word.dropLast(ending.count)
    // Chinese after a name with an extension, and a line, if any.
    let after = rest.firstMatch(of: tail).flatMap { tail in
        rest[..<tail.range.lowerBound].replacing(line, with: "").firstMatch(of: fileExtension) != nil
            ? String(tail.output) : nil
    } ?? ""
    let body = rest.dropLast(after.count)
    for before in [body.firstMatch(of: beforeAbsolute).map { String($0.output) },
                   body.firstMatch(of: lead).map { String($0.output) } ?? ""] {
        guard let before, let at = mentionOf(String(body.dropFirst(before.count)), roots: roots, cwd: cwd) else { continue }
        return [.text(before), .path(at), .text(after + ending)]
    }
    return nil
}

private func mentionOf(_ text: String, roots: [FilesRoot], cwd: String) -> Mention? {
    let path = text.replacing(line, with: "")
    guard looksLikePath(path) else { return nil }
    let dir = path.hasSuffix("/")
    let bare = String(path.reversed().drop { $0 == "/" }.reversed())
    guard let at = resolve(bare, roots: roots, cwd: cwd), !at.rel.isEmpty else { return nil }
    return Mention(text: text, root: at.root.key, rel: at.rel, dir: dir)
}

/// Where a link's address leads, written as a path or a `file:` URL, when it leads into one of
/// `roots`. Unlike a path in words, it needs no extension: one with none may be a directory, which
/// opening it tells.
public func linked(_ href: String, roots: [FilesRoot], cwd: String) -> Mention? {
    let bare = String(href.replacing(fileURL, with: "").replacing(line, with: "").prefix { $0 != "?" && $0 != "#" })
    if bare.isEmpty || bare.firstMatch(of: scheme) != nil { return nil }
    // An address is written with its spaces and its Chinese escaped; a relative one is read so anyway.
    let path = bare.hasPrefix("/") || bare.hasPrefix("~/") ? bare.removingPercentEncoding ?? bare : bare
    let trimmed = String(path.reversed().drop { $0 == "/" }.reversed())
    guard let at = resolve(trimmed, roots: roots, cwd: cwd), !at.rel.isEmpty else { return nil }
    return Mention(text: href, root: at.root.key, rel: at.rel, dir: bare.hasSuffix("/"))
}

// A `file:` URL on this machine, before the path it names.
private nonisolated(unsafe) let fileURL = #/^file:\/\/(?:localhost)?(?=\/)/#.ignoresCase()
private nonisolated(unsafe) let scheme = #/^[a-zA-Z][a-zA-Z\d+.\-]*:/#

private func looksLikePath(_ path: String) -> Bool {
    if path.isEmpty || path.contains("://") { return false }
    guard let slash = path.lastIndex(of: "/") else {
        return (path.wholeMatch(of: known) != nil && path.wholeMatch(of: library) == nil) || path.wholeMatch(of: named) != nil
    }
    let name = path[path.index(after: slash)...]
    return name.firstMatch(of: fileExtension) != nil || name.wholeMatch(of: named) != nil || path.hasSuffix("/")
        || path.firstMatch(of: leading) != nil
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
