import Foundation
import Testing

@testable import IsbellKit

// Samples from web/src/model/messages.test.ts.

@Test func theMessagesAreReadAsTheCLIWritesThemWithNoRepliesAsNone() {
    let text = #"""
    {"version":1,"last":2,"messages":[
      {"id":2,"time":5,"kind":"ask","title":"Open a PR?","task":9,"link":"session:pi:a",
       "from":{"agent":"pi","session":"a","pane":"w1:p1","role":"高斯","dir":"/w"},
       "replies":[{"time":6,"text":"Yes","role":"达芬奇"}],
       "choices":[{"label":"Open PR","prompt":"Create PR"}]},
      {"id":1,"time":3,"kind":"info","text":"Backed up"}]}
    """#
    let book = parseMessages(text)
    #expect(book?.messages.map { [$0.id, Int64($0.replies.count)] } == [[2, 1], [1, 0]])
    #expect(book?.messages.first?.from?.role == "高斯")
    #expect(book?.messages.first?.choices == [Choice(label: "Open PR", prompt: "Create PR")])
    #expect(book?.messages.last?.choices == [])
    let refused = [
        "{",
        #"{"version":2,"messages":[]}"#,
        #"{"version":1,"messages":[{"id":1,"time":1,"kind":"urgent","title":"x"}]}"#,
        #"{"version":1,"messages":[{"id":1,"time":1,"kind":"info","replies":[{"time":2}]}]}"#,
    ]
    #expect(refused.allSatisfy { parseMessages($0) == nil })
}

private func message(_ id: Int64, _ time: Int64, replies: [Int64] = []) -> MessageEntry {
    MessageEntry(id: id, time: time, kind: .info, replies: replies.map { MessageReply(time: $0, text: "r") })
}

@Test func theMessagesOfEveryMachineTheLatestActiveFirstAReplyBringsOneUp() {
    let posted = feed([
        (mid: "a", book: Messages(messages: [message(3, 30), message(1, 10, replies: [40])])),
        (mid: "b", book: Messages(messages: [message(2, 20)])),
    ])
    #expect(posted.map(\.id) == ["a/M1", "a/M3", "b/M2"])
}

@Test func aLinkIsASessionAFileOrAProject() {
    #expect(parseLink("session:pi:01a1-ba21") == .session(agent: "pi", id: "01a1-ba21"))
    #expect(parseLink("session:codex:a:b") == .session(agent: "codex", id: "a:b"))
    #expect(parseLink("file:/w/notes.md") == .file("/w/notes.md"))
    #expect(parseLink("project:/w") == .project("/w"))
    #expect(["file:notes.md", "session:pi", "https://example.com"].allSatisfy { parseLink($0) == nil })
}

@Test(arguments: [
    ("Go on", "[isbell message: M12] Go on"), ("one\ntwo", "[isbell message: M12] one\ntwo"), ("1/2 of it", "[isbell message: M12] 1/2 of it"),
    ("", "[isbell message: M12]"), ("/clear", "/clear"), ("!ls", "!ls"),
])
func wordsInAnswerToAMessageGoAfterItsName(words: String, told: String) {
    #expect(aboutMessage(12, words) == told)
}
