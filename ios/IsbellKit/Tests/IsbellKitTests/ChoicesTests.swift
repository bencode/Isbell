import Foundation
import Testing

@testable import IsbellKit

private func makeProject(_ mid: String, _ path: String, sessions: [Session]) -> Project {
    let name = path.split(separator: "/").last.map(String.init) ?? path
    return Project(
        mid: mid, machine: mid, online: true, path: path, display: path, name: name,
        configured: true, sessions: sessions, shells: [])
}

private func makeSession(_ mid: String, _ paneId: String, name: String, status: AgentStatus = .idle) -> Session {
    Session(mid: mid, paneId: paneId, name: name, status: status, statusSince: 1, unread: false)
}

private func makeSkill(_ name: String) -> SkillEntry {
    SkillEntry(name: name, description: "", scope: .global, dir: "/s/\(name)", path: "/s/\(name)/SKILL.md")
}

@Test func effectiveChoicesUsesTaskAsSSOTForAskWarnAndStandaloneForMessages() {
    let taskChoice = Choice(label: "Merge PR", prompt: "Merge it")
    let openTask = TaskEntry(id: 10, goal: 1, title: "Ship", state: .doing, createdAt: 1, choices: [taskChoice])
    let doneTask = TaskEntry(id: 11, goal: 1, title: "Done", state: .done, createdAt: 1, choices: [taskChoice])

    let askForOpen = MessageEntry(id: 1, time: 1, kind: .ask, task: 10)
    #expect(effectiveChoices(askForOpen, tasks: [openTask, doneTask]) == .task(openTask, [taskChoice]))

    let infoForOpen = MessageEntry(id: 2, time: 1, kind: .info, task: 10)
    #expect(effectiveChoices(infoForOpen, tasks: [openTask]) == .none)

    let askForDone = MessageEntry(id: 3, time: 1, kind: .ask, task: 11)
    #expect(effectiveChoices(askForDone, tasks: [openTask, doneTask]) == .none)

    let standalone = MessageEntry(id: 4, time: 1, kind: .ask, title: "Deploy?", choices: [Choice(label: "Yes")])
    #expect(effectiveChoices(standalone, tasks: []) == .message(standalone, [Choice(label: "Yes")]))

    let standaloneDone = MessageEntry(id: 5, time: 1, kind: .done, choices: [Choice(label: "Yes")])
    #expect(effectiveChoices(standaloneDone, tasks: []) == .none)
}

@Test func buildCandidatesSkipsBlockedWithoutMaskingFreeSessionOfSameRoleAndKeepsLeadOrder() {
    let blockedMember = makeSession("m1", "p1", name: "m-blocked", status: .blocked)
    let freeMember = makeSession("m1", "p2", name: "m-free", status: .idle)
    let lead = makeSession("m1", "p3", name: "lead-pane", status: .working)
    let proj = makeProject("m1", "/w/app", sessions: [blockedMember, freeMember, lead])

    let runs: [String: [String: Run]] = [
        "m1": [
            "p1": Run(agent: "claude", id: "s1"),
            "p2": Run(agent: "claude", id: "s2"),
            "p3": Run(agent: "claude", id: "s3"),
        ],
    ]
    let roles: [String: Roles] = [
        "m1": Roles(
            roles: [RoleEntry(id: 1, name: "Lead"), RoleEntry(id: 2, name: "Worker", lead: 1)],
            sessions: [
                RoleSession(role: 2, agent: "claude", id: "s1"),
                RoleSession(role: 2, agent: "claude", id: "s2"),
                RoleSession(role: 1, agent: "claude", id: "s3"),
            ]),
    ]

    let candidates = buildCandidates(projects: [proj], runs: runs, roles: roles)
    #expect(candidates.map(\.label) == ["Lead", "Worker"])
    #expect(candidates[0].isLead == true)
    #expect(candidates[1].placed.session.paneId == "p2")
}

@Test func pickTargetPrefersOwnerThenRecentSessionThenProjectLead() {
    let projA = makeProject("m1", "/w/a", sessions: [
        makeSession("m1", "p1", name: "leadA"),
        makeSession("m1", "p2", name: "worker"),
    ])
    let projB = makeProject("m1", "/w/b", sessions: [makeSession("m1", "p3", name: "leadB")])
    let runs: [String: [String: Run]] = [
        "m1": [
            "p1": Run(agent: "claude", id: "s1"),
            "p2": Run(agent: "pi", id: "s2"),
            "p3": Run(agent: "claude", id: "s3"),
        ],
    ]
    let roles: [String: Roles] = [
        "m1": Roles(
            roles: [
                RoleEntry(id: 1, name: "LeadA"),
                RoleEntry(id: 2, name: "Worker", lead: 1),
                RoleEntry(id: 3, name: "LeadB"),
                RoleEntry(id: 4, name: "SubB", lead: 3),
            ],
            sessions: [
                RoleSession(role: 1, agent: "claude", id: "s1"),
                RoleSession(role: 2, agent: "pi", id: "s2"),
                RoleSession(role: 3, agent: "claude", id: "s3"),
            ]),
    ]
    let candidates = buildCandidates(projects: [projA, projB], runs: runs, roles: roles)

    let owned = TaskEntry(id: 1, goal: 1, title: "A", state: .doing, project: "/w/b", owner: "Worker", createdAt: 1)
    #expect(pickTarget(mid: "m1", candidates: candidates, pref: .task(owned))?.label == "Worker")

    let bySession = TaskEntry(
        id: 2, goal: 1, title: "B", state: .doing, project: "/w/b", createdAt: 1,
        sessions: [TaskSession(role: nil, agent: "pi", id: "s2", dir: "/w/a", at: 10)])
    #expect(pickTarget(mid: "m1", candidates: candidates, pref: .task(bySession))?.label == "Worker")

    let byProjectLead = TaskEntry(id: 3, goal: 1, title: "C", state: .todo, project: "/w/a", createdAt: 1)
    #expect(pickTarget(mid: "m1", candidates: candidates, pref: .task(byProjectLead))?.label == "LeadA")

    let msg = MessageEntry(
        id: 5, time: 1, kind: .ask,
        from: Sender(agent: "pi", session: "s2", role: "Worker", dir: "/w/a"))
    #expect(pickTarget(mid: "m1", candidates: candidates, pref: .message(msg))?.label == "Worker")
}

@Test func extractAndResolveChoicePromptSkillsHandlesTrailingDirectivesAndRejectsProse() {
    let single = extractChoicePromptSkills("Review the diff.\nUse skill: bcd-review.")
    #expect(single == ParsedChoicePrompt(body: "Review the diff.", skills: ["bcd-review"]))

    let multi = extractChoicePromptSkills("Use skills: bcd-review, defect-fix, BCD-REVIEW.")
    #expect(multi == ParsedChoicePrompt(body: nil, skills: ["bcd-review", "defect-fix"]))

    let prose = extractChoicePromptSkills("Use skill: check the tests carefully before shipping.")
    #expect(prose == ParsedChoicePrompt(body: "Use skill: check the tests carefully before shipping.", skills: []))

    let midText = extractChoicePromptSkills("Use skill: bcd-review.\nThen open a PR.")
    #expect(midText == ParsedChoicePrompt(body: "Use skill: bcd-review.\nThen open a PR.", skills: []))

    let available = [makeSkill("bcd-review"), makeSkill("defect-fix")]
    let loading = resolveChoiceSkills(recommended: ["BCD-Review", "missing-one", "isbell-tools"], available: available, ready: false)
    #expect(loading == ResolvedChoiceSkills(valid: ["bcd-review"], missing: []))

    let ready = resolveChoiceSkills(recommended: ["BCD-Review", "missing-one", "isbell-tools"], available: available, ready: true)
    #expect(ready == ResolvedChoiceSkills(valid: ["bcd-review"], missing: ["missing-one"]))
}

@Test func choicePromptBuildersStripOriginalSkillLineAndAppendSelectedSkills() {
    let task = TaskEntry(id: 42, goal: 1, title: "Fix scroll", state: .doing, createdAt: 1)
    let choice = Choice(label: "Code review", prompt: "Inspect layout.\nUse skill: bcd-review.")
    let taskPrompt = taskChoicePrompt(task: task, choice: choice, note: "Check iPhone SE", skills: ["defect-fix"])
    #expect(taskPrompt == """
    Task T42 (Fix scroll): Code review

    Inspect layout.

    Check iPhone SE

    Use skill: defect-fix.

    Follow isbell-tools under "Work on a task".
    """)

    let workPrompt = taskWorkPrompt(task: task, note: "Start now", skills: ["bcd-review", "defect-fix"])
    #expect(workPrompt == """
    Work on T42 (Fix scroll): Start now

    Use skills: bcd-review, defect-fix.

    Follow isbell-tools under "Work on a task".
    """)

    let msg = MessageEntry(id: 7, time: 1, kind: .ask, title: "Ship?")
    let msgPrompt = messageChoicePrompt(message: msg, choice: Choice(label: "Yes", prompt: "Use skill: bcd-review."), skills: [])
    #expect(msgPrompt == """
    Re M7 (Ship?): Yes

    Follow isbell-tools under "Tell the user".
    """)
}
