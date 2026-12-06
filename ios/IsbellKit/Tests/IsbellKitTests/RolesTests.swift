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

private func agent(_ paneId: String, _ status: AgentStatus, since: UInt64 = 0, unread: Bool = false) -> Placed {
    let project = Project(mid: "mac", machine: "mac", online: true, path: "/w", display: "/w", name: "w",
                          configured: true, sessions: [], shells: [])
    return Placed(session: Session(mid: "mac", paneId: paneId, name: paneId, status: status, statusSince: since,
                                   unread: unread),
                  project: project)
}

@Test func theBoardListsEachTeamInOneLaneAndPutsAsideThoseStillForADay() {
    let lead = agent("lead", .idle, since: 5)
    let asks = agent("asks", .blocked, since: 9)
    let done = [agent("done1", .done, since: 1, unread: true), agent("done2", .done, since: 2, unread: true)]
    let old = agent("old", .idle, since: 0)
    let roles = ["lead": RoleOf(name: "Ada"), "asks": RoleOf(name: "Bob", lead: "Ada")]
    let now = staleAfter + 3
    let board = agentBoard(
        lanes([Project(mid: "mac", machine: "mac", online: true, path: "/w", display: "/w", name: "w",
                       configured: true, sessions: [lead, asks, old].map(\.session) + done.map(\.session),
                       shells: [])]),
        roleFor: { roles[$0.session.paneId] }, now: now)

    #expect(board.sections.map(\.lane) == [.asking, .finished], "the lead stands with the one asking")
    #expect(board.sections[0].blocks.map(\.lead?.role) == ["Ada"])
    #expect(board.sections[0].blocks[0].members.map(\.role) == ["Bob"])
    #expect(board.sections[0].count == 2)
    #expect(board.sections[1].blocks.map(\.lead?.placed.session.paneId) == ["done2", "done1"], "the latest first")
    #expect(board.recent.isEmpty)
    #expect(board.stale.map(\.placed.session.paneId) == ["old"])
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
