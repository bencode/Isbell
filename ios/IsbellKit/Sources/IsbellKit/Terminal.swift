// A terminal on a machine: an `isbell.terminal` stream in control mode. Output is granted back as it
// reaches the screen, so a slow screen slows the machine instead of piling up. One opened over the
// relay moves to the machine's direct link once that is open and the user pauses. As
// web/src/model/terminal.ts.

import Foundation
import os

public struct TermSize: Hashable, Sendable {
    public var cols: Int
    public var rows: Int

    public init(cols: Int, rows: Int) {
        self.cols = cols
        self.rows = rows
    }
}

public struct TerminalEvents {
    /// Bytes for the screen, written before this returns: they are granted back to the machine then.
    public var output: @MainActor (Data) -> Void
    /// The pane's size, when it changes.
    public var size: @MainActor (TermSize) -> Void
    /// Once: nil when it was ended elsewhere (taken by another screen, or the pane closed), else why.
    public var end: @MainActor (CallError?) -> Void

    public init(output: @escaping @MainActor (Data) -> Void, size: @escaping @MainActor (TermSize) -> Void,
                end: @escaping @MainActor (CallError?) -> Void) {
        self.output = output
        self.size = size
        self.end = end
    }
}

private let openTimeout: Duration = .seconds(50)
/// The gateway ends a terminal that hears nothing for 45 s.
private let pingEvery: Duration = .seconds(15)
/// Every keystroke would be a frame, and the relay allows 50 a second: typing goes in batches. On a
/// direct link the web sends each at once; 30 ms is not felt there.
private let inputBatch: Duration = .milliseconds(30)
/// It moves only once nothing was typed for this long, so as not to hold keys while they are typed.
private let quietFor: Duration = .seconds(1)
/// What is typed while it moves waits this long at most.
private let moveTimeout: Duration = .seconds(5)

/// A machine's direct link, for a terminal opened over the relay to move to.
public struct DirectWay {
    /// The link, if one is open.
    public var link: @MainActor () -> DirectLink?
    /// Tells its argument each time one opens; returns how to stop.
    public var onOpen: @MainActor (@escaping @MainActor () -> Void) -> @MainActor () -> Void
    /// Calls the machine over the relay, even when the link is open. A machine takes what comes over
    /// the relay in order, so its answer says all sent that way before has arrived.
    public var relayCall: Caller

    public init(link: @escaping @MainActor () -> DirectLink?,
                onOpen: @escaping @MainActor (@escaping @MainActor () -> Void) -> @MainActor () -> Void,
                relayCall: @escaping Caller) {
        self.link = link
        self.onOpen = onOpen
        self.relayCall = relayCall
    }
}

/// A stream on the pane; once `dropped`, what it still says is not heard.
@MainActor
private final class Attached {
    var stream: RpcStream?
    /// Whether its gateway takes the wheel; one before that would drop its link at a turn.
    var takesPointer = false
    var dropped = false
    /// How it ended, once it did.
    var ended: Ended?
}

private struct Ended {
    let error: CallError?
}

@MainActor
public final class Terminal {
    private let paneId: String
    private let events: TerminalEvents
    private var current = Attached()
    private var sent: TermSize
    private var shown: TermSize?
    private var batch = Data()
    /// How far the wheel turned since the last batch, and where.
    private var turned: (rows: Int, column: Int, row: Int)?
    /// How many turns may be sent now, as of when: short of the 100 messages the relay lets the whole
    /// connection send at once, and the 50 a second after, which others on it need too.
    private var spare = (turns: 80.0, at: ContinuousClock.now)
    private var flush: Task<Void, Never>?
    private var pinging: Task<Void, Never>?
    /// While it moves: what was typed since, for the stream it ends up on.
    private var held: Data?
    private var typedAt: ContinuousClock.Instant?
    private var quiet: Task<Void, Never>?
    private var stopHearing: (@MainActor () -> Void)?
    /// Waiting to hear that what was typed has arrived, before it moves.
    private var checking = false
    private var over = false

    fileprivate init(paneId: String, size: TermSize, events: TerminalEvents) {
        self.paneId = paneId
        self.events = events
        sent = size
    }

    public func input(_ bytes: Data) {
        typedAt = .now
        // Sent after the keys, a turn would take the screen back again.
        turned = nil
        batch.append(bytes)
        sendSoon()
    }

    /// Turns the wheel `rows` back, or forward below zero, over a cell counted from 0. herdr hands it to
    /// a program that asked for it, or scrolls its own history.
    public func scroll(_ rows: Int, column: Int, row: Int) {
        typedAt = .now
        turned = ((turned?.rows ?? 0) + rows, column, row)
        sendSoon()
    }

    public func resize(_ size: TermSize) {
        guard size != sent else { return }
        sent = size
        // The stream it moves to is told once it is there.
        if held == nil { sendSize() }
    }

    /// Detaches; the pane stays in herdr.
    public func close() {
        if !batch.isEmpty { sendBatch() }
        stop()
        // While it moves, the move closes it, once what was typed has gone.
        if held == nil { current.stream?.close() }
    }

    // MARK: - Opening

    fileprivate func start(_ open: @escaping Opener, _ direct: DirectWay?, mid: String) async throws(CallError) {
        let link = direct?.link()
        current = try await attach(link?.open(on:_:_:_:_:) ?? open, mid: mid, timeout: openTimeout)
        // The gateway holds the screen until it has credit, so nothing comes before this.
        current.stream?.grant(streamWindow)
        startPinging()
        if let ended = current.ended { return finish(ended) }
        guard link == nil, let direct else { return }
        stopHearing = direct.onOpen { [weak self] in self?.move(direct, mid: mid) }
        // It may have opened while the relay's stream did.
        if direct.link() != nil { move(direct, mid: mid) }
    }

    private func attach(_ open: Opener, mid: String, timeout: Duration) async throws(CallError) -> Attached {
        let on = Attached()
        // They hold the terminal, which so lives as long as its stream.
        let streamEvents = StreamEvents(frame: { [self] body, size in
            took(body, size, on)
        }, end: { [self] error in
            on.ended = Ended(error: error.map { CallError(code: $0.code, msg: $0.msg) })
            // One not opened yet, or left while it moves, is seen to have ended by who waits.
            guard let ended = on.ended, on === current, !on.dropped, held == nil else { return }
            finish(ended)
        })
        // herdr lets one client hold a terminal: the last to open it has it, from another screen or from
        // a connection lost that still holds it until the gateway gives up on it.
        let params: JSON = .object([
            "target": .string(paneId), "mode": .string("control"),
            "cols": .int(Int64(sent.cols)), "rows": .int(Int64(sent.rows)), "takeover": .bool(true),
        ])
        let opened = try await open(mid, "isbell.terminal", params, timeout, streamEvents)
        on.stream = opened.stream
        on.takesPointer = opened.result["pointer"]?.bool == true
        return on
    }

    // MARK: - Moving

    /// Takes the pane over the direct link, once the user pauses and what they typed has arrived.
    private func move(_ direct: DirectWay, mid: String) {
        quiet?.cancel()
        quiet = nil
        guard !over, !checking, held == nil else { return }
        if let typedAt, .now < typedAt + quietFor {
            let left = typedAt + quietFor - .now
            quiet = Task { [weak self] in
                if await pause(left) { self?.move(direct, mid: mid) }
            }
            return
        }
        guard direct.link() != nil else { return }
        let last = typedAt
        checking = true
        // Holds the terminal until it is done, to close what it opened.
        Task {
            let ready = await arrived(direct, mid: mid)
            checking = false
            guard ready, !over else { return }
            // Typed meanwhile, which went over the relay too.
            if typedAt != last { return move(direct, mid: mid) }
            guard let link = direct.link() else { return }
            held = Data()
            let from = sent
            var next: Attached?
            do throws(CallError) {
                next = try await attach(link.open(on:_:_:_:_:), mid: mid, timeout: moveTimeout)
            } catch {
                logger.warning("the terminal of \(self.paneId) stays on the relay: \(error.msg)")
            }
            moved(to: next?.ended == nil ? next : nil, from: from)
        }
    }

    /// Whether all sent over the relay so far has arrived: what comes after the direct link has taken the
    /// pane is lost, and a slow relay may take longer than any pause.
    private func arrived(_ direct: DirectWay, mid: String) async -> Bool {
        let params: JSON = .object([
            "method": .string("pane.read"),
            "params": .object(["pane_id": .string(paneId), "source": .string("visible"), "lines": .int(1)]),
        ])
        do throws(CallError) {
            _ = try await direct.relayCall(mid, "herdr", params, openTimeout)
            return true
        } catch {
            logger.warning("the terminal of \(self.paneId) stays on the relay, which did not answer: \(error.msg)")
            return false
        }
    }

    /// The stream left is dropped before the new one has credit, so its last output never lands on the
    /// new one's first, whole screen.
    private func moved(to next: Attached?, from: TermSize) {
        if let next {
            current.dropped = true
            current.stream?.close()
            current = next
            next.stream?.grant(streamWindow)
        }
        if sent != from { sendSize() }
        let typed = held ?? Data()
        held = nil
        if !typed.isEmpty { current.stream?.send(.input, body: typed) }
        if !over { sendTurned() }
        if over {
            current.stream?.close()
        } else if let ended = current.ended {
            finish(ended)
        } else if next != nil {
            stopHearing?()
            stopHearing = nil
        }
    }

    // MARK: - The stream

    private func took(_ body: Data, _ size: TermSize?, _ on: Attached) {
        guard !on.dropped, !over else { return }
        if let size, size != shown {
            shown = size
            events.size(size)
        }
        guard !body.isEmpty else { return }
        events.output(body)
        on.stream?.consumed(body.count)
    }

    private func finish(_ ended: Ended) {
        stop()
        events.end(ended.error)
    }

    private func startPinging() {
        pinging = Task { [weak self] in
            while await pause(pingEvery) {
                guard let self else { return }
                current.stream?.send(.ping)
            }
        }
    }

    private func stop() {
        over = true
        stopHearing?()
        stopHearing = nil
        quiet?.cancel()
        quiet = nil
        flush?.cancel()
        flush = nil
        pinging?.cancel()
        pinging = nil
    }

    private func sendSize() {
        current.stream?.send(.resize, cols: UInt16(clamping: sent.cols), rows: UInt16(clamping: sent.rows))
    }

    private func sendSoon() {
        guard flush == nil else { return }
        flush = Task { [weak self] in
            guard await pause(inputBatch) else { return }
            self?.sendBatch()
        }
    }

    private func sendBatch() {
        flush?.cancel()
        flush = nil
        let bytes = batch
        batch = Data()
        if held != nil {
            held?.append(bytes)
        } else {
            if !bytes.isEmpty { current.stream?.send(.input, body: bytes) }
            sendTurned()
        }
    }

    /// The rows of a batch, in two turns at most. herdr's own history goes as many rows as a turn says; a
    /// program that takes the wheel, as Claude Code does, may go one a turn, and further the closer they come.
    private func sendTurned() {
        defer { turned = nil }
        guard let (rows, column, row) = turned, rows != 0, current.takesPointer else { return }
        let now = ContinuousClock.now
        let left = min(80, spare.turns + 40 * ((now - spare.at) / .seconds(1)))
        let turns = max(1, min(abs(rows), 2, Int(left)))
        spare = (left - Double(turns), now)
        for turn in 0 ..< turns {
            current.stream?.send(.pointer, body: Data(jsonText(.object([
                "type": .string("scroll"), "direction": .string(rows > 0 ? "up" : "down"),
                "lines": .int(Int64((abs(rows) + turn) / turns)), "column": .int(Int64(column)), "row": .int(Int64(row)),
            ])).utf8))
        }
    }
}

/// Attaches to pane `paneId` on machine `mid` in control mode, taking it from any other screen: over
/// the direct link when `direct` has one open, else through `open`, to move once a link opens.
@MainActor
public func openTerminal(_ open: @escaping Opener, direct: DirectWay? = nil, mid: String, paneId: String, size: TermSize,
                         events: TerminalEvents) async throws(CallError) -> Terminal {
    let terminal = Terminal(paneId: paneId, size: size, events: events)
    try await terminal.start(open, direct, mid: mid)
    return terminal
}

private extension DirectLink {
    /// As an `Opener`: the link has one machine, so it is not named.
    func open(on _: String, _ m: String, _ p: JSON, _ timeout: Duration, _ events: StreamEvents)
        async throws(CallError) -> (result: JSON, stream: RpcStream)
    {
        try await open(m, p, timeout: timeout, events: events)
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "terminal")
