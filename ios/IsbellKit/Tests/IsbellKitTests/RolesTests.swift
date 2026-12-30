import Foundation
import Testing

@testable import IsbellKit

// Samples from web/src/model/roles.test.ts.

private let book = Roles(
    roles: [RoleEntry(id: 1, name: "达芬奇"), RoleEntry(id: 2, name: "麦克斯韦", lead: 1)],
    sessions: [
        RoleSession(role: 1, agent: "claude", id: "a", dir: "/w", at: 1),
        RoleSession(role: 2, agent: "claude", id: "b", dir: "/w", at: 1),
        RoleSession(role: 2, agent: "pi", id: "c", dir: "/w", at: 1),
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

@Test func aSessionWithoutWhereOrWhenItRanStillHasItsRole() throws {
    let text = #"""
    {"version":1,"roles":[{"id":1,"name":"达芬奇"},{"id":2,"name":"麦克斯韦"}],
     "sessions":[{"role":1,"agent":"claude","id":"a"},{"role":2,"agent":"pi","id":"c","dir":"/w","at":1}]}
    """#
    let old = try #require(parseRoles(text))
    #expect(roleOf(old, run: Run(agent: "claude", id: "a")) == RoleOf(name: "达芬奇"))
    #expect(roleOf(old, run: Run(agent: "pi", id: "c")) == RoleOf(name: "麦克斯韦"))
}

@Test func aRoleNoAgentRunsComesWithItsLastSession() {
    let book = Roles(
        roles: [RoleEntry(id: 1, name: "Euler"), RoleEntry(id: 2, name: "高斯"), RoleEntry(id: 3, name: "居里")],
        sessions: [
            RoleSession(role: 2, agent: "pi", id: "late", dir: "/b", at: 5),
            RoleSession(role: 2, agent: "claude", id: "early", dir: "/a", at: 2),
            RoleSession(role: 2, agent: "claude", id: "unknown"),
        ])
    let away = awayRoles(book, running: ["euler"])
    #expect(away.map(\.name) == ["高斯", "居里"])
    #expect(away.map(\.last?.id) == ["late", nil])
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
    #expect(p["c"] == Placing(key: "c", lane: .asking, team: "a", depth: 1, under: "b", squad: "b"))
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

@Test func teamsGoWhereTheirLeadIsHoweverTheyStand() {
    let keys = ["x", "c", "d", "b", "a"]
    for turn in Lane.allCases.indices {
        let lane = { (i: Int) in Lane.allCases[(i + turn) % Lane.allCases.count] }
        let p = placed([
            member("x", lane(0)),
            member("c", lane(1), "Cy", lead: "Bob"),
            member("d", lane(2), "Di", lead: "Ada"),
            member("b", lane(3), "Bob", lead: "Ada"),
            member("a", lane(4), "Ada"),
        ])
        #expect(listOrder(keys, p) == ["x", "a", "d", "b", "c"])
    }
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
                   unread: Bool = false, nth: Int = 0) -> Session {
    Session(mid: mid, paneId: paneId, name: paneId, status: status, statusSince: since, unread: unread, nth: nth)
}

private func project(_ mid: String, _ sessions: [Session]) -> Project {
    Project(mid: mid, machine: mid, online: true, path: "/w", display: "/w", name: "w", configured: true,
            sessions: sessions, shells: [])
}

@Test func aRoleTwoAgentsRunKeepsItsPlaceWhicheverOfThemIsTheMostUrgent() {
    for (first, second) in [(AgentStatus.working, AgentStatus.idle), (.idle, .blocked)] {
        let listing = agentListing(
            lanes([project("mac", [agent("p1", first, nth: 0), agent("x", .working, nth: 1), agent("p9", second, nth: 2)])]),
            online: [(id: "mac", name: "Mac")],
            roleFor: { $0.session.paneId == "x" ? nil : RoleOf(name: "Ada") }, folds: [])
        #expect(listing.machines[0].keys == [first == .working ? "mac/p1" : "mac/p9", "mac/x"])
    }
}

@Test func theListPutsEachMachinesAgentsUnderItTheLastOpenedFirstTeamsTogetherWhereTheirLeadGoes() {
    let roles = ["lead": RoleOf(name: "Ada"), "asks": RoleOf(name: "Bob", lead: "Ada"),
                 "cy": RoleOf(name: "Cy", lead: "Bob")]
    let listing = agentListing(
        lanes([
            project("mac", [agent("asks", .blocked, since: 9, nth: 0), agent("done1", .done, since: 1, unread: true, nth: 1),
                            agent("lead", .idle, since: 5, nth: 2), agent("cy", .working, nth: 3),
                            agent("done2", .done, since: 2, unread: true, nth: 4)]),
            project("mini", [agent("m1", .idle, on: "mini")]),
        ]),
        online: [(id: "mini", name: "Mini"), (id: "mac", name: "Mac")],
        roleFor: { roles[$0.session.paneId] }, folds: [])

    #expect(listing.named, "agents on two machines")
    #expect(listing.machines.map(\.name) == ["Mini", "Mac"], "in the order of the machines online")
    let mac = listing.machines[1]
    #expect(mac.keys.map { $0.split(separator: "/").last.map(String.init) } == ["done2", "lead", "asks", "cy", "done1"],
            "the last opened first, the team where its lead goes")
    #expect(mac.blocks.map(\.lead?.role) == [nil, "Ada", nil])
    #expect(mac.blocks[1].members.map(\.role) == ["Bob", "Cy"])
    #expect(mac.blocks[1].foldKey == "team:mac:ada")
    #expect(mac.asking == 1)
    #expect(mac.running == 1)
    #expect(listing.counts == [.asking: 1, .running: 1, .finished: 2, .standing: 2])
    #expect(mac.blocks[1].squads.map { $0.map(\.role) } == [["Bob", "Cy"]])
    #expect(listing.reportsTo.isEmpty, "each is shown with its lead")
}

@Test func oneRightUnderTheLeadIsWithThoseBelowItHoweverFarAndWithoutItEachIsAlone() {
    let roles = ["ada": RoleOf(name: "Ada"), "bob": RoleOf(name: "Bob", lead: "Ada"), "cy": RoleOf(name: "Cy", lead: "Bob"),
                 "dan": RoleOf(name: "Dan", lead: "Cy"), "eve": RoleOf(name: "Eve", lead: "Ada")]
    let list = { (bob: AgentStatus, lane: Lane?) in
        agentListing(lanes([project("mac", ["eve", "dan", "cy", "bob", "ada"].enumerated().map { i, name in
            agent(name, name == "bob" ? bob : name == "ada" ? .idle : .working, nth: i)
        })]), online: [(id: "mac", name: "Mac")], roleFor: { roles[$0.session.paneId] }, folds: [], only: lane)
    }
    let squads = { (listing: AgentListing) in listing.machines[0].blocks.flatMap { $0.squads.map { $0.map(\.role) } } }
    #expect(squads(list(.idle, nil)) == [["Bob", "Cy", "Dan"], ["Eve"]])
    #expect(list(.idle, nil).reportsTo == ["mac/dan": "Cy"], "a third level says whose it is")
    #expect(squads(list(.idle, .running)) == [["Cy"], ["Dan"], ["Eve"]])
    #expect(list(.idle, .running).reportsTo["mac/cy"] == "Bob")
    #expect(squads(list(.working, .running)) == [["Bob", "Cy", "Dan"], ["Eve"]], "without the team's lead")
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

@Test func aLaneListsItsAgentsAloneInTheirPlacesWithNothingFolded() {
    let roles = ["lead": RoleOf(name: "Ada"), "bob": RoleOf(name: "Bob", lead: "Ada"), "cy": RoleOf(name: "Cy", lead: "Bob")]
    let list = { (lead: AgentStatus, lane: Lane?) in
        agentListing(
            lanes([project("mac", [agent("alone", .working, nth: 0), agent("bob", .blocked, nth: 1), agent("cy", .working, nth: 2),
                                   agent("seen", .done, nth: 3), agent("lead", lead, unread: true, nth: 4)]),
                   project("mini", [agent("m1", .idle, on: "mini")])]),
            online: [(id: "mini", name: "Mini"), (id: "mac", name: "Mac")],
            roleFor: { roles[$0.session.paneId] }, folds: ["machine:mac", "machine:mini", "team:mac:ada"], only: lane)
    }
    let all = list(.done, nil)
    let counts: [Lane: Int] = [.asking: 1, .running: 2, .finished: 1, .standing: 2]
    #expect(all.counts == counts)
    #expect(all.machines.map(\.shut) == [true, true])
    #expect(all.machines.map(\.running) == [0, 2])
    #expect(all.reportsTo.isEmpty)

    let running = list(.done, .running)
    #expect(running.machines.map(\.keys) == [["mac/cy", "mac/alone"]], "in their places, a machine with none left out")
    #expect(!running.machines[0].shut)
    #expect(running.machines[0].blocks.allSatisfy { $0.lead?.role == nil && !$0.shut })
    #expect(running.named, "agents run on two machines, whichever are listed")
    #expect(running.counts == counts, "as when all are listed")
    #expect(list(.done, .asking).reportsTo["mac/bob"] == "Ada", "its lead is not listed")
    let withLead = list(.blocked, .asking)
    #expect(withLead.machines.map(\.keys) == [["mac/lead", "mac/bob"]])
    #expect(withLead.reportsTo["mac/bob"] == nil, "its lead is right above it")
    #expect(withLead.machines[0].blocks[0].foldKey == nil, "a team is not folded from here")

    let each = Lane.allCases.flatMap { list(.done, $0).machines.flatMap(\.keys) }
    #expect(each.count == 6 && Set(each) == Set(all.machines.flatMap(\.keys)), "each agent in one lane")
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
