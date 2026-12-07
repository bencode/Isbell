// A call with one session's agent: it is told the call has begun, and once it has answered, what is
// said is heard until a pause and sent to it as typed; when it has done, the call listens again. Hung
// up, it is told the call has ended. The microphone stays on throughout (CallAudio).

import IsbellKit
import Observation
import SwiftUI
import os

@MainActor @Observable
final class CallModel {
    enum Phase: Equatable {
        /// Picking up: the microphone, and the agent told of the call.
        case connecting
        /// The agent answers what was sent.
        case waiting
        case listening
        /// What was heard goes to the agent.
        case sending
        case ended
    }

    enum Problem: Equatable {
        case denied
        case unknownToken
        case failed(String)
    }

    private(set) var phase = Phase.connecting {
        didSet { if phase != oldValue { phaseSince = .now } }
    }
    /// When the phase began, for its clock.
    private(set) var phaseSince = Date.now
    /// What is heard while listening.
    private(set) var hearing = Hearing()
    /// What was last sent to the agent.
    private(set) var said: String?
    /// The voice as heard while listening, 0…1, the latest last.
    private(set) var levels: [Double] = []
    /// What went wrong last; a call that ends on it says so.
    private(set) var problem: Problem?

    let mid: String
    let paneId: String

    /// A pause this long after the last words heard ends what is said.
    static let quiet: Duration = .milliseconds(1200)
    /// After being told the speaking is done, the service has this long to send the last words.
    static let lastWords: Duration = .seconds(5)

    @ObservationIgnored private let audio = CallAudio()
    @ObservationIgnored private var running: Task<Void, Never>?
    @ObservationIgnored private var feeding: Task<Void, Never>?
    @ObservationIgnored private var link: ListenLink?
    /// The listening is ready for audio.
    @ObservationIgnored private var ready = false
    /// The listening has closed, or failed.
    @ObservationIgnored private var over = false
    @ObservationIgnored private var lastHeard = ContinuousClock.now
    @ObservationIgnored private var doneNow = false
    /// The agent was told the call began, so it is told when it ends.
    @ObservationIgnored private var told = false

    init(mid: String, paneId: String) {
        self.mid = mid
        self.paneId = paneId
    }

    func start(_ store: SpaceStore, token: String) {
        guard running == nil else { return }
        running = Task { await run(store, token) }
    }

    /// Done speaking: what is heard goes now, without waiting for the pause.
    func doneSpeaking() {
        doneNow = true
    }

    func hangUp(_ store: SpaceStore) {
        guard phase != .ended else { return }
        end(nil)
        guard told else { return }
        let (mid, paneId) = (mid, paneId)
        Task {
            do throws(CallError) {
                try await prompt(store.call, mid: mid, paneId: paneId, text: CallTag.end)
            } catch {
                logger.warning("could not tell \(paneId) the call ended: \(error.msg)")
            }
        }
    }

    private func run(_ store: SpaceStore, _ token: String) async {
        guard await microphoneAllowed() else { return end(.denied) }
        let chunks: AsyncStream<CallChunk>
        do {
            chunks = try audio.start()
        } catch {
            return end(.failed(error.localizedDescription))
        }
        feeding = Task { [weak self] in
            for await chunk in chunks { self?.take(chunk) }
        }
        // Told before it is sent: hung up while it goes, the agent still hears that the call ended.
        told = true
        guard var since = await send(store, CallTag.start) else { return }
        var heard = true
        while !Task.isCancelled {
            if heard {
                phase = .waiting
                guard await answered(store, after: since) else { return end(nil) }
            }
            switch await listen(token) {
            case .said(let text):
                phase = .sending
                said = text
                guard let next = await send(store, text) else { return }
                since = next
                heard = true
            case .again:
                heard = false
            case .stop:
                return
            }
        }
    }

    /// Sends `text` to the agent; the status's time it was sent under, or nothing once the call ended
    /// on not being able to.
    private func send(_ store: SpaceStore, _ text: String) async -> UInt64? {
        let since = placedOf(store, mid: mid, paneId: paneId)?.session.statusSince ?? 0
        do throws(CallError) {
            try await prompt(store.call, mid: mid, paneId: paneId, text: text)
            return since
        } catch {
            end(.failed(error.msg))
            return nil
        }
    }

    /// Waits for the agent to be done with what was sent under status time `since`: its status has
    /// changed since, and it neither works nor asks. False when the session is gone, or the call ended.
    private func answered(_ store: SpaceStore, after since: UInt64) async -> Bool {
        let (mid, paneId) = (mid, paneId)
        let watched = Observations { @MainActor [store] in
            placedOf(store, mid: mid, paneId: paneId).map { Watched(status: $0.session.status, since: $0.session.statusSince) }
        }
        for await now in watched {
            guard let now else { return false }
            if now.since != since && (now.status == .done || now.status == .idle) { return true }
        }
        return false
    }

    private enum Listened {
        case said(String)
        /// Nothing was said, or the listening failed: listen again.
        case again
        /// The call ended.
        case stop
    }

    /// One listening: what is said until a pause, or until done is tapped.
    private func listen(_ token: String) async -> Listened {
        let link = ListenLink(base: VoiceInput.service, token: token)
        self.link = link
        hearing = Hearing()
        doneNow = false
        ready = false
        over = false
        defer {
            link.close()
            self.link = nil
            ready = false
        }
        let reader = Task { [weak self] () -> CallLinkError? in
            defer { self?.over = true }
            do throws(CallLinkError) {
                while let heard = try await link.next() {
                    switch heard {
                    case .ready:
                        self?.ready = true
                        self?.phase = .listening
                    case .sentence(let id, let text, let final):
                        self?.hearing.take(id: id, text: text, final: final)
                        self?.lastHeard = .now
                    case .error(let message):
                        return .failed(message)
                    }
                }
                return nil
            } catch {
                return error
            }
        }
        while !over && !doneNow && !(ready && !hearing.isEmpty && ContinuousClock.now - lastHeard >= Self.quiet) {
            guard await pause(.milliseconds(200)) else {
                reader.cancel()
                return .stop
            }
        }
        link.finish()
        let cut = Task { if await pause(Self.lastWords) { link.close() } }
        let failure = await reader.value
        cut.cancel()
        switch failure {
        case .unknownToken:
            end(.unknownToken)
            return .stop
        case .failed(let message):
            problem = .failed(message)
            logger.warning("a listening failed: \(message)")
            return await pause(.seconds(2)) ? .again : .stop
        case nil:
            problem = nil
            return hearing.isEmpty ? .again : .said(hearing.text)
        }
    }

    /// A chunk of the microphone's audio: shown and sent while listening, dropped otherwise.
    private func take(_ chunk: CallChunk) {
        guard phase == .listening, ready, let link else { return }
        levels = Array((levels + [chunk.level]).suffix(40))
        link.send(pcm: chunk.pcm)
    }

    private func end(_ problem: Problem?) {
        guard phase != .ended else { return }
        if let problem { self.problem = problem }
        phase = .ended
        running?.cancel()
        feeding?.cancel()
        link?.close()
        audio.stop()
    }
}

/// The status of the session called, as watched.
private struct Watched: Equatable, Sendable {
    let status: AgentStatus
    let since: UInt64
}

/// Session `paneId` of machine `mid` in its project, while it runs.
func placedOf(_ store: SpaceStore, mid: String, paneId: String) -> Placed? {
    store.projects.lazy
        .flatMap { p in p.sessions.map { Placed(session: $0, project: p) } }
        .first { $0.session.mid == mid && $0.session.paneId == paneId }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "call")
