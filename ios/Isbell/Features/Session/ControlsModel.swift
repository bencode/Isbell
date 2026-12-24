// What a live session's agent is set to, as it shows under its own input box: read off its screen
// while its page is in front, as its status changes and every while, with what its hook reports; and
// its own ⇧Tab, pressed once for its next mode, and its /model menu, seen by the same reads. Kept by
// session, so that a page opened again shows what was read last until it is read anew. How it is read
// and stepped is IsbellKit's Agent. As web/src/features/session/use-agent-footer.ts.

import Foundation
import IsbellKit
import Observation
import os

@MainActor
@Observable
final class ControlsModel {
    enum Problem: Equatable {
        /// The last ⇧Tab was not seen taken.
        case stuck
        case failed(CallError)
    }

    let kind: String?
    let menu: MenuModel
    private(set) var stepping = false
    private(set) var problem: Problem?
    /// The last footer on its screen; kept while a question or a menu hides it.
    private var screen: AgentFooter?
    /// What Claude Code says it was just set to.
    private var switched: (model: String, effort: String?)?
    /// What its hook reported last.
    private var reported: AgentFooter?
    /// Reads in a row that found no footer of an agent that has stopped.
    private var misses = 0

    @ObservationIgnored private let mid: String
    @ObservationIgnored private let paneId: String
    /// Grows as a read is overtaken by a key.
    @ObservationIgnored private var generation = 0

    init(session: Session) {
        kind = session.kind
        menu = MenuModel(session: session)
        mid = session.mid
        paneId = session.paneId
    }

    var footer: AgentFooter? {
        guard var footer = withReported(kind, screen: screen, reported: reported) else { return nil }
        if footer.model == nil, let switched { (footer.model, footer.effort) = switched }
        return footer
    }

    /// The agent is at rest, and nothing is on its way to it.
    func ready(_ status: AgentStatus) -> Bool { settled(status) && !stepping && !menu.working }

    /// Its footer was never read, or its window is too narrow for it to say anything.
    var unread: Bool { footer.map { $0 == AgentFooter() } ?? (misses >= 2) }

    /// Reads its footer now and every while, until the calling task is cancelled.
    func watch(_ space: Space, status: AgentStatus) async {
        guard readsFooter(kind) else { return }
        // Told of before the agent went on, or its terminal was opened.
        if !stepping { problem = nil }
        repeat { await read(space, settled: settled(status)) } while await pause(.seconds(menu.holds ? 2 : 10))
    }

    /// Presses the agent's own ⇧Tab once: not while it works or asks, where that could answer it, and
    /// not once `front` says its page no longer is.
    func step(_ space: Space, status: AgentStatus, front: @escaping @MainActor () -> Bool) async {
        guard let kind, ready(status), !menu.holds else { return }
        generation += 1
        stepping = true
        problem = nil
        defer { stepping = false }
        var sent = false
        // What pi reported last: one that could not be read is not one that is gone.
        var told = reported
        let io = KeyIo<FooterReading>(read: { () async throws(CallError) in
            // Claude Code's screen says it all, and must not grow old while its report is waited for.
            guard kind == "pi" else {
                return FooterReading(screen: try await agentScreen(space.call, mid: self.mid, paneId: self.paneId))
            }
            async let report = self.report(space)
            let screen = try await agentScreen(space.call, mid: self.mid, paneId: self.paneId)
            if let now = await report { told = now }
            return FooterReading(screen: screen, reported: told)
        }, send: { keys async throws(CallError) in
            sent = true
            try await sendKeys(space.call, mid: self.mid, paneId: self.paneId, keys: keys)
        }, pause: { _ = await IsbellKit.pause($0) }, connected: {
            space.callVia(self.mid) != nil || space.status == .open
        }, live: front)
        do throws(CallError) {
            switch try await stepMode(io, kind: kind) {
            case .done(let now, let reported):
                screen = now
                self.reported = reported
            case .stuck: problem = .stuck
            case .left: break
            }
        } catch {
            // It may have gone out all the same: another tap could be a second step.
            if sent { logger.warning("lost sight of a step in \(self.paneId): \(error.msg)") }
            problem = sent ? .stuck : .failed(error)
        }
    }

    private func settled(_ status: AgentStatus) -> Bool { status == .idle || status == .done }

    private func read(_ space: Space, settled: Bool) async {
        guard !stepping, !menu.working else { return }
        let current = (generation, menu.generation)
        async let report = report(space)
        do throws(CallError) {
            let text = try await agentScreen(space.call, mid: mid, paneId: paneId)
            let told = await report
            guard current == (generation, menu.generation), !Task.isCancelled else { return }
            let sight = lookForMenu(kind, text)
            menu.saw(sight)
            if sight == .none { switched = justSwitched(kind, text) }
            // A menu hides it.
            took(readFooter(kind, text), told, settled: settled && sight == .none)
        } catch {
            logger.warning("could not read the footer of \(self.paneId): \(error.msg)")
        }
    }

    private func took(_ now: AgentFooter?, _ told: AgentFooter??, settled: Bool) {
        let was = footer
        if let now { screen = now }
        if let told { reported = told }
        // While it works its footer may be away for a while.
        misses = now != nil ? 0 : settled ? misses + 1 : misses
        // A step taken late, or in its terminal; what kept one from being pressed is over, as this was read.
        if footer?.mode != was?.mode || footer?.effort != was?.effort || problem != .stuck { problem = nil }
    }

    /// What its hook reported last, nil within where it reported none; nil where herdr could not be asked.
    private func report(_ space: Space) async -> AgentFooter?? {
        guard reportsFooter(kind) else { return .some(nil) }
        do throws(CallError) {
            return .some(try await agentNote(space.call, mid: mid, paneId: paneId).reported)
        } catch {
            logger.warning("could not read what the hook in \(self.paneId) reported: \(error.msg)")
            return nil
        }
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "controls")
