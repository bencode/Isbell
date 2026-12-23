import Foundation
import Testing

@testable import IsbellKit

/// A machine that sends `file` as far as it is given credit, and what it sent in all.
@MainActor
private final class Machine {
    let file: Data
    private(set) var sent = 0
    private var at: [UInt64: Int] = [:]
    private var router: Router?

    init(file: Data) {
        self.file = file
        router = Router(routed: true) { [weak self] frame in
            Task { self?.take(frame) }
        }
    }

    func open(_ mid: String, _ m: String, _ p: JSON, _ timeout: Duration, _ events: StreamEvents)
        async throws(CallError) -> (result: JSON, stream: RpcStream)
    {
        try await router!.open(mid, m, p, timeout: timeout, events: events)
    }

    private func take(_ frame: Frame) {
        switch frame.header {
        case .call(let id, _, let p, let route):
            let start = p["tail"]?.uint.map { max(0, file.count - Int($0)) } ?? p["offset"]?.uint.map(Int.init) ?? 0
            at[id] = start
            let r = JSON.object(["size": .int(Int64(file.count)), "offset": .int(Int64(start))])
            router?.handle(Frame(header: .res(id: id, ok: true, r: r, e: nil, route: route)))
        case .credit(let id, var n, let route):
            while n > 0, let from = at[id], from < file.count {
                let chunk = file[from ..< min(from + min(Int(n), maxChunk), file.count)]
                n -= UInt64(chunk.count)
                at[id] = from + chunk.count
                sent += chunk.count
                router?.handle(Frame(header: .data(id: id, k: .chunk, full: nil, cols: nil, rows: nil, route: route), body: Data(chunk)))
            }
            if n > 0, at.removeValue(forKey: id) != nil { router?.handle(Frame(header: .end(id: id, e: nil, route: route))) }
        case .end(let id, _, _): at[id] = nil
        default: break
        }
    }
}

/// Claude's record of one question and all that was said to it, 3 MB of it.
private let longTurn: Data = {
    let asked = #"{"type":"user","uuid":"a0","message":{"content":"go"}}"#
    let text = String(repeating: "x", count: 10_000)
    let said = (1...300).map { i in
        #"{"type":"assistant","uuid":"a\#(i)","parentUuid":"a\#(i - 1)","message":{"id":"m\#(i)","content":[{"type":"text","text":"\#(text)"}]}}"#
    }
    return Data(([asked] + said).map { $0 + "\n" }.joined().utf8)
}()

@MainActor
@Test func theEndOfARecordShowsBeforeMoreIsReadAndNoMoreIsSentThanRead() async throws {
    let machine = Machine(file: longTurn)
    var shown: [(part: RecordPart, sent: Int)] = []
    let read = try await readLast(machine.open, mid: "m", path: "/r", kind: "claude") { part, _ in
        shown.append((part, machine.sent))
        return true
    }
    #expect(read)
    #expect(shown.map(\.sent) == [128 << 10, 256 << 10, 512 << 10, 1 << 20])
    #expect(shown.map { longTurn.count - $0.part.start } == shown.map(\.sent))
    // As "Show earlier turns" reads on.
    let part = try await readBefore(machine.open, mid: "m", path: "/r", try #require(shown.last).part)
    #expect(longTurn.count - part.start == 2 << 20)
    #expect(machine.sent == 2 << 20)
}
