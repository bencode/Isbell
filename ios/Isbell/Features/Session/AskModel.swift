// What a live session's agent asks, as its page shows it: read off its terminal again and again
// while it may ask, and answered there. An answer goes to the question as it was shown when tapped;
// one that just came up takes no tap for a moment, as the finger may have been for the one before.
// How it is read and answered is IsbellKit's Ask. As web/src/features/session/asking.tsx.

import Foundation
import IsbellKit
import Observation

@MainActor
@Observable
final class AskModel {
    /// What is being sent.
    enum Sending: Equatable {
        case option(Int), submit, back, cancel
    }

    enum Notice: Equatable {
        /// The screen had another question by then; it is the one shown now, and nothing was sent.
        case changed
        /// The agent did not take what was sent.
        case stuck
        case failed(CallError)
    }

    /// Nil until read.
    private(set) var prompt: TerminalPrompt?
    private(set) var sending: Sending?
    private(set) var notice: Notice?
    /// The last read failed; what was read before stays.
    private(set) var error: CallError?
    /// The question just came up.
    private(set) var locked = false
    private(set) var reading = false
    /// What Codex waits on is a dialog of its own, not a reply; nil until read, and for any other agent.
    var codexDialog: Bool?
    /// What is written, and checked, for the question shown; sent with its answer.
    var words = ""
    var checked: Set<Int> = []
    /// The page is in front; once it is not, no more keys go out.
    @ObservationIgnored var front = true

    /// Codex waits for its plan to be taken up, which herdr does not tell of.
    var codexPlanUp: Bool { asksCodexPlan(prompt) }

    private let mid: String
    private let paneId: String
    /// Reads in a row that found no question: a screen half drawn is one for a moment.
    @ObservationIgnored private var misses = 0
    /// Grows as a read is overtaken by an answer.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var unlocking: Task<Void, Never>?

    init(mid: String, paneId: String) {
        self.mid = mid
        self.paneId = paneId
    }

    /// What to look for on the screen.
    enum Looking: Hashable {
        /// Claude Code's own question, by its record.
        case claude(ClaudeAsk)
        /// Whatever the agent waits on.
        case blocked(kind: String?)
        /// Codex's menu to go ahead with its plan, and nothing else.
        case codexPlan
    }

    /// Reads the screen again and again until the calling task is cancelled.
    func watch(_ space: Space, _ looking: Looking) async {
        repeat { await read(space, looking) } while await pause(interval(looking))
    }

    private func interval(_ looking: Looking) -> Duration {
        if looking == .codexPlan && !codexPlanUp { return .seconds(10) }
        return prompt == nil && error == nil && misses > 0 ? .milliseconds(700) : .seconds(2)
    }

    /// Reads the screen once, unless an answer is on its way, which reads it itself.
    func read(_ space: Space, _ looking: Looking) async {
        guard sending == nil else { return }
        let current = generation
        reading = true
        defer { reading = false }
        do throws(CallError) {
            let screen = try await agentScreen(space.call, mid: mid, paneId: paneId)
            guard current == generation, !Task.isCancelled else { return }
            error = nil
            if case .blocked(let kind) = looking { codexDialog = IsbellKit.codexDialog(kind, screen: screen) }
            guard codexDialog != false else { return }
            show(parse(screen, looking), soon: looking == .blocked(kind: "claude") && unrecordedAsk(screen) != nil)
        } catch {
            guard current == generation, !Task.isCancelled else { return }
            if case .blocked(let kind) = looking { codexDialog = IsbellKit.codexDialog(kind, screen: "") }
            self.error = error
        }
    }

    /// Answers `shown`, the question as it was when tapped.
    func submit(_ space: Space, _ looking: Looking, to shown: TerminalPrompt, _ answer: Answer, as what: Sending) async {
        guard sending == nil, prompt?.key == shown.key else { return }
        // Tapped on from the question before, it stays so until the finger rests.
        if locked { return lock() }
        generation += 1
        sending = what
        notice = nil
        error = nil
        defer { sending = nil }
        var sent = false
        let io = MenuIo(read: { [mid, paneId] () async throws(CallError) in
            self.parse(try await agentScreen(space.call, mid: mid, paneId: paneId), looking)
        }, send: { [mid, paneId] keys async throws(CallError) in
            sent = true
            try await sendKeys(space.call, mid: mid, paneId: paneId, keys: keys)
        }, pause: { _ = await IsbellKit.pause($0) }, connected: { [mid] in
            space.callVia(mid) != nil || space.status == .open
        }, live: { self.front })
        let claude = if case .claude = looking { true } else { false }
        do throws(CallError) {
            switch try await answerPrompt(io, shown: shown, claude: claude, answer) {
            case .sent(let next): after(next)
            case .changed(let next):
                after(next)
                notice = .changed
            case .stuck: notice = .stuck
            case .left: break
            }
        } catch {
            // It may have gone out all the same: not sent again, but looked at.
            if sent { await failed(error, shown: shown, io) } else { notice = .failed(error) }
        }
    }

    private func failed(_ error: CallError, shown: TerminalPrompt, _ io: MenuIo) async {
        do throws(CallError) {
            let now = try await io.read()
            if now?.key != shown.key { return after(now) }
        } catch {
            // Shown below as the first failure.
        }
        notice = .failed(error)
    }

    /// The agent asks no more.
    func over() {
        guard sending == nil else { return }
        prompt = nil
        notice = nil
        error = nil
        misses = 0
    }

    private func parse(_ screen: String, _ looking: Looking) -> TerminalPrompt? {
        switch looking {
        case .claude(let ask): claudePrompt(screen, ask: ask)
        case .blocked(let kind): (kind == "claude" ? unrecordedAsk(screen) : nil) ?? parseTerminalPrompt(screen)
        case .codexPlan: parseTerminalPrompt(screen).flatMap { asksCodexPlan($0) ? $0 : nil }
        }
    }

    /// `soon`: one of Claude Code's own questions, which its record is about to have.
    private func show(_ next: TerminalPrompt?, soon: Bool) {
        if let next, next.kind != .raw { return take(next) }
        misses += 1
        guard misses >= (soon ? 6 : 2) else { return }
        if let next { take(next) } else { prompt = nil }
    }

    /// What the screen shows after an answer: its next question, or none for now.
    private func after(_ next: TerminalPrompt?) {
        misses = 0
        if let next, next.kind != .raw { take(next) } else { prompt = nil }
    }

    private func take(_ next: TerminalPrompt) {
        if next.kind != .raw { misses = 0 }
        if next.key != prompt?.key {
            words = next.options.first { $0.writeIn }?.typed ?? ""
            checked = Set(next.options.filter { $0.checked == true }.map(\.number))
            notice = nil
            lock()
        }
        prompt = next
    }

    private func lock() {
        locked = true
        unlocking?.cancel()
        unlocking = Task {
            if await pause(.milliseconds(600)) { locked = false }
        }
    }
}
