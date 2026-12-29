import Testing

@testable import IsbellKit

private let rule = String(repeating: "─", count: 45)
// From Codex 0.180.0.
private func waiting(_ typed: String = "Ask Codex to do anything", mark: String = "›") -> String {
    "• Queued follow-up inputs\n  ? 3 questions\n    ⇧← to answer\n\n\(rule)\n\(mark) \(typed)\n\(rule)\n  GPT-6.3 Astra"
}
private let approval = """
    ? Which color?

      Would you like to run the following command?

      $ make

    › 1. Yes, proceed (y)
      2. No (esc)
    """
private let image = waiting("[Image #1]").replacing("\n›", with: "\n\n\n\n\n›")

@Test func codexTakesAReplyWhileItsQuestionsWaitNotWhileADialogIsUp() {
    #expect(codexDialog("codex", screen: waiting()) == false)
    #expect(codexDialog("codex", screen: waiting("echo hi", mark: "!")) == false)
    #expect(codexDialog("codex", screen: image) == false)
    // Answered, before herdr sees it work.
    #expect(codexDialog("codex", screen: "• Queued\n\n\(rule)\n› Ask Codex to do anything\n\(rule)") == false)
    #expect(codexDialog("codex", screen: approval) == true)
    // Its screen could not be read.
    #expect(codexDialog("codex", screen: "") == true)
    #expect([nil, false, true].map { codexTakesReply("codex", .blocked, dialog: $0) } == [true, true, false])
    #expect(!codexTakesReply("codex", .working, dialog: false))
}

/// An agent whose screen turns to `then[i]` at the i-th sending of keys; the first reading after comes
/// upon it half drawn.
@MainActor
private final class Pane {
    var sent: [String] = []
    private var screen = waiting()
    private var reads = 0
    /// What the readings find in turn, before the screen is as it stays.
    var drawn: [String] = []
    private let then: [String]
    private let code: String

    init(_ then: [String], code: String) { (self.then, self.code) = (then, code) }

    var caller: Caller {
        { [unowned self] _, _, p, _ async throws(CallError) in
            let method = p["method"]?.string ?? ""
            if method == "agent.read" {
                reads += 1
                return .object(["read": .object(["text": .string(reads == 2 ? "" : reads > 2 && !drawn.isEmpty ? drawn.removeFirst() : screen)])])
            }
            guard case .array(let keys)? = p["params"]?["keys"] else {
                sent.append(method)
                throw CallError(code: code, msg: "")
            }
            sent.append(keys.compactMap(\.string).joined(separator: " "))
            if sent.count - 2 < then.count { screen = then[sent.count - 2] }
            return .object([:])
        }
    }
}

@MainActor
private func replied(_ kind: String, _ text: String, _ then: [String], code: String = "agent_blocked") async -> (failed: String, sent: [String]) {
    let pane = Pane(then, code: code)
    do throws(CallError) {
        try await reply(pane.caller, to: kind, mid: "m", paneId: "p", text: text)
        return ("", pane.sent)
    } catch {
        return (error.code, pane.sent)
    }
}

@Test func theReplyIsTypedAtOnceAfterADraftTooAndSentOnceAllThere() async {
    let end = await replied("codex", "绿 y\nok", [waiting("a draft绿 y\n  ok")])
    #expect(end == ("", ["agent.prompt", "绿 space y shift+enter o k", "enter"]))
}

/// They end alike half way.
@MainActor
@Test func wordsSaidOverAndOverAreSentOnceTheyStandStill() async throws {
    let pane = Pane([waiting("say it say it say it")], code: "agent_blocked")
    pane.drawn = [waiting("say it say it"), waiting("say it say it say it")]
    try await reply(pane.caller, to: "codex", mid: "m", paneId: "p", text: "say it say it say it")
    #expect(pane.sent.last == "enter" && pane.drawn.isEmpty)
}

@Test(arguments: [
    (String(repeating: "word ", count: 240), waiting("[Pasted Content 1200 chars] #2"), true),
    ("看：\n" + String(repeating: "word ", count: 240), waiting("a draft看：\n  [Pasted Content 1200 chars]"), true),
    // It counts a family as its parts.
    (String(repeating: "👨‍👩‍👧", count: 240), waiting("[Pasted Content 1200 chars]"), true),
    ("/w/a.png", image, true),
    // Not all there yet, or not what was typed.
    (String(repeating: "word ", count: 240), waiting("[Pasted Content 1100 chars]"), false),
    (String(repeating: "word ", count: 240), waiting("[Pasted Content 1300 chars]"), false),
]) func whatCodexFoldsCountsByHowMuchItFolded(text: String, box: String, goes: Bool) async {
    let end = await replied("codex", text, [box])
    #expect(end.sent.count == (goes ? 3 : 2) && end.failed == (goes ? "" : "agent_blocked"))
}

@Test func aDialogComeUpMeanwhileGetsNoEnterAndWhatElseFailsIsLeftAtThat() async {
    let dialog = await replied("codex", "yes", [approval])
    #expect(dialog == ("agent_blocked", ["agent.prompt", "y e s"]))
    let late = await replied("codex", "yes", [], code: "timeout")
    #expect(late == ("timeout", ["agent.prompt"]))
}

@Test(arguments: ["claude", "agy", "pi"]) func otherAgentsAreRepliedToAsEverWhateverTheirScreenHas(kind: String) async {
    let end = await replied(kind, "yes", [])
    #expect(end == ("agent_blocked", ["agent.prompt"]))
    #expect(codexDialog(kind, screen: waiting()) == nil && codexDialog(kind, screen: "") == nil)
    #expect(!codexTakesReply(kind, .blocked, dialog: nil))
}
