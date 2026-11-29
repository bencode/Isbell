import Foundation
import Testing

@testable import IsbellKit

// The sample of web/src/model/share.test.ts: a link the App gives opens as one the web gives.

@Test func aShareLinkCarriesItsFileAsTheWebDoesWhateverItsNames() {
    let url = shareURL(origin: URL(string: "https://isbell.fmap.dev")!, key: "isbk1-abc", entry: "priv/design 2/首页 #1.html")
    #expect(url?.absoluteString == "https://isbell.fmap.dev/share#isbk1-abc/priv/design%202/%E9%A6%96%E9%A1%B5%20%231.html")
}

@Test func aMachineSaysWhatItSharesOrNothingWhenItCannot() {
    func state(_ extra: [String: JSON]) -> JSON {
        let base: [String: JSON] = [
            "machine": .object([
                "id": .string("m"), "name": .string("m"), "hostname": .string("m.local"),
                "os": .string("macos"), "version": .string("0.11.1"),
            ]),
            "boot": .int(1), "rev": .int(1),
            "herdr": .object(["status": .string("ready")]),
            "caps": .object(["methods": .array([.string("isbell.share.start")]), "agentKinds": .array([])]),
            "agents": .array([]),
        ]
        return .object(base.merging(extra) { _, new in new })
    }
    let shared = MachineState.read(state(["shares": .array([
        .object(["id": .string("s1"), "path": .string("/w/a.html"), "expiresAt": .int(9)]),
    ])]))
    #expect(shared?.shares == [FileShare(id: "s1", path: "/w/a.html", expiresAt: 9)])
    #expect(shared.map(canShare) == true)
    #expect(MachineState.read(state([:])).map { $0.shares == nil } == true)
}
