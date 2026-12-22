// A reply written and not sent, as kept between launches. As web/src/core/drafts.ts.

import Foundation

public struct SavedDraft: Codable, Equatable, Sendable {
    /// A file that is on the machine.
    public struct File: Codable, Equatable, Sendable {
        public var name: String
        public var size: Int
        public var path: String

        public init(name: String, size: Int, path: String) {
            self.name = name
            self.size = size
            self.path = path
        }
    }

    public var text: String
    public var files: [File]
    /// When it was last written in.
    public var at: Date

    public init(text: String, files: [File], at: Date) {
        self.text = text
        self.files = files
        self.at = at
    }
}

/// How long a draft is kept unused: its pane is most likely gone, and its files with it.
private let keepFor: TimeInterval = 30 * 24 * 60 * 60

/// `drafts` without those left unused for long.
public func withoutOld(_ drafts: [String: SavedDraft], now: Date) -> [String: SavedDraft] {
    drafts.filter { now.timeIntervalSince($0.value.at) <= keepFor }
}
