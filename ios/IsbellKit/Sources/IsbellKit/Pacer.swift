// Keeps what the app sends the relay within what the relay takes from one connection: past that it
// refuses calls and ends streams (isbell-relay's conn/limit.rs). The app reads much at once as it
// opens, all of it over the relay until a direct link is open. As web/src/model/pace.ts.

import Foundation

/// The relay takes 50 messages a second, and 100 at once after a quiet spell. Kept under both, as
/// messages sent apart may arrive together, and what does not wait needs room.
private let perSecond = 45.0
private let burst = 80.0
/// Calls the user waits on, or the calls after them do: these never wait for others.
private let atOnce: Set<String> = ["isbell.terminal", "isbell.rtc.offer"]

@MainActor
final class Pacer {
    private let out: @MainActor (Frame) -> Void
    private let wanted: @MainActor (UInt64) -> Bool
    private var room = burst
    private var at = ContinuousClock.now
    private var waiting: [(id: UInt64, frame: Frame)] = []
    private var timer: Task<Void, Never>?

    /// `wanted`: whether a call that waited is still to be sent. One that timed out, or whose machine
    /// went offline, was told as failed, and must not be done after that.
    init(_ out: @escaping @MainActor (Frame) -> Void, wanted: @escaping @MainActor (UInt64) -> Bool) {
        self.out = out
        self.wanted = wanted
    }

    /// Sends a call in its turn, once there is room, and anything else, as a terminal's keys, at once.
    func send(_ frame: Frame) {
        if case .call(let id, let m, _, _) = frame.header, !atOnce.contains(m) {
            waiting.append((id, frame))
            if timer == nil { flush() }
            return
        }
        refill()
        sendNow(frame)
    }

    /// For a new connection: forgets the calls still waiting, which failed with the one before.
    func reset() {
        timer?.cancel()
        timer = nil
        waiting = []
        room = burst
        at = .now
    }

    /// Takes room for one message; less than none when it could not wait.
    private func sendNow(_ frame: Frame) {
        room -= 1
        out(frame)
    }

    private func refill() {
        let now = ContinuousClock.now
        room = min(burst, room + (now - at) / .seconds(1) * perSecond)
        at = now
    }

    private func flush() {
        timer = nil
        refill()
        waiting.removeAll { !wanted($0.id) }
        let ready = waiting.prefix(max(0, Int(room)))
        waiting.removeFirst(ready.count)
        ready.forEach { sendNow($0.frame) }
        guard !waiting.isEmpty else { return }
        let wait = Duration.seconds((1 - room) / perSecond)
        timer = Task { [weak self] in
            if await pause(wait) { self?.flush() }
        }
    }
}
