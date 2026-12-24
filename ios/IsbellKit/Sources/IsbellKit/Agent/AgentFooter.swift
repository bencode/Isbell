// What an agent shows under its input box, read off its visible screen: the mode it is in, its model
// and effort, and how full its context is, each as far as that agent shows it. Formats as Claude Code
// 2.1.358, Codex 0.180, pi 1.9 and agy 1.6.4 draw them, in a narrow window too; what does not match
// is left unread rather than guessed. Where the agent's hook reports them (pi's settings, Claude
// Code's mode), what it reports goes with what the screen shows, as `withReported` says. Also how to
// press the agent's own ⇧Tab and see it taken. As web/src/model/agent-footer.

import Foundation

/// `bypass`: Claude Code's mode for skipping permission prompts, which ⇧Tab passes through only where
/// it was started with it allowed.
public enum AgentMode: Sendable { case auto, normal, edits, plan, bypass }

/// pi only: the share of its context window used, in percent, and the window as pi writes it; the
/// share is unknown for a while after the context is compacted.
public struct ContextUse: Sendable, Equatable {
    public var used: Double?
    public var window: String

    public init(used: Double? = nil, window: String) {
        self.used = used
        self.window = window
    }
}

/// With nothing in it, the agent's input box is there, but its window is too narrow to say more.
public struct AgentFooter: Sendable, Equatable {
    public var mode: AgentMode?
    public var model: String?
    public var effort: String?
    public var context: ContextUse?

    public init(mode: AgentMode? = nil, model: String? = nil, effort: String? = nil, context: ContextUse? = nil) {
        self.mode = mode
        self.model = model
        self.effort = effort
        self.context = context
    }
}

/// The last lines that are not blank, their trailing spaces taken off.
private func tail(_ screen: String, _ count: Int) -> ArraySlice<String> {
    screenLines(screen).map { $0.replacing(/\s+$/, with: "") }.filter { !$0.isEmpty }.suffix(count)
}

// "⏵⏵ auto mode on (shift+tab to cycle) · ← 1 agent", "⏸ manual mode on · …", "⏵⏵ accept edits on".
// Where auto mode is off, the default mode is shown by no mode, only the hints.
private func claude(_ screen: String) -> AgentFooter? {
    let last = tail(screen, 1).first ?? ""
    if let m = last.firstMatch(of: /^\s+\S+ (auto|manual|accept edits|plan|bypass permissions)(?: mode)? on(?=\s|$)/) {
        let modes: [Substring: AgentMode] = [
            "auto": .auto, "manual": .normal, "accept edits": .edits, "plan": .plan, "bypass permissions": .bypass,
        ]
        return AgentFooter(mode: modes[m.1])
    }
    return last.contains(/^\s+\? for shortcuts\b/) ? AgentFooter(mode: .normal) : nil
}

private let codexEfforts: Set<Substring> = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]

// "  glm-5.4 low · <cwd> · <title>", going on in lines of its own where it does not fit, over
// "  ← for agents · ? for shortcuts", the latter ending in "Plan mode (⇧tab to cycle)" in Plan mode;
// 0.164 had that at the end of the line above.
private func codex(_ screen: String) -> AgentFooter? {
    let lines = screenLines(screen).map { $0.replacing(/\s+$/, with: "") }
    guard let last = lines.lastIndex(where: { !$0.isEmpty }) else { return nil }
    let plan = /\s(?:·\s+)?Plan mode(?: \(.*\))?$/
    let hints = lines[last]
    guard hints.contains(/^\s+(?:← for agents · )?\? for shortcuts\b/)
        || (hints.contains(/^\s+← for agents\s/) && hints.contains(plan)) else { return nil }
    let first = lines[..<last].lastIndex { !$0.contains(/^ {2}\S/) }.map { $0 + 1 } ?? 0
    guard first < last else { return nil }
    let status = lines[first..<last].map(trimmed).joined(separator: " ")
    var words = (status.split(separator: " · ").first ?? "").split(separator: " ")
    var effort: String?
    if words.count > 1, let word = words.last, word == "default" || codexEfforts.contains(word) {
        words.removeLast()
        if word != "default" { effort = String(word) }
    }
    let planned = hints.contains(plan) || lines[first..<last].contains { $0.contains(plan) }
    return AgentFooter(mode: planned ? .plan : .normal, model: words.joined(separator: " "), effort: effort)
}

// "? for shortcuts      auto · Gemini 4 Neon · high"; in the default mode without the mode, and alone
// where the rest does not fit. What runs in the background follows, each with its command:
// " · 1 subagent · /agents · 1 task(s) · /tasks".
private func agy(_ screen: String) -> AgentFooter? {
    let last = tail(screen, 1).first ?? ""
    if last == "? for shortcuts" { return AgentFooter() }
    guard let m = last.firstMatch(of: /^\? for shortcuts\s{2,}(.+?)(?: · \d+ [^·]+ · \/\S+)*$/) else { return nil }
    let parts = m.1.split(separator: " · ").map(String.init)
    let modes: [String: AgentMode] = ["auto": .auto, "plan": .plan, "accept-edits": .edits]
    switch parts.count {
    case 2:
        // A model and its effort in the default mode, or a mode and a model without one.
        if let mode = modes[parts[0]] { return AgentFooter(mode: mode, model: parts[1]) }
        return AgentFooter(mode: .normal, model: parts[0], effort: parts[1])
    case 3: return modes[parts[0]].map { AgentFooter(mode: $0, model: parts[1], effort: parts[2]) }
    default: return nil
    }
}

// Stats on the left, the model on the right after two spaces or more: "↑1.2k ↓345 R12k $0.012
// 12.3%/1.0M (auto)      (codeplan) deepseek-v4.1-flash • high", cut where it does not fit; "?/1.0M"
// once compacted; the thinking level, "thinking off" included, only for models that think; then where
// a routed model sent the turn. Extension statuses may take a line below it.
private func pi(_ screen: String) -> AgentFooter? {
    let line = /(?:^|\s)(\?|\d+(?:\.\d+)?%)\/(\S+?)(?: \(auto\))?(?: • xp)?\s{2,}(?:\(\S+\) )?(\S+)(?: • (thinking off|\S+)| •)?(?: → .*)?$/
    guard let m = tail(screen, 3).reversed().lazy.compactMap({ $0.firstMatch(of: line) }).first else { return nil }
    return AgentFooter(model: String(m.3), effort: m.4.map { $0 == "thinking off" ? "off" : String($0) },
                       context: ContextUse(used: Double(m.1.dropLast()), window: String(m.2)))
}

/// What an agent of `kind` shows under its input box; nil when its screen does not show it, as while
/// a question or a menu has taken its place.
public func readFooter(_ kind: String?, _ screen: String) -> AgentFooter? {
    switch kind {
    case "claude": claude(screen)
    case "codex": codex(screen)
    case "agy": agy(screen)
    case "pi": pi(screen)
    default: nil
    }
}

/// Whether the footer of an agent of `kind` is read at all.
public func readsFooter(_ kind: String?) -> Bool { ["claude", "codex", "pi", "agy"].contains(kind) }

/// Whether the hook of an agent of `kind` reports anything of its footer.
public func reportsFooter(_ kind: String?) -> Bool { kind == "claude" || kind == "pi" }

/// A context window as pi's footer writes it: "1.0M", "200k".
private func windowText(_ tokens: Double) -> String {
    tokens >= 1_000_000 ? String(format: "%.1fM", tokens / 1_000_000) : "\(Int((tokens / 1000).rounded()))k"
}

/// What an agent's hook (integrations/agent-hook.sh) reported of its footer, from the tokens it gave
/// herdr: Claude Code's mode; pi's model, thinking level, and context ("12.3/1000000", "?/…" while the
/// share is unknown). Nil where it reported none.
func reportedFooter(_ kind: String?, _ token: (String) -> String?) -> AgentFooter? {
    if kind == "claude" {
        let modes: [String: AgentMode] = [
            "default": .normal, "auto": .auto, "plan": .plan, "acceptEdits": .edits, "bypassPermissions": .bypass,
        ]
        return modes[token("isbell_mode") ?? ""].map { AgentFooter(mode: $0) }
    }
    guard kind == "pi", let model = token("isbell_model") else { return nil }
    let parts = (token("isbell_context") ?? "").split(separator: "/")
    let window = parts.count == 2 ? Double(parts[1]) ?? 0 : 0
    return AgentFooter(model: model, effort: token("isbell_effort"),
                       context: window > 0 ? ContextUse(used: Double(parts[0]), window: windowText(window)) : nil)
}

/// What is shown of an agent's footer: pi's reports over its screen, pi telling them as they change;
/// Claude Code's screen, else its hook's mode, which is reported only as it works and so may be behind
/// a ⇧Tab.
public func withReported(_ kind: String?, screen: AgentFooter?, reported: AgentFooter?) -> AgentFooter? {
    guard var shown = reported else { return screen }
    if kind != "pi" { return screen ?? shown }
    // A model that does not think has no level, whatever the screen had.
    shown.context = shown.context ?? screen?.context
    return shown
}

public struct FooterReading: Sendable {
    public var screen: String
    /// What the agent's hook last reported of its footer.
    public var reported: AgentFooter?

    public init(screen: String, reported: AgentFooter? = nil) {
        self.screen = screen
        self.reported = reported
    }
}

public enum StepEnd: Sendable, Equatable {
    /// `reported`: nil where it is behind the screen.
    case done(AgentFooter, reported: AgentFooter?)
    /// Not seen taken in time, or not pressed: no footer that says where it stands is on the screen.
    /// A question may be up, and a ⇧Tab could answer it.
    case stuck
    /// The page is no longer in front.
    case left
}

private let every: Duration = .milliseconds(250)
private let polls = 10

/// Presses ⇧Tab once, as the agent's own terminal would, and reads its footer until the screen or its
/// hook shows the step taken: the next mode of Claude Code, Codex and agy, pi's next thinking level.
/// Never pressed again: one that comes late would be a second step.
@MainActor
public func stepMode(_ io: KeyIo<FooterReading>, kind: String) async throws(CallError) -> StepEnd {
    func moved(_ a: AgentFooter?, _ b: AgentFooter?) -> Bool {
        guard let a, let b else { return false }
        return a.mode != b.mode || a.effort != b.effort
    }
    let first = try await io.read()
    guard io.live() else { return .left }
    guard let was = readFooter(kind, first.screen), let shown = withReported(kind, screen: was, reported: first.reported),
          was.mode != nil || shown.effort != nil else { return .stuck }
    try await io.press(["shift+tab"])
    for _ in 0..<polls {
        await io.pause(every)
        guard io.live() else { return .left }
        let next = try await io.read()
        guard let now = readFooter(kind, next.screen) else { return .stuck }
        let both = withReported(kind, screen: now, reported: next.reported)
        if moved(now, was) { return .done(now, reported: moved(both, now) ? nil : next.reported) }
        if moved(both, shown) { return .done(now, reported: next.reported) }
    }
    return .stuck
}
