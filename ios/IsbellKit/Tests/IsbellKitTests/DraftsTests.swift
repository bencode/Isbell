import Foundation
import Testing

@testable import IsbellKit

@Test func aDraftUnusedForAMonthIsNotKept() throws {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let day: TimeInterval = 24 * 60 * 60
    let file = SavedDraft.File(name: "a.png", size: 9, path: "/tmp/a.png")
    let recent = SavedDraft(text: "to Hertz", files: [file], at: now - 29 * day)
    let old = SavedDraft(text: "to Gauss", files: [], at: now - 31 * day)
    let read = try JSONDecoder().decode([String: SavedDraft].self, from: JSONEncoder().encode(["m/w1:p1": recent, "m/w2:p1": old]))
    #expect(withoutOld(read, now: now) == ["m/w1:p1": recent])
}

@Test func failedSendTextRestoresWithoutOverwritingNewText() {
    #expect(restoredDraftText(sent: "first", current: "") == "first")
    #expect(restoredDraftText(sent: "first\n", current: "") == "first\n")
    #expect(restoredDraftText(sent: "first", current: "second") == "first\nsecond")
    #expect(restoredDraftText(sent: "first  \n", current: "second") == "first\nsecond")
    #expect(restoredDraftText(sent: "line1  \nline2  \n\n", current: "next") == "line1  \nline2\nnext")
    #expect(restoredDraftText(sent: "", current: "second") == "second")
    #expect(restoredDraftText(sent: "   ", current: "second") == "second")
    #expect(restoredDraftText(sent: "first", current: "   ") == "first")
}

@Test func failedSendItemsRestoreAheadOfNewItemsWithoutDuplicates() {
    struct Stub: Identifiable, Equatable {
        let id: Int
        let name: String
    }
    let a = Stub(id: 1, name: "a.png")
    let b = Stub(id: 2, name: "b.png")
    let c = Stub(id: 3, name: "c.png")
    #expect(restoredDraftItems(sent: [a], current: []) == [a])
    #expect(restoredDraftItems(sent: [a], current: [b]) == [a, b])
    #expect(restoredDraftItems(sent: [a, c], current: [b, a]) == [c, b, a])
    #expect(restoredDraftItems(sent: [] as [Stub], current: [b]) == [b])
}
