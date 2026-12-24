// Claude Code's AskUserQuestion, answered from the chat: what it asks comes from its record (the
// call is written before its menu shows, its result once answered or declined); the screen only
// says which question is up, or the last page to submit them, and where it stands. As
// web/src/model/claude-ask.ts; see priv/terminal-prompt-screens-2026-12-09 for its screens.

import Foundation

public struct ClaudeAsk: Sendable, Hashable {
    /// The call's.
    public var id: String
    public var questions: [AskQuestion]

    public init(id: String, questions: [AskQuestion]) {
        self.id = id
        self.questions = questions
    }
}

/// The question the agent waits on: its last call, an AskUserQuestion with no result yet.
public func openAsk(_ turns: [ChatTurn]) -> ClaudeAsk? {
    let tools = turns.last?.items.compactMap { if case .tool(let tool) = $0 { tool } else { nil } }
    guard let last = tools?.last, last.name == "AskUserQuestion", !last.done else { return nil }
    return last.questions.map { ClaudeAsk(id: last.id, questions: $0) }
}

/// Whether the last turn put a plan to the user.
public func planPending(_ turns: [ChatTurn]) -> Bool {
    turns.last?.items.contains { if case .plan = $0 { true } else { false } } ?? false
}

/// Whether the screen has Codex's menu to go ahead with its plan, which herdr does not tell of.
public func asksCodexPlan(_ prompt: TerminalPrompt?) -> Bool {
    prompt?.kind == .menu && prompt?.body == codexPlanQuestion
}

// Regex values are not Sendable, so each is made where used.
private var rule: Regex<Substring> { /^\s*─{8,}\s*$/ }
/// An option row: the cursor, its number, the rest (a checkbox, then the label).
private var row: Regex<(Substring, Substring?, Substring, Substring)> { /^\s*(❯\s+)?(\d)\.\s+(.*?)\s*$/ }
private var box: Regex<(Substring, Substring)> { /^\[(.)\]\s*/ }
/// The unnumbered row below a multiple choice's, under the cursor or not.
private var nextRow: Regex<(Substring, Substring?, Substring)> { /^\s*(❯\s+)?(Next|Submit)\s*$/ }
private var cancel: Regex<Substring> { /(?i)\besc to cancel\b/ }
private let submit = "Submit answers"
/// The row taking words, while nothing is typed in it.
private let somethingElse = "Type something else"

private struct Row {
    var line: Int
    var number: Int
    var cursor: Bool
    var text: String

    var checked: Bool { text.prefixMatch(of: box).map { $0.1 != " " } ?? false }
    var label: String { String(text.replacing(box, with: "", maxReplacements: 1)) }
}

/// What is below the screen's last rule: the dialog, under the conversation.
private func dialogOf(_ screen: String) -> [String] {
    let lines = screenLines(screen)
    let top = lines.lastIndex { $0.wholeMatch(of: rule) != nil }
    return block(lines[(top.map { $0 + 1 } ?? 0)...])
}

private func rowsOf(_ dialog: [String]) -> [Row] {
    dialog.enumerated().compactMap { i, line in
        guard let m = line.wholeMatch(of: row), let number = Int(m.2) else { return nil }
        return Row(line: i, number: number, cursor: m.1 != nil, text: String(m.3))
    }
}

/// Words alone: a long question is wrapped, each of its lines behind a bar.
func squash(_ text: String) -> String { text.filter { !$0.isWhitespace && $0 != "│" } }

/// Which question the lines above the options end with; the longest, where one ends another.
private func shownQuestion(_ head: ArraySlice<String>, _ questions: [AskQuestion]) -> Int? {
    let shown = squash(head.joined())
    let words = questions.map { squash($0.question) }
    return words.indices.filter { !words[$0].isEmpty && shown.hasSuffix(words[$0]) }
        // The first of those as long, as max(by:) gives the last.
        .reversed().max { words[$0].count < words[$1].count }
}

/// Whether the row is this option's: a long label is wrapped, and an answer has a mark after it.
private func shows(_ row: Row, _ label: String) -> Bool {
    let (shown, whole) = (squash(row.label), squash(label))
    return shown.hasPrefix(whole) || whole.hasPrefix(shown)
}

/// The words typed in a row, long ones wrapped onto the lines below it; without the box, and the
/// mark of a single choice's answer.
private func typedIn(_ dialog: [String], _ row: Row) -> String? {
    let below = dialog[(row.line + 1)...].prefix { line in
        !line.allSatisfy(\.isWhitespace) && line.wholeMatch(of: IsbellKit.row) == nil && line.wholeMatch(of: nextRow) == nil
    }
    let words = trimmed(([row.label] + below.map(trimmed)).joined(separator: " ").replacing(/\s*✔$/, with: ""))
    return words.isEmpty || words == somethingElse ? nil : words
}

/// One of these questions on screen that the record does not have, as it stands: read as any menu, it
/// would be given the wrong keys.
public func unrecordedAsk(_ screen: String) -> TerminalPrompt? {
    let dialog = dialogOf(screen)
    guard rowsOf(dialog).contains(where: { $0.label == somethingElse || ($0.number == 1 && $0.text == submit) }) else { return nil }
    return rawPrompt(dialog, canCancel: dialog.contains { $0.firstMatch(of: cancel) != nil })
}

/// The screen's menu as Claude Code shows the call's questions; else what is there, to answer in the
/// terminal.
public func claudePrompt(_ screen: String, ask: ClaudeAsk) -> TerminalPrompt? {
    let dialog = dialogOf(screen)
    guard !dialog.isEmpty else { return nil }
    let canCancel = dialog.contains { $0.firstMatch(of: cancel) != nil }
    let rows = rowsOf(dialog)
    guard let first = rows.first else { return rawPrompt(dialog, canCancel: canCancel) }
    let cursor: TerminalPrompt.Cursor? =
        dialog.contains { $0.wholeMatch(of: nextRow).map { $0.1 != nil } ?? false } ? .next
            : rows.first(where: \.cursor).map { .row($0.number) }

    if rows.contains(where: { $0.number == 1 && $0.text == submit }) {
        // The tabs, then what was answered, then Submit answers / Cancel.
        let body = dialog[..<first.line].dropFirst().map(trimmed).filter { !$0.isEmpty }.joined(separator: "\n")
        return TerminalPrompt(kind: .menu, heading: submit, body: body,
                              options: rows.map { PromptOption(number: $0.number, label: $0.text) },
                              cursor: cursor, canCancel: canCancel, canGoBack: true,
                              key: "claude\0\(ask.id)\0review\0\(body)")
    }
    guard let index = shownQuestion(dialog[..<first.line], ask.questions) else {
        return rawPrompt(dialog, canCancel: canCancel)
    }
    let question = ask.questions[index]
    // The same words asked again, with other options, before the record has them.
    guard rows.allSatisfy({ $0.number > question.options.count || shows($0, question.options[$0.number - 1].label) }) else {
        return rawPrompt(dialog, canCancel: canCancel)
    }
    var options = question.options.enumerated().map { i, o in
        PromptOption(number: i + 1, label: o.label, description: o.description.isEmpty ? nil : o.description,
                     checked: question.multiSelect ? rows.first { $0.number == i + 1 }?.checked ?? false : nil)
    }
    // The row after the options takes words typed in the terminal, which then stand in its label.
    if let other = rows.first(where: { $0.number == options.count + 1 }) {
        options.append(PromptOption(number: other.number, label: other.label, writeIn: true, typed: typedIn(dialog, other)))
    }
    return TerminalPrompt(kind: question.multiSelect ? .multiselect : .menu,
                          heading: question.header.isEmpty ? nil : question.header, body: question.question,
                          options: options, cursor: cursor, canCancel: canCancel, canGoBack: index > 0,
                          key: "claude\0\(ask.id)\0\(index)")
}
