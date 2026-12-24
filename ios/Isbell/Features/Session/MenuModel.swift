// The agent's /model menu, worked from its chat's page: what the panel shows of it, one key after
// another. One left up would take the next message for its own, and that message's Enter whatever is
// under its cursor, as the default; so nothing is sent while one is or may be up, and one opened here
// is backed out of as the page is left, the app goes behind, or once a link that dropped is back. How
// it is read and worked is IsbellKit's Agent. As web/src/features/session/use-model-menu.ts.

import Foundation
import IsbellKit
import Observation
import os
import UIKit

@MainActor
@Observable
final class MenuModel {
    enum Problem: Equatable {
        /// Not as expected, to be finished in the terminal.
        case lost
        /// It did not go as it was backed out of.
        case stillUp
        case failed(CallError)
    }

    /// The panel is open.
    private(set) var panel = false
    /// The menu as the panel shows it, also while that slides away; nil until read.
    private(set) var shown: ModelMenu?
    /// What is being done to it.
    private(set) var doing: MenuMove?
    private(set) var problem: Problem?
    /// Keys are on their way, or the menu is being opened or backed out of.
    private(set) var working = false
    /// It was on the agent's screen when that was last read.
    private var up = false

    /// Grows as work starts and ends: a read begun before is out of date.
    @ObservationIgnored private(set) var generation = 0
    @ObservationIgnored private let kind: String?
    @ObservationIgnored private let mid: String
    @ObservationIgnored private let paneId: String
    /// The menu was opened here.
    @ObservationIgnored private var ours = false
    /// Something went out, and what came of it was not seen.
    @ObservationIgnored private var unsure = false
    /// Grows as the panel closes: keys for it are no longer wanted then.
    @ObservationIgnored private var showing = 0
    @ObservationIgnored private var going: Task<Void, Never>?
    /// Reads in a row that found none.
    @ObservationIgnored private var misses = 0
    /// Other rows came up just now, under a finger that may be for those before.
    @ObservationIgnored private var fresh = ContinuousClock.now

    init(session: Session) {
        kind = session.kind
        mid = session.mid
        paneId = session.paneId
    }

    /// The menu is or may be up: nothing else may be typed into the agent.
    var holds: Bool { panel || working || up }

    /// Whether the agent's models can be chosen here at all.
    var can: Bool { ["claude", "codex", "pi", "agy"].contains(kind) }

    /// Types /model, unless the menu is up already.
    func open(_ space: Space) {
        guard can, !working, !panel else { return }
        panel = true
        shown = nil
        run(space, nil) { io, kind async throws(CallError) in
            try await openMenu(io, kind: kind) { () async throws(CallError) in
                (self.ours, self.unsure) = (true, true)
                try await prompt(space.call, mid: self.mid, paneId: self.paneId, text: "/model")
            }
        }
    }

    /// Does `move` on `menu`, the one it was tapped on.
    func move(_ space: Space, _ move: MenuMove, on menu: ModelMenu) {
        guard panel, !working, shown == menu else { return }
        if case .pick = move, ContinuousClock.now - fresh < .milliseconds(600) { return }
        run(space, move) { io, kind async throws(CallError) in try await work(io, kind: kind, shown: menu, move) }
    }

    /// Closes the panel, and backs out of the menu.
    func close(_ space: Space) {
        guard panel else { return }
        drop()
        back(out: space)
    }

    /// The page is left, or the app goes behind: a menu opened elsewhere stays.
    func leave(_ space: Space) {
        guard panel || ours else { return }
        let ours = ours
        drop()
        guard !ours else { return back(out: space) }
        // Of the panel that was closed: the menu, still up, is shown again.
        problem = nil
        settle()
    }

    /// Closes the panel only, for the menu to be gone on with in the terminal.
    func toTerminal() {
        guard panel || problem != nil else { return }
        drop()
        ours = false
        unsure = false
        problem = nil
        settle()
    }

    /// What the agent's screen had, read while nothing was being done to it here.
    func saw(_ sight: MenuSight) {
        guard !working else { return }
        switch sight {
        case .none:
            misses += 1
            // Away for a moment while the next is drawn.
            guard holds, misses >= 2, !(panel && shown == nil && problem != nil) else { return }
            finished()
        case .unreadable:
            misses = 0
            up = true
            if !panel { problem = .stillUp }
        case .menu(let menu):
            misses = 0
            up = true
            if problem == .lost || problem == .stillUp { return }
            if !panel || shown != menu { problem = nil }
            if !panel { shown = nil }
            show(menu)
            panel = true
        }
    }

    private func run(_ space: Space, _ move: MenuMove?,
                     _ act: @escaping @MainActor (KeyIo<String>, String) async throws(CallError) -> MenuEnd) {
        guard let kind else { return }
        let at = showing
        let io = io(space) { self.showing == at }
        begin()
        doing = move
        problem = nil
        going = Task {
            do throws(CallError) {
                let end = try await act(io, kind)
                guard showing == at else { return }
                switch end {
                case .menu(let menu):
                    (up, unsure) = (true, false)
                    show(menu)
                case .done: finished()
                case .lost:
                    shown = nil
                    problem = .lost
                case .left: break
                }
            } catch {
                logger.warning("could not work the model menu of \(self.paneId): \(error.msg)")
                guard showing == at else { return }
                problem = .failed(error)
            }
            self.end()
        }
    }

    /// Backs out of the menu once what is on its way is over, trying again while the machine is not reached.
    private func back(out space: Space) {
        guard let kind else { return }
        let before = going
        let io = io(space) { true }
        let time = BackgroundTime()
        // Not again meanwhile.
        ours = false
        begin()
        going = Task {
            defer { time.end() }
            await before?.value
            var gone = false
            // For five minutes of the app's running.
            for _ in 0..<300 {
                do throws(CallError) {
                    gone = try await leaveMenu(io, kind: kind, coming: unsure) == .done
                    break
                } catch {
                    logger.warning("could not leave the model menu of \(self.paneId): \(error.msg)")
                    guard ["disconnected", "timeout", "machine_offline"].contains(error.code) else { break }
                }
                _ = await pause(.seconds(1))
            }
            if gone {
                finished()
            } else {
                (up, ours, problem) = (true, true, .stillUp)
            }
            end()
        }
    }

    /// Lets what is on its way end, which presses no more.
    private func settle() {
        guard working else { return }
        let before = going
        going = Task {
            await before?.value
            end()
        }
    }

    private func io(_ space: Space, live: @escaping @MainActor () -> Bool) -> KeyIo<String> {
        KeyIo(read: { [mid, paneId] () async throws(CallError) in
            try await agentScreen(space.call, mid: mid, paneId: paneId)
        }, send: { [mid, paneId] keys async throws(CallError) in
            self.unsure = true
            try await sendKeys(space.call, mid: mid, paneId: paneId, keys: keys)
        }, pause: { _ = await IsbellKit.pause($0) }, connected: { [mid] in
            space.callVia(mid) != nil || space.status == .open
        }, live: live)
    }

    private func begin() {
        generation += 1
        working = true
    }

    private func end() {
        generation += 1
        working = false
        doing = nil
        misses = 0
    }

    private func drop() {
        showing += 1
        panel = false
        doing = nil
    }

    private func show(_ menu: ModelMenu) {
        if let shown, shown.rows.map(\.label) != menu.rows.map(\.label) { fresh = .now }
        shown = menu
    }

    /// It is gone.
    private func finished() {
        panel = false
        problem = nil
        up = false
        ours = false
        unsure = false
    }
}

/// Time to finish in once the app is behind.
@MainActor
private final class BackgroundTime {
    private var id = UIBackgroundTaskIdentifier.invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask(withName: "leave the model menu") { [weak self] in self?.end() }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "controls")
