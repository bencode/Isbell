// What an agent asks, read off its terminal's visible screen: a menu numbered from 1 with one
// cursor, its rows picked, checked or typed into; anything else is told as it stands, to answer in
// the terminal. Rules as web/src/model/terminal-prompt.ts, but for which question it is (`key`): an
// answer here goes to the agent at once, so the whole of what is asked counts, not its last lines.

import Foundation

public struct PromptOption: Sendable, Equatable {
    /// As the screen numbers it, from 1.
    public var number: Int
    public var label: String
    public var description: String?
    /// Nil for a row that is not a checkbox.
    public var checked: Bool?
    /// The row taking words.
    public var writeIn: Bool
    /// The words in that row, where some are typed.
    public var typed: String?

    public init(number: Int, label: String, description: String? = nil, checked: Bool? = nil,
                writeIn: Bool = false, typed: String? = nil) {
        self.number = number
        self.label = label
        self.description = description
        self.checked = checked
        self.writeIn = writeIn
        self.typed = typed
    }
}

public struct TerminalPrompt: Sendable, Equatable {
    public enum Kind: Sendable { case menu, multiselect, raw }
    public enum Cursor: Sendable, Equatable {
        /// On the option of this number.
        case row(Int)
        /// On the unnumbered Next/Submit row under Claude Code's checkboxes.
        case next
    }

    public var kind: Kind
    public var heading: String?
    /// What is asked; for `raw`, the screen as it stands, at most `maxRaw` lines.
    public var body: String
    /// The screen is too short for it, and its top is cut off.
    public var truncated = false
    public var options: [PromptOption] = []
    public var cursor: Cursor?
    /// Esc is said to leave it.
    public var canCancel: Bool
    /// The question before can be gone back to.
    public var canGoBack = false
    /// Which question it is: the same while the cursor moves, boxes are checked, words typed and the time
    /// left to answer runs down.
    public var key: String

    var writeIn: PromptOption? { options.first { $0.writeIn } }
}

let maxRaw = 24
private let maxFooterScan = 6
private let maxFooterLines = 4
private let maxHeading = 40
/// All there is to say of Codex's plan: the plan itself is in the chat.
let codexPlanQuestion = "Implement this plan?"

// Regex values are not Sendable, so each is made where used.
/// A dialog's top, drawn from the first column.
private var outerRule: Regex<Substring> { /^[─━═▔]{8,}\s*$/ }
/// What Claude Code draws over a plan, which a rule parts from the question.
private var planTop: Regex<Substring> { /^▔{8,}\s*$/ }
/// Codex's titles for what it asks leave to do: its dialog has no rule over it.
private var codexTitle: Regex<Substring> {
    /^(?:Would you like to (?:run the following command|make the following edits|grant these permissions|send input to)|Do you want to approve network access to)\b/
}
/// What Claude Code says over the options in a session no one watches, wrapped anywhere: its time runs
/// down each second.
private var countdown: Regex<Substring> {
    /(?m)^[ \t]*⚠\S?\s+Claude\s+Code\s+will\s+automatically\s+block\s+this\s+request\s+in\s+\d+(?::\d\d)+,\s+to\s+avoid\s+holding\s+up\s+an\s+unattended\s+session\b/
}
/// Any rule, those within a dialog included.
private var rule: Regex<Substring> { /^\s*(?:[─━═]{8,}|[┌╭][─━═]+[┐╮])\s*$/ }
private var namedRule: Regex<Substring> { /^\s*[─━═]{8,}\s+\S.*[─━═]\s*$/ }
private var dashes: Regex<Substring> { /^\s*╌{8,}\s*$/ }
private var boxBottom: Regex<Substring> { /^\s*[└╰][─━═]+[┘╯]\s*$/ }
private var optionStart: Regex<(Substring, Substring?, Substring, Substring)> { /^\s*(?:([>❯›▸])\s+)?([1-9])\.\s+(.+?)\s*$/ }
private var checkbox: Regex<(Substring, Substring, Substring)> { /^(\[[ xX✓✔]\]|[☐☑◻◼])\s+(.+)$/ }
/// How a line of the conversation above starts. Not `>`, `*` or `·`, as a command's line can.
private var said: Regex<Substring> { /^\s*[•⏺›❯▸✢✳✶✻✽]/ }
/// Claude Code's word, under the options, for what a short screen cuts off the top.
private var moreAbove: Regex<(Substring, Substring)> { /^\s*↑ (\d+) more lines?\s*$/ }
private var footerHint: Regex<Substring> {
    /(?i)esc\s+(?:to\s+)?(?:cancel|skip|close)|↑\/↓|↑↓|(?:arrow\s+keys|arrows)\s+to\s+navigate|enter\s+(?:to\s+)?(?:confirm|select|continue|submit)|space\s+(?:to\s+)?(?:toggle|select)|tab\s+(?:to\s+)?amend|ctrl\+[a-z]\s+(?:edit|to\s+explain|to\s+toggle)|\?\s+for\s+shortcuts|\bf\s+full\s+diff\b/
}
private var cancelHint: Regex<Substring> { /(?i)\besc\s+(?:to\s+)?(?:cancel|skip|back)\b|\(esc\)/ }
private var spaceHint: Regex<Substring> { /(?i)\bspace\s+(?:to\s+)?(?:toggle|select)\b/ }
/// A status line under the hints: tasks, the model.
private var statusLine: Regex<Substring> { /(?i)^\s*\d+\s+tasks?\s+\(|^\s*[◻◼✔]\s+\S|^\s*…\s+\+\d+\s+pending\s*$|·\s*(?:low|medium|high|max|auto)\s*$/ }
/// A key hint under an option, as Claude Code's `shift+tab to approve with this feedback`.
private var keyHint: Regex<Substring> { /(?i)^(?:shift\+tab|tab|ctrl\+\S+|esc|enter)\s+to\s/ }
/// A label and, after a gap, what it does, as Codex sets them side by side.
private var columns: Regex<(Substring, Substring, Substring)> { /^(\S.*?)\s{2,}(\S.*)$/ }
/// Claude Code's row for what to change in its plan.
private let changePlan = "Tell Claude what to change"

private extension String {
    func has<Output>(_ regex: Regex<Output>) -> Bool { firstMatch(of: regex) != nil }
    var isBlank: Bool { allSatisfy(\.isWhitespace) }
}

func trimmed(_ s: some StringProtocol) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

func screenLines(_ screen: String) -> [String] {
    screen.replacing("\r\n", with: "\n").split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
}

/// Without the blank lines around, and the indent they all share.
func block(_ lines: some Sequence<String>) -> [String] {
    let all = lines.map { String($0.reversed().drop { $0.isWhitespace }.reversed()) }
    guard let first = all.firstIndex(where: { !$0.isEmpty }), let last = all.lastIndex(where: { !$0.isEmpty }) else { return [] }
    let kept = all[first...last]
    let indent = kept.filter { !$0.isEmpty }.map { $0.prefix { $0 == " " }.count }.min() ?? 0
    return kept.map { String($0.dropFirst(indent)) }
}

private struct Footer {
    var canCancel = false
    var space = false

    mutating func take(_ line: String) {
        if line.has(cancelHint) { canCancel = true }
        if line.has(spaceHint) { space = true }
    }
}

/// Where the key hints at the bottom start, when a narrow screen wraps them in the middle of one.
private func wrappedHints(_ lines: [String]) -> Int? {
    guard let last = lines.lastIndex(where: { !$0.isBlank }), let blank = lines[..<last].lastIndex(where: \.isBlank) else { return nil }
    let hints = lines[(blank + 1)...last]
    guard hints.count <= 3, !hints.contains(where: { $0.has(optionStart) }), hints.map(trimmed).joined(separator: " ").has(footerHint)
    else { return nil }
    return blank + 1
}

/// The lines without the key hints, and the status, at the bottom; and what the hints offer.
private func stripFooter(_ lines: [String]) -> (content: [String], footer: Footer) {
    func chrome(_ line: String) -> Bool {
        line.has(boxBottom) || line.has(rule) || line.has(namedRule) || line.has(footerHint)
    }
    var footer = Footer()
    var end = lines.count
    let near = lines.indices.reversed().filter { !lines[$0].isBlank }.prefix(maxFooterScan)
    if let hint = near.first(where: { lines[$0].has(footerHint) }),
       lines[(hint + 1)...].allSatisfy({ $0.isBlank || chrome($0) || trimmed($0).has(statusLine) })
    {
        lines[hint...].forEach { footer.take($0) }
        end = hint
    } else if let hints = wrappedHints(lines) {
        footer.take(lines[hints...].map(trimmed).joined(separator: " "))
        end = hints
    }
    var taken = 0
    while end > 0, lines[end - 1].isBlank || (taken < maxFooterLines && chrome(lines[end - 1])) {
        if !lines[end - 1].isBlank {
            footer.take(lines[end - 1])
            taken += 1
        }
        end -= 1
    }
    return (Array(lines[..<end]), footer)
}

private struct Hit {
    var line: Int
    var number: Int
    var cursor: Bool
    var text: String
}

/// The menu at the bottom: rows numbered 1 to at most 9 with nothing between them, one under the
/// cursor, and no more than a line of something else after.
private func menuHits(_ content: [String]) -> [Hit]? {
    let hits = content.enumerated().compactMap { i, line -> Hit? in
        guard let m = line.wholeMatch(of: optionStart), let number = Int(m.2) else { return nil }
        return Hit(line: i, number: number, cursor: m.1 != nil, text: String(m.3))
    }
    guard let last = hits.last, last.number >= 2, hits.count >= last.number else { return nil }
    let menu = Array(hits.suffix(last.number))
    func breaks(_ line: String) -> Bool { line.has(rule) || line.has(boxBottom) }
    guard menu.map(\.number) == Array(1...last.number), menu.filter(\.cursor).count == 1,
          zip(menu, menu.dropFirst()).allSatisfy({ a, b in
              content[(a.line + 1)..<b.line].allSatisfy { !$0.isBlank && !breaks($0) }
          })
    else { return nil }
    let after = content[(last.line + 1)...]
    guard !after.contains(where: breaks),
          after.drop(while: { !$0.isBlank }).filter({ !$0.isBlank }).count <= 1
    else { return nil }
    return menu
}

private func option(_ hit: Hit, below: [String]) -> PromptOption {
    // A hint can wrap, so what follows one is its own.
    let words = below.map(trimmed).prefix { !$0.has(keyHint) }
    let hints = below.dropFirst(words.count).map(trimmed).joined(separator: " ")
    func join(_ lines: [String]) -> String {
        trimmed(lines.joined(separator: " ").replacing(/\s+/, with: " "))
    }
    let whole = join([hit.text] + words)
    // The words typed take the row's own place, but the hint under it stays.
    if whole == changePlan || hints.contains("with this feedback") {
        return PromptOption(number: hit.number, label: whole, writeIn: true, typed: whole == changePlan ? nil : whole)
    }
    if let box = whole.wholeMatch(of: checkbox) {
        return PromptOption(number: hit.number, label: trimmed(box.2), checked: box.1.contains(/[xX✓✔☑◼]/))
    }
    // A description wraps within its own column.
    if let beside = hit.text.wholeMatch(of: columns) {
        return PromptOption(number: hit.number, label: String(beside.1), description: join([String(beside.2)] + words))
    }
    return PromptOption(number: hit.number, label: whole)
}

/// What is asked, the same while the time left to answer it runs down.
private func timeless(_ asked: String) -> String { asked.replacing(countdown, with: "⚠", maxReplacements: 1) }

func rawPrompt(_ lines: [String], canCancel: Bool) -> TerminalPrompt {
    let below = lines.lastIndex { $0.has(rule) }.map { block(lines[($0 + 1)...]) } ?? []
    let body = (below.isEmpty ? block(lines) : below).suffix(maxRaw).joined(separator: "\n")
    return TerminalPrompt(kind: .raw, body: body, canCancel: canCancel, key: "raw\0\(timeless(body))")
}

/// What the screen asks; nil for an empty one.
public func parseTerminalPrompt(_ screen: String) -> TerminalPrompt? {
    var (content, footer) = stripFooter(screenLines(screen))
    guard !content.isEmpty else { return nil }
    let above = content.last?.wholeMatch(of: moreAbove).map { String($0.1) }
    if above != nil { content.removeLast() }
    guard let menu = menuHits(content), let first = menu.first else {
        return rawPrompt(content, canCancel: footer.canCancel)
    }
    let options = menu.enumerated().map { i, hit in
        let end = i + 1 < menu.count ? menu[i + 1].line : content.count
        return option(hit, below: content[(hit.line + 1)..<end].prefix { !$0.isBlank })
    }
    let boxes = options.contains { $0.checked != nil }
    if footer.space && !boxes { return rawPrompt(content, canCancel: footer.canCancel) }

    let head = content[..<first.line]
    let top = head.lastIndex { $0.has(outerRule) }
    let asked = Array(head[(top.map { $0 + 1 } ?? startWithoutRule(head, cut: above != nil))...])
    // A plan is over a rule of the dialog's own, and in the chat; any other rule may be a command's.
    let inner = top.map { head[$0].has(planTop) } == true ? asked.lastIndex { $0.has(rule) } : nil
    let lines = block(asked[(inner.map { $0 + 1 } ?? 0)...].map { $0.has(dashes) ? "" : $0 })
    let shown = lines.indices.filter { $0 == 0 || !lines[$0].isEmpty || !lines[$0 - 1].isEmpty }.map { lines[$0] }
    let ofPlan = shown.last == codexPlanQuestion
    let kind: TerminalPrompt.Kind = boxes ? .multiselect : .menu
    let rows = options.map { $0.writeIn ? "write" : [$0.label, $0.description ?? ""].joined(separator: "\t") }
    return TerminalPrompt(
        kind: kind,
        heading: top.flatMap { $0 > 0 ? headingOf(content[$0 - 1]) : nil },
        body: ofPlan ? codexPlanQuestion : shown.joined(separator: "\n"),
        truncated: above != nil,
        options: options,
        cursor: menu.first(where: \.cursor).map { .row($0.number) },
        canCancel: footer.canCancel || options.contains { $0.label.has(cancelHint) },
        key: ["\(kind)", timeless(block(asked).joined(separator: "\n")), above ?? "", rows.joined(separator: "\n")].joined(separator: "\0"))
}

/// Where a dialog without a rule over it starts: the first line when its top is cut off, else under the
/// last of the conversation; that is over Codex's title, as a command's lines can look like it. What is
/// between them, such as an edit's lines, is asked about too.
private func startWithoutRule(_ head: ArraySlice<String>, cut: Bool) -> Int {
    if cut { return head.startIndex }
    // A narrow screen wraps the title.
    let title = head.indices.first { i in head[i...].prefix(3).map(trimmed).joined(separator: " ").has(codexTitle) }
    return head[..<(title ?? head.endIndex)].lastIndex { $0.has(said) }.map { $0 + 1 } ?? head.startIndex
}

/// A dialog's name, over its rule from the first column, as agy's `Command`; the conversation's own
/// lines are indented or marked.
private func headingOf(_ line: String) -> String? {
    guard let first = line.first, first.isLetter, line.count <= maxHeading else { return nil }
    return trimmed(line)
}
