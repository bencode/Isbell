import Foundation
import Testing

@testable import IsbellKit

private func call(_ id: UInt64, _ m: String = "isbell.file.read") -> Frame {
    Frame(header: .call(id: id, m: m, p: .null, route: Route(mid: "m")))
}

@MainActor
private final class Sent {
    var ids: [UInt64] = []
    lazy var pacer = Pacer { [unowned self] frame in
        switch frame.header {
        case .call(let id, _, _, _), .data(let id, _, _, _, _, _): ids.append(id)
        default: Issue.record("an unexpected frame")
        }
    }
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
