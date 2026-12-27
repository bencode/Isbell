// The connection's timeline: when the app came to the front, what became of the relay socket, and how
// long each step took. It is copied out of the app and handed to others, so a line holds times,
// counts and error codes only: never a key, an address, a machine's name, a path or what was said.

import Foundation
import OSLog

private let subsystem = "dev.fmap.isbell"
private let category = "link"
private let logger = Logger(subsystem: subsystem, category: category)

/// Adds a line to the timeline. Notices are kept by the system, which drops lesser ones first.
public func linkNote(_ line: String) {
    logger.notice("\(line, privacy: .public)")
}

/// The timeline since the app started, oldest first. Reading can take seconds, off the main actor.
@concurrent
public func linkLines() async throws -> [String] {
    let store = try OSLogStore(scope: .currentProcessIdentifier)
    let wanted = NSPredicate(format: "subsystem == %@ AND category == %@", subsystem, category)
    let time = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    return try store.getEntries(matching: wanted).map { "\($0.date.formatted(time)) \($0.composedMessage)" }
}

/// Whole milliseconds since `start`.
func msSince(_ start: ContinuousClock.Instant) -> Int { Int((ContinuousClock.now - start) / .milliseconds(1)) }

/// Whole milliseconds since the system started this process, which is before any code of the app runs:
/// long before the app is opened when iOS started it ahead of that. Nil when the system does not say.
func msSinceLaunch() -> Int? {
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    guard sysctl(&name, UInt32(name.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }
    let began = info.kp_proc.p_starttime
    let seconds = Date.now.timeIntervalSince1970 - Double(began.tv_sec) - Double(began.tv_usec) / 1e6
    return Int(seconds * 1000)
}

/// An error by its code alone: its description may name the address.
func codeOf(_ error: any Error) -> String {
    if let error = error as? CallError { return error.code }
    let error = error as NSError
    return "\(error.domain) \(error.code)"
}

/// Notes how long each step of a dial's handshake took, once it is over, done or failed.
final class HandshakeTimes: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics) {
        guard let last = metrics.transactionMetrics.last else { return }
        func ms(_ from: Date?, _ to: Date?) -> String {
            guard let from, let to else { return "-" }
            return String(Int(to.timeIntervalSince(from) * 1000))
        }
        linkNote("handshake: dns \(ms(last.domainLookupStartDate, last.domainLookupEndDate))"
            + " tcp \(ms(last.connectStartDate, last.connectEndDate))"
            + " tls \(ms(last.secureConnectionStartDate, last.secureConnectionEndDate))"
            + " upgrade \(ms(last.requestStartDate, last.responseStartDate)) ms")
    }
}
