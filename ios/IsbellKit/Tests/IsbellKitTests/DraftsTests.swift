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
