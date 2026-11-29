// Sharing a file by link: the gateway starts, gives the link of, and stops a share, and the link
// opens the file in a browser, from a space of the share's own. As web/src/model/share.ts and
// web/src/features/files/share-button.tsx.

import Foundation

private let hourMs: Int64 = 60 * 60 * 1000
private let shareTimeout: Duration = .seconds(15)

/// How long a share's link lasts from when it is started, or changed.
public enum ShareLasts: String, CaseIterable, Sendable {
    case hour = "1h", day = "1d", week = "7d"

    public static let `default` = ShareLasts.day

    public var ms: Int64 {
        switch self {
        case .hour: hourMs
        case .day: 24 * hourMs
        case .week: 7 * 24 * hourMs
        }
    }
}

/// What starting a share, or asking for its link, answers.
public struct ShareStarted: Sendable, Equatable, Decodable {
    public var id: String
    /// The share's own space.
    public var key: String
    /// The file, from the root its readers read under.
    public var entry: String
    /// Milliseconds on the gateway's clock.
    public var expiresAt: UInt64
}

// What encodeURIComponent leaves as it is.
private let uriComponent = CharacterSet(charactersIn:
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

/// The link that opens a share: `<origin>/share#<key>/<entry>`, all of it after the #, so none of it
/// reaches a server; nil for a key no link can carry.
public func shareURL(origin: URL, key: String, entry: String) -> URL? {
    let parts = entry.split(separator: "/", omittingEmptySubsequences: false)
        .map { $0.addingPercentEncoding(withAllowedCharacters: uriComponent) ?? String($0) }
    return URL(string: "\(origin.absoluteString)/share#\(key)/\(parts.joined(separator: "/"))")
}

/// Whether the machine can share its files by link.
public func canShare(_ state: MachineState) -> Bool { state.caps.methods.contains("isbell.share.start") }

/// Shares the file at `path`, read under `root`, for `lasts` from now; one shared already keeps its
/// link and lasts that from now instead.
public func startShare(_ call: Caller, mid: String, path: String, root: String,
                       lasts: ShareLasts) async throws(CallError) -> ShareStarted {
    let result = try await call(mid, "isbell.share.start", .object([
        "path": .string(path), "root": .string(root), "lastsMs": .int(lasts.ms),
    ]), shareTimeout)
    return try started(result)
}

/// The link of share `id`, which the relay keeps rather than the machine's state.
public func shareLink(_ call: Caller, mid: String, id: String) async throws(CallError) -> ShareStarted {
    try started(try await call(mid, "isbell.share.link", .object(["id": .string(id)]), shareTimeout))
}

/// Ends share `id`: its link stops working at once.
public func stopShare(_ call: Caller, mid: String, id: String) async throws(CallError) {
    _ = try await call(mid, "isbell.share.stop", .object(["id": .string(id)]), shareTimeout)
}

private func started(_ result: JSON) throws(CallError) -> ShareStarted {
    do {
        return try JSONDecoder().decode(ShareStarted.self, from: Data(jsonText(result).utf8))
    } catch {
        throw CallError(code: "bad_response", msg: "unreadable share: \(error)")
    }
}
