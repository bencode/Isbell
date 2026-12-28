// One space as the screens see it: what IsbellKit's Space knows, made into projects and lanes with
// what this iPhone remembers. While the app is in front, the machines' panes are pulled again every
// 15 s, as the web does. Coming back to the front or onto a network of another kind, the relay
// connection is checked and dialed again if it is gone; behind for long, it is dialed anew. Direct links are closed when the app goes
// behind and set up again by the next call; a network of another kind also forgets their failures.

import Foundation
import IsbellKit
import IsbellRTC
import Network
import Observation

/// The kind of network the phone is on; a change between kinds, not within one (LTE to 5G), is a
/// new network.
private enum NetKind: String {
    case wifi, cellular, wired, other

    nonisolated init(_ path: NWPath) {
        let kinds: [(NWInterface.InterfaceType, NetKind)] = [(.wifi, .wifi), (.cellular, .cellular), (.wiredEthernet, .wired)]
        self = kinds.first { path.usesInterfaceType($0.0) }?.1 ?? .other
    }
}

/// A dispatched choice locked across Tasks and Inbox until refreshed or reset.
struct PickedChoice: Equatable {
    let fingerprint: String
    let choiceLabel: String
    let targetLabel: String
}

enum MachineSkillsStatus: Equatable {
    case idle, loading, ready, unsupported, error
}

struct MachineSkillsState: Equatable {
    var skills: [SkillEntry]
    var status: MachineSkillsStatus
    var error: CallError?
}

private struct SkillCacheEntry {
    var skills: [SkillEntry]
    var status: MachineSkillsStatus
    var error: CallError?
    var fetchedAt: Date?
}

@Observable
final class SpaceStore {
    static let relayURL = URL(string: "wss://isbell.fmap.cn/v1/ws")!
    /// Where the web app is served, which opens the links of shares.
    static let webURL = URL(string: "https://isbell.fmap.cn")!
    private static let refreshEvery: Duration = .seconds(15)
    /// Behind for longer than this, the relay connection is taken for cut and dialed anew at once: iOS
    /// says nothing of a socket it cut, and a ping to one only costs the time it is waited for.
    private static let keptBehind: Duration = .seconds(10)
    private static let skillsTTL: TimeInterval = 60

    let space: Space
    let prefs: Prefs
    let identity: Identity

    /// The files the paths in chats may lead to.
    @ObservationIgnored private let held: FilesHeld
    /// The replies written and not sent, by `Session.id`; one read by a page is held from then on.
    @ObservationIgnored private var drafts: [String: Draft] = [:]
    /// What the agents are set to, by `Session.id`.
    @ObservationIgnored private var controls: [String: ControlsModel] = [:]
    private var pickedChoices: [String: PickedChoice] = [:]
    private var skillsCache: [String: SkillCacheEntry] = [:]

    @ObservationIgnored private var skillsInflight: Set<String> = []
    @ObservationIgnored private var ticking: Task<Void, Never>?
    @ObservationIgnored private var active = false
    /// Since when the app is behind; nil once it is in front.
    @ObservationIgnored private var behindSince: ContinuousClock.Instant?
    @ObservationIgnored private var closed = false
    @ObservationIgnored private let monitor = NWPathMonitor()
    /// The network the phone is on, nil while there is none or none was reported yet.
    @ObservationIgnored private var netKind: NetKind?
    // The first network the monitor reports is the one at start, not a change.
    @ObservationIgnored private var pathKnown = false

    init(identity: Identity, prefs: Prefs, onRejected: @escaping @MainActor () -> Void) {
        self.identity = identity
        self.prefs = prefs
        space = Space(url: Self.relayURL, identity: identity, openDirect: { call, mid async throws(CallError) in
            try await openDirect(call, mid: mid)
        }, onRejected: onRejected)
        held = FilesHeld(space.call)
        keepListed()
        watchNetwork()
    }

    /// What tells the files of machine `mid`; nil while it cannot be asked: it is offline, or only its
    /// agents are shared with the user.
    func filesHeld(on mid: String) -> FilesHeld? {
        space.machines.contains { $0.id == mid && $0.online && $0.state.caps.methods.contains("isbell.file.list") } ? held : nil
    }

    var projects: [Project] {
        deriveProjects(space.machines, shells: space.shells, seen: prefs.seen, repos: space.repos,
                       recorded: space.recorded, listed: listedPaths(space.configs, kept: prefs.keptPaths),
                       titles: space.titles)
    }

    var lanes: Lanes { IsbellKit.lanes(projects) }

    var call: Caller { space.call }

    /// The running agent whose reported session matches `(agent, id)` on machine `mid`.
    func runningSession(mid: String, agent: String, id: String) -> Placed? {
        guard let runs = space.runs[mid] else { return nil }
        let live = lanes
        return (live.asking + live.running + live.finished + live.standing).first { p in
            guard p.session.mid == mid, let run = runs[p.session.paneId] else { return false }
            return run.agent == agent && run.id == id
        }
    }

    /// Running non-blocked target candidates across all machines: leads first, then by label.
    var targetCandidates: [TargetCandidate] {
        buildCandidates(projects: projects, runs: space.runs, roles: space.roles)
    }

    func targetCandidates(mid: String) -> [TargetCandidate] {
        targetCandidates.filter { $0.placed.session.mid == mid }
    }

    /// What is being written to `session`.
    func draft(_ session: Session) -> Draft {
        let id = session.id
        if let held = drafts[id] { return held }
        let draft = Draft(mid: session.mid, saved: prefs.drafts[id]) { [weak self] saved in
            // An upload cut off by leaving the space ends after its drafts are forgotten.
            guard let self, !closed else { return }
            prefs.keepDraft(id, saved)
        }
        drafts[id] = draft
        return draft
    }

    /// What the agent of `session` is set to; another agent in its pane does not inherit it.
    func controls(_ session: Session) -> ControlsModel {
        if let held = controls[session.id], held.kind == session.kind { return held }
        let fresh = ControlsModel(session: session)
        controls[session.id] = fresh
        return fresh
    }

    func pickedChoice(scopeKey: String?, fingerprint: String) -> PickedChoice? {
        guard let scopeKey, let entry = pickedChoices[scopeKey], entry.fingerprint == fingerprint else { return nil }
        return entry
    }

    func markPicked(_ picked: PickedChoice, scopeKey: String) {
        pickedChoices[scopeKey] = picked
    }

    func clearPicked(scopeKey: String) {
        pickedChoices.removeValue(forKey: scopeKey)
    }

    /// Cache key for `(mid, boot, sorted unique project paths)` when online and supporting skills.
    func skillsCacheKey(mid: String?, projects: [String]) -> String? {
        guard let mid,
              let entry = space.machines.first(where: { $0.id == mid }),
              entry.online,
              supportsSkills(entry.state.caps.methods)
        else { return nil }
        return makeSkillsKey(mid: mid, boot: entry.state.boot, projects: projects)
    }

    /// Current cached skill state for machine `mid` and `projects` (read-only; trigger via `ensureSkills`).
    func skillsState(mid: String?, projects: [String], enabled: Bool = true) -> MachineSkillsState {
        guard enabled, let mid, let entry = space.machines.first(where: { $0.id == mid }), entry.online else {
            return MachineSkillsState(skills: [], status: .idle, error: nil)
        }
        guard supportsSkills(entry.state.caps.methods) else {
            return MachineSkillsState(skills: [], status: .unsupported, error: nil)
        }
        let key = makeSkillsKey(mid: mid, boot: entry.state.boot, projects: projects)
        guard let cached = skillsCache[key] else {
            return MachineSkillsState(skills: [], status: .loading, error: nil)
        }
        return MachineSkillsState(skills: cached.skills, status: cached.status, error: cached.error)
    }

    private func makeSkillsKey(mid: String, boot: UInt64, projects: [String]) -> String {
        "\(mid)\0\(boot)\0\(normalizedProjects(projects).joined(separator: "\0"))"
    }

    /// On-demand skill fetch with 60 s TTL and in-flight deduplication.
    func ensureSkills(mid: String?, projects: [String], force: Bool = false) {
        guard !closed, let mid, let key = skillsCacheKey(mid: mid, projects: projects) else { return }
        if skillsInflight.contains(key) { return }
        if !force, let existing = skillsCache[key], existing.status == .ready,
           let fetchedAt = existing.fetchedAt, Date().timeIntervalSince(fetchedAt) < Self.skillsTTL {
            return
        }
        let normalized = normalizedProjects(projects)
        let prevSkills = skillsCache[key]?.skills ?? []
        let prevFetched = skillsCache[key]?.fetchedAt
        skillsCache[key] = SkillCacheEntry(skills: prevSkills, status: .loading, error: nil, fetchedAt: prevFetched)
        skillsInflight.insert(key)
        Task { [weak self] in
            guard let self else { return }
            defer { self.skillsInflight.remove(key) }
            do throws(CallError) {
                let loaded = try await listSkills(self.call, mid: mid, projects: normalized)
                guard !self.closed else { return }
                self.skillsCache[key] = SkillCacheEntry(skills: loaded, status: .ready, error: nil, fetchedAt: Date())
            } catch {
                guard !self.closed else { return }
                self.skillsCache[key] = SkillCacheEntry(skills: prevSkills, status: .error, error: error, fetchedAt: Date())
            }
        }
    }

    private func normalizedProjects(_ projects: [String]) -> [String] {
        var seen = Set<String>()
        return projects.filter { !$0.isEmpty && seen.insert($0).inserted }.sorted()
    }

    /// In front, the relay connection is checked, which iOS may have cut while the app was
    /// suspended, or dialed anew after long `behind`, and the panes and the books are pulled now and
    /// every 15 s; behind, not at all, and the direct links, which iOS cuts too, are closed.
    func setActive(_ on: Bool, behind: Bool) {
        active = on
        if behind, behindSince == nil { behindSince = .now }
        ticking?.cancel()
        ticking = nil
        guard on else {
            space.closeDirect()
            return
        }
        let away = behindSince.map { ContinuousClock.now - $0 } ?? .zero
        behindSince = nil
        linkNote("front: behind for \(away.components.seconds) s, network \(netKind?.rawValue ?? "unknown"), relay \(space.status)")
        if away > Self.keptBehind { space.redialRelay() } else { space.probeRelay() }
        ticking = Task { [weak self] in
            repeat {
                guard let self else { return }
                await space.refreshShells()
                space.refreshUnreadLists()
                // Not waited for: a slow book does not hold back the panes.
                Task { await space.refreshBooks() }
            } while await pause(Self.refreshEvery)
        }
    }

    func close() {
        closed = true
        ticking?.cancel()
        monitor.cancel()
        space.close()
    }

    /// Keeps what each machine lists, to show while it is not read: whenever what is read changes,
    /// until the space is left.
    private func keepListed() {
        guard !closed else { return }
        prefs.keep(listedPaths(space.configs, kept: prefs.keptPaths))
        withObservationTracking { _ = space.configs } onChange: { [weak self] in
            Task { @MainActor in self?.keepListed() }
        }
    }

    private func watchNetwork() {
        monitor.pathUpdateHandler = { [weak self] path in
            let kind = path.status == .satisfied ? NetKind(path) : nil
            Task { @MainActor in self?.took(network: kind) }
        }
        monitor.start(queue: .main)
    }

    /// `kind`: nil for no network.
    private func took(network kind: NetKind?) {
        let was = netKind
        netKind = kind
        defer { pathKnown = true }
        guard pathKnown, let kind, kind != was else { return }
        linkNote("network: now \(kind.rawValue)")
        // Links on the old network no longer carry, and one that failed there may work on this one.
        space.resetDirect()
        space.relayNetworkChanged()
        if active { Task { await space.refreshShells() } }
    }
}
