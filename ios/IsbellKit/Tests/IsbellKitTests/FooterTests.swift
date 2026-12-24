import Foundation
import Testing

@testable import IsbellKit

// Screens as Claude Code 2.1.358, Codex 0.180, pi 1.9 and agy 1.6.4 draw them, at 110 columns and,
// where they say so, at 50 or fewer.

private func under(_ footer: String, box: String = "❯ ") -> String {
    let rule = String(repeating: "─", count: 46)
    return "⏺ Done\n\n\(rule)\n\(box)\n\(rule)\n\(footer)\n\n"
}

private let codexWide = "  glm-5.4 low · /w/app\n  ← for agents · ? for shortcuts"

@Test func claudeCodesModesAreRead() {
    let read = { (footer: String) in readFooter("claude", under(footer))?.mode }
    #expect(read("  ⏵⏵ auto mode on (shift+tab to cycle)") == .auto)
    #expect(read("  ⏵⏵ auto mode on (shift+tab to cycle) · ← 1 agent") == .auto)
    #expect(read("  ⏵⏵ auto mode on") == .auto)
    #expect(read("  ⏸ manual mode on · ? for shortcuts") == .normal)
    #expect(read("  ? for shortcuts · ← for agents") == .normal)
    #expect(read("  ⏵⏵ accept edits on (shift+tab to cycle)") == .edits)
    #expect(read("  ⏸ plan mode on (shift+tab to cycle)") == .plan)
    #expect(read("  ⏵⏵ bypass permissions on (shift+tab to cycle)") == .bypass)
    #expect(read(" tab to amend · esc to cancel") == nil)
}

@Test func codexsModelIsNotTakenFromAPathThatWraps() {
    let read = { (footer: String) in readFooter("codex", under(footer, box: "› Ask Codex to do anything")) }
    #expect(read(codexWide) == AgentFooter(mode: .normal, model: "glm-5.4", effort: "low"))
    #expect(read("  glm-5.4 low · /w/app\n  ← for agents · ? for shortcuts      Plan mode (⇧tab to cycle)")?.mode == .plan)
    #expect(read("  gpt-6.3-astra · /w/app\n  ? for shortcuts") == AgentFooter(mode: .normal, model: "gpt-6.3-astra"))
    // 46 columns, then 36.
    #expect(read("  glm-5.4 default · /private/tmp/claude-501/\n  s/611383667185/scratchpad/work\n  ← for agents · ? for shortcuts")
        == AgentFooter(mode: .normal, model: "glm-5.4"))
    #expect(read("  glm-5.4 low · /private/tmp/claude-501/\n  s/611383667185/scratchpad/work\n  ← for agents      Plan mode (⇧tab to cycle)")
        == AgentFooter(mode: .plan, model: "glm-5.4", effort: "low"))
    #expect(read("  glm-5.4 high ·\n  /private/tmp/\n  claude-501/work\n  ← for agents · ? for shortcuts")
        == AgentFooter(mode: .normal, model: "glm-5.4", effort: "high"))
    // Without the line over it, as older ones have it.
    #expect(readFooter("codex", "› Ask Codex to do anything\n\n\(codexWide)")?.model == "glm-5.4")
    #expect(read("  enter select · esc back") == nil)
}

@Test func agysFooterSaysNothingWhereItDoesNotFit() {
    let read = { (footer: String) in readFooter("agy", under(footer, box: "> ")) }
    #expect(read("? for shortcuts            auto · Gemini Neon · high") == AgentFooter(mode: .auto, model: "Gemini Neon", effort: "high"))
    #expect(read("? for shortcuts  accept-edits · Gemini Neon · high")?.mode == .edits)
    #expect(read("? for shortcuts                 Gemini Neon · high") == AgentFooter(mode: .normal, model: "Gemini Neon", effort: "high"))
    #expect(read("? for shortcuts      plan · Orchestrator") == AgentFooter(mode: .plan, model: "Orchestrator"))
    #expect(read("? for shortcuts      auto · Gemini Neon · high · 1 subagent · /agents · 1 task(s) · /tasks")?.model == "Gemini Neon")
    #expect(read("? for shortcuts") == AgentFooter())
    // Under its menu.
    #expect(read("                     auto · Gemini Neon · high") == nil)
}

@Test func pisFooterIsReadThoughItsEndIsCut() {
    let read = { (line: String) in readFooter("pi", under("~/w/app (main)\n\(line)", box: "")) }
    #expect(read("↑9.7k ↓108 12.3%/1.0M (auto)       (codeplan) deepseek-v4.1-flash • high")
        == AgentFooter(model: "deepseek-v4.1-flash", effort: "high", context: ContextUse(used: 12.3, window: "1.0M")))
    #expect(read("0.0%/1.0M (auto)    deepseek-v4.1-flash • thinking off")?.effort == "off")
    #expect(read("?/200k (auto)    some-model → routed") == AgentFooter(model: "some-model", context: ContextUse(window: "200k")))
    #expect(read("↑9.7k ↓108 1.0%/1.0M (auto)  deepseek-v4.1-flash •")
        == AgentFooter(model: "deepseek-v4.1-flash", context: ContextUse(used: 1, window: "1.0M")))
    #expect(read("0.0%/1.0M (auto)  deepseek-v4.1-flas")?.model == "deepseek-v4.1-flas")
}

@Test func whatTheHookReportsGoesWithTheScreen() {
    let tokens = ["isbell_agent": "pi", "isbell_model": "deepseek-v4.1-flash", "isbell_effort": "high", "isbell_context": "12.3/1000000"]
    let reported = noteOf(AgentInfo(agent: "pi", tokens: tokens)).reported
    #expect(reported == AgentFooter(model: "deepseek-v4.1-flash", effort: "high", context: ContextUse(used: 12.3, window: "1.0M")))
    #expect(noteOf(AgentInfo(agent: "claude", tokens: tokens)).reported == nil)
    let unknown = noteOf(AgentInfo(agent: "pi", tokens: tokens.merging(["isbell_context": "?/200000"]) { $1 })).reported
    #expect(unknown?.context == ContextUse(window: "200k"))

    let cut = AgentFooter(model: "deepseek-v4.1-flas", context: ContextUse(used: 1, window: "1.0M"))
    #expect(withReported("pi", screen: cut, reported: reported) == reported)
    #expect(withReported("pi", screen: cut, reported: AgentFooter(model: "m"))?.context == cut.context)
    let claude = noteOf(AgentInfo(agent: "claude", tokens: ["isbell_mode": "acceptEdits"])).reported
    #expect(claude?.mode == .edits)
    #expect(withReported("claude", screen: nil, reported: claude) == claude)
    #expect(withReported("claude", screen: AgentFooter(mode: .plan), reported: claude)?.mode == .plan)
}

/// A terminal that shows `screens` one after another, ⇧Tab taking it to the next, some reads later.
@MainActor
private final class Screens {
    var now: String
    var reported: AgentFooter?
    var connected = true, live = true
    var sent: [[String]] = []
    var onKey: (Screens) -> Void = { _ in }
    private var late: [(Int, (Screens) -> Void)] = []

    init(_ now: String) { self.now = now }

    func after(_ reads: Int, _ change: @escaping (Screens) -> Void) { late.append((reads, change)) }

    func step(_ kind: String) async throws(CallError) -> StepEnd {
        try await stepMode(KeyIo(read: { () async throws(CallError) in
            for (reads, change) in self.late where reads == 0 { change(self) }
            self.late = self.late.filter { $0.0 > 0 }.map { ($0.0 - 1, $0.1) }
            return FooterReading(screen: self.now, reported: self.reported)
        }, send: { keys async throws(CallError) in
            self.sent.append(keys)
            self.onKey(self)
        }, pause: { _ in await Task.yield() }, connected: { self.connected }, live: { self.live }), kind: kind)
    }
}

private let auto = under("  ⏵⏵ auto mode on (shift+tab to cycle)")
private let manual = under("  ⏸ manual mode on · ? for shortcuts")

@MainActor
@Test func aStepIsPressedOnceAndSeenTaken() async throws {
    let taken = Screens(auto)
    taken.onKey = { $0.after(3) { $0.now = manual } }
    #expect(try await taken.step("claude") == .done(AgentFooter(mode: .normal), reported: nil))
    #expect(taken.sent == [["shift+tab"]])
    // The key is lost, or comes too late to be told from that.
    let lost = Screens(auto)
    #expect(try await lost.step("claude") == .stuck && lost.sent.count == 1)
}

@MainActor
@Test func noStepIsPressedOverAQuestionWithoutALinkOrOnceLeft() async throws {
    let asked = Screens("Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n tab to amend · esc to cancel")
    asked.reported = AgentFooter(mode: .auto)
    #expect(try await asked.step("claude") == .stuck && asked.sent.isEmpty)
    let narrow = Screens(under("? for shortcuts", box: "> "))
    #expect(try await narrow.step("agy") == .stuck && narrow.sent.isEmpty)
    let cut = Screens(auto)
    cut.connected = false
    await #expect(throws: CallError.self) { try await cut.step("claude") }
    #expect(cut.sent.isEmpty)
    let left = Screens(auto)
    left.live = false
    #expect(try await left.step("claude") == .left && left.sent.isEmpty)
    // A question comes up as it is pressed.
    let overtaken = Screens(auto)
    overtaken.onKey = { $0.now = asked.now }
    #expect(try await overtaken.step("claude") == .stuck && overtaken.sent.count == 1)
}

@MainActor
@Test func aStepOfPisIsSeenOnItsScreenOrInItsReport() async throws {
    let line = { (effort: String) in under("~/w (main)\n1.0%/1.0M (auto)   deepseek-v4.1-flash • \(effort)", box: "") }
    let was = AgentFooter(model: "deepseek-v4.1-flash", effort: "high")
    // The report behind the screen is not told on.
    let screen = Screens(line("high"))
    screen.reported = was
    screen.onKey = { $0.now = line("max") }
    guard case .done(let footer, nil) = try await screen.step("pi") else { Issue.record("not taken"); return }
    #expect(footer.effort == "max")
    // Cut from the screen.
    let report = Screens(under("~/w (main)\n1.0%/1.0M (auto)  deepseek-v4.1-flash •", box: ""))
    report.reported = was
    let now = AgentFooter(model: "deepseek-v4.1-flash", effort: "max")
    report.onKey = { $0.reported = now }
    guard case .done(_, now) = try await report.step("pi") else { Issue.record("not taken"); return }
}
