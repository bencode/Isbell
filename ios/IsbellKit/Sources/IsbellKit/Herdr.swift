// The herdr calls the client makes through its gateway, passed through as `herdr` calls.
// As web/src/model/herdr.ts.

import Foundation
import os

/// A call to machine `mid`: method `m` with params `p`.
public typealias Caller = @MainActor (_ mid: String, _ m: String, _ p: JSON, _ timeout: Duration)
    async throws(CallError) -> JSON

let herdrTimeout: Duration = .seconds(35)

/// A pane without an agent: a plain shell.
public struct Shell: Sendable, Equatable {
    public var mid: String
    public var paneId: String
    public var cwd: String
    public var title: String?

    public init(mid: String, paneId: String, cwd: String, title: String? = nil) {
        self.mid = mid
        self.paneId = paneId
        self.cwd = cwd
        self.title = title
    }
}

public struct Panes: Sendable, Equatable {
    public var shells: [Shell]
    /// The task of each agent's pane, by pane id, where its terminal's title names one.
    public var titles: [String: String]
    /// The session each agent's pane runs, by pane id, where it says.
    public var runs: [String: Run]
}

func herdr(_ call: Caller, _ mid: String, _ method: String, _ params: JSON) async throws(CallError) -> JSON {
    try await call(mid, "herdr", .object(["method": .string(method), "params": params]), herdrTimeout)
}

private struct PaneInfo: Decodable {
    var paneId: String
    var agent: String?
    var cwd: String?
    var foregroundCwd: String?
    var terminalTitle: String?
    var tokens: [String: String?]?
    var agentSession: AgentInfo.Found?

    enum CodingKeys: String, CodingKey {
        case agent, cwd, tokens
        case paneId = "pane_id"
        case foregroundCwd = "foreground_cwd"
        case terminalTitle = "terminal_title_stripped"
        case agentSession = "agent_session"
    }
}

/// The panes of machine `mid`: its plain shells, and the task and session of each agent's.
public func panes(_ call: Caller, mid: String) async throws(CallError) -> Panes {
    readPanes(try await herdr(call, mid, "session.snapshot", .object([:])), mid: mid)
}

/// What herdr's `session.snapshot` says of a machine's panes; a pane it cannot read is left out.
func readPanes(_ result: JSON, mid: String) -> Panes {
    guard case .array(let items)? = result["snapshot"]?["panes"] else { return Panes(shells: [], titles: [:], runs: [:]) }
    let all = items.compactMap { item -> PaneInfo? in
        do {
            return try JSONDecoder().decode(PaneInfo.self, from: Data(jsonText(item).utf8))
        } catch {
            logger.warning("ignoring an unreadable pane: \(error)")
            return nil
        }
    }
    let shells = all.compactMap { p -> Shell? in
        guard p.agent == nil, let cwd = p.foregroundCwd ?? p.cwd else { return nil }
        return Shell(mid: mid, paneId: p.paneId, cwd: cwd, title: p.terminalTitle.flatMap { $0.isEmpty ? nil : $0 })
    }
    let agents = all.compactMap { p -> (paneId: String, info: AgentInfo)? in
        guard let agent = p.agent else { return nil }
        return (p.paneId, AgentInfo(agent: agent, cwd: p.foregroundCwd ?? p.cwd, terminalTitle: p.terminalTitle,
                                    tokens: p.tokens, agentSession: p.agentSession))
    }
    let titles = agents.compactMap { a in titleOf(a.info).map { (a.paneId, $0) } }
    // As its note has it: what the agent's hook said, else what herdr found.
    let runs = agents.compactMap { a in
        a.info.agent.flatMap { agent in noteOf(a.info).session.map { (a.paneId, Run(agent: agent, id: $0)) } }
    }
    return Panes(shells: shells, titles: Dictionary(titles) { first, _ in first },
                 runs: Dictionary(runs) { first, _ in first })
}

/// What herdr knows of the agent in pane `paneId` besides its screen.
public func agentNote(_ call: Caller, mid: String, paneId: String) async throws(CallError) -> AgentNote {
    let result = try await herdr(call, mid, "agent.get", .object(["target": .string(paneId)]))
    guard let agent = result["agent"] else { return noteOf(AgentInfo()) }
    do {
        return noteOf(try JSONDecoder().decode(AgentInfo.self, from: Data(jsonText(agent).utf8)))
    } catch {
        throw CallError(code: "bad_response", msg: "unreadable agent info: \(error)")
    }
}

/// Types `text` into the agent of pane `paneId` and submits it.
public func prompt(_ call: Caller, mid: String, paneId: String, text: String) async throws(CallError) {
    _ = try await herdr(call, mid, "agent.prompt", .object(["target": .string(paneId), "text": .string(text)]))
}

/// Ends pane `paneId` and what runs in it; what an agent changed on disk stays.
public func closePane(_ call: Caller, mid: String, paneId: String) async throws(CallError) {
    _ = try await herdr(call, mid, "pane.close", .object(["pane_id": .string(paneId)]))
}

/// An agent started: what herdr calls it, and the pane it runs in.
public struct Started: Sendable, Equatable {
    public var name: String
    public var paneId: String
    /// Whether herdr saw the agent come up. Started by a command of its own, one it did not is the shell
    /// the command ran in, showing what it said.
    public var recognized: Bool

    public init(name: String, paneId: String, recognized: Bool = true) {
        self.name = name
        self.paneId = paneId
        self.recognized = recognized
    }
}

/// Starting waits for the agent to come up, which can take long on a machine slow to start it.
let startTimeout: Duration = .seconds(150)

/// Starts template `t` in `cwd` on machine `mid`: by herdr where its command is the agent's own name,
/// else by the gateway typing the command into a new shell. pi starts in its regular mode, which leaves
/// the conversation in the terminal's history for the chat to read. As `startIn` in
/// web/src/features/session/new-session-menu.tsx.
public func startTemplate(_ call: Caller, mid: String, cwd: String, template t: StartTemplate)
    async throws(CallError) -> Started
{
    try await startIn(call, mid: mid, cwd: cwd, kind: t.agent,
                      command: plain(t) ? nil : t.command.trimmingCharacters(in: .whitespacesAndNewlines),
                      args: t.agent == "pi" ? ["--tui-mode", "regular"] : [])
}

/// Resumes `record` in a new pane where it ran, by the command it was started with where that was a
/// template's own. As `resume` in web/src/features/session/use-closed-session.ts.
public func resumeSession(_ call: Caller, mid: String, record: SessionRecord) async throws(CallError) -> Started {
    guard let args = resumeArgs(agent: record.agent, id: record.id) else {
        throw CallError(code: "bad_request", msg: "\(record.agent) sessions can't be resumed")
    }
    return try await startIn(call, mid: mid, cwd: record.cwd, kind: record.agent, command: record.launch, args: args)
}

/// Starts an agent of `kind` in `cwd`: by herdr, or with `command`, by the gateway typing it and then
/// `args` into a new shell.
func startIn(_ call: Caller, mid: String, cwd: String, kind: String, command: String?, args: [String])
    async throws(CallError) -> Started
{
    var params: [String: JSON] = ["cwd": .string(cwd), "kind": .string(kind)]
    if !args.isEmpty { params["args"] = .array(args.map { .string($0) }) }
    if let command { params["command"] = .string(command) }
    let result = try await call(mid, command == nil ? "isbell.agent.start" : launchMethod, .object(params), startTimeout)
    guard let paneId = result["paneId"]?.string else {
        throw CallError(code: "bad_response", msg: "an agent started without its pane")
    }
    return Started(name: result["name"]?.string ?? "", paneId: paneId, recognized: result["recognized"]?.bool ?? true)
}

/// Whether herdr's info on a just-started agent says it can take a message: herdr's own start says
/// so once it is up; one a command started, once it stands; either, once it asks something, which is
/// for you to answer. As `wait_until_ready` in crates/isbell/src/gateway/rpc.rs.
func readyOf(_ agent: JSON?) -> Bool {
    let status = agent?["agent_status"]?.string
    if status == "blocked" || agent?["interactive_ready"]?.bool == true { return true }
    return agent?["launch_pending"]?.bool != true && (status == "idle" || status == "done")
}

/// Waits for the agent just started in pane `paneId` to take a message; false when it did not
/// within `limit`, or its pane is gone.
public func waitReady(_ call: Caller, mid: String, paneId: String, limit: Duration = .seconds(30),
                      every: Duration = .milliseconds(500)) async -> Bool
{
    let deadline = ContinuousClock.now + limit
    while true {
        do throws(CallError) {
            let info = try await herdr(call, mid, "agent.get", .object(["target": .string(paneId)]))
            if readyOf(info["agent"]) { return true }
        } catch where error.code == "agent_not_found" {
            logger.warning("\(paneId) is gone before it got ready")
            return false
        } catch {
            logger.warning("cannot tell whether \(paneId) is ready: \(error.msg)")
        }
        guard ContinuousClock.now < deadline else { return false }
        do {
            try await Task.sleep(for: every)
        } catch {
            return false
        }
    }
}

/// Presses `keys`, as herdr names them ("esc"), in pane `paneId`.
public func sendKeys(_ call: Caller, mid: String, paneId: String, keys: [String]) async throws(CallError) {
    _ = try await herdr(call, mid, "agent.send_keys",
                        .object(["target": .string(paneId), "keys": .array(keys.map { .string($0) })]))
}

/// The text on pane `paneId`'s screen, as it stands; sooner given up on than other calls, for it is
/// read while the user waits, and again.
public func agentScreen(_ call: Caller, mid: String, paneId: String) async throws(CallError) -> String {
    let params: JSON = .object(["target": .string(paneId), "source": .string("visible"), "format": .string("text")])
    let result = try await call(mid, "herdr", .object(["method": .string("agent.read"), "params": params]), .seconds(10))
    return result["read"]?["text"]?.string ?? ""
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "herdr")
