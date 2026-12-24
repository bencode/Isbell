import Foundation
import Testing

@testable import IsbellKit

// Screens as Claude Code 2.1.358, Codex 0.180, pi 1.9 and agy 1.6.4 draw them, at the columns said.

private func menu(_ kind: String, _ screen: String) -> ModelMenu? {
    if case .menu(let menu) = lookForMenu(kind, screen) { menu } else { nil }
}

private let claudeWide = """
❯ /model
▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔
  Select model
  Your pick is the default for new sessions. For other models, use --model.

  ❯ 1. Default (recommended) ✔  Use the default model (currently glm-5.4[1m])
    2. glm-5.4[1m]              Custom Opus model (1M context)
    3. Fable                    Fable 5.2 · For your toughest challenges · $8/$40 per Mtok
    4. glm-5.4[1m]              Custom Sonnet model (1M context)
    5. glm-5.4-flash[1m]        Custom Haiku model

  ● High effort (default) ←/→ to adjust

  ↑/↓ to navigate · s to use this session only · enter to save · esc to cancel
"""

private let claude50 = """
  Select model
  Your pick is the default for new sessions. For
  other models, use --model.

    1. Default              ✔  Use the default
       (recommended)           model (currently
                               glm-5.4[1m])
    2. glm-5.4[1m]             Custom Opus model
                               (1M context)
  ❯ 3. Fable                   Fable 5.2


  ● High effort (default) ←/→ to adjust

  s to use this session only · enter to save ·
  esc to cancel
"""

private let claude36 = """
  Select model
  Your pick is the default for new
  sessions. For other models, use
  --model.
    ↑ 1 more
    2. glm-5.4[1m]     Custom Opus
                       model (1M
                       context)
  ❯ 3. Fable           Fable 5.2
    ↓ 2 more

  For your toughest challenges ·
  $8/$40 per Mtok

  ◐ Medium effort (default) ←/→ to
  adjust

  s to use this session only ·
  enter to save · esc to cancel
"""

private let claudeConfirm = """
  Switch model?
  Your next response will be
  slower and use more tokens

  This conversation is cached for
  the current model.

  ❯ 1. Yes, switch to
       glm-5.4-flash[1m]
    2. No, go back

  enter to confirm · esc to cancel
"""

private let claudeIdle = "⏺ Hi\n\n──────────\n❯ \n──────────\n  ⏵⏵ auto mode on (shift+tab to cycle)"

@Test func claudeCodesModelsAreRead() {
    let wide = menu("claude", claudeWide)
    #expect(wide?.step == .models && wide?.rows.map(\.id) == ["1", "2", "3", "4", "5"])
    #expect(wide?.rows[0] == ModelRow(id: "1", label: "Default (recommended)", note: "Use the default model (currently glm-5.4[1m])",
                                     current: true, at: true))
    #expect(wide?.rows[2].note == "Fable 5.2 · For your toughest challenges · $8/$40 per Mtok")
    #expect(wide?.effort == "high" && wide?.above == 0 && wide?.below == 0)

    let wrapped = menu("claude", claude50)
    #expect(wrapped?.rows.first == ModelRow(id: "1", label: "Default (recommended)", note: "Use the default model (currently glm-5.4[1m])",
                                            current: true, at: false))
    #expect(wrapped?.rows.map(\.label) == ["Default (recommended)", "glm-5.4[1m]", "Fable"])
    #expect(wrapped?.rows.last?.at == true && wrapped.flatMap(commitKey) == "s")

    let part = menu("claude", claude36)
    #expect(part?.above == 1 && part?.below == 2 && part?.effort == "medium")
    #expect(part?.rows.map(\.label) == ["glm-5.4[1m]", "Fable"])

    let broken = menu("claude", """
      Select model

      ❯ 1. Default (rec ✔  Use the
           ommended)       default model
                           (glm-5.4[1m]
                           )
        ↓ 4 more

      s to use this session only ·
      enter to save · esc to cancel
    """)
    #expect(broken?.rows == [ModelRow(id: "1", label: "Default (recommended)", note: "Use the default model (glm-5.4[1m])",
                                      current: true, at: true)])

    let confirm = menu("claude", claudeConfirm)
    #expect(confirm?.step == .confirm && confirm?.rows.map(\.label) == ["Yes, switch to glm-5.4-flash[1m]", "No, go back"])
    #expect(confirm?.body?.hasPrefix("Your next response will be slower") == true)
}

private let codexModels = """
  Select Model and Effort


› 1. glm-5.4 (current)  Flagship model for advanced coding and agents
  2. glm-5.3            Powerful model for complex coding and long-horizon agents
  3. glm-5.3-flash      Fast and efficient model

  enter select · esc back
"""

private let codexLevels36 = """
• Model changed to glm-5.4 default
for Default mode.

  Select Reasoning Level for
  glm-5.3


› 1. Low
  2. High
  3. More reasoning…

  enter default · s session · esc
  back
"""

@Test func codexsModelsAndLevelsAreRead() {
    let models = menu("codex", codexModels)
    #expect(models?.rows.map(\.label) == ["glm-5.4", "glm-5.3", "glm-5.3-flash"])
    #expect(models?.rows.map(\.current) == [true, false, false] && models?.rows[0].note?.hasPrefix("Flagship") == true)
    #expect(models.flatMap(commitKey) == "enter")
    let levels = menu("codex", codexLevels36)
    #expect(levels?.step == .levels && levels?.title == "Select Reasoning Level for glm-5.3" && levels?.body == nil)
    #expect(levels?.rows.map(\.label) == ["Low", "High", "More reasoning…"] && levels.flatMap(commitKey) == "s")
    let end = menu("codex", "  Select Model and Effort\n\n↑\n  8. GPT-6-Luna     Fast.\n› 9. GPT-5.6-Luna   Legacy.\n\n  enter select · esc back")
    #expect(end?.above == 1 && end?.below == 0 && end?.rows.count == 2)
    let start = menu("codex", "  Select Model and Effort\n\n› 1. a   Fast.\n  2. b   Legacy.\n↓\n\n  enter select · esc back")
    #expect(start?.below == 1)
}

private let pi50 = """
Only showing models from configured providers. Use
/login to add providers.

>

→ ✓ deepseek-v4.1-flash (DeepSeek V4.1 Flash · 阿
里 Token Plan) [codeplan] · default
    claude-fable-5 [anthropic]
    claude-haiku-4-5 (Claude Haiku 4.5 (latest))
[anthropic]
    claude-fable-5 [other]
  (1/31)

  Model Name: DeepSeek V4.1 Flash

  Enter to select · Ctrl+S to set as default ·
Escape/Ctrl+C to cancel
──────────────────────────────────────────────────
/w/app
0.0%/1.0M (auto)        deepseek-v4.1-flash • high
"""

@Test func pisPartOfALongListIsRead() {
    let read = menu("pi", pi50)
    #expect(read?.rows.map(\.id) == ["deepseek-v4.1-flash [codeplan]", "claude-fable-5 [anthropic]",
                                     "claude-haiku-4-5 [anthropic]", "claude-fable-5 [other]"])
    #expect(read?.rows[0].current == true && read?.rows[0].at == true && read?.search == "")
    #expect(read?.above == 0 && read?.below == 27 && read.flatMap(commitKey) == "enter")
    let named = menu("pi", pi50.replacingOccurrences(of: "claude-fable-5 [", with: "claude-fable-5 (Fable [1m]) ["))
    #expect(named?.rows[1].id == "claude-fable-5 [anthropic]" && named?.rows[3].id == "claude-fable-5 [other]")
    // Cut at the top by a low window.
    let cut = pi50.components(separatedBy: "\n").dropFirst(7).joined(separator: "\n")
    #expect(lookForMenu("pi", cut) == .unreadable)
    // And at the bottom.
    let low = "────\n────\n\n>\n\n→ ✓ deepseek-v4.1-flash (DeepSeek\nV4.1 Flash) [codeplan] · default\n    glm-5.3 (GLM-5.3 ·\n/w/app\n0.0%/1.0M (auto)  deepseek-v4.1-flas"
    #expect(lookForMenu("pi", low) == .unreadable)
    let none = "> llama\n\n  No matching models\n\n  Enter to select · Ctrl+S to set as default · Escape/Ctrl+C to cancel\n──────"
    #expect(menu("pi", none)?.rows == [] && menu("pi", none)?.search == "llama")
    // Quoted over its reply box.
    #expect(lookForMenu("pi", "\(pi50)\n──────\n\n──────\n/w/app\n0.0%/1.0M (auto)   m • high") == .none)
}

private let agy36 = """
────────────────────────────────────
>
────────────────────────────────────
Switch Model

  Search:
          ────────────────────

  Gemini Carbon     (current)
> Gemini Helium
  Orchestrator

  Effort  ◂     ●━━━━━━━━●━━━━━━━━◉─
               low    medium    high
  [2-4 of 7 items]

Keyboard: ↑/↓ Navigate  ←/→ Effort
  enter Select  esc Go Back

           auto · Gemini Neon · high
"""

@Test func agysMenuIsReadThoughItDoesNotFit() {
    let read = menu("agy", agy36)
    #expect(read?.rows.map(\.label) == ["Gemini Carbon", "Gemini Helium", "Orchestrator"])
    #expect(read?.rows.map(\.current) == [true, false, false] && read?.rows[1].at == true)
    #expect(read?.effort == "high" && read?.above == 1 && read?.below == 3)
    #expect(read.map { movesOnly("agy", $0) } == true && read.flatMap(commitKey) == "enter")
}

@Test func aMenuQuotedOrAnotherOneIsNotTakenForIt() {
    #expect(lookForMenu("claude", claudeIdle) == .none)
    #expect(lookForMenu("claude", "⏺ It shows:\n\n\(claudeWide)\n\n\(claudeIdle)") == .none)
    #expect(lookForMenu("claude", "Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel · tab to amend") == .none)
    #expect(lookForMenu("codex", "\(codexModels)\n\n› Ask\n\n  glm-5.4 low · /w\n  ? for shortcuts") == .none)
    #expect(lookForMenu("claude", claude36.components(separatedBy: "\n").suffix(4).joined(separator: "\n")) == .unreadable)
    #expect(lookForMenu("codex", "  Implement this plan?\n\n› 1. Yes, implement this plan\n  2. No\n\n  enter select · esc back") == .none)
    // Named in a reply, over what is asked.
    let plan = "\n\n  Implement this plan?\n\n› 1. Yes, implement this plan\n  2. No\n\n  enter select · esc back"
    #expect(lookForMenu("codex", "• It opens\n\n\(codexModels)\(plan)") == .none)
    #expect(lookForMenu("codex", "• It is titled\n\n  Select Model and Effort\(plan)") == .none)
    #expect(lookForMenu("claude", "⏺ It is titled\n  Select model\n\n──────\n Which?\n\n❯ 1. Red\n  2. Blue\n\nEnter to select · ↑/↓ to navigate · Esc to cancel") == .none)
    #expect(lookForMenu(nil, claudeWide) == .none)
}

@Test func whatWouldSetTheDefaultHasNoKey() {
    let saves = claudeWide.replacingOccurrences(of: "s to use this session only · ", with: "")
    #expect(menu("claude", saves).flatMap(commitKey) == nil && menu("claude", saves) != nil)
}

@Test func whatClaudeCodeWasSetToIsToldUntilItReplies() {
    let set = "❯ /model\n  ⎿  Set model to glm-5.4-flash[1m] for this\n     session only with max effort\n\n──────\n❯ \n──────"
    #expect(justSwitched("claude", set)?.model == "glm-5.4-flash" && justSwitched("claude", set)?.effort == "max")
    #expect(justSwitched("claude", "\(set)\n⏺ Hi") == nil)
    #expect(justSwitched("claude", "  ⎿  Kept model as glm-5.4[1m] (default)") == nil)
    #expect(justSwitched("codex", set) == nil)
}

/// A terminal whose /model menus work: a list, then what taking a row of it leads to.
@MainActor
private final class Fake {
    enum Up { case idle, models, second }
    let kind: String
    var up = Up.idle
    var at = 1
    var count = 5
    var search = ""
    var connected = true, live = true
    var pressed: [String] = []
    var chosen: Int?
    /// Keys, by their count, that never arrive.
    var drops: Set<Int> = []
    /// Reads until what a key did shows.
    var lag = 0
    var fails = 0
    var onRead: () -> Void = {}
    private var shows: [(Int, String)] = []
    private var reads = 0

    init(_ kind: String, _ up: Up = .models) { (self.kind, self.up) = (kind, up) }

    private var now: String {
        switch (kind, up) {
        case ("claude", .idle): return claudeIdle
        case (_, .idle): return "› Ask\n\n  glm-5.4 low · /w\n  ? for shortcuts"
        case ("claude", .models):
            let rows = (1...count).map { "  \($0 == at ? "❯" : " ") \($0). m\($0)     Note" }.joined(separator: "\n")
            return "  Select model\n\n\(rows)\n\n  ● High effort ←/→ to adjust\n\n  s to use this session only · enter to save · esc to cancel"
        case (_, .models):
            let rows = (1...count).map { "\($0 == at ? "›" : " ") \($0). m\($0)" }.joined(separator: "\n")
            return "  Select Model and Effort\n\n\(rows)\n\n  enter select · esc back"
        case ("claude", .second):
            return "  Switch model?\n\n  \(at == 1 ? "❯" : " ") 1. Yes, switch\n  \(at == 2 ? "❯" : " ") 2. No\n\n  enter to confirm · esc to cancel"
        case (_, .second):
            return "  Select Reasoning Level for m\n\n\(at == 1 ? "›" : " ") 1. Low\n\(at == 2 ? "›" : " ") 2. High\n\n  enter default · s session · esc back"
        }
    }

    private func take(_ key: String) {
        switch key {
        case "down": at = min(at + 1, up == .second ? 2 : count)
        case "up": at = max(at - 1, 1)
        case "s", "enter":
            if up == .models { (chosen, up, at) = (at, .second, 1) } else { up = .idle }
        case "esc": up = up == .second && kind == "codex" ? .models : .idle
        default: break
        }
    }

    var io: KeyIo<String> {
        KeyIo(read: { () async throws(CallError) in
            self.onRead()
            if self.fails > 0 { self.fails -= 1; throw CallError(code: "timeout", msg: "late") }
            self.reads += 1
            let screen = self.now
            guard self.lag > 0 else { return screen }
            self.shows.append((self.reads + self.lag, screen))
            return self.shows.last { $0.0 <= self.reads }?.1 ?? self.shows[0].1
        }, send: { keys async throws(CallError) in
            for key in keys {
                self.pressed.append(key)
                if !self.drops.contains(self.pressed.count) { self.take(key) }
            }
        }, pause: { _ in await Task.yield() }, connected: { self.connected }, live: { self.live })
    }

    var shown: ModelMenu { menu(kind, now)! }
}

@MainActor
@Test func theRowTappedIsTakenThoughKeysAreDropped() async throws {
    let codex = Fake("codex")
    codex.drops = [1, 3]
    guard case .menu(let levels) = try await work(codex.io, kind: "codex", shown: codex.shown, .pick("3")) else { Issue.record("no levels"); return }
    #expect(codex.chosen == 3 && levels.step == .levels)
    #expect(try await work(codex.io, kind: "codex", shown: levels, .pick("2")) == .done)
    #expect(codex.pressed.last == "s")
    // What a key does shows only some reads later.
    let slow = Fake("codex")
    slow.lag = 4
    _ = try await work(slow.io, kind: "codex", shown: slow.shown, .pick("4"))
    #expect(slow.chosen == 4)
}

@MainActor
@Test func claudeCodeIsSetForThisSessionOnly() async throws {
    let claude = Fake("claude")
    guard case .menu(let moved) = try await work(claude.io, kind: "claude", shown: claude.shown, .pick("3")) else { Issue.record("not moved"); return }
    #expect(claude.pressed == ["down", "down"] && claude.chosen == nil)
    guard case .menu(let confirm) = try await work(claude.io, kind: "claude", shown: moved, .take) else { Issue.record("not asked"); return }
    #expect(claude.chosen == 3 && claude.pressed.last == "s" && confirm.step == .confirm)
    #expect(try await work(claude.io, kind: "claude", shown: confirm, .pick("1")) == .done)
}

@MainActor
@Test func nothingIsPressedOnAnotherMenuWithoutALinkOrOnceLeft() async throws {
    let changed = Fake("codex")
    let shown = changed.shown
    changed.at = 2
    #expect(try await work(changed.io, kind: "codex", shown: shown, .pick("3")) == .menu(changed.shown))
    let cut = Fake("codex")
    cut.connected = false
    await #expect(throws: CallError.self) { try await work(cut.io, kind: "codex", shown: cut.shown, .pick("3")) }
    let left = Fake("codex")
    left.live = false
    #expect(try await work(left.io, kind: "codex", shown: left.shown, .pick("3")) == .left)
    #expect(changed.pressed.isEmpty && cut.pressed.isEmpty && left.pressed.isEmpty)
    // Taken at the computer on the way, which leads to another menu with a row of that number.
    let taken = Fake("codex")
    taken.at = 3
    let from = taken.shown
    taken.onRead = { if taken.pressed.count == 1, taken.up == .models { (taken.up, taken.at) = (.second, 1) } }
    #expect(try await work(taken.io, kind: "codex", shown: from, .pick("1")) == .menu(taken.shown) && taken.pressed == ["up"])
    // Left half way: the model is not taken.
    let half = Fake("codex")
    half.onRead = { if half.pressed.count == 1 { half.live = false } }
    #expect(try await work(half.io, kind: "codex", shown: half.shown, .pick("4")) == .left && half.chosen == nil)
}

@MainActor
@Test func aMenuIsOpenedOnlyFromTheInputBox() async throws {
    let idle = Fake("claude", .idle)
    let opened = try await openMenu(idle.io, kind: "claude") { idle.up = .models }
    #expect(opened == .menu(idle.shown))
    var asked = 0
    #expect(try await openMenu(idle.io, kind: "claude") { asked += 1 } == .menu(idle.shown))
    let question = KeyIo<String>(read: { "Do you want to proceed?\n ❯ 1. Yes\n   2. No" }, send: { _ in }, pause: { _ in },
                                 connected: { true }, live: { true })
    #expect(try await openMenu(question, kind: "claude") { asked += 1 } == .lost)
    #expect(asked == 0)
    let failing = Fake("claude", .idle)
    await #expect(throws: CallError.self) {
        try await openMenu(failing.io, kind: "claude") { () async throws(CallError) in throw CallError(code: "timeout", msg: "late") }
    }
}

@MainActor
@Test func everyLevelIsLeftAndNothingPressedWhereNoneIsUp() async throws {
    let codex = Fake("codex", .second)
    #expect(try await leaveMenu(codex.io, kind: "codex", coming: false) == .done)
    #expect(codex.up == .idle && codex.pressed == ["esc", "esc"])
    #expect(try await leaveMenu(codex.io, kind: "codex", coming: true) == .done && codex.pressed.count == 2)
    // A key is lost.
    let dropped = Fake("codex", .second)
    dropped.drops = [1]
    #expect(try await leaveMenu(dropped.io, kind: "codex", coming: false) == .done)
    #expect(dropped.up == .idle && dropped.pressed == ["esc", "esc", "esc"])
    let deaf = Fake("claude")
    deaf.drops = [1, 2, 3, 4]
    #expect(try await leaveMenu(deaf.io, kind: "claude", coming: false) == .lost && deaf.pressed.count == 4)
    // /model is on its way as the page is left.
    let coming = Fake("claude", .idle)
    var reads = 0
    coming.onRead = { reads += 1; if reads == 6 { coming.up = .models } }
    #expect(try await leaveMenu(coming.io, kind: "claude", coming: true) == .done)
    #expect(coming.pressed == ["esc"] && coming.up == .idle)
    // The link drops in between, and it is gone on with.
    let cut = Fake("codex", .second)
    cut.onRead = { if cut.pressed.count == 1 && cut.connected { cut.connected = false; cut.fails = 1 } }
    await #expect(throws: CallError.self) { try await leaveMenu(cut.io, kind: "codex", coming: false) }
    cut.onRead = {}
    cut.connected = true
    #expect(try await leaveMenu(cut.io, kind: "codex", coming: false) == .done && cut.pressed == ["esc", "esc"])
}
