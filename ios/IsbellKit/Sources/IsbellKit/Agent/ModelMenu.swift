// The menu an agent's /model opens, read off its screen: what can be chosen, where its cursor stands,
// and the keys it takes, which decide whether a choice is for this session only. As Claude Code
// 2.1.358, Codex 0.180, pi 1.9 and agy 1.6.4 draw it, in a narrow or low window too. As
// web/src/model/model-menu.

import Foundation

public struct ModelRow: Sendable, Equatable, Identifiable {
    /// Tells it from the others, two of which may read alike.
    public var id: String
    public var label: String
    public var note: String?
    /// What the session is set to.
    public var current: Bool
    /// The menu's cursor is on it.
    public var at: Bool
}

public struct ModelMenu: Sendable, Equatable {
    /// Choosing a model, how hard it thinks, or whether to switch after all.
    public enum Step: Sendable { case models, levels, confirm }
    public var step: Step
    /// What the menu says before its rows.
    public var body: String?
    /// Those on the screen: a long list shows a part.
    public var rows: [ModelRow]
    /// How many more are over and under them; 1 where the menu only says that there are more.
    public var above = 0, below = 0
    /// How hard the model under the cursor is to think, where the same menu sets it.
    public var effort: String?
    /// What the list is narrowed by, where it can be.
    public var search: String?
    var title: String
    /// The keys the menu says it takes, with what it says they do.
    var keys: [String: String]

    /// Another where a key was taken, or the menu is another.
    var fingerprint: String {
        ([title, effort ?? "", search ?? ""] + rows.map { "\($0.at ? ">" : " ")\($0.id) \($0.label)" }).joined(separator: "\n")
    }
}

public enum MenuSight: Sendable, Equatable {
    case none
    /// One is up, but not all of what is needed of it is on the screen.
    case unreadable
    case menu(ModelMenu)
}

// "↑/↓ to navigate", "s session", "Escape/Ctrl+C to cancel".
private func keysOf(_ parts: [String]) -> [String: String] {
    var keys: [String: String] = [:]
    for part in parts {
        guard let m = trimmed(part).wholeMatch(of: /(\S+)(?: to)? (.+)/) else { continue }
        for key in m.1.lowercased().split(separator: "/") { keys[key == "escape" ? "esc" : String(key)] = String(m.2) }
    }
    return keys
}

/// The first lines together, up to a blank one.
private func firstBlock(_ lines: some Sequence<String>) -> [String] {
    Array(lines.drop { trimmed($0).isEmpty }.prefix { !trimmed($0).isEmpty })
}

private func blank(_ line: String) -> Bool { trimmed(line).isEmpty || trimmed(line) == "↓" }

private func titled(_ kind: String, _ line: String) -> ModelMenu.Step? {
    if kind == "claude" {
        if line.contains(/^\s+Select model$/) { return .models }
        return line.contains(/^\s+Switch model\?$/) ? .confirm : nil
    }
    if line.contains(/^\s+Select Model and Effort$/) { return .models }
    return line.contains(/^\s+(?:Select Reasoning Level for\b.*|Advanced Reasoning)$/) ? .levels : nil
}

/// A numbered row, or a line it goes on in: its label, and its note in a column of its own.
private struct Numbered {
    var number: String
    var at: Bool
    var current = false
    var label = "", note = ""
    /// Where its label starts, and its note, in characters.
    var start: Int
    var column: Int?

    init?(_ line: String) {
        // "  ❯ 1. Default (recommended) ✔  Use the default model", "› 3. High (current)    Greater …".
        guard let m = line.firstMatch(of: /^\s*([❯›])?\s*[↑↓]?\s*(\d+)\.\s+(?=\S)/) else { return nil }
        number = String(m.2)
        at = m.1 != nil
        start = line.distance(from: line.startIndex, to: m.range.upperBound)
        let rest = String(unmarked(line).dropFirst(start))
        if let gap = rest.firstMatch(of: /\s{2,}(?=\S)/) {
            column = start + rest.distance(from: rest.startIndex, to: gap.range.upperBound)
        }
        take(line)
        label = trimmed(label.replacing(/^\s*[❯›]?\s*[↑↓]?\s*\d+\.\s+/, with: ""))
    }

    mutating func take(_ line: String) {
        let plain = unmarked(line)
        if plain != line { current = true }
        // A word wider than the labels' column is broken: "Default (rec", "ommended)".
        let words = trimmed(plain.prefix(column ?? .max))
        let last = label.split(separator: " ").last ?? "", next = words.prefix { $0 != " " }
        let broken = column.map { label.count == $0 - start - 4 && last.count + next.count > label.count } ?? false
        if !words.isEmpty { label += label.isEmpty || broken ? words : " \(words)" }
        if let column {
            let words = trimmed(plain.dropFirst(column))
            if !words.isEmpty { note += note.isEmpty || words.hasPrefix(")") ? words : " \(words)" }
        }
    }

    var row: ModelRow {
        ModelRow(id: number, label: label, note: note.isEmpty ? nil : note, current: current, at: at)
    }
}

/// Whether the title over `lines` is only named in a reply, and another menu is up under it.
private func quoted(_ kind: String, _ lines: some Sequence<String>) -> Bool {
    lines.contains { $0.contains(/^(?:─{3}|[⏺•] )/) || (kind == "codex" && trimmed($0) == codexPlanQuestion) }
}

/// Without the mark of what is set now, all else staying where it is.
private func unmarked(_ line: String) -> String {
    line.replacing(/✔|\(current\)/) { String(repeating: " ", count: $0.output.count) }
}

/// Claude Code's and Codex's: a title, numbered rows whose notes wrap in a column of their own, and
/// the keys at the very bottom of the screen.
private func numbered(_ kind: String, _ lines: [String]) -> ModelMenu? {
    guard let start = lines.lastIndex(where: { titled(kind, $0) != nil }), let step = titled(kind, lines[start]) else { return nil }
    var title = trimmed(lines[start])
    var rest = lines[(start + 1)...]
    if title.hasPrefix("Select Reasoning Level") {
        // The model's name, in lines of its own where it does not fit.
        let more = rest.prefix { !trimmed($0).isEmpty }
        title = ([title] + more.map(trimmed)).joined(separator: " ")
        rest = rest.dropFirst(more.count)
    }
    guard let first = rest.firstIndex(where: { Numbered($0) != nil }), !quoted(kind, rest[..<first]) else { return nil }
    let list = rest[first...].prefix { !blank($0) }
    let after = rest[list.endIndex...]
    let hints = after.lastIndex(where: blank).map { after[($0 + 1)...] } ?? []
    let keys = keysOf(hints.map(trimmed).joined(separator: " ").components(separatedBy: " · "))
    // Not a list in a reply, over the input box.
    guard keys["esc"] != nil, keys["enter"] != nil, !after.contains(where: { Numbered($0) != nil }) else { return nil }

    var rows: [Numbered] = []
    var above = 0, below = 0
    for line in rest[..<first] {
        if let m = line.firstMatch(of: /^\s*↑ (\d+) more/) { above = Int(m.1) ?? 1 } else if trimmed(line) == "↑" { above = 1 }
    }
    for line in list {
        if let row = Numbered(line) {
            rows.append(row)
        } else if let m = line.firstMatch(of: /^\s*(?:↓ (\d+) more|… \+(\d+) )/) {
            below = (m.1 ?? m.2).flatMap { Int($0) } ?? 1
        } else if !rows.isEmpty {
            rows[rows.count - 1].take(line)
        }
    }
    if below == 0, after.contains(where: { trimmed($0) == "↓" }) { below = 1 }
    let body = rest[..<first].map(trimmed).filter { !$0.isEmpty && !$0.hasPrefix("↑") }.joined(separator: " ")
    let effort = after.lazy.compactMap { $0.firstMatch(of: /^\s*\S (\S+) effort\b/) }.first.map { $0.1.lowercased() }
    return ModelMenu(step: step, body: body.isEmpty ? nil : body, rows: rows.map(\.row), above: above, below: below,
                     effort: effort, title: title, keys: keys)
}

private func piHints(_ lines: [String]) -> Int? { piLast(lines, /^\s+Enter to select · Ctrl\+S/) }

/// The last line of its menu like `line`.
private func piLast(_ lines: [String], _ line: Regex<Substring>) -> Int? {
    guard let last = lines.lastIndex(where: { $0.contains(line) }) else { return nil }
    // Its reply box, between two rules, is away meanwhile: with it, this is text quoted.
    return lines[last...].count { $0.contains(/^─+$/) } > 1 ? nil : last
}

/// pi's: words to narrow the list by, and a window of it around the cursor; what does not fit a line
/// goes on at the start of the next.
private func pi(_ lines: [String]) -> ModelMenu? {
    guard let hints = piHints(lines), let input = lines[..<hints].lastIndex(where: { $0.contains(/^>(?: |$)/) }) else { return nil }
    let start = /^([→ ]) ([✓ ]) (\S+)(?: (.*))?$/
    let count = /^\s+\((\d+)\/(\d+)\)$/
    var list: [String] = []
    for line in firstBlock(lines[(input + 1)..<hints]) {
        if list.isEmpty || line.contains(start) || line.contains(count) { list.append(line) } else { list[list.count - 1] += " \(trimmed(line))" }
    }
    let rows = list.compactMap { $0.firstMatch(of: start) }.map { m in
        let label = String(m.3), note = m.4.map(String.init)
        // The same model may be had from more than one provider.
        let provider = note?.matches(of: /\[[^\[\]]+\]/).last.map { " \($0.output)" } ?? ""
        return ModelRow(id: label + provider, label: label, note: note, current: m.2 == "✓", at: m.1 == "→")
    }
    let at = rows.firstIndex(where: \.at)
    let counted = list.lazy.compactMap { $0.firstMatch(of: count) }.first
    let number = counted.flatMap { Int($0.1) } ?? 0, of = counted.flatMap { Int($0.2) } ?? 0
    // Its keys may be wrapped too.
    let keys = lines[hints...].prefix(3).filter { $0.contains(/Enter to|Ctrl\+/) }.map(trimmed).joined(separator: " ")
    return ModelMenu(step: .models, rows: rows,
                     above: at.map { max(0, number - 1 - $0) } ?? 0,
                     below: at.map { max(0, of - number - (rows.count - 1 - $0)) } ?? 0,
                     search: trimmed(lines[input].dropFirst()), title: "Select model",
                     keys: keysOf(keys.components(separatedBy: " · ")))
}

private func agyHints(_ lines: [String]) -> Int? {
    lines.lastIndex { $0.hasPrefix("Keyboard:") && $0.contains("←/→ Effort") }
}

/// agy's: rows without numbers, and a slider for how hard the one under the cursor is to think.
private func agy(_ lines: [String]) -> ModelMenu? {
    guard let hints = agyHints(lines), let start = lines[..<hints].lastIndex(of: "Switch Model") else { return nil }
    let menu = lines[(start + 1)..<hints]
    guard let rule = menu.firstIndex(where: { $0.contains(/^\s+─+$/) }) else { return nil }
    let rows = firstBlock(menu[(rule + 1)...]).compactMap { line -> ModelRow? in
        guard let m = line.firstMatch(of: /^([> ]) (\S.*)$/) else { return nil }
        let label = trimmed(unmarked(String(m.2)))
        return ModelRow(id: label, label: label, note: nil, current: unmarked(line) != line, at: m.1 == ">")
    }
    var effort: String?
    if let slider = menu.firstIndex(where: { $0.contains(/^\s+Effort\s/) }), slider + 1 < menu.endIndex,
       let level = menu[slider].filter({ "●○◉".contains($0) }).enumerated().first(where: { $0.element == "◉" })?.offset {
        effort = menu[slider + 1].split(separator: " ").dropFirst(level).first.map(String.init)
    }
    // "[1-6 of 7 items]" where they do not all fit.
    let part = menu.lazy.compactMap { $0.firstMatch(of: /^\s+\[(\d+)-(\d+) of (\d+) items\]$/) }.first
    let shown = part.flatMap { m in Int(m.1).flatMap { from in Int(m.2).flatMap { to in Int(m.3).map { (from - 1, $0 - to) } } } }
    let keys = firstBlock(lines[hints...]).map { trimmed($0.replacing("Keyboard:", with: "")) }.joined(separator: "  ")
    return ModelMenu(step: .models, rows: rows, above: shown?.0 ?? 0, below: shown?.1 ?? 0, effort: effort, title: "Switch Model",
                     keys: keysOf(keys.split(separator: /\s{2,}/).map(String.init)))
}

/// Whether the menu is up on the screen of an agent of `kind`, all the same.
private func menuUp(_ kind: String, _ lines: [String]) -> Bool {
    // A title further up may be quoted in a reply.
    let named = lines.lastIndex { titled(kind, $0) != nil }.map { !quoted(kind, lines[$0...]) } ?? false
    let last = lines.suffix(2).map(trimmed).joined(separator: " ")
    switch kind {
    case "claude": return last.contains("to use this session only")
        || (last.contains(/enter to confirm · esc to cancel$/) && named)
    // Its plan is asked about with the keys of its models.
    case "codex": return last.contains(/enter default · s session · esc back$/)
        || (last.contains(/enter \w+ · esc back$/) && named)
    // Its keys do not fit a window both narrow and low; the row its cursor is on may.
    case "pi": return piHints(lines) != nil || piLast(lines, /^→ [✓ ] \S.*$/) != nil
    case "agy": return agyHints(lines) != nil
    default: return false
    }
}

/// The /model menu on the screen of an agent of `kind`.
public func lookForMenu(_ kind: String?, _ screen: String) -> MenuSight {
    guard let kind else { return .none }
    var lines = screenLines(screen).map { $0.replacing(/\s+$/, with: "") }
    while lines.last?.isEmpty == true { lines.removeLast() }
    let found: ModelMenu? = switch kind {
    case "claude", "codex": numbered(kind, lines)
    case "pi": pi(lines)
    case "agy": agy(lines)
    default: nil
    }
    // pi's list may be narrowed to nothing; else a menu has its cursor on a row.
    if let found, found.rows.count(where: \.at) == (found.rows.isEmpty && found.search?.isEmpty == false ? 0 : 1) { return .menu(found) }
    return menuUp(kind, lines) ? .unreadable : .none
}

/// The key that takes the row under the cursor without making it the agent's default: `s` where the
/// menu has it, else Enter where the menu does not say that it saves; nil where only a default can be
/// set. agy's Enter does set its default, which its menu does not say.
func commitKey(_ menu: ModelMenu) -> String? {
    if menu.keys["s"] != nil { return "s" }
    guard let enter = menu.keys["enter"], !enter.lowercased().contains(/default|save/) else { return nil }
    return "enter"
}

/// Whether a tap on a row only moves to it, as the same menu also sets how hard the model thinks.
public func movesOnly(_ kind: String?, _ menu: ModelMenu) -> Bool {
    menu.step == .models && (kind == "claude" || kind == "agy")
}

/// What Claude Code says it was just set to, which its record tells only once it has replied; named as
/// there, without how much context it takes.
public func justSwitched(_ kind: String?, _ screen: String) -> (model: String, effort: String?)? {
    guard kind == "claude" else { return nil }
    // Its own words may wrap; a reply since then is told by its bullet.
    let text = screen.replacing("\r\n", with: "\n")
        .replacing(/[ \t]+$/.anchorsMatchLineEndings(), with: "")
        .replacing(/\n {5}(?=\S)/, with: " ")
    let set = /⎿\s+Set model to (.+?)(?: \(default\))?(?: for this session only| and saved as your default for new sessions)(?: with (\S+) effort)?(?= {2}|\n|$)/
    guard let last = text.matches(of: set).last, !text[last.range.lowerBound...].contains(/^⏺/.anchorsMatchLineEndings()) else { return nil }
    return (String(last.1).replacing(/\[\w+\]$/, with: ""), last.2.map(String.init))
}
