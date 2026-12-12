import Foundation
import Testing

@testable import IsbellKit

// Samples from web/src/model/roles.test.ts.

private let book = Roles(
    roles: [RoleEntry(id: 1, name: "达芬奇"), RoleEntry(id: 2, name: "麦克斯韦", lead: 1)],
    sessions: [
        RoleSession(role: 1, agent: "claude", id: "a"),
        RoleSession(role: 2, agent: "claude", id: "b"),
        RoleSession(role: 2, agent: "pi", id: "c"),
    ])

@Test func theRolesAreReadAsTheCLIWritesThemWhatIsNotUsedLeftAside() {
    let text = #"""
    {"version":1,"last":2,
     "roles":[{"id":1,"name":"达芬奇"},{"id":2,"name":"麦克斯韦","lead":1}],
     "sessions":[{"role":1,"agent":"claude","id":"a","dir":"/w","at":1},
                 {"role":2,"agent":"claude","id":"b","dir":"/w","at":1},
                 {"role":2,"agent":"pi","id":"c","dir":"/w","at":1}]}
    """#
    #expect(parseRoles(text) == book)
    let refused = [
        "{",
        #"{"version":2,"roles":[],"sessions":[]}"#,
        #"{"version":1,"roles":[{"id":1}],"sessions":[]}"#,
        #"{"version":1,"roles":[]}"#,
    ]
    #expect(refused.allSatisfy { parseRoles($0) == nil })
}

@Test func aSessionHasTheRoleItTookWithItsLeadByName() {
    #expect(roleOf(book, run: Run(agent: "pi", id: "c")) == RoleOf(name: "麦克斯韦", lead: "达芬奇"))
    #expect(roleOf(book, run: Run(agent: "claude", id: "a")) == RoleOf(name: "达芬奇"))
    #expect(roleOf(book, run: Run(agent: "codex", id: "a")) == nil)
}

@Test func aPaneRunsTheSessionItsHookNamesElseTheOneHerdrFound() throws {
    let text = """
    {"snapshot":{"panes":[
      {"pane_id":"p1","agent":"claude","cwd":"/w","tokens":{"isbell_session":"a"}},
      {"pane_id":"p2","agent":"pi","cwd":"/w","agent_session":{"agent":"pi","kind":"id","value":"c"}},
      {"pane_id":"p3","agent":"codex","cwd":"/w"},
      {"pane_id":"p4","cwd":"/w"}
    ]}}
    """
    let found = readPanes(try JSONDecoder().decode(JSON.self, from: Data(text.utf8)), mid: "m")
    #expect(found.runs == ["p1": Run(agent: "claude", id: "a"), "p2": Run(agent: "pi", id: "c")])
}

private func member(_ key: String, _ lane: Lane, _ name: String? = nil, lead: String? = nil,
                    machine: String = "mac") -> Member {
    Member(key: key, machine: machine, lane: lane, role: name.map { RoleOf(name: $0, lead: lead) })
}

private func placed(_ members: [Member]) -> [String: Placing] {
    Dictionary(teams(members).map { ($0.key, $0) }) { first, _ in first }
}

@Test func aLeadAndThoseReportingToItGoUnderTheMostUrgentLaneOfThemTheLeadOnTop() {
    let p = placed([
        member("lead", .standing, "Ada"),
        member("asks", .asking, "Bob", lead: "Ada"),
        member("works", .running, "Cy", lead: "Ada"),
        member("alone", .running),
    ])
    #expect(p["lead"] == Placing(key: "lead", lane: .asking, team: "lead", depth: 0))
    #expect(p["asks"] == Placing(key: "asks", lane: .asking, team: "lead", depth: 1, under: "lead"))
    #expect(p["works"] == Placing(key: "works", lane: .asking, team: "lead", depth: 1, under: "lead"))
    #expect(p["alone"] == Placing(key: "alone", lane: .running, team: "alone", depth: 0))
}

@Test func oneLevelIsSetInOneLedByAMemberComesInTheTeamAfterItsOwnLead() {
    let p = placed([
        member("a", .running, "Ada"),
        member("b", .running, "Bob", lead: "ada"),
        member("c", .asking, "Cy", lead: "Bob"),
    ])
    #expect(p["c"] == Placing(key: "c", lane: .asking, team: "a", depth: 1, under: "b"))
    #expect(p["b"] == Placing(key: "b", lane: .asking, team: "a", depth: 1, under: "a"))
}

@Test func oneWhoseLeadRunsNoAgentComesAlone() {
    #expect(placed([member("b", .running, "Bob", lead: "Ada")])["b"] == Placing(key: "b", lane: .running, team: "b", depth: 0))
}

@Test func aRoleIsOneMachinesTheSameNamesOnAnotherMakeATeamOfTheirOwn() {
    let p = placed([
        member("a1", .running, "Ada", machine: "mini"),
        member("b1", .running, "Bob", lead: "Ada", machine: "mini"),
        member("b2", .asking, "Bob", lead: "Ada", machine: "pro"),
    ])
    #expect(p["b1"] == Placing(key: "b1", lane: .running, team: "a1", depth: 1, under: "a1"))
    #expect(p["b2"] == Placing(key: "b2", lane: .asking, team: "b2", depth: 0))
    #expect(p["a1"]?.lane == .running)
}

@Test func theLeadComesFirstWhereverItsTeamWasEachOneAfterTheOneItReportsTo() {
    let p = placed([
        member("x", .asking),
        member("c", .asking, "Cy", lead: "Bob"),
        member("d", .asking, "Di", lead: "Ada"),
        member("b", .running, "Bob", lead: "Ada"),
        member("a", .standing, "Ada"),
    ])
    #expect(clustered(["x", "c", "d", "b", "a"], p) == ["x", "a", "d", "b", "c"])
}

@Test func oneMemberForEachRoleTheFirstAsTheMostUrgentThoseWithNoRoleAllStay() {
    let kept = oneEach([
        member("a", .asking, "Ada"),
        member("x", .running),
        member("b", .standing, "ada"),
        member("y", .standing),
        member("c", .standing, "Ada", machine: "mini"),
    ])
    #expect(kept.map(\.key) == ["a", "x", "y", "c"])
}

private func agent(_ paneId: String, _ status: AgentStatus, on mid: String = "mac", since: UInt64 = 0,
                   unread: Bool = false) -> Session {
    Session(mid: mid, paneId: paneId, name: paneId, status: status, statusSince: since, unread: unread)
}

private func project(_ mid: String, _ sessions: [Session]) -> Project {
    Project(mid: mid, machine: mid, online: true, path: "/w", display: "/w", name: "w", configured: true,
            sessions: sessions, shells: [])
}

@Test func theListPutsEachMachinesAgentsUnderItTeamsTogetherWhereTheirMostUrgentGoes() {
    let roles = ["lead": RoleOf(name: "Ada"), "asks": RoleOf(name: "Bob", lead: "Ada"),
                 "cy": RoleOf(name: "Cy", lead: "Bob")]
    let listing = agentListing(
        lanes([
            project("mac", [agent("lead", .idle, since: 5), agent("asks", .blocked, since: 9),
                            agent("cy", .working), agent("done1", .done, since: 1, unread: true),
                            agent("done2", .done, since: 2, unread: true)]),
            project("mini", [agent("m1", .idle, on: "mini")]),
        ]),
        online: [(id: "mini", name: "Mini"), (id: "mac", name: "Mac")],
        roleFor: { roles[$0.session.paneId] }, folds: [])

    #expect(listing.named, "agents on two machines")
    #expect(listing.machines.map(\.name) == ["Mini", "Mac"], "in the order of the machines online")
    let mac = listing.machines[1]
    #expect(mac.keys.map { $0.split(separator: "/").last.map(String.init) } == ["lead", "asks", "cy", "done2", "done1"],
            "the team where the one asking goes, then the latest finished first")
    #expect(mac.blocks.map(\.lead?.role) == ["Ada", nil, nil])
    #expect(mac.blocks[0].members.map(\.role) == ["Bob", "Cy"])
    #expect(mac.blocks[0].foldKey == "team:mac:ada")
    #expect(mac.asking == 1)
    #expect(listing.asking == 1)
    #expect(listing.reportsTo == ["mac/cy": "Bob"], "Cy reports to Bob, not to the lead")
}

@Test func foldsShutAMachineWhileNamedAndATeamToItsLead() {
    let roles = ["lead": RoleOf(name: "Ada"), "asks": RoleOf(name: "Bob", lead: "Ada")]
    let both = lanes([project("mac", [agent("lead", .idle), agent("asks", .blocked)]),
                      project("mini", [agent("m1", .idle, on: "mini")])])
    let folds: Set = ["team:mac:ada", "machine:mini"]
    let listing = agentListing(both, online: [(id: "mac", name: "Mac"), (id: "mini", name: "Mini")],
                               roleFor: { roles[$0.session.paneId] }, folds: folds)
    #expect(listing.machines.map(\.shut) == [false, true])
    #expect(listing.machines[0].blocks[0].shut)

    let one = agentListing(lanes([project("mini", [agent("m1", .idle, on: "mini")])]),
                           online: [(id: "mini", name: "Mini"), (id: "mac", name: "Mac")],
                           roleFor: { _ in nil }, folds: folds)
    #expect(!one.named, "one machine: no name, no fold")
    #expect(one.machines.map(\.mid) == ["mini"], "a machine with no agents is left out")
    #expect(one.machines[0].shut == false)
}

@Test func newTaskIncludesOptionalSkillDirective() {
    #expect(newTask("  Ship it  ") == """
    New task: Ship it

    Take it as isbell-tools says under "Take work from the user".
    """)
    #expect(newTask("Ship it", skills: ["bcd-review", "defect-fix"]) == """
    New task: Ship it

    Use skills: bcd-review, defect-fix.

    Take it as isbell-tools says under "Take work from the user".
    """)
}
