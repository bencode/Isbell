// One authenticated WebSocket to the relay, as a client, with its calls and streams in a Router; the
// connection comes back on its own after a drop, except when the relay rejects the key.

import Foundation
import os

/// Close code the relay uses when the key does not verify.
private let closeAuthFailed = 4003
private let backoff: [Duration] = [.seconds(1), .seconds(2), .seconds(4), .seconds(8), .seconds(16), .seconds(30)]
/// How long a call made while the connection is down, or while a ping checks it, waits for it, as
/// when the app comes back from the background and dials again.
private let readyWait: Duration = .seconds(5)
/// How long a ping may go unanswered before the socket is taken for dead.
private let probeWait: Duration = .seconds(2)
/// herdr answers with up to 4 MiB; URLSession takes 1 MiB by default.
private let maxMessage = 16 << 20

public enum ConnStatus: Sendable, Equatable {
    case connecting, open, reconnecting, rejected
}

public struct CallError: Error, Sendable, Equatable {
    public var code: String
    public var msg: String

    public init(code: String, msg: String) {
        self.code = code
        self.msg = msg
    }
}

public enum ConnectionEvent: Sendable {
    case status(ConnStatus)
    case snapshot([SnapshotEntry])
    case state(JSON)
    case presence(mid: String, online: Bool)
}

@MainActor
public final class RelayConnection {
    private let url: URL
    private let origin: String?
    private let identity: Identity
    private let dialLimit: Duration
    private let onEvent: @MainActor (ConnectionEvent) -> Void

    private var task: URLSessionWebSocketTask?
    /// Bumped on each dial and on close, so a socket that is no longer current is not heard.
    private var generation = 0
    /// The relay closes a connection whose first frame is not `auth`, so calls wait for the snapshot.
    private var ready = false
    private var attempt = 0
    private var retry: Task<Void, Never>?
    /// Closed here, or refused by the relay: it does not dial again, and a call fails at once.
    private var closed = false
    private lazy var pacer: Pacer = Pacer({ [weak self] in self?.send($0) },
                                          wanted: { [weak self] in self?.router.waits($0) ?? false })
    private lazy var router = Router(routed: true) { [weak self] in self?.pacer.send($0) }
    /// Calls waiting for the connection: told true once the snapshot arrives.
    private var waiters: [Int: CheckedContinuation<Bool, Never>] = [:]
    private var nextWaiter = 0
    /// The socket whose ping is not answered yet, by its generation: until it is, it may be dead.
    private var unanswered: Int?
    /// For the timeline: when the socket was dialed, and when the connection was last begun or
    /// checked, until a machine answers.
    private var dialedAt = ContinuousClock.now
    private var checkedAt: ContinuousClock.Instant? = .now

    /// Dials at once. A dial that does not carry calls within `dialLimit` is given up: on a network that
    /// drops what is sent without a word, URLSession itself waits 60 s.
    public init(url: URL, identity: Identity, dialLimit: Duration = .seconds(10),
                onEvent: @escaping @MainActor (ConnectionEvent) -> Void) {
        self.url = url
        self.origin = originOf(url)
        self.identity = identity
        self.dialLimit = dialLimit
        self.onEvent = onEvent
        linkNote("start: \(msSinceLaunch().map(String.init) ?? "?") ms after the app was started")
        dial()
    }

    /// Whether the relay carries calls now: the socket is open and authenticated, and no ping sent on
    /// it is waiting for an answer.
    public var live: Bool { ready && task != nil && unanswered != generation }

    /// Resolves with the result, or throws a CallError.
    public func call(_ mid: String, _ m: String, _ p: JSON, timeout: Duration) async throws(CallError) -> JSON {
        try await whenConnected()
        return try await router.call(mid, m, p, timeout: timeout)
    }

    /// Opens a stream: a call whose result starts it.
    public func open(_ mid: String, _ m: String, _ p: JSON, timeout: Duration, events: StreamEvents)
        async throws(CallError) -> (result: JSON, stream: RpcStream)
    {
        try await whenConnected()
        return try await router.open(mid, m, p, timeout: timeout, events: events)
    }

    /// Fails calls in flight to a machine that restarted, and ends its streams.
    public func failMachine(_ mid: String) {
        fail(code: "machine_offline", msg: "the machine restarted") { $0 == mid }
    }

    /// Skips the remaining backoff when the network or the app comes back.
    public func reconnectNow() {
        guard let retry else { return }
        retry.cancel()
        dial()
    }

    /// After the app was behind for a moment, or the network changed: iOS may have cut the socket
    /// without a word. A ping not answered within `probeWait` drops it and dials at once; with no
    /// socket open, as reconnectNow. A dial under way is left to finish.
    public func probe() {
        checkedAt = .now
        guard let socket = task, ready else { return reconnectNow() }
        let current = generation
        let asked = ContinuousClock.now
        unanswered = current
        let once = Once()
        socket.sendPing { [weak self] error in
            Task { @MainActor in
                guard let error else {
                    if once.settle() { self?.answered(current, after: asked) }
                    return
                }
                self?.abandon(current, once, error)
            }
        }
        Task { [weak self] in
            guard await pause(probeWait) else { return }
            self?.abandon(current, once, CallError(code: "timeout", msg: "no answer to a ping"))
        }
    }

    /// The socket answered its ping: calls held for it go on it, unless it was replaced meanwhile.
    private func answered(_ current: Int, after asked: ContinuousClock.Instant) {
        guard current == generation else { return }
        linkNote("ping: answered in \(msSince(asked)) ms")
        unanswered = nil
        releaseWaiters(true)
    }

    /// Redials for a socket that did not answer a ping, unless it answered first or was replaced.
    private func abandon(_ current: Int, _ once: Once, _ error: any Error) {
        guard once.settle(), current == generation else { return }
        linkNote("ping: no answer, \(codeOf(error))")
        restart()
    }

    /// Drops the socket, open or still being dialed, without asking whether it is alive, and dials at
    /// once: after the app was behind for long, or for a dial begun on another network.
    public func redial() {
        checkedAt = .now
        restart()
    }

    /// Dials at once in place of the socket or the retry there is. Dropping one says nothing of how
    /// dialing goes, so the backoff starts over.
    private func restart() {
        guard !closed else { return }
        retry?.cancel()
        attempt = 0
        task?.cancel(with: .goingAway, reason: nil)
        fail(code: "disconnected", msg: "lost the connection to the relay") { _ in true }
        dial()
    }

    /// Whether a dial is under way: a socket that does not carry calls yet.
    var dialing: Bool { task != nil && !ready }

    public func close() {
        closed = true
        pacer.reset()
        retry?.cancel()
        retry = nil
        generation += 1
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
        ready = false
        fail(code: "disconnected", msg: "not connected to the relay") { _ in true }
        releaseWaiters(false)
    }

    // MARK: - Socket

    private func dial() {
        retry = nil
        ready = false
        generation += 1
        pacer.reset()
        let current = generation
        onEvent(.status(attempt == 0 ? .connecting : .reconnecting))
        let socket = URLSession.shared.webSocketTask(with: url)
        socket.maximumMessageSize = maxMessage
        socket.delegate = HandshakeTimes()
        task = socket
        dialedAt = .now
        linkNote("dial, \(attempt) failed before")
        socket.resume()
        Task { await receive(socket, current) }
        Task { [weak self, dialLimit] in
            guard await pause(dialLimit) else { return }
            self?.giveUp(socket, current)
        }
    }

    /// Takes a dial that does not carry calls by now for failed.
    private func giveUp(_ socket: URLSessionWebSocketTask, _ current: Int) {
        guard current == generation, task === socket, !ready else { return }
        generation += 1
        socket.cancel(with: .goingAway, reason: nil)
        dropped(socket, CallError(code: "dial_timeout", msg: "no connection to the relay in time"))
    }

    private func receive(_ socket: URLSessionWebSocketTask, _ current: Int) async {
        while true {
            let message: URLSessionWebSocketTask.Message
            do {
                message = try await socket.receive()
            } catch {
                if current == generation { dropped(socket, error) }
                return
            }
            guard current == generation else { return }
            handle(message)
        }
    }

    private func send(_ frame: Frame) {
        guard let task else { return }
        let message: URLSessionWebSocketTask.Message =
            switch encode(frame) {
            case .text(let text): .string(text)
            case .binary(let data): .data(data)
            }
        // A failed send drops the socket, which the receive loop then hears about.
        task.send(message) { error in
            if let error { logger.error("could not send to the relay: \(error)") }
        }
    }

    private func handle(_ message: URLSessionWebSocketTask.Message) {
        let wire: Message
        switch message {
        case .string(let text): wire = .text(text)
        case .data(let data): wire = .binary(data)
        @unknown default:
            logger.error("unknown kind of WebSocket message from the relay")
            return
        }
        let frame: Frame
        do {
            frame = try decode(wire)
        } catch {
            logger.error("unreadable frame from the relay: \(error.reason)")
            return
        }
        switch frame.header {
        case .challenge(let nonce, let challenged):
            // Signing for another origin would let that relay replay the signature here.
            guard challenged == origin else {
                logger.error("relay challenge is for another origin: \(challenged)")
                task?.cancel(with: .normalClosure, reason: nil)
                return
            }
            let sig = signAuth(identity, role: .client, origin: challenged, nonce: nonce)
            send(Frame(header: .auth(role: .client, pk: identity.pk, sig: sig)))
        case .snapshot(let machines):
            attempt = 0
            ready = true
            linkNote("open: \(msSince(dialedAt)) ms after the dial" + sinceChecked())
            releaseWaiters(true)
            onEvent(.snapshot(machines))
            onEvent(.status(.open))
        case .state(let state):
            onEvent(.state(state))
        case .presence(let mid, let online):
            if !online { fail(code: "machine_offline", msg: "the machine went offline") { $0 == mid } }
            onEvent(.presence(mid: mid, online: online))
        case .res, .data, .end, .credit:
            if checkedAt != nil {
                linkNote("first answer from a machine" + sinceChecked())
                checkedAt = nil
            }
            router.handle(frame)
        default:
            // auth_ok needs nothing.
            break
        }
    }

    private func sinceChecked() -> String {
        checkedAt.map { ", \(msSince($0)) ms after the check" } ?? ""
    }

    private func dropped(_ socket: URLSessionWebSocketTask, _ error: any Error) {
        task = nil
        ready = false
        fail(code: "disconnected", msg: "lost the connection to the relay") { _ in true }
        if socket.closeCode.rawValue == closeAuthFailed {
            closed = true
            linkNote("dropped: the relay refused the key")
            releaseWaiters(false)
            onEvent(.status(.rejected))
            return
        }
        if closed { return }
        onEvent(.status(.reconnecting))
        let delay = backoff[min(attempt, backoff.count - 1)]
        linkNote("dropped: \(codeOf(error)), close \(socket.closeCode.rawValue); dialing in \(delay)")
        attempt += 1
        retry = Task { [weak self] in
            // Cancelled after its sleep ran out, as when the app was suspended meanwhile, it must not dial.
            guard await pause(delay), !Task.isCancelled else { return }
            self?.dial()
        }
    }

    // MARK: - Calls

    /// Returns once the socket carries calls: a call sent while a ping is unanswered would be lost
    /// with the socket if it turns out dead.
    private func whenConnected() async throws(CallError) {
        if live { return }
        guard !closed else { throw CallError(code: "disconnected", msg: "not connected to the relay") }
        let key = nextWaiter
        nextWaiter += 1
        let ok = await withCheckedContinuation { continuation in
            waiters[key] = continuation
            Task { [weak self] in
                guard await pause(readyWait) else { return }
                self?.releaseWaiter(key, false)
            }
            // A retry waiting out its backoff dials now: someone is waiting on it.
            reconnectNow()
        }
        guard ok else { throw CallError(code: "disconnected", msg: "not connected to the relay") }
    }

    private func releaseWaiter(_ key: Int, _ ok: Bool) {
        waiters.removeValue(forKey: key)?.resume(returning: ok)
    }

    private func releaseWaiters(_ ok: Bool) {
        let all = waiters
        waiters = [:]
        all.values.forEach { $0.resume(returning: ok) }
    }

    private func fail(code: String, msg: String, where match: (String) -> Bool) {
        router.fail(code: code, msg: msg, where: match)
    }
}

/// True the first time only: of a ping's answer and its time running out, the first counts.
@MainActor
private final class Once {
    private var settled = false

    func settle() -> Bool {
        defer { settled = true }
        return !settled
    }
}

/// Sleeps; false when the task was cancelled instead, the only way Task.sleep fails.
public func pause(_ duration: Duration) async -> Bool {
    do {
        try await Task.sleep(for: duration)
        return true
    } catch {
        return false
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "connection")
