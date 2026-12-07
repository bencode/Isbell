import Testing

@testable import IsbellKit

@Test func aListeningSaysReadySentencesAndErrors() {
    #expect(heardOf(#"{"type":"ready"}"#) == .ready)
    #expect(heardOf(#"{"type":"sentence","id":1,"text":"好的","final":false}"#)
        == .sentence(id: 1, text: "好的", final: false))
    #expect(heardOf(#"{"type":"sentence","id":2,"text":"好的。","final":true}"#)
        == .sentence(id: 2, text: "好的。", final: true))
    #expect(heardOf(#"{"type":"error","message":"recognition closed (1006)"}"#) == .error("recognition closed (1006)"))
}

@Test func whatIsNotAListeningsMessageIsNothing() {
    #expect(heardOf("nope") == nil)
    #expect(heardOf(#"{"type":"later"}"#) == nil)
    #expect(heardOf(#"{"type":"sentence","id":1}"#) == nil)
}

@Test func aSentenceThatEndsReplacesWhatWasHeardOfIt() {
    var hearing = Hearing()
    hearing.take(id: 1, text: "好的我看", final: false)
    hearing.take(id: 1, text: "好的，我看了一下。", final: true)
    #expect(hearing.text == "好的，我看了一下。")
}

@Test func sentencesAreSaidInOrderAndThoseNotEndedAreStillForming() {
    var hearing = Hearing()
    hearing.take(id: 2, text: "提个 PR 吧", final: false)
    hearing.take(id: 1, text: "测试过了，", final: true)
    #expect(hearing.text == "测试过了，提个 PR 吧")
    #expect(hearing.settled == "测试过了，")
    #expect(hearing.forming == "提个 PR 吧")
}

@Test func sentencesOfASpacedLanguageAreSpaced() {
    var hearing = Hearing()
    hearing.take(id: 1, text: "Looks good.", final: true)
    hearing.take(id: 2, text: "Open the PR.", final: true)
    #expect(hearing.text == "Looks good. Open the PR.")
}

@Test func nothingHeardIsEmpty() {
    var hearing = Hearing()
    #expect(hearing.isEmpty)
    hearing.take(id: 1, text: "", final: false)
    #expect(hearing.isEmpty)
    hearing.take(id: 1, text: "嗯", final: false)
    #expect(!hearing.isEmpty)
}
