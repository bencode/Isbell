import Foundation
import Testing

@testable import IsbellKit

// Screens as Claude Code 2.1.358, Codex 0.179 and agy 1.6.4 draw them.

private let rule = String(repeating: "─", count: 60)
private let dashed = String(repeating: "╌", count: 60)

private func claudeBash(_ command: [String], note: String = "Tidy up", over: [String] = ["⏺ On it", ""], cut: Int? = nil,
                        cursor: Int = 1) -> String
{
    let rows = ["Yes", "Yes, and don't ask again for rm commands in", "No"].enumerated().flatMap { i, label in
        [" \(cursor == i + 1 ? "❯" : " ") \(i + 1). \(label)"] + (i == 1 ? ["      /w/app"] : [])
    }
    let top = cut == nil ? over + [rule, " Bash command", " \(note)", "", dashed] : []
    return (top + command.map { " \($0)" } + [dashed, "", " Do you want to proceed?"] + rows
        + (cut.map { [" ↑ \($0) more lines"] } ?? [""]) + [" tab to amend · esc to cancel"]).joined(separator: "\n")
}

private func codexRun(_ command: [String], over: [String] = ["• Working on it", "", "    ▸ Running it", "", ""]) -> String {
    (over + ["  Would you like to run the following command?", "", "  $ \(command[0])"] + command.dropFirst().map { "  \($0)" }
        + ["", "› 1. Yes, proceed (y)", "  2. No, and tell Codex what to do differently (esc)", "",
           "  Press enter to confirm or esc to cancel"]).joined(separator: "\n")
}

private func claudePlan(_ step: String, row: [String] = ["Tell Claude what to change", "      shift+tab to approve with this", "      feedback"]) -> String {
    (["  /plan to preview", String(repeating: "▔", count: 60), "   Ready to code?", "", "   \(step)  ↓", "  \(rule)",
      "   Would you like to proceed?", "", "   ❯ 1. Yes, and use auto mode", "     2. Yes, manually approve edits", "     3. \(row[0])"]
        + row.dropFirst() + ["", "   ctrl+g to edit in Vim · esc to cancel"]).joined(separator: "\n")
}

private let codexPlan = """
  2. Replace hello with goodbye.

  ## Assumptions
  • README.txt has one line.

  Worked for 4s • 19:20

  Implement this plan?

› 1. Yes, implement this plan        Switch to Default and start coding
  2. Yes, clear context and implement
  3. No, stay in Plan mode

  enter select · esc back
"""

private func parsed(_ screen: String) throws -> TerminalPrompt { try #require(parseTerminalPrompt(screen)) }

@Test func aCommandsLeaveIsReadWholeWithItsOptions() throws {
    let command = ["#!/bin/sh"] + (1...24).map { "echo \($0)" } + ["--------", "*) rm -rf build"]
    let claude = try parsed(claudeBash(command))
    #expect(claude.kind == .menu && claude.heading == nil && claude.canCancel && !claude.truncated)
    #expect(claude.body.hasPrefix("Bash command\nTidy up") && claude.body.contains("#!/bin/sh\necho 1\n"))
    #expect(claude.options.map(\.label) == ["Yes", "Yes, and don't ask again for rm commands in /w/app", "No"])
    #expect(claude.cursor == .row(1))
    let codex = try parsed(codexRun(command))
    #expect(codex.body.hasPrefix("Would you like to run the following command?"))
    #expect(codex.body.contains("$ #!/bin/sh") && codex.body.contains("--------\n*) rm -rf build"))
    #expect(!codex.truncated)
}

@Test func noLineOfACommandHidesThoseAboveIt() throws {
    for line in ["• note", "› note", "════════════", "┌──────────┐", "Would you like to run the following command?"] {
        let command = ["rm -rf ~/work; cat <<EOF", line, "EOF"]
        for prompt in [try parsed(claudeBash(command)), try parsed(codexRun(command))] {
            #expect(prompt.body.contains("rm -rf ~/work; cat <<EOF\n\(line)\nEOF"))
        }
    }
    let wrapped = codexRun(["rm -rf ~/work", "• note"]).replacing("following command?", with: "following\n  command?")
    #expect(try parsed(wrapped).body.contains("rm -rf ~/work\n• note"))
}

@Test func onlyWhatTheAgentSaysIsCutOffIsTruncated() throws {
    let cut = try parsed(claudeBash(["│ echo 13", "│ echo 14"], cut: 18))
    #expect(cut.truncated && cut.options.last?.label == "No")
    #expect(cut.key != (try parsed(claudeBash(["│ echo 13", "│ echo 14"], cut: 19))).key)
    #expect(!(try parsed(codexRun(["echo 1", "[… 48 lines] ⌃a view all"]))).truncated)
}

@Test func aQuestionIsTheSameUnlessAnyOfItDiffers() throws {
    // Told apart only by their first line, which the last three lines do not have.
    let rm = ["cd /tmp/scratch \\", "&& make clean \\", "&& rm -rf build \\", "&& ls"]
    let other = ["cd /Users/me/work \\"] + rm.dropFirst()
    #expect(try parsed(claudeBash(rm)).key != parsed(claudeBash(other)).key)
    #expect(try parsed(codexRun(rm)).key != parsed(codexRun(other)).key)
    // The cursor, and the conversation above with its blinking marks, are not the question.
    #expect(try parsed(claudeBash(rm)).key == parsed(claudeBash(rm, over: ["  On it"], cursor: 3)).key)
    #expect(try parsed(codexRun(rm)).key == parsed(codexRun(rm, over: ["▸ Running it (12s)"])).key)
}

// What Claude Code writes in a session no one watches, the time counted down each second.
private func counted(_ notice: [String], _ command: String = "make clean", cursor: Int = 1) -> String {
    ([rule, " Bash command", " │ \(command)", dashed, "", " │ Dangerous operation: use a literal path"] + notice
        + ["", "", " Do you want to proceed?", " \(cursor == 1 ? "❯" : " ") 1. Yes", " \(cursor == 2 ? "❯" : " ") 2. No", "",
           " tab to amend · ctrl+x r to report unwanted prompt · esc to cancel"]).joined(separator: "\n")
}

private func wide(_ left: String) -> [String] {
    [" ⚠ Claude Code will automatically block this request in \(left), to avoid holding up an", " unattended session"]
}

@Test(arguments: [
    (wide("0:46"), wide("0:44")),
    ([" ⚠ Claude Code will automatically", " block this request in", " 1:00, to avoid holding up an", " unattended session"],
     [" ⚠ Claude Code will automatically", " block this request in", " 0:59, to avoid holding up an", " unattended session"]),
    // Wrapped anew as the time gets shorter.
    ([" ⚠ Claude Code will automatically block this request in", " 10:00, to avoid holding up an unattended session"],
     [" ⚠ Claude Code will automatically block this request in 9:59,", " to avoid holding up an unattended session"]),
])
func aRequestIsTheSameWhileItsTimeRunsDownWhichItStillShows(before: [String], after: [String]) throws {
    let (one, two) = (try parsed(counted(before)), try parsed(counted(after)))
    #expect(one.body.contains(before.map(trimmed).joined(separator: "\n")))
    #expect(two.body.contains(after.map(trimmed).joined(separator: "\n")))
    #expect(one.key == two.key)
}

@Test func aRequestWhoseTimeRunsDownIsAnotherWhereAnythingElseDiffers() throws {
    let shown = try parsed(counted(wide("0:46"))).key
    #expect(try parsed(counted(wide("0:44"), "make install")).key != shown)
    #expect(try parsed(counted([])).key != shown)
    #expect(try parsed(counted(wide("0:46"), "sleep 0:46")).key != parsed(counted(wide("0:46"), "sleep 0:44")).key)
}

@Test func aPlanIsToldApartByItsStepsAndTakesWordsForWhatToChange() throws {
    let plan = try parsed(claudePlan("Delete the cache"))
    #expect(plan.body == "Would you like to proceed?" && plan.heading == nil)
    #expect(plan.options.last == PromptOption(number: 3, label: "Tell Claude what to change", writeIn: true))
    #expect(plan.key != (try parsed(claudePlan("Delete the database"))).key)
    let typed = try parsed(claudePlan("Delete the cache", row: ["keep the logs", "      shift+tab to approve with this feedback"]))
    #expect(typed.options.last?.typed == "keep the logs" && typed.key == plan.key)
    // A narrow terminal wraps the hints.
    let narrow = try parsed(claudePlan("Delete the cache").replacing("· esc to cancel", with: "· esc\n   to cancel"))
    #expect(narrow == plan)
}

@Test func onlyCodexsPlanMenuAsksAboutItsPlan() throws {
    let plan = try parsed(codexPlan)
    #expect(asksCodexPlan(plan) && plan.body == "Implement this plan?")
    #expect(plan.options.first == PromptOption(number: 1, label: "Yes, implement this plan", description: "Switch to Default and start coding"))
    #expect(!asksCodexPlan(try parsed(codexPlan.replacing("Implement this plan?", with: "Select Model and Effort"))))
    #expect(!asksCodexPlan(try parsed("• Implement this plan?\n\n› Ask Codex to do anything\n\n  ? for shortcuts")))
}

@Test func agysDialogKeepsItsNameAndAnythingElseIsShownAsItStands() throws {
    let command = "● Ran (touch a)\n\nCommand\n\(rule)\n\nRequesting permission for:\n   touch a\n\nRun this command?\n> 1. Yes, run command\n  2. No, cancel\n\n  ↑/↓ Navigate · tab Amend\nesc to cancel      Gemini Neon · high"
    let agy = try parsed(command)
    #expect(agy.heading == "Command" && agy.body == "Requesting permission for:\n   touch a\n\nRun this command?")
    let trust = try parsed("Do you trust the contents of this project?\n\n> Yes, I trust this folder\n  No, exit\n\n  ↑/↓ Navigate · enter Confirm")
    #expect(trust.kind == .raw && trust.body.hasSuffix("> Yes, I trust this folder\n  No, exit") && !trust.canCancel)
    // Two cursors, or numbers that do not run from 1, are not a menu to press keys in.
    #expect(try parsed(command.replacing("  2. No", with: "> 2. No")).kind == .raw)
    #expect(try parsed(command.replacing("> 1. Yes", with: "> 3. Yes")).kind == .raw)
}

// MARK: - Claude Code's questions

private let ask = ClaudeAsk(id: "toolu_1", questions: [
    AskQuestion(question: "Which color?", header: "Color",
                options: [.init(label: "Red", description: "Warm."), .init(label: "Green"), .init(label: "Blue")]),
    AskQuestion(question: "Which fruits do you like?", header: "Fruits", multiSelect: true,
                options: [.init(label: "Apple"), .init(label: "Banana"), .init(label: "Cherry")]),
])

private func claudeQuestion(_ rows: [String]) -> String {
    (["❯ Ask me.", rule, "  Ask  Color   Fruits   Submit", ""] + rows + ["", "  ↑/↓ to navigate · Esc to cancel"]).joined(separator: "\n")
}

@Test func aQuestionsScreenTellsWhichIsUpAndWhatIsChecked() throws {
    let color = claudeQuestion(["  Which color?", "    1. Red", "         Warm.", "  ❯ 2. Green", "    3. Blue", "    4. Type something else"])
    let one = try #require(claudePrompt(color, ask: ask))
    #expect(one.kind == .menu && one.heading == "Color" && one.cursor == .row(2) && !one.canGoBack && one.canCancel)
    #expect(one.options.first == PromptOption(number: 1, label: "Red", description: "Warm."))
    #expect(one.writeIn == PromptOption(number: 4, label: "Type something else", writeIn: true))
    #expect(unrecordedAsk(color)?.kind == .raw && unrecordedAsk(claudeBash(["ls"])) == nil)
    let two = try #require(claudePrompt(claudeQuestion([
        "  │ Which fruits do", "  │ you like?", "    1. [✔] Apple", "    2. [ ] Banana", "    3. [✔] Cherry", "    4. [✔] kiwi and", "         lime", "  ❯ Next",
    ]), ask: ask))
    #expect(two.kind == .multiselect && two.canGoBack && two.cursor == .next)
    #expect(two.options.map(\.checked) == [true, false, true, nil] && two.writeIn?.typed == "kiwi and lime")
    let review = try #require(claudePrompt(claudeQuestion(["  Color:   Green", "", "  ❯ 1. Submit answers", "    2. Cancel"]), ask: ask))
    #expect(review.heading == "Submit answers" && review.body == "Color:   Green" && review.canGoBack)
    let again = claudeQuestion(["  Which color?", "  ❯ 1. Pink", "    2. Green", "    3. Blue"])
    #expect(claudePrompt(again, ask: ask)?.kind == .raw)
    #expect(claudePrompt(claudeQuestion(["  Which one?", "  ❯ 1. A", "    2. B"]), ask: ask)?.kind == .raw)
}

@Test func aQuestionIsOpenUntilItsResultIsIn() {
    func turn(_ items: ChatItem...) -> [ChatTurn] { [ChatTurn(id: "u", you: nil, at: 0, took: nil, model: nil, items: items)] }
    func call(done: Bool, questions: [AskQuestion]? = ask.questions) -> ChatItem {
        .tool(ToolItem(id: "toolu_1", name: "AskUserQuestion", target: "", error: false, done: done, questions: questions))
    }
    #expect(openAsk(turn(call(done: false), .text("…"))) == ask)
    #expect(openAsk(turn(call(done: true))) == nil)
    #expect(openAsk(turn(call(done: false, questions: nil))) == nil)
    #expect(openAsk(turn(call(done: false)) + turn(.text("moved on"))) == nil)
    #expect(planPending(turn(.plan("# Do it"))) && !planPending(turn(.plan("x")) + turn(.text("done"))))
}

// MARK: - Answering

/// A terminal with a menu on it, taking keys as an agent does.
@MainActor
private final class FakeTerminal {
    var prompt: TerminalPrompt?
    var sent: [String] = []
    var connected = true
    var live = true
    /// Keys that never reach the agent.
    var drops: Set<String> = []
    /// What comes up once it is answered.
    var next: TerminalPrompt?
    var reads = 0
    /// Runs before each read.
    var onRead: (FakeTerminal) -> Void = { _ in }
    let claude: Bool

    init(_ prompt: TerminalPrompt, claude: Bool = false, next: TerminalPrompt? = nil) {
        self.prompt = prompt
        self.claude = claude
        self.next = next
    }

    var io: MenuIo {
        MenuIo(read: { () async throws(CallError) in
            self.reads += 1
            self.onRead(self)
            return self.prompt
        }, send: { keys async throws(CallError) in
            for key in keys {
                self.sent.append(key)
                if !self.drops.contains(key) { self.press(key) }
            }
        }, pause: { _ in await Task.yield() }, connected: { self.connected }, live: { self.live })
    }

    private func press(_ key: String) {
        guard var p = prompt else { return }
        let last = p.options.count
        let words = p.options.firstIndex { $0.writeIn }
        let row: Int = if case .row(let n)? = p.cursor { n } else { last + 1 }
        let inWords = words.map { row == p.options[$0].number } ?? false
        func move(_ to: Int) { p.cursor = to > last ? .next : .row(max(1, to)) }
        switch key {
        case "down": move(min(row + 1, claude && p.kind == .multiselect ? last + 1 : last))
        case "up": move(row - 1)
        case "enter", "esc", "left": return prompt = next
        case "ctrl+u" where inWords: p.options[words!].typed = nil
        case "space" where !inWords: p.options[row - 1].checked?.toggle()
        case _ where inWords: p.options[words!].typed = (p.options[words!].typed ?? "") + (key == "space" ? " " : key)
        default:
            guard claude, let n = Int(key), n <= last else { return }
            if p.kind == .menu { return prompt = next }
            p.options[n - 1].checked?.toggle()
        }
        prompt = p
    }

    func answer(_ answer: Answer, shown: TerminalPrompt? = nil) async throws(CallError) -> AnswerEnd {
        guard let shown = shown ?? prompt else { return .stuck }
        return try await answerPrompt(io, shown: shown, claude: claude, answer)
    }
}

private func bash(_ command: String = "rm -rf build") throws -> TerminalPrompt { try parsed(claudeBash([command])) }

@MainActor
@Test func anOptionIsPickedOnceTheCursorIsSeenOnIt() async throws {
    let next = try bash("ls")
    let terminal = FakeTerminal(try bash(), next: next)
    #expect(try await terminal.answer(.pick(3)) == .sent(next))
    #expect(terminal.sent == ["down", "down", "enter"])
    let gone = FakeTerminal(try bash())
    #expect(try await gone.answer(.pick(1)) == .sent(nil) && gone.sent == ["enter"])
    let cancelled = FakeTerminal(try bash())
    #expect(try await cancelled.answer(.cancel) == .sent(nil) && cancelled.sent == ["esc"])
}

/// The time runs down between any two looks: the cursor alone tells that an arrow was taken.
@MainActor
@Test func aRequestIsAnsweredWhileItsTimeRunsDown() async throws {
    func ticking(_ taken: Bool) throws -> FakeTerminal {
        let terminal = FakeTerminal(try parsed(counted(wide("9:59"))))
        if !taken { terminal.drops = ["down"] }
        terminal.onRead = { $0.prompt?.body.replace(/\d:\d\d/, with: "9:\(59 - $0.reads)") }
        return terminal
    }
    let yes = try ticking(true)
    #expect(try await yes.answer(.pick(1)) == .sent(nil) && yes.sent == ["enter"])
    let no = try ticking(true)
    #expect(try await no.answer(.pick(2)) == .sent(nil) && no.sent == ["down", "enter"])
    let lost = try ticking(false)
    #expect(try await lost.answer(.pick(2)) == .stuck && lost.sent == ["down"])
}

@MainActor
@Test func aLostArrowNeverTurnsANoIntoAYes() async throws {
    let terminal = FakeTerminal(try bash())
    terminal.drops = ["down"]
    #expect(try await terminal.answer(.pick(3)) == .stuck)
    #expect(terminal.sent == ["down"])
}

@MainActor
@Test func nothingIsSentToAnotherQuestion() async throws {
    let shown = try parsed(claudeBash(["cd /tmp/scratch \\", "&& make \\", "&& rm -rf build \\", "&& ls"]))
    let other = try parsed(claudeBash(["cd /Users/me/work \\", "&& make \\", "&& rm -rf build \\", "&& ls"]))
    let answered = FakeTerminal(other)
    #expect(try await answered.answer(.pick(1), shown: shown) == .changed(other) && answered.sent.isEmpty)
    // It changes while the cursor moves.
    let moving = FakeTerminal(shown)
    moving.onRead = { if $0.sent.count == 1 { $0.prompt = other } }
    #expect(try await moving.answer(.pick(3)) == .changed(other) && moving.sent == ["down"])
}

@MainActor
@Test func nothingIsSentWithoutALinkOrOnceThePageIsLeft() async throws {
    let cut = FakeTerminal(try bash())
    cut.connected = false
    await #expect(throws: CallError(code: "disconnected", msg: "not connected to the relay")) { try await cut.answer(.pick(1)) }
    #expect(cut.sent.isEmpty)
    let left = FakeTerminal(try bash())
    left.onRead = { if $0.reads == 2 { $0.live = false } }
    #expect(try await left.answer(.pick(3)) == .left && left.sent == ["down"])
}

@MainActor
@Test func anAnswerTheAgentDoesNotTakeIsNotSentAgain() async throws {
    let terminal = FakeTerminal(try bash())
    terminal.drops = ["enter"]
    #expect(try await terminal.answer(.pick(1)) == .stuck && terminal.sent == ["enter"])
}

@MainActor
@Test func boxesAreCheckedAndWordsTypedBeforeEnter() async throws {
    let boxes = TerminalPrompt(kind: .multiselect, body: "Which?", options: [
        PromptOption(number: 1, label: "A", checked: true), PromptOption(number: 2, label: "B", checked: false),
        PromptOption(number: 3, label: "Write-in"),
    ], cursor: .row(3), canCancel: true, key: "k")
    let multi = FakeTerminal(boxes)
    #expect(try await multi.answer(.multi([2], typed: "")) == .sent(nil))
    #expect(multi.sent == ["up", "up", "space", "down", "space", "enter"])
    let plan = FakeTerminal(try parsed(claudePlan("Do it")))
    #expect(try await plan.answer(.writeIn("no\nway")) == .sent(nil))
    #expect(plan.sent == ["down", "down", "n", "o", "space", "w", "a", "y", "enter"])
}

@MainActor
@Test func claudesQuestionsAreAnsweredWithDigitsAndItsNextRow() async throws {
    func question(_ i: Int, cursor: TerminalPrompt.Cursor, typed: String? = nil) -> TerminalPrompt {
        let q = ask.questions[i]
        return TerminalPrompt(kind: q.multiSelect ? .multiselect : .menu, body: q.question,
                              options: q.options.enumerated().map { PromptOption(number: $0 + 1, label: $1.label, checked: q.multiSelect ? false : nil) }
                                  + [PromptOption(number: 4, label: "Type something else", writeIn: true, typed: typed)],
                              cursor: cursor, canCancel: true, canGoBack: i > 0, key: "q\(i)")
    }
    let one = FakeTerminal(question(0, cursor: .row(1)), claude: true, next: question(1, cursor: .row(1)))
    #expect(try await one.answer(.pick(3)) == .sent(question(1, cursor: .row(1))) && one.sent == ["3"])
    // A digit in the row taking words would be words; those left there would go along as a note.
    let noted = FakeTerminal(question(0, cursor: .row(4), typed: "x"), claude: true)
    #expect(try await noted.answer(.pick(2)) == .sent(nil) && noted.sent == ["ctrl+u", "up", "2"])
    let written = FakeTerminal(question(0, cursor: .row(3)), claude: true)
    #expect(try await written.answer(.writeIn("hi")) == .sent(nil) && written.sent == ["down", "h", "i", "enter"])
    let many = FakeTerminal(question(1, cursor: .row(1)), claude: true)
    #expect(try await many.answer(.multi([1, 3], typed: "")) == .sent(nil))
    #expect(many.sent == ["1", "3", "down", "down", "down", "down", "enter"])
    let back = FakeTerminal(question(1, cursor: .row(4)), claude: true, next: question(0, cursor: .row(1)))
    #expect(try await back.answer(.back) == .sent(question(0, cursor: .row(1))) && back.sent == ["up", "left"])
}
