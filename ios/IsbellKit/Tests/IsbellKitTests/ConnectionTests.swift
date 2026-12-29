// The relay connection against a relay on this machine: coming back to the front, dials that fail or
// hang, and how it waits between them.

import Foundation
import Network
import Testing

@testable import IsbellKit

/// A relay that takes any key, and does to each connection in turn what the test says, `serve` after.
@MainActor
private final class FakeRelay {
    enum Way { case serve, hang, refuse }

    private let listener: NWListener
    private var ways: [Way]
    private var open: [NWConnection] = []
    private var authed: Set<ObjectIdentifier> = []
    private var refused: Set<ObjectIdentifier> = []
    /// Calls that came before the key, for which it cuts the connection, as the relay does.
    private(set) var early = 0
    /// When each connection came.
    private(set) var dials: [ContinuousClock.Instant] = []
    var url: URL { URL(string: "ws://127.0.0.1:\(listener.port!.rawValue)")! }

    init(_ ways: [Way] = []) async throws {
        self.ways = ways
        let web = NWProtocolWebSocket.Options()
        web.autoReplyPing = true
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        params.defaultProtocolStack.applicationProtocols.insert(web, at: 0)
        listener = try NWListener(using: params)
        listener.newConnectionHandler = { [weak self] connection in
            MainActor.assumeIsolated { self?.took(connection) }
        }
        listener.start(queue: .main)
        while listener.port == nil || listener.port == .any { _ = await pause(.milliseconds(5)) }
    }

    private func took(_ connection: NWConnection) {
        dials.append(.now)
        let way = ways.isEmpty ? .serve : ways.removeFirst()
        // Kept, or it would be closed: one never started takes the dial and does not answer it.
        open.append(connection)
        if way == .hang { return }
        if way == .refuse { refused.insert(ObjectIdentifier(connection)) }
        connection.stateUpdateHandler = { [weak self] state in
            guard case .ready = state else { return }
            MainActor.assumeIsolated {
                guard let self else { return }
                self.send(connection, #"{"t":"challenge","nonce":"n","origin":"\#(originOf(self.url)!)"}"#)
                self.receive(connection)
            }
        }
        connection.start(queue: .main)
    }

    private func receive(_ connection: NWConnection) {
        connection.receiveMessage { [weak self] data, context, _, error in
            MainActor.assumeIsolated {
                guard let self, error == nil, context != nil else { return }
                self.answer(connection, data ?? Data())
                self.receive(connection)
            }
        }
    }

    private func answer(_ connection: NWConnection, _ data: Data) {
        guard let frame = try? decode(.text(String(decoding: data, as: UTF8.self))) else { return }
        switch frame.header {
        case .auth where refused.contains(ObjectIdentifier(connection)):
            let close = NWProtocolWebSocket.Metadata(opcode: .close)
            close.closeCode = .privateCode(4003)
            connection.send(content: nil, contentContext: .init(identifier: "close", metadata: [close]), completion: .idempotent)
        case .auth:
            authed.insert(ObjectIdentifier(connection))
            send(connection, #"{"t":"snapshot","machines":[]}"#)
        case .call(let id, _, _, _):
            guard authed.contains(ObjectIdentifier(connection)) else {
                early += 1
                return connection.forceCancel()
            }
            send(connection, #"{"t":"res","id":\#(id),"ok":true,"r":{},"mid":"m"}"#)
        default: break
        }
    }

    private func send(_ connection: NWConnection, _ text: String) {
        let context = NWConnection.ContentContext(identifier: "frame", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
        connection.send(content: Data(text.utf8), contentContext: context, completion: .contentProcessed { _ in })
    }

    /// Cuts every connection there is.
    func cut() {
        open.forEach { $0.forceCancel() }
        open = []
    }

    func stop() {
        cut()
        listener.cancel()
    }
}

private let identity = try! parseKey("isbk1-aaaqeayeaudaocajbifqydiob67ek")

@MainActor
private func connect(_ relay: FakeRelay, dialLimit: Duration = .seconds(10)) -> RelayConnection {
    RelayConnection(url: relay.url, identity: identity, dialLimit: dialLimit) { _ in }
}

@MainActor
private func until(_ limit: Duration = .seconds(8), _ holds: () -> Bool) async -> Bool {
    let end = ContinuousClock.now + limit
    while !holds() {
        if ContinuousClock.now > end { return false }
        _ = await pause(.milliseconds(5))
    }
    return true
}

@MainActor @Test func aRedialCarriesCallsAtOnce() async throws {
    let relay = try await FakeRelay()
    let connection = connect(relay)
    #expect(await until { connection.live })
    let start = ContinuousClock.now
    connection.redial()
    _ = try await connection.call("m", "x", .object([:]), timeout: .seconds(5))
    #expect(ContinuousClock.now - start < .seconds(1))
    #expect(relay.dials.count == 2)
    connection.close()
    relay.stop()
}

@MainActor @Test func aSocketThatAnswersItsPingIsKept() async throws {
    let relay = try await FakeRelay()
    let connection = connect(relay)
    #expect(await until { connection.live })
    connection.probe()
    _ = await pause(.milliseconds(2_300))
    #expect(connection.live)
    #expect(relay.dials.count == 1)
    connection.close()
    relay.stop()
}

@MainActor @Test func aDialUnderWayIsLeftByAProbeAndReplacedByARedial() async throws {
    let relay = try await FakeRelay([.hang])
    let connection = connect(relay)
    #expect(await until { relay.dials.count == 1 })
    // As at start, when the app comes to the front while it dials.
    connection.probe()
    _ = await pause(.milliseconds(200))
    #expect(relay.dials.count == 1)
    connection.redial()
    #expect(await until(.seconds(1)) { connection.live })
    #expect(relay.dials.count == 2)
    connection.close()
    relay.stop()
}

@MainActor @Test func aDialThatHangsIsGivenUp() async throws {
    let relay = try await FakeRelay([.hang])
    let connection = connect(relay, dialLimit: .milliseconds(300))
    // Given up, then a second's wait before the next.
    #expect(await until(.seconds(3)) { connection.live })
    #expect(relay.dials.count == 2)
    // The limit of the dial that opened does not close it.
    _ = await pause(.milliseconds(500))
    #expect(connection.live)
    #expect(relay.dials.count == 2)
    connection.close()
    relay.stop()
}

@MainActor @Test func aRedialTakesTheRetrysPlace() async throws {
    let relay = try await FakeRelay()
    let connection = connect(relay)
    #expect(await until { connection.live })
    relay.cut()
    #expect(await until { !connection.live })
    connection.redial()
    _ = await pause(.milliseconds(1_500))
    #expect(connection.live)
    #expect(relay.dials.count == 2)
    connection.close()
    relay.stop()
}

@MainActor @Test func anAnswerToAPingOfASocketReplacedLetsNoCallGo() async throws {
    let relay = try await FakeRelay()
    let connection = connect(relay)
    #expect(await until { connection.live })
    connection.probe()
    let call = Task { try await connection.call("m", "x", .object([:]), timeout: .seconds(5)) }
    await Task.yield()
    connection.redial()
    _ = try await call.value
    #expect(relay.early == 0)
    connection.close()
    relay.stop()
}

@MainActor @Test func aCallLetGoAsTheSocketIsReplacedWaitsForTheNext() async throws {
    let relay = try await FakeRelay()
    var connection: RelayConnection!
    var opened = 0
    connection = RelayConnection(url: relay.url, identity: identity) { event in
        guard case .status(.open) = event else { return }
        opened += 1
        // The call was let go already, and has not run yet.
        if opened == 1 { connection.redial() }
    }
    let answer = try? await connection.call("m", "x", .object([:]), timeout: .seconds(5))
    #expect(relay.early == 0)
    #expect(answer != nil)
    #expect(relay.dials.count == 2)
    connection.close()
    relay.stop()
}

@MainActor @Test func aRefusalIsDialedAgainLikeAnyDrop() async throws {
    let relay = try await FakeRelay([.refuse])
    let connection = connect(relay)
    #expect(await until(.seconds(3)) { connection.live })
    try #require(relay.dials.count == 2)
    let wait = relay.dials[1] - relay.dials[0]
    #expect(wait > .milliseconds(900))
    _ = try await connection.call("m", "x", .object([:]), timeout: .seconds(5))
    connection.close()
    relay.stop()
}

@MainActor @Test func aRedialForgetsTheFailuresBefore() async throws {
    let relay = try await FakeRelay(Array(repeating: .hang, count: 4))
    let connection = connect(relay, dialLimit: .milliseconds(100))
    // Two failed, the third dial 2 s after the second: the wait would be 4 s next.
    #expect(await until { relay.dials.count == 3 })
    connection.redial()
    #expect(await until { connection.live })
    #expect(relay.dials.count == 5)
    // The one redialed fails too, and the next comes after a second, as after a first failure.
    let wait = relay.dials[4] - relay.dials[3]
    #expect(wait > .milliseconds(900) && wait < .milliseconds(1_900))
    connection.close()
    relay.stop()
}

@Test func theProcessStartedAMomentAgo() throws {
    let ms = try #require(msSinceLaunch())
    #expect(ms > 0 && ms < 600_000)
}
