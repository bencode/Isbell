// The roles agents take on each machine (`isbell role`), read from the book there, and the agents
// placed by them as teams: a lead, and the agents reporting to it set in under it. As
// web/src/model/roles.ts and the Agents tab of web/src/shell/mobile/home.tsx; this client only reads it.

import Foundation

public let rolesPath = "~/.isbell/roles.json"

private let version: Int64 = 1

/// An agent's session: which agent, and its id, as a pane says it runs.
public struct Run: Sendable, Equatable {
    public var agent: String
    public var id: String
}

/// A role in the book, by its id there.
public struct RoleEntry: Sendable, Equatable {
    public var id: Int64
    public var name: String
    /// The role it reports to.
    public var lead: Int64?
}

/// A session that took a role: where it ran, and when it took the role, in milliseconds, where the
/// book says.
public struct RoleSession: Sendable, Equatable {
    public var role: Int64
    public var agent: String
    public var id: String
    public var dir: String?
    public var at: Int64?
}

/// One machine's roles; what else the CLI writes in it is left unread.
public struct Roles: Sendable, Equatable {
    public var roles: [RoleEntry]
    public var sessions: [RoleSession]
}

/// The role a session took, and its lead's, by name.
public struct RoleOf: Sendable, Equatable {
    public var name: String
    public var lead: String?
}

/// The roles in `text`; nil when it is no such book, or any entry in it is not one.
public func parseRoles(_ text: String) -> Roles? {
    let file: JSON
    do {
        file = try JSONDecoder().decode(JSON.self, from: Data(text.utf8))
    } catch {
        return nil
    }
    guard case .int(version)? = file["version"], case .array(let roleEntries)? = file["roles"],
          case .array(let sessionEntries)? = file["sessions"] else { return nil }
    let roles = roleEntries.compactMap { entry -> RoleEntry? in
        guard case .int(let id)? = entry["id"], let name = entry["name"]?.string else { return nil }
        switch entry["lead"] {
        case nil: return RoleEntry(id: id, name: name)
        case .int(let lead)?: return RoleEntry(id: id, name: name, lead: lead)
        default: return nil
        }
    }
    let sessions = sessionEntries.compactMap { entry -> RoleSession? in
        guard case .int(let role)? = entry["role"], let agent = entry["agent"]?.string,
              let id = entry["id"]?.string else { return nil }
        let at: Int64? = if case .int(let at)? = entry["at"] { at } else { nil }
        return RoleSession(role: role, agent: agent, id: id, dir: entry["dir"]?.string, at: at)
    }
    guard roles.count == roleEntries.count, sessions.count == sessionEntries.count else { return nil }
    return Roles(roles: roles, sessions: sessions)
}

/// The role `run` took in `book`, if any.
public func roleOf(_ book: Roles, run: Run) -> RoleOf? {
    guard let session = book.sessions.first(where: { $0.agent == run.agent && $0.id == run.id }),
          let role = book.roles.first(where: { $0.id == session.role }) else { return nil }
    let lead = role.lead.flatMap { id in book.roles.first { $0.id == id }?.name }
    return RoleOf(name: role.name, lead: lead)
}

/// A role no agent runs, and the last session that took it, if any.
public struct Away: Sendable, Equatable {
    public var name: String
    public var last: RoleSession?
}

/// The roles in `book` whose names, in lower case, are not among the `running`, in its order.
/// As web/src/model/roles.ts `awayRoles`.
public func awayRoles(_ book: Roles, running: Set<String>) -> [Away] {
    book.roles.filter { !running.contains($0.name.lowercased()) }.map { role in
        let last = book.sessions.filter { $0.role == role.id }.reduce(nil as RoleSession?) { a, s in
            guard let a else { return s }
            return a.at ?? 0 >= s.at ?? 0 ? a : s
        }
        return Away(name: role.name, last: last)
    }
}

/// What a new agent is told first: to name itself, `name` if given, and join `lead`'s team if given.
/// As `nameYourself` in web/src/model/roles.ts.
public func nameYourself(_ name: String?, lead: String?) -> String {
    "Name yourself\(name.map { " \($0)" } ?? "")\(lead.map { " and join \($0)" } ?? ""), as isbell-tools says."
}

/// Work handed to a role from the phone. As `newTask` in web/src/model/roles.ts.
public func newTask(_ text: String, skills: [String] = []) -> String {
    [
        "New task: \(text.trimmingCharacters(in: .whitespacesAndNewlines))",
        formatSkillDirective(skills),
        #"Take it as isbell-tools says under "Take work from the user"."#,
    ]
    .compactMap(\.self)
    .joined(separator: "\n\n")
}

/// How an agent stands, the most urgent first.
public enum Lane: Sendable, CaseIterable {
    case asking, running, finished, standing
}

/// A role is a name in one machine's book, whatever its case.
public func roleKey(_ machine: String, _ name: String) -> String { "\(machine)\n\(name.lowercased())" }

/// An agent, by its key, on the machine whose book its role is in.
struct Member: Equatable {
    var key: String
    var machine: String
    var lane: Lane
    var role: RoleOf? = nil
}

/// Where an agent goes: the lane of its team, its team (by its lead's key), set in under the lead or
/// not, the agent it reports to in the team, and, where that is not the team's lead, its squad: the one
/// right under the lead that it is below, however far.
struct Placing: Equatable {
    var key: String
    var lane: Lane
    var team: String
    var depth: Int
    var under: String? = nil
    var squad: String? = nil
}

/// As Jun has them: an agent comes with the running agent it reports to, directly or through others,
/// as a team under the most urgent lane of any in it. The one at the top leads; the others are set in
/// one level. One whose lead runs no agent comes alone. Each machine keeps its own roles, so a team
/// is all on one machine.
func teams(_ members: [Member]) -> [Placing] {
    // A role runs in one agent at most, so its name finds that agent.
    let running = Dictionary(
        members.compactMap { m in m.role.map { (roleKey(m.machine, $0.name), m) } }) { first, _ in first }
    let leadOf = { (m: Member) in m.role?.lead.flatMap { running[roleKey(m.machine, $0)] } }
    /// From `m` up to the top.
    let wayUp = { (m: Member) -> [String] in
        var way = [m.key]
        var top = m
        while let up = leadOf(top), !way.contains(up.key) {
            way.append(up.key)
            top = up
        }
        return way
    }
    let ways = Dictionary(members.map { ($0.key, wayUp($0)) }) { first, _ in first }
    let teamOf = ways.compactMapValues(\.last)
    let rank = { (lane: Lane) in Lane.allCases.firstIndex(of: lane) ?? 0 }
    let laneOf = members.reduce(into: [String: Lane]()) { lanes, m in
        let team = teamOf[m.key] ?? m.key
        if lanes[team].map({ rank(m.lane) < rank($0) }) ?? true { lanes[team] = m.lane }
    }
    return members.map { m in
        let team = teamOf[m.key] ?? m.key
        let lane = laneOf[team] ?? m.lane
        return team == m.key
            ? Placing(key: m.key, lane: lane, team: team, depth: 0)
            : Placing(key: m.key, lane: lane, team: team, depth: 1, under: leadOf(m)?.key ?? team,
                      squad: ways[m.key]?.dropFirst().dropLast().last)
    }
}

/// `keys`, in their order, with each team together where its lead is: the lead, then each one after
/// the one it reports to. As web/src/model/roles.ts `listOrder`.
func listOrder(_ keys: [String], _ placings: [String: Placing]) -> [String] {
    let reports = keys.reduce(into: [String: [String]]()) { reports, key in
        if let under = placings[key]?.under { reports[under, default: []].append(key) }
    }
    // Each once, even from a book whose leads go round, which the CLI never writes.
    var placed = Set<String>()
    func below(_ key: String) -> [String] {
        guard placed.insert(key).inserted else { return [] }
        return [key] + (reports[key] ?? []).flatMap(below)
    }
    let order = keys.filter { (placings[$0]?.depth ?? 0) == 0 }.flatMap(below)
    return order + keys.filter { !placed.contains($0) }
}

/// The agents of each lane, in the lanes' order, with the roles they took: what `teams` places.
func membersOf(_ byLane: [Lane: [Placed]], _ roleFor: (Placed) -> RoleOf?) -> [Member] {
    Lane.allCases.flatMap { lane in
        (byLane[lane] ?? []).map { Member(key: $0.id, machine: $0.session.mid, lane: lane, role: roleFor($0)) }
    }
}

/// The agents of `placed` that took a role, by `roleKey` of it: the one running each role.
public func runningRoles(_ placed: [Placed], roleFor: (Placed) -> RoleOf?) -> [String: Placed] {
    Dictionary(placed.compactMap { p in roleFor(p).map { (roleKey(p.session.mid, $0.name), p) } }) { first, _ in first }
}

/// An agent as listed, by its role's name if it took one.
public struct Named: Sendable, Equatable, Identifiable {
    public var placed: Placed
    public var role: String?
    public var id: String { placed.id }
}

/// The members with one for each role: the first, which in the lanes' order is the most urgent.
/// As web/src/model/roles.ts `oneEach`.
func oneEach(_ members: [Member]) -> [Member] {
    var seen = Set<String>()
    return members.filter { m in
        guard let role = m.role else { return true }
        return seen.insert(roleKey(m.machine, role.name)).inserted
    }
}

/// The keys of `kept` in the order of `opened`. A role run by more than one agent goes where the first
/// of them is, whichever of them `kept` has, so that how they stand does not move it.
/// As web/src/model/roles.ts `openedKeys`.
func openedKeys(_ opened: [Member], _ kept: [Member]) -> [String] {
    let nameOf = { (m: Member) in m.role.map { roleKey(m.machine, $0.name) } }
    let keptAs = Dictionary(kept.compactMap { m in nameOf(m).map { ($0, m.key) } }) { first, _ in first }
    return oneEach(opened).map { m in nameOf(m).flatMap { keptAs[$0] } ?? m.key }
}

/// A team as listed: its lead, unless its leads go round, and the others in it, cut into squads: one
/// right under the lead with those below it, or alone; without that one listed, each below it alone.
/// And its fold, while its lead has a role, and whether it is folded away to its lead.
public struct ListedBlock: Sendable, Equatable, Identifiable {
    public var team: String
    public var lead: Named?
    public var squads: [[Named]] = []
    public var members: [Named] { squads.flatMap(\.self) }
    public var foldKey: String? = nil
    public var shut = false
    public var id: String { team }
}

/// A machine's agents as listed: their keys in order, how many of them ask and how many work, its teams,
/// and whether it is folded away.
public struct ListedMachine: Sendable, Equatable, Identifiable {
    public var mid: String
    public var name: String
    public var keys: [String]
    public var asking: Int
    public var running: Int
    public var blocks: [ListedBlock]
    public var shut: Bool
    public var id: String { mid }
}

/// The Agents list, as a computer's right column has it: the agents running on the machines online, a
/// role once, under their machine, each machine's the last opened first, however they stand, each team
/// together where its lead goes. As web/src/features/session/agent-list.ts.
public struct AgentListing: Sendable, Equatable {
    /// Agents run on more than one machine, so each machine's name is shown, with its fold.
    public var named: Bool
    public var machines: [ListedMachine]
    /// How many agents each lane has, on every machine, whichever are listed.
    public var counts: [Lane: Int]
    /// The role each agent reports to, by its key, but where that one is listed and shown as its lead: its
    /// team's, or the first of its squad.
    public var reportsTo: [String: String]
}

/// `list` cut where its teams change.
func teamBlocks(_ list: [Named], _ placings: [String: Placing]) -> [ListedBlock] {
    list.reduce(into: [ListedBlock]()) { cut, named in
        let placing = placings[named.id]
        let team = placing?.team ?? named.id
        if cut.last?.team != team { cut.append(ListedBlock(team: team, lead: nil)) }
        let block = cut.count - 1
        if (placing?.depth ?? 0) == 0 {
            cut[block].lead = named
        } else if let squad = placing?.squad, cut[block].squads.last?.first?.id == squad {
            cut[block].squads[cut[block].squads.count - 1].append(named)
        } else {
            cut[block].squads.append([named])
        }
    }
}

/// The agents of `lanes` on the machines `online`, the last opened first, placed by the roles
/// `roleFor` finds them in; `folds` the machines (`machine:<mid>`) and teams (`team:<mid>:<lead>`) folded
/// away. With a `lane`, those in it alone, in their places, with no folds.
public func agentListing(_ lanes: Lanes, online: [(id: String, name: String)], roleFor: (Placed) -> RoleOf?,
                         folds: Set<String>, only lane: Lane? = nil) -> AgentListing {
    let byLane: [Lane: [Placed]] = [
        .asking: lanes.asking,
        .running: lanes.running,
        // Just finished, the latest first.
        .finished: lanes.finished.reversed(),
        .standing: lanes.standing,
    ]
    let running = membersOf(byLane, roleFor)
    let members = oneEach(running)
    let placings = Dictionary(teams(members).map { ($0.key, $0) }) { first, _ in first }
    let placed = Dictionary(byLane.values.flatMap { $0 }.map { ($0.id, $0) }) { first, _ in first }
    let roles = Dictionary(members.compactMap { m in m.role.map { (m.key, $0.name) } }) { first, _ in first }
    let laneOf = Dictionary(members.map { ($0.key, $0.lane) }) { first, _ in first }
    let folds = lane == nil ? folds : []
    // With agents on one machine only, as most have, its name says nothing: it is left out, with its fold.
    let named = Set(members.map(\.machine)).count > 1
    let nthOf = { (m: Member) in placed[m.key]?.session.nth ?? 0 }
    let opened = openedKeys(running.sorted { nthOf($0) > nthOf($1) }, members)
    let machines = online.compactMap { machine -> ListedMachine? in
        let keys = listOrder(opened.filter { placed[$0]?.session.mid == machine.id }, placings)
            .filter { lane == nil || laneOf[$0] == lane }
        guard !keys.isEmpty else { return nil }
        let list = keys.compactMap { key in placed[key].map { Named(placed: $0, role: roles[key]) } }
        let blocks = teamBlocks(list, placings).map { block -> ListedBlock in
            var block = block
            block.foldKey = lane != nil ? nil : block.lead.flatMap(\.role).map { "team:\(machine.id):\($0.lowercased())" }
            block.shut = block.foldKey.map(folds.contains) ?? false
            return block
        }
        return ListedMachine(mid: machine.id, name: machine.name, keys: keys, asking: keys.count { laneOf[$0] == .asking },
                             running: keys.count { laneOf[$0] == .running }, blocks: blocks,
                             shut: named && folds.contains("machine:\(machine.id)"))
    }
    let shown = Set(machines.flatMap(\.keys))
    let reportsTo = Dictionary(members.compactMap { m -> (String, String)? in
        guard let placing = placings[m.key], let under = placing.under,
              !shown.contains(under) || under != placing.team && under != placing.squad, let role = roles[under] else { return nil }
        return (m.key, role)
    }) { first, _ in first }
    return AgentListing(named: named, machines: machines, counts: Dictionary(grouping: members, by: \.lane).mapValues(\.count),
                        reportsTo: reportsTo)
}
