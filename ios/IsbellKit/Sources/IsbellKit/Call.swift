// Calls with an agent: what is said streams to the speech service's /v1/listen and comes back as
// sentences while it is said (isbell-voice's README has the contract). One listening is one socket.
// Reached over plain HTTPS with a person's token, not through the relay.

import Foundation
import os

/// What a listening says.
public enum Heard: Equatable, Sendable {
    /// Recognition has started: audio may go.
    case ready
    /// A sentence as heard so far, or, `final`, as it ended.
    case sentence(id: Int, text: String, final: Bool)
    case error(String)
}

private struct Told: Decodable {
    let type: String
    let id: Int?
    let text: String?
    let final: Bool?
    let message: String?
}

/// What a listening's message says; nothing for what is not one.
public func heardOf(_ text: String) -> Heard? {
    guard let told = try? JSONDecoder().decode(Told.self, from: Data(text.utf8)) else { return nil }
    switch told.type {
    case "ready": return .ready
    case "sentence":
        guard let id = told.id, let text = told.text else { return nil }
        return .sentence(id: id, text: text, final: told.final ?? false)
    case "error": return .error(told.message ?? "")
    default: return nil
    }
}

/// The sentences of one listening, each as last heard: a sentence that ends replaces what was heard
/// of it so far.
public struct Hearing: Equatable, Sendable {
    private struct Sentence: Equatable, Sendable {
        var text: String
        var final: Bool
    }

    private var sentences: [Int: Sentence] = [:]

    public init() {}

    public mutating func take(id: Int, text: String, final: Bool) {
        sentences[id] = Sentence(text: text, final: final)
    }

    public var isEmpty: Bool { text.isEmpty }
    /// All that was heard, in the order it was said.
    public var text: String { joined { _ in true } }
    /// The sentences that ended.
    public var settled: String { joined(\.final) }
    /// What is still being said.
    public var forming: String { joined { !$0.final } }

    /// A space goes only between words of a spaced language.
    private func joined(_ taking: (Sentence) -> Bool) -> String {
        sentences.keys.sorted().compactMap { sentences[$0] }.filter { taking($0) && !$0.text.isEmpty }
            .reduce("") { said, next in
                guard let last = said.last, let first = next.text.first else { return said + next.text }
                return said + (last.isASCII && first.isASCII ? " " : "") + next.text
            }
    }
}

public enum CallLinkError: Error, Equatable {
    /// The service does not know the token.
    case unknownToken
    case failed(String)
}

/// One listening: a socket to `base/v1/listen`, opened with `token`. Audio goes after `ready`.
public final class ListenLink: Sendable {
    private let task: URLSessionWebSocketTask

    public init(base: URL, token: String) {
        var request = URLRequest(url: listenURL(base))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        task = URLSession.shared.webSocketTask(with: request)
        task.resume()
    }

    /// What it says next; nothing once the service has closed it.
    public func next() async throws(CallLinkError) -> Heard? {
        while true {
            let message: URLSessionWebSocketTask.Message
            do {
                message = try await task.receive()
            } catch {
                if task.closeCode != .invalid { return nil }
                if (task.response as? HTTPURLResponse)?.statusCode == 401 { throw .unknownToken }
                throw .failed(error.localizedDescription)
            }
            // Anything else is from a newer service, and skipped.
            if case .string(let text) = message, let heard = heardOf(text) { return heard }
        }
    }

    /// 16 kHz 16-bit little-endian mono PCM.
    public func send(pcm: Data) {
        task.send(.data(pcm)) { error in
            // A failed send drops the socket, which `next` then hears about.
            if let error { logger.warning("could not send audio: \(error.localizedDescription)") }
        }
    }

    /// Done speaking: the last sentences come, then the service closes it.
    public func finish() {
        task.send(.string(#"{"type":"finish"}"#)) { error in
            if let error { logger.warning("could not finish a listening: \(error.localizedDescription)") }
        }
    }

    public func close() {
        task.cancel(with: .normalClosure, reason: nil)
    }
}

private func listenURL(_ base: URL) -> URL {
    var parts = URLComponents(url: base.appending(path: "v1/listen"), resolvingAgainstBaseURL: false)
    parts?.scheme = base.scheme == "http" ? "ws" : "wss"
    return parts?.url ?? base
}

/// Whether the service knows `token`: a listening is opened and closed as soon as it is ready, with
/// no audio sent.
public func checkCallToken(base: URL, token: String) async throws(CallLinkError) -> Bool {
    let link = ListenLink(base: base, token: token)
    defer { link.close() }
    do throws(CallLinkError) {
        switch try await link.next() {
        case .ready: return true
        case .error(let message): throw CallLinkError.failed(message)
        case .sentence, nil: throw CallLinkError.failed("the service closed the listening")
        }
    } catch .unknownToken {
        return false
    }
}

/// What the agent is told as a call begins and ends, so that it speaks while the call lasts.
public enum CallTag {
    public static let start =
        "[voice call] We are talking by voice now: reply in a few short spoken sentences, fit to be read aloud; no code, paths or tables."
    public static let end = "[voice call ended] Back to text: reply as usual."
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "call")
