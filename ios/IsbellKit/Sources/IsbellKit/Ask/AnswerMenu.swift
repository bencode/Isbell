// Answers a menu on an agent's screen, a key at a time: agents drop keys that reach them together
// while busy, and a lost arrow would make a No a Yes. So each key goes only to a screen just read
// that still has the question answered, the next once that one shows, and Enter only with the cursor
// seen on what was picked. Nothing is sent twice.

import Foundation

public enum Answer: Sendable, Equatable {
    /// The option of this number.
    case pick(Int)
    case multi(Set<Int>, typed: String)
    case writeIn(String)
    case back, cancel
}

/// The keys to send next, together only where they are words being typed; `last` once they answer.
struct KeyStep: Equatable {
    var keys: [String]
    var last = false
}

private func typing(_ words: String) -> [String] {
    trimmed(words.replacing(/\s+/, with: " ")).map { $0 == " " ? "space" : String($0) }
}

/// The next keys for a menu worked with the arrows, Space and Enter; nil where it is not as expected.
func menuStep(_ now: TerminalPrompt, _ answer: Answer) -> KeyStep? {
    if answer == .cancel { return now.canCancel ? KeyStep(keys: ["esc"], last: true) : nil }
    guard case .row(let cursor)? = now.cursor else { return nil }
    func on(_ number: Int, _ there: KeyStep) -> KeyStep {
        cursor == number ? there : KeyStep(keys: [cursor < number ? "down" : "up"])
    }
    let enter = KeyStep(keys: ["enter"], last: true)
    switch answer {
    case .pick(let number):
        guard now.options.contains(where: { $0.number == number }) else { return nil }
        return on(number, enter)
    case .writeIn(let words):
        guard let row = now.writeIn else { return nil }
        if squash(row.typed ?? "") == squash(words) { return on(row.number, enter) }
        return on(row.number, KeyStep(keys: row.typed == nil ? typing(words) : ["ctrl+u"]))
    case .multi(let want, _):
        let boxes = now.options.filter { $0.checked != nil }
        if let wrong = boxes.first(where: { $0.checked != want.contains($0.number) }) {
            return on(wrong.number, KeyStep(keys: ["space"]))
        }
        // Enter on a row that is not a box would open that row.
        guard let box = boxes.first(where: { $0.number == cursor }) ?? boxes.first else { return nil }
        return on(box.number, enter)
    case .back, .cancel:
        return nil
    }
}

/// The next keys for Claude Code's questions: a digit picks an option whatever the cursor, a single
/// choice at once, a checkbox in place; Enter on the unnumbered row moves a multiple choice on. A
/// digit typed in the row taking words would be words, so the cursor leaves it first. As
/// web/src/model/claude-ask.ts `claudeNextKeys`.
func claudeStep(_ now: TerminalPrompt, _ answer: Answer) -> KeyStep? {
    if answer == .cancel { return now.canCancel ? KeyStep(keys: ["esc"], last: true) : nil }
    guard let cursor = now.cursor else { return nil }
    let row = now.writeIn
    let inWords = row.map { cursor == .row($0.number) } ?? false
    let up = KeyStep(keys: ["up"])
    if answer == .back { return inWords ? up : KeyStep(keys: ["left"], last: true) }

    // The row's words as the card has them: none for a choice, so none go with it as a note.
    let words = switch answer {
    case .multi(_, let typed): typed
    case .writeIn(let typed): typed
    case .pick, .back, .cancel: ""
    }
    if let row {
        let toward: KeyStep = if case .row(let n) = cursor, n < row.number { KeyStep(keys: ["down"]) } else { up }
        if squash(words) != squash(row.typed ?? "") {
            // Other words, as typed before going back, cleared to type these.
            return inWords ? KeyStep(keys: row.typed == nil ? typing(words) : ["ctrl+u"]) : toward
        }
        if case .writeIn = answer { return inWords ? KeyStep(keys: ["enter"], last: true) : toward }
    }
    switch answer {
    case .pick(let number):
        guard now.options.contains(where: { $0.number == number }) else { return nil }
        return inWords ? up : KeyStep(keys: [String(number)], last: true)
    case .multi(let want, _):
        if let wrong = now.options.first(where: { $0.checked != nil && $0.checked != want.contains($0.number) }) {
            return inWords ? up : KeyStep(keys: [String(wrong.number)])
        }
        return cursor == .next ? KeyStep(keys: ["enter"], last: true) : KeyStep(keys: ["down"])
    case .writeIn, .back, .cancel:
        return nil
    }
}

/// How an agent's screen is read, into what is `Seen` of it, and its keys pressed.
@MainActor
public struct KeyIo<Seen> {
    public var read: () async throws(CallError) -> Seen
    public var send: ([String]) async throws(CallError) -> Void
    public var pause: (Duration) async -> Void
    /// Whether a call goes out at once: one that waited for a link would reach another question.
    public var connected: () -> Bool
    /// The page is still in front.
    public var live: () -> Bool

    public init(read: @escaping () async throws(CallError) -> Seen,
                send: @escaping ([String]) async throws(CallError) -> Void,
                pause: @escaping (Duration) async -> Void,
                connected: @escaping () -> Bool, live: @escaping () -> Bool) {
        self.read = read
        self.send = send
        self.pause = pause
        self.connected = connected
        self.live = live
    }

    /// Sends `keys` at once, or not at all.
    func press(_ keys: [String]) async throws(CallError) {
        guard connected() else { throw CallError(code: "disconnected", msg: "not connected to the relay") }
        try await send(keys)
    }
}

/// The agent's screen read into what it asks.
public typealias MenuIo = KeyIo<TerminalPrompt?>

public enum AnswerEnd: Sendable, Equatable {
    /// The agent took it; what its screen asks now.
    case sent(TerminalPrompt?)
    /// The screen asks something else, as after an answer in the terminal; nothing more was sent.
    case changed(TerminalPrompt?)
    /// The screen is not as expected, or did not change.
    case stuck
    /// The page is no longer in front.
    case left
}

private let every: Duration = .milliseconds(120)
private let polls = 16
private let lastPolls = 25
private let maxSteps = 40

/// The same question as it stands: its words may have the time left to answer, and `key` tells them.
private func alike(_ a: TerminalPrompt?, _ b: TerminalPrompt?) -> Bool {
    guard var a, let b else { return a == b }
    a.body = b.body
    return a == b
}

/// Answers `shown`, as the user saw it; `claude` for one of Claude Code's own questions.
@MainActor
public func answerPrompt(_ io: MenuIo, shown: TerminalPrompt, claude: Bool, _ answer: Answer)
    async throws(CallError) -> AnswerEnd
{
    /// The screen, read once more where it may be half drawn.
    func look() async throws(CallError) -> TerminalPrompt? {
        let now = try await io.read()
        if now?.key == shown.key || (now != nil && now?.kind != .raw) { return now }
        await io.pause(every)
        return try await io.read()
    }
    var now = try await look()
    for _ in 0..<maxSteps {
        guard io.live() else { return .left }
        guard let up = now, up.key == shown.key else { return .changed(now) }
        guard let step = claude ? claudeStep(up, answer) : menuStep(up, answer) else { return .stuck }
        try await io.press(step.keys)
        if step.last {
            for _ in 0..<lastPolls {
                await io.pause(every)
                guard io.live() else { return .left }
                let after = try await io.read()
                if after?.key != shown.key { return .sent(after) }
            }
            return .stuck
        }
        // Changed, then the same twice: what is typed shows up a part at a time.
        var seen: TerminalPrompt? = up
        var settled = false
        for _ in 0..<polls where !settled {
            await io.pause(every)
            guard io.live() else { return .left }
            now = try await io.read()
            settled = !alike(now, up) && alike(now, seen)
            seen = now
        }
        guard settled else { return .stuck }
    }
    return .stuck
}
