import Testing

@testable import IsbellKit

/// A machine with one directory, `/d`, counting what it is asked.
@MainActor
private final class FakeMachine {
    var asked: [String] = []
    var answer: Result<JSON, CallError>

    init(_ answer: Result<JSON, CallError>) { self.answer = answer }

    lazy var held = FilesHeld { [unowned self] _, _, p, _ async throws(CallError) in
        asked.append(p["path"]?.string ?? "")
        return try answer.get()
    }

    func holds(_ name: String) -> Bool? {
        held.holds("m", Place(dir: "/d", name: name, to: Mention(text: name, to: .outside(path: "/d/\(name)"))))
    }

    func ask() async throws {
        held.ask("m", "/d")
        for _ in 0..<200 where holds("") == nil { try await Task.sleep(for: .milliseconds(5)) }
    }
}

private func listing(cut: Bool = false) -> JSON {
    .object(["entries": .array([.object(["name": .string("a.md"), "kind": .string("file")]),
                                .object(["name": .string("src"), "kind": .string("dir")])]),
             "total": .int(2), "truncated": .bool(cut)])
}

@MainActor @Test func aDirectoryIsAskedOnceForWhatItHolds() async throws {
    let machine = FakeMachine(.success(listing()))
    #expect(machine.holds("a.md") == nil)
    #expect(machine.asked.isEmpty)
    try await machine.ask()
    machine.held.ask("m", "/d")
    #expect(machine.asked == ["/d"])
    #expect(machine.holds("a.md") == true)
    #expect(machine.holds("src") == false)
    #expect(machine.holds("b.md") == false)
}

@MainActor @Test func aListingCutMayHoldTheRest() async throws {
    let machine = FakeMachine(.success(listing(cut: true)))
    try await machine.ask()
    #expect(machine.holds("b.md") == true)
}

@MainActor @Test func aDirectoryThatCannotBeReadHoldsNothing() async throws {
    let machine = FakeMachine(.failure(CallError(code: "permission_denied", msg: "no")))
    try await machine.ask()
    #expect(machine.holds("a.md") == false)
}
