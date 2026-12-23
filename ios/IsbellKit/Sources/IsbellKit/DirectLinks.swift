// Each machine's direct link, as Space uses it: set up on demand, shared by the calls and streams
// that come while it opens, and left alone for a while after it fails. As the direct-link part of
// web/src/model/space.ts.

import Foundation
import os

/// After a direct link fails, streams and calls to that machine use the relay this long before trying
/// again: briefly the first time, as one tried while the relay and STUN are slow to answer just after
/// the app comes up fails, and longer once it fails again.
private let firstRetry: Duration = .seconds(30)
private let directRetry: Duration = .seconds(5 * 60)

@MainActor
final class DirectLinks {
    private let openDirect: DirectOpener?
    private let relay: Caller
    private let signals: @MainActor () -> Bool
    private let directable: @MainActor (String) -> Bool
    // Per machine: the attempt at a link, being opened or open (gone once it failed), the open link,
    // and when the last attempt failed, of how many in a row. An attempt's id tells it from one made
    // after a reset.
    private var links: [String: (id: Int, task: Task<DirectLink?, Never>)] = [:]
    private var nextAttempt = 0
    private var direct: [String: DirectLink] = [:]
    private var failures: [String: (at: ContinuousClock.Instant, count: Int)] = [:]
    // Who hears that a machine's link opened; kept over a reset, as a terminal stays open over one.
    private var listeners: [Int: (mid: String, heard: @MainActor () -> Void)] = [:]
    private var nextListener = 0

    /// `relay` signals a link through the relay, and `signals` says whether it can now; `directable`
    /// says whether a machine can have one.
    init(open: DirectOpener?, relay: @escaping Caller, signals: @escaping @MainActor () -> Bool,
         directable: @escaping @MainActor (String) -> Bool) {
        openDirect = open
        self.relay = relay
        self.signals = signals
        self.directable = directable
    }

    /// The link calls to `mid` take: an open one that takes pieces, since without them an answer too
    /// long for one message would end it.
    func callLink(_ mid: String) -> DirectLink? {
        direct[mid].flatMap { $0.pieces ? $0 : nil }
    }

    /// The link streams to `mid` take: the open one. With none it starts one for the streams after
    /// this, which takes the relay.
    func openLink(_ mid: String) -> DirectLink? {
        if let link = direct[mid] { return link }
        _ = to(mid)
        return nil
    }

    /// Tells `heard` each time a link to `mid` opens; returns how to stop.
    func onOpen(_ mid: String, _ heard: @escaping @MainActor () -> Void) -> @MainActor () -> Void {
        let id = nextListener
        nextListener += 1
        listeners[id] = (mid, heard)
        return { [weak self] in self?.listeners[id] = nil }
    }

    /// Machine `mid`'s link, for a terminal to move to, and calls that take the relay even then.
    func way(_ mid: String) -> DirectWay {
        DirectWay(link: { [weak self] in self?.openLink(mid) },
                  onOpen: { [weak self] heard in self?.onOpen(mid, heard) ?? {} }, relayCall: relay)
    }

    /// Machine `mid`'s direct link, open or being opened, else a new attempt at one; nil when there
    /// is none to have, or the relay cannot carry an offer now: one sent on a socket iOS cut would
    /// fail and keep the machine on the relay for a while.
    func to(_ mid: String) -> Task<DirectLink?, Never>? {
        if let known = links[mid] { return known.task }
        guard let openDirect, signals(), worthTrying(mid) else { return nil }
        let relay = relay
        let id = nextAttempt
        nextAttempt += 1
        let task = Task { [weak self] () -> DirectLink? in
            let link: DirectLink?
            do throws(CallError) {
                link = try await openDirect(relay, mid)
            } catch {
                logger.warning("no direct link to \(mid); streams and calls use the relay: \(error.msg)")
                link = nil
            }
            guard let self else {
                link?.close()
                return nil
            }
            return took(link, for: mid, attempt: id)
        }
        links[mid] = (id, task)
        return task
    }

    func status(_ mid: String) -> DirectStatus {
        if let link = direct[mid] { return .open(link.path) }
        if links[mid] != nil { return .opening }
        if let at = retryAt(mid) { return .failed(retryIn: at - ContinuousClock.now) }
        return openDirect != nil && directable(mid) ? .none : .unsupported
    }

    func stats(_ mid: String) async -> LinkStats? { await direct[mid]?.stats() }

    /// Closes machine `mid`'s open link, as its machine restarted or went offline. Its onClosed drops
    /// it only later, and calls made meanwhile must not go to the closed link.
    func drop(_ mid: String) {
        direct.removeValue(forKey: mid)?.close()
    }

    /// Closes every link and forgets their failures: the next call sets one up again.
    func reset() {
        closeAll()
        failures = [:]
    }

    func closeAll() {
        direct.values.forEach { $0.close() }
        direct = [:]
        links = [:]
    }

    private func worthTrying(_ mid: String) -> Bool {
        directable(mid) && retryAt(mid) == nil
    }

    /// When a link is tried again, while the failures keep streams and calls on the relay.
    private func retryAt(_ mid: String) -> ContinuousClock.Instant? {
        failures[mid].flatMap { f in
            let at = f.at + (f.count == 1 ? firstRetry : directRetry)
            return ContinuousClock.now < at ? at : nil
        }
    }

    /// Keeps what attempt `id` opened, unless a reset or a close came first.
    private func took(_ link: DirectLink?, for mid: String, attempt id: Int) -> DirectLink? {
        guard links[mid]?.id == id else {
            link?.close()
            return nil
        }
        guard let link else {
            links[mid] = nil
            failures[mid] = (.now, (failures[mid]?.count ?? 0) + 1)
            return nil
        }
        failures[mid] = nil
        direct[mid] = link
        link.onClosed = { [weak self, weak link] in
            guard let self else { return }
            if let link, direct[mid] === link { direct[mid] = nil }
            if links[mid]?.id == id { links[mid] = nil }
        }
        for listener in listeners.values where listener.mid == mid { listener.heard() }
        return link
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "direct")
