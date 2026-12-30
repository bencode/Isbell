import Foundation
import Testing

@testable import IsbellKit

/// A pretend gateway holding a pane: it answers the call, keeps what the client sends, and sends the
/// screen or ends the stream when told.
@MainActor
private final class Gateway {
    var router: Router!
    private(set) var params: JSON?
    private(set) var sent: [Header] = []
    private(set) var inputs: [Data] = []
    private(set) var turns: [String] = []
    var takesPointer = true
    private var id: UInt64?

    init() {
        router = Router(routed: true) { [unowned self] in self.take($0) }
    }

    var open: Opener {
        { [router] mid, m, p, timeout, events async throws(CallError) in
            try await router!.open(mid, m, p, timeout: timeout, events: events)
        }
    }

    func screen(_ text: String, cols: UInt16? = nil, rows: UInt16? = nil) {
        guard let id else { return }
        router.handle(Frame(header: .data(id: id, k: .frame, full: false, cols: cols, rows: rows, route: Route()),
                            body: Data(text.utf8)))
    }

    func end(_ e: RpcError?) {
        guard let id else { return }
        router.handle(Frame(header: .end(id: id, e: e, route: Route())))
    }

    private func take(_ frame: Frame) {
        if case .call(let id, _, let p, _) = frame.header {
            self.id = id
            params = p
            Task { @MainActor in self.router.handle(Frame(header: .res(id: id, ok: true, r: .object(["paneId": .null, "pointer": .bool(takesPointer)]), e: nil, route: Route()))) }
            return
        }
        sent.append(frame.header)
        if case .data(_, .input, _, _, _, _) = frame.header { inputs.append(frame.body ?? Data()) }
        if case .data(_, .pointer, _, _, _, _) = frame.header { turns.append(String(decoding: frame.body ?? Data(), as: UTF8.self)) }
    }
}

@MainActor
private final class Seen {
    var output = Data()
    var sizes: [TermSize] = []
    var ends: [CallError?] = []

    var events: TerminalEvents {
        TerminalEvents(output: { self.output.append($0) }, size: { self.sizes.append($0) }, end: { self.ends.append($0) })
    }
}

@MainActor
@Test func aTerminalTakesThePaneAndTellsItsSizeOnlyWhenItChanges() async throws {
    let gateway = Gateway()
    let seen = Seen()
    _ = try await openTerminal(gateway.open, mid: "m", paneId: "w1:p2", size: TermSize(cols: 48, rows: 30), events: seen.events)
    #expect(gateway.params == .object([
        "target": .string("w1:p2"), "mode": .string("control"), "cols": .int(48), "rows": .int(30), "takeover": .bool(true),
    ]))
    guard case .credit(_, let n, _)? = gateway.sent.first else {
        Issue.record("no credit first")
        return
    }
    #expect(Int(n) == streamWindow)
    gateway.screen("ab", cols: 48, rows: 30)
    gateway.screen("c", cols: 48, rows: 30)
    gateway.screen("", cols: 80, rows: 24)
    #expect(seen.output == Data("abc".utf8))
    #expect(seen.sizes == [TermSize(cols: 48, rows: 30), TermSize(cols: 80, rows: 24)])
}

@MainActor
@Test func typingGoesInOneFrameAndClosingSendsWhatIsLeftFirst() async throws {
    let gateway = Gateway()
    let terminal = try await openTerminal(gateway.open, mid: "m", paneId: "p", size: TermSize(cols: 48, rows: 30),
                                          events: Seen().events)
    terminal.input(Data("l".utf8))
    terminal.input(Data("s".utf8))
    _ = await pause(.milliseconds(120))
    #expect(gateway.inputs == [Data("ls".utf8)])
    terminal.resize(TermSize(cols: 48, rows: 30))
    terminal.resize(TermSize(cols: 40, rows: 20))
    terminal.resize(TermSize(cols: 40, rows: 20))
    let resizes = gateway.sent.filter { if case .data(_, .resize, _, _, _, _) = $0 { true } else { false } }
    #expect(resizes.count == 1)
    terminal.input(Data("\r".utf8))
    terminal.close()
    #expect(gateway.inputs.last == Data("\r".utf8))
    guard case .end? = gateway.sent.last else {
        Issue.record("the stream was not ended last")
        return
    }
}

private func turn(_ direction: String, _ lines: Int) -> String {
    #"{"column":3,"direction":"\#(direction)","lines":\#(lines),"row":4,"type":"scroll"}"#
}

@MainActor
@Test func theRowsOfABatchGoInTwoTurnsAtMostAndNoneOnceSomethingIsTyped() async throws {
    let gateway = Gateway()
    let terminal = try await openTerminal(gateway.open, mid: "m", paneId: "p", size: TermSize(cols: 48, rows: 30),
                                          events: Seen().events)
    terminal.scroll(2, column: 3, row: 4)
    terminal.scroll(3, column: 3, row: 4)
    _ = await pause(.milliseconds(250))
    #expect(gateway.turns == [turn("up", 2), turn("up", 3)])
    terminal.scroll(-1, column: 3, row: 4)
    _ = await pause(.milliseconds(120))
    #expect(gateway.turns.dropFirst(2) == [turn("down", 1)])
    terminal.scroll(7, column: 3, row: 4)
    terminal.input(Data("a".utf8))
    _ = await pause(.milliseconds(120))
    #expect(gateway.turns.count == 3)
    #expect(gateway.inputs == [Data("a".utf8)])
}

@MainActor
@Test func aGatewayThatDoesNotTakeTheWheelIsSentNone() async throws {
    let gateway = Gateway()
    gateway.takesPointer = false
    let terminal = try await openTerminal(gateway.open, mid: "m", paneId: "p", size: TermSize(cols: 48, rows: 30),
                                          events: Seen().events)
    terminal.scroll(2, column: 3, row: 4)
    _ = await pause(.milliseconds(120))
    #expect(gateway.turns.isEmpty)
}

@MainActor
@Test func aTerminalEndedElsewhereSaysWhetherItWasLost() async throws {
    let taken = Gateway()
    let seenTaken = Seen()
    _ = try await openTerminal(taken.open, mid: "m", paneId: "p", size: TermSize(cols: 48, rows: 30), events: seenTaken.events)
    taken.end(nil)
    let lost = Gateway()
    let seenLost = Seen()
    _ = try await openTerminal(lost.open, mid: "m", paneId: "p", size: TermSize(cols: 48, rows: 30), events: seenLost.events)
    lost.end(RpcError(code: "disconnected", msg: "lost the connection to the relay"))
    #expect(seenTaken.ends == [nil])
    #expect(seenLost.ends == [CallError(code: "disconnected", msg: "lost the connection to the relay")])
}

/// A machine reached over the relay, whose direct link opens, and answers there, when told.
@MainActor
private final class Machine: DirectChannel {
    let relay = Gateway()
    let seen = Seen()
    private(set) var asked = false
    /// What was asked over the relay, and whether it waits to be told to answer.
    private(set) var relayAsked: [JSON] = []
    var relaySlow = false
    private var relayWaits: CheckedContinuation<Bool, Never>?
    private(set) var inputs: [Data] = []
    private(set) var turns: [String] = []
    private(set) var kinds: [DataKind] = []
    /// The credit it was given, each with how many frames of data came before it.
    private(set) var credits: [(n: Int, after: Int)] = []
    private(set) var ended = false
    private var id: UInt64?
    private var message: (@MainActor (Message) -> Void)?
    private var assembler = Assembler()
    private var link: DirectLink?
    private var heard: (@MainActor () -> Void)?
    var listening: Bool { heard != nil }

    func terminal() async throws -> Terminal {
        let way = DirectWay(link: { self.link }, onOpen: { heard in
            self.heard = heard
            return { self.heard = nil }
        }, relayCall: { _, _, p, _ async throws(CallError) -> JSON in
            self.relayAsked.append(p)
            if self.relaySlow, await !withCheckedContinuation({ self.relayWaits = $0 }) {
                throw CallError(code: "timeout", msg: "no answer")
            }
            return .null
        })
        return try await openTerminal(relay.open, direct: way, mid: "m", paneId: "p",
                                      size: TermSize(cols: 80, rows: 24), events: seen.events)
    }

    /// The link opens, and what it sets off has run.
    func linkOpens() async {
        link = DirectLink(channel: self, path: .lan, pieces: true)
        heard?()
        _ = await pause(.milliseconds(20))
    }

    func relayAnswers(ok: Bool) async {
        relayWaits?.resume(returning: ok)
        relayWaits = nil
        _ = await pause(.milliseconds(20))
    }

    func answers(ok: Bool) async {
        guard let id else {
            Issue.record("the pane was not asked for over the link")
            return
        }
        tell(Frame(header: .res(id: id, ok: ok, r: .object(["pointer": .bool(true)]), e: ok ? nil : RpcError(code: "timeout", msg: "no"), route: Route())))
        _ = await pause(.milliseconds(20))
    }

    func screen(_ text: String) {
        guard let id else { return }
        tell(Frame(header: .data(id: id, k: .frame, full: true, cols: nil, rows: nil, route: Route()), body: Data(text.utf8)))
    }

    private func tell(_ frame: Frame) { split(frame).forEach { message?($0) } }

    func start(message: @escaping @MainActor (Message) -> Void, closed: @escaping @MainActor () -> Void) { self.message = message }

    func send(_ sent: Message) -> Bool {
        guard let frame = try? assembler.take(sent) else { return true }
        switch frame.header {
        case .call(let id, let m, _, _):
            #expect(m == "isbell.terminal", "only the relay can say what it carried has arrived")
            self.id = id
            asked = true
        case .data(_, let k, _, _, _, _):
            kinds.append(k)
            if k == .input { inputs.append(frame.body ?? Data()) }
            if k == .pointer { turns.append(String(decoding: frame.body ?? Data(), as: UTF8.self)) }
        case .credit(_, let n, _): credits.append((Int(n), kinds.count))
        case .end: ended = true
        default: break
        }
        return true
    }

    func close() {}
    func stats() async -> LinkStats? { nil }
}

@MainActor
@Test func aTerminalMovesToTheDirectLinkAndNoLongerHearsTheRelay() async throws {
    let m = Machine()
    let terminal = try await m.terminal()
    m.relay.screen("old ")
    await m.linkOpens()
    // The machine lets the relay's stream go as the new one takes the pane, and may say so first.
    terminal.input(Data("ab".utf8))
    terminal.resize(TermSize(cols: 100, rows: 30))
    _ = await pause(.milliseconds(80))
    #expect(m.relay.inputs.isEmpty)
    await m.answers(ok: true)
    m.relay.screen("late ")
    m.relay.end(nil)
    m.screen("new")
    #expect(m.seen.output == Data("old new".utf8))
    #expect(m.seen.ends.isEmpty)
    #expect(m.kinds == [.resize, .input])
    // The machine sends no screen until it has credit.
    #expect(m.credits.map(\.n) == [streamWindow])
    #expect(m.credits.first?.after == 0)
    #expect(m.inputs == [Data("ab".utf8)])
    #expect(!m.listening)
    terminal.close()
    #expect(m.ended)
}

@MainActor
@Test func aDragWhileTheTerminalMovesGoesOnceItHas() async throws {
    let m = Machine()
    let terminal = try await m.terminal()
    await m.linkOpens()
    terminal.scroll(2, column: 3, row: 4)
    _ = await pause(.milliseconds(80))
    await m.answers(ok: true)
    #expect(m.relay.turns.isEmpty)
    _ = await pause(.milliseconds(120))
    #expect(m.turns == [turn("up", 1), turn("up", 1)])
    terminal.close()
}

@MainActor
@Test func aTerminalWaitsForAPauseInTypingBeforeItMoves() async throws {
    let m = Machine()
    let terminal = try await m.terminal()
    terminal.input(Data("a".utf8))
    await m.linkOpens()
    _ = await pause(.milliseconds(300))
    #expect(!m.asked)
    #expect(m.relay.inputs == [Data("a".utf8)])
    _ = await pause(.milliseconds(1_000))
    #expect(m.asked)
    terminal.close()
}

@MainActor
@Test func aMoveThatFailsLeavesTheTerminalOnTheRelayUnlessThatEndedToo() async throws {
    let stays = Machine()
    let terminal = try await stays.terminal()
    await stays.linkOpens()
    terminal.input(Data("a".utf8))
    _ = await pause(.milliseconds(80))
    await stays.answers(ok: false)
    #expect(stays.relay.inputs == [Data("a".utf8)])
    #expect(stays.seen.ends.isEmpty)
    #expect(stays.listening)
    terminal.close()

    let lost = Machine()
    _ = try await lost.terminal()
    await lost.linkOpens()
    lost.relay.end(RpcError(code: "disconnected", msg: "lost"))
    #expect(lost.seen.ends.isEmpty)
    await lost.answers(ok: false)
    #expect(lost.seen.ends == [CallError(code: "disconnected", msg: "lost")])
}

@MainActor
@Test func aRelayStreamThatEndsBeforeTheMoveIsDoneIsNotToldAsTheEnd() async throws {
    let m = Machine()
    let terminal = try await m.terminal()
    await m.linkOpens()
    m.relay.end(nil)
    await m.answers(ok: true)
    m.screen("new")
    #expect(m.seen.ends.isEmpty)
    #expect(m.seen.output == Data("new".utf8))
    terminal.close()
}

@MainActor
@Test func aTerminalClosedWhileItMovesSendsWhatWasTypedAndLetsGoOfBoth() async throws {
    let m = Machine()
    let terminal = try await m.terminal()
    await m.linkOpens()
    terminal.input(Data("a".utf8))
    terminal.close()
    await m.answers(ok: true)
    #expect(m.inputs == [Data("a".utf8)])
    #expect(m.ended)
    guard case .end? = m.relay.sent.last else {
        Issue.record("the relay's stream was not ended")
        return
    }
    #expect(m.seen.ends.isEmpty)
}

@MainActor
@Test func aTerminalMovesOnlyOnceTheRelayHasCarriedWhatWasTyped() async throws {
    let m = Machine()
    m.relaySlow = true
    let terminal = try await m.terminal()
    await m.linkOpens()
    #expect(m.relayAsked == [.object([
        "method": .string("pane.read"),
        "params": .object(["pane_id": .string("p"), "source": .string("visible"), "lines": .int(1)]),
    ])])
    // Typed while the relay is asked: it goes at once, and is waited for too.
    terminal.input(Data("abc".utf8))
    _ = await pause(.milliseconds(80))
    #expect(m.relay.inputs == [Data("abc".utf8)])
    await m.relayAnswers(ok: true)
    #expect(!m.asked)
    _ = await pause(.milliseconds(1_100))
    #expect(m.relayAsked.count == 2)
    #expect(!m.asked)
    await m.relayAnswers(ok: true)
    #expect(m.asked)
    terminal.close()
}

@MainActor
@Test func aLinkThatOpensAgainWhileTheRelayIsAskedMovesTheTerminalOnce() async throws {
    let m = Machine()
    m.relaySlow = true
    let terminal = try await m.terminal()
    await m.linkOpens()
    await m.linkOpens()
    #expect(m.relayAsked.count == 1)
    await m.relayAnswers(ok: true)
    #expect(m.asked)
    terminal.close()
}

@MainActor
@Test func aTerminalStaysOnARelayThatDoesNotAnswerAndDoesNotMoveOnceClosed() async throws {
    let m = Machine()
    m.relaySlow = true
    let terminal = try await m.terminal()
    await m.linkOpens()
    await m.relayAnswers(ok: false)
    #expect(!m.asked)
    #expect(m.seen.ends.isEmpty)
    #expect(m.listening)

    await m.linkOpens()
    #expect(m.relayAsked.count == 2)
    terminal.close()
    await m.relayAnswers(ok: true)
    #expect(!m.asked)
}
