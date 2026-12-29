// The questions Codex asks while it works on: they wait over its input box, and a plain reply in it
// answers them, though herdr takes no prompt meanwhile. All that is Codex's own about them is here;
// for any other agent, each of these does as if there were none. As web/src/model/codex-asked.ts.

import Foundation

/// Its input box, with what is typed there, under blank lines where that has an image. A dialog of its
/// own, as to run a command, takes its place.
private func codexBox(_ screen: Substring) -> Substring? {
    screen.firstMatch(of: /(?m)^─{8,} *\n(?:(?: *\n)+(?=›.*\[Image #))?[›!]([\s\S]*?)\n─{8,} *$/)?.1
}

/// The same, its questions waiting over it.
private func waitingBox(_ screen: String) -> Substring? {
    screen.firstMatch(of: /(?m)^ *\? \d+ questions?\b.*\n *⇧← to answer *$/)
        .flatMap { codexBox(screen[$0.range.upperBound...]) }
}

/// Whether Codex, which herdr sees wait, has a dialog of its own up; false while a reply answers it, nil
/// for any other agent. The questions may be gone from its screen a moment before herdr sees it work again.
public func codexDialog(_ kind: String?, screen: String) -> Bool? {
    kind == "codex" ? codexBox(screen[...]) == nil : nil
}

/// Whether the reply bar answers it. So until its screen is read, not to show a card for a moment.
public func codexTakesReply(_ kind: String?, _ status: AgentStatus, dialog: Bool?) -> Bool {
    kind == "codex" && status == .blocked && dialog != true
}

private let typedWaits: [Duration] = [100, 150, 250, 500, 1_000, 1_000].map { .milliseconds($0) }

/// Whether the words are all in the box: their end is, with what comes before any it folded. What it
/// shows in place of the words last typed is how many it folded, or the image their last line is the
/// path of. Codex may take off the start, as a `?`.
private func arrived(_ box: String, _ words: [Unicode.Scalar]) -> Bool {
    func text(_ scalars: some Sequence<Unicode.Scalar>) -> String {
        String(String.UnicodeScalarView(scalars)).filter { !$0.isWhitespace }
    }
    if let folded = box.firstMatch(of: /\[(?:PastedContent(\d+)chars\](?:#\d+)?|Image#\d+\])$/) {
        let from = folded.1.map { words.count - (Int($0) ?? .max) } ?? words.lastIndex(of: "\n").map { $0 + 1 } ?? 0
        guard from >= 0 else { return false }
        let rest = words[..<from]
        return ["", "?"].contains(text(rest)) || arrived(String(box[..<folded.range.lowerBound]), Array(rest))
    }
    let all = text(words)
    let n = min(10, box.count, all.count)
    return n > 0 && box.suffix(n) == all.suffix(n)
}

/// Sends a reply to an agent of this kind. Codex's questions keep herdr from it: it is typed at once
/// then, and sent once it is seen there, for its keys not to answer a dialog come up meanwhile.
@MainActor
public func reply(_ call: Caller, to kind: String?, mid: String, paneId: String, text: String) async throws(CallError) {
    do throws(CallError) {
        return try await prompt(call, mid: mid, paneId: paneId, text: text)
    } catch {
        guard kind == "codex", error.code == "agent_blocked",
              let before = waitingBox(try await agentScreen(call, mid: mid, paneId: paneId)) else { throw error }
        let words = Array(text.unicodeScalars)
        try await sendKeys(call, mid: mid, paneId: paneId, keys: words.map {
            $0 == "\n" ? "shift+enter" : $0.properties.isWhitespace ? "space" : String($0)
        })
        var last: Substring? = before
        for wait in typedWaits where await pause(wait) {
            let typed = waitingBox(try await agentScreen(call, mid: mid, paneId: paneId))
            // None while a dialog is up, or it is half drawn. Still as it was read last: words said over
            // and over end alike half way.
            let still = typed == last && typed != before
            last = typed
            if still, let typed, arrived(typed.filter { !$0.isWhitespace }, words) {
                return try await sendKeys(call, mid: mid, paneId: paneId, keys: ["enter"])
            }
        }
        throw error
    }
}
