import Foundation
import Testing

@testable import IsbellKit

private func call(_ id: UInt64, _ m: String = "isbell.file.read") -> Frame {
    Frame(header: .call(id: id, m: m, p: .null, route: Route(mid: "m")))
}

@MainActor
private final class Sent {
    var ids: [UInt64] = []
    var failed: Set<UInt64> = []
    lazy var pacer = Pacer({ [unowned self] frame in
        switch frame.header {
        case .call(let id, _, _, _), .data(let id, _, _, _, _, _): ids.append(id)
        default: Issue.record("an unexpected frame")
        }
    }, wanted: { [unowned self] in !failed.contains($0) })
}

@MainActor
@Test func callsPastWhatTheRelayTakesWaitWhileKeysTerminalsAndLinksDoNot() async {
    let sent = Sent()
    for id in 0..<90 { sent.pacer.send(call(UInt64(id))) }
    #expect(sent.ids == Array(0..<80))
    sent.pacer.send(Frame(header: .data(id: 100, k: .input, full: nil, cols: nil, rows: nil, route: Route(mid: "m"))))
    sent.pacer.send(call(101, "isbell.terminal"))
    sent.pacer.send(call(102, "isbell.rtc.offer"))
    #expect(sent.ids.suffix(3) == [100, 101, 102])
    _ = await pause(.milliseconds(800))
    #expect(sent.ids.suffix(10) == Array(80..<90))
}

@MainActor
@Test func aNewConnectionStartsWithoutTheCallsOfTheOneBefore() async {
    let sent = Sent()
    for id in 0..<90 { sent.pacer.send(call(UInt64(id))) }
    sent.pacer.reset()
    sent.pacer.send(call(200))
    _ = await pause(.milliseconds(300))
    #expect(sent.ids == Array(0..<80) + [200])
}

@MainActor
@Test func aCallThatFailedWhileItWaitedIsNeverSent() async {
    let sent = Sent()
    for id in 0..<90 { sent.pacer.send(call(UInt64(id))) }
    sent.failed = Set(0..<89)
    _ = await pause(.milliseconds(300))
    #expect(sent.ids == Array(0..<80) + [89])
}

@MainActor
@Test func aCallWaitsUntilItIsAnsweredOrFails() async {
    let router = Router(routed: true) { _ in }
    let calls = ["a", "b"].map { mid in Task { try await router.call(mid, "x", .null, timeout: .seconds(5)) } }
    _ = await pause(.milliseconds(50))
    #expect(router.waits(1) && router.waits(2))
    router.handle(Frame(header: .res(id: 1, ok: true, r: .null, e: nil, route: Route())))
    router.fail(code: "machine_offline", msg: "gone") { _ in true }
    #expect(!router.waits(1) && !router.waits(2))
    for call in calls { _ = await call.result }
}
