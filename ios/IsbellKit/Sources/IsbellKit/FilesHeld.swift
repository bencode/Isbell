// Which files a machine has, asked a directory at a time, for the paths an agent names that are links
// only where the file is there. Asked as such a path shows. As web/src/core/files-held.ts.

import Observation
import os

@MainActor
public final class FilesHeld {
    /// A directory asked for within this long is not asked for again.
    private static let askAgain: Duration = .seconds(10)

    /// One a view reads draws it again as more is known of that directory, and of no other.
    @Observable
    final class Directory {
        /// nil while not known.
        fileprivate(set) var files: Set<String>?
        /// It has more than the listing gave, so a file not in `files` may still be there.
        fileprivate(set) var cut = false
        @ObservationIgnored fileprivate var asked: ContinuousClock.Instant?
    }

    private struct At: Hashable {
        let mid: String
        let dir: String
    }

    private let call: Caller
    private var directories: [At: Directory] = [:]

    public init(_ call: @escaping Caller) { self.call = call }

    /// Whether machine `mid` has the file; nil while that is not known.
    public func holds(_ mid: String, _ place: Place) -> Bool? {
        let directory = directory(mid, place.dir)
        return directory.files.map { $0.contains(place.name) || directory.cut }
    }

    /// Asks machine `mid` which files `dir` has. That it cannot be known leaves what was known, or
    /// counts as having none.
    public func ask(_ mid: String, _ dir: String) {
        let directory = directory(mid, dir)
        if let asked = directory.asked, .now - asked < Self.askAgain { return }
        directory.asked = .now
        Task {
            do throws(CallError) {
                let listing = try await listDir(call, mid: mid, path: dir)
                settle(directory, Set(listing.entries.filter { $0.kind == .file }.map(\.name)), cut: listing.truncated)
            } catch {
                let missing = ["not_found", "not_a_directory"].contains(error.code)
                if !missing { logger.warning("could not list \(dir): \(error.msg)") }
                if missing || directory.files == nil { settle(directory, [], cut: false) }
            }
        }
    }

    private func settle(_ directory: Directory, _ files: Set<String>, cut: Bool) {
        // The same again draws nothing again.
        if directory.files != files { directory.files = files }
        if directory.cut != cut { directory.cut = cut }
    }

    private func directory(_ mid: String, _ dir: String) -> Directory {
        let at = At(mid: mid, dir: dir)
        if let known = directories[at] { return known }
        let directory = Directory()
        directories[at] = directory
        return directory
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "files-held")
