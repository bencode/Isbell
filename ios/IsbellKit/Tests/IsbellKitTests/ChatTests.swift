import Foundation
import Testing

@testable import IsbellKit

// The samples of web/src/model/chat/{turns,lines}.test.ts, as the record lines they stand for.

private func read(_ kind: String, _ text: String) -> [ChatTurn] {
    turnsOf(kind: kind, lines: splitLines(Data((text + "\n").utf8), atStart: true).lines)
}

/// 2026-11-07 10:00:00 UTC plus `s` seconds, in milliseconds.
private func at(_ s: Int64) -> Int64 { 1794045600000 + s * 1000 }

@Test func claudesTurnsTellWordsThinkingRepliesAndToolsWithTheirResults() throws {
    let turns = read("claude", claudeLines)
    #expect(turns.count == 3)
    let (cut, first, second) = (turns[0], turns[1], turns[2])
    #expect(cut.id == "start" && cut.you == nil)
    #expect(cut.items == [.text("the end of a turn not read")])
    #expect(first.id == "u1")
    #expect(first.you?.text == "why does the outline not jump?")
    #expect(first.model == "claude-opus-5-5")
    #expect(first.took == 11_000)
    #expect(first.items == [
        .thinking("slugs differ", ms: 6000),
        .text("Found **it**."),
        .tool(ToolItem(id: "t1", name: "Edit", target: "/w/a.ts", error: false, edit: EditCount(add: 1, del: 2), done: false)),
        .tool(ToolItem(id: "t2", name: "Bash", target: "pnpm test", output: "FAIL", error: true, done: true)),
        .note(.interrupted, text: nil),
    ])
    #expect(second.you?.text == "/model opus")
    #expect(second.at == at(30))
}

@Test func codexsCompletedItemsLeaveOutItsInstructionsAndTellHowTurnsEnded() {
    let turns = read("codex", codexLines)
    #expect(turns.count == 2)
    let (first, second) = (turns[0], turns[1])
    #expect(first.id == "q1")
    #expect(first.you == Asked(text: "tidy it", images: ["/tmp/a.png", "/tmp/isbell-uploads/0123abcd/b.png"]))
    #expect(first.model == "gpt-6.1 high")
    #expect(first.took == 9000)
    #expect(first.items == [
        .text("Reading it."),
        .tool(ToolItem(id: "c1", name: "Read", target: "a.md", output: "# A", error: false, done: true)),
        .tool(ToolItem(id: "c2", name: "Bash", target: "make", output: "no rule", error: true, done: true)),
        .tool(ToolItem(id: "f1/0", name: "Edit", target: "/w/a.md", error: false, edit: EditCount(add: 2, del: 1), done: true)),
    ])
    #expect(second.items == [.note(.interrupted, text: nil)])
    #expect(second.took == 1000)
}

@Test func aPlanPutToTheUserIsReadWholeFromClaudeAndCodex() {
    let claude = read("claude", #"{"type": "assistant", "uuid": "a1", "message": {"content": [{"type": "tool_use", "id": "p1", "name": "ExitPlanMode", "input": {"plan": "Do **it**\n\n- a"}}]}}"#)
    #expect(claude.last?.items == [.plan("Do **it**\n\n- a")])
    let codex = read("codex", #"{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "Plan", "id": "p1", "text": "Do **it**\n\n- a"}, "completed_at_ms": 2}}"#)
    #expect(codex.last?.items == [.plan("Do **it**\n\n- a")])
}

@Test func aQuestionsCallTellsWhatItAsksUnlessAnyIsMalformed() {
    func questions(_ json: String) -> [AskQuestion]? {
        let line = #"{"type": "assistant", "uuid": "a1", "message": {"content": [{"type": "tool_use", "id": "q", "name": "AskUserQuestion", "input": {"questions": \#(json)}}]}}"#
        guard case .tool(let tool)? = read("claude", line).last?.items.last else { return nil }
        return tool.questions
    }
    let good = #"{"question": "Which?", "header": "Pick", "multiSelect": true, "options": [{"label": "A", "description": "first"}, {"label": "B"}]}"#
    #expect(questions("[\(good)]") == [
        AskQuestion(question: "Which?", header: "Pick", multiSelect: true,
                    options: [.init(label: "A", description: "first"), .init(label: "B")]),
    ])
    #expect(questions(#"[\#(good), {"question": "No options"}]"#) == nil)
}

@Test func pisToolsGoByClaudeCodesNamesAndAReplyWithoutToolsEndsTheTurn() {
    let turns = read("pi", piLines)
    #expect(turns.count == 1)
    let turn = turns[0]
    #expect(turn.id == "p1")
    #expect(turn.you == Asked(text: "list it", images: ["/tmp/isbell-uploads/0123abcd/b.png"]))
    #expect(turn.model == "deepseek-v4.1-flash")
    #expect(turn.items == [
        .thinking("ls will do", ms: nil),
        .tool(ToolItem(id: "k1", name: "Edit", target: "/w/b", output: "not found", error: true,
                       edit: EditCount(add: 2, del: 1), done: true)),
        .note(.failed, text: "503"),
    ])
}

@Test func aSessionsRecordIsFoundUnderItsProjectAndNamesItsTranscript() {
    let roots: Roots = ["/w/app": RootInfo(key: "w-app-1", updated: 1), "/tmp/x": RootInfo(key: "tmp-x-2", updated: 2)]
    #expect(recordKey(roots, path: "/w/app", cwd: "/w/app/web") == "w-app-1")
    #expect(recordKey(roots, path: "/w/other", cwd: "/tmp/x") == "tmp-x-2")
    #expect(recordKey(roots, path: "/w/other", cwd: nil) == nil)
    #expect(sessionFilePath(key: "w-app-1", agent: "claude", id: "abc") == "~/.isbell/sessions/w-app-1/sessions/claude-abc.json")
    #expect(transcriptOf(#"{"agent":"claude","transcript":"/h/.claude/p/abc.jsonl"}"#) == "/h/.claude/p/abc.jsonl")
    #expect(transcriptOf(#"{"agent":"claude","transcript":"p/abc.jsonl"}"#) == nil)
    #expect(transcriptOf("{\"agent\":") == nil)
}

@Test func claudeTakesWhatWasSentWhileItWorkedAsAQuestionFromThereOn() {
    func sent(_ uuid: String, _ prompt: String, mode: String = "prompt", more: String = "") -> String {
        #"{"type": "attachment", "uuid": "\#(uuid)", "parentUuid": "a1", "timestamp": "2026-11-07T10:00:03Z", "attachment": {"type": "queued_command", "prompt": \#(prompt), "commandMode": "\#(mode)"\#(more)}}"#
    }
    let turns = read("claude", [
        #"{"type": "user", "uuid": "u1", "timestamp": "2026-11-07T10:00:01Z", "message": {"content": "look into it"}}"#,
        #"{"type": "assistant", "uuid": "a1", "parentUuid": "u1", "timestamp": "2026-11-07T10:00:02Z", "message": {"content": [{"type": "tool_use", "id": "t1", "name": "Bash", "input": {"command": "ls"}}]}}"#,
        sent("q1", #""also check the tests""#),
        sent("q2", #"[{"type": "text", "text": "[Image #1] this one"}]"#),
        sent("q3", #""ls""#, mode: "bash"),
        // Another agent's message, not the user's.
        sent("q4", #""<agent-message from=\"helper\">done</agent-message>""#, more: #", "isMeta": true"#),
        #"{"type": "user", "uuid": "r1", "parentUuid": "q2", "timestamp": "2026-11-07T10:00:04Z", "message": {"content": [{"type": "tool_result", "tool_use_id": "t1", "content": "a.ts"}]}}"#,
        #"{"type": "assistant", "timestamp": "2026-11-07T10:00:05Z", "message": {"content": [{"type": "text", "text": "On it."}]}}"#,
    ].joined(separator: "\n"))
    #expect(turns.map(\.id) == ["u1", "q1", "q2"])
    #expect(turns.map(\.you?.text) == ["look into it", "also check the tests", "[Image #1] this one"])
    #expect(turns.map(\.items) == [
        [.tool(ToolItem(id: "t1", name: "Bash", target: "ls", output: "a.ts", error: false, done: true))],
        [],
        [.text("On it.")],
    ])
}

@Test func claudesMarksAroundPastedTextAreNotTheUsersWords() throws {
    func said(_ content: String) throws -> String? {
        let line = ["type": "user", "uuid": "u1", "message": ["content": content]] as [String: Any]
        return read("claude", String(decoding: try JSONSerialization.data(withJSONObject: line), as: UTF8.self)).first?.you?.text
    }
    func pasted(_ text: String) -> String { "<pasted_content id=\"96b1\">\n\(text)\n</pasted_content id=\"96b1\">" }
    #expect(try said("\n\n\(pasted("one\n\n  two\nthree"))\n") == "one\n\n  two\nthree")
    #expect(try said("see:\n\n\(pasted("  one\n\ntwo"))\n\nwhy?") == "see:\n\n  one\n\ntwo\n\nwhy?")
    #expect(try said(pasted("is a <")) == "is a <")
    // Pasted, it is the user's, not Claude Code's own.
    #expect(try said(pasted("<system-reminder> why this?")) == "<system-reminder> why this?")
}

private let claudeLines = #"""
{"type": "assistant", "timestamp": "2026-11-07T10:00:00.000Z", "message": {"content": [{"type": "text", "text": "the end of a turn not read"}]}}
{"type": "user", "uuid": "u0", "parentUuid": "a0", "timestamp": "2026-11-07T10:00:01.000Z", "message": {"content": "asked, then gone back on"}}
{"type": "assistant", "uuid": "a1", "parentUuid": "u0", "timestamp": "2026-11-07T10:00:01.000Z", "message": {"content": [{"type": "text", "text": "dropped"}]}}
{"type": "user", "uuid": "u1", "parentUuid": "a0", "timestamp": "2026-11-07T10:00:01.000Z", "message": {"content": "why does the outline not jump?"}}
{"type": "user", "isMeta": true, "timestamp": "2026-11-07T10:00:01.000Z", "message": {"content": "Caveat: …"}}
{"type": "assistant", "timestamp": "2026-11-07T10:00:07.000Z", "message": {"model": "claude-opus-5-5", "content": [{"type": "thinking", "thinking": "slugs differ"}]}}
{"type": "assistant", "timestamp": "2026-11-07T10:00:08.000Z", "message": {"content": [{"type": "text", "text": "Found **it**."}]}}
{"type": "assistant", "timestamp": "2026-11-07T10:00:09.000Z", "message": {"content": [{"type": "tool_use", "id": "t1", "name": "Edit", "input": {"file_path": "/w/a.ts", "old_string": "a\nb", "new_string": "c"}}]}}
{"type": "assistant", "isSidechain": true, "timestamp": "2026-11-07T10:00:09.000Z", "message": {"content": [{"type": "text", "text": "a subagent"}]}}
{"type": "assistant", "timestamp": "2026-11-07T10:00:10.000Z", "message": {"content": [{"type": "tool_use", "id": "t2", "name": "Bash", "input": {"command": "pnpm test\n--run"}}]}}
{"type": "user", "timestamp": "2026-11-07T10:00:11.000Z", "message": {"content": [{"type": "tool_result", "tool_use_id": "t2", "content": "FAIL", "is_error": true}]}}
{"type": "user", "timestamp": "2026-11-07T10:00:12.000Z", "message": {"content": [{"type": "text", "text": "<task-notification>done</task-notification>"}]}}
{"type": "system", "subtype": "turn_duration", "durationMs": 11000}
{"type": "user", "uuid": "u2", "timestamp": "2026-11-07T10:00:20.000Z", "message": {"content": [{"type": "text", "text": "[Request interrupted by user]"}]}}
{"type": "user", "uuid": "u3", "timestamp": "2026-11-07T10:00:30.000Z", "message": {"content": "<command-name>/model</command-name>\n<command-args>opus</command-args>"}}
"""#

private let codexLines = #"""
{"type": "turn_context", "payload": {"model": "gpt-6.1", "effort": "high"}}
{"type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "# AGENTS.md instructions"}]}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "UserMessage", "id": "q1", "content": [{"type": "text", "text": "tidy it\n/tmp/isbell-uploads/0123abcd/b.png"}, {"type": "local_image", "path": "/tmp/a.png"}]}, "completed_at_ms": 1}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "Reasoning", "id": "r"}, "completed_at_ms": 2}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "AgentMessage", "id": "m1", "content": [{"type": "Text", "text": "Reading it."}], "phase": "commentary"}, "completed_at_ms": 3}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "CommandExecution", "id": "c1", "command": ["/bin/zsh", "-lc", "cat a.md"], "parsed_cmd": [{"type": "read", "cmd": "cat a.md", "path": "a.md"}], "aggregated_output": "# A", "exit_code": 0}, "completed_at_ms": 4}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "CommandExecution", "id": "c2", "command": ["/bin/zsh", "-lc", "make"], "parsed_cmd": [{"type": "unknown", "cmd": "make"}], "aggregated_output": "no rule", "exit_code": 2}, "completed_at_ms": 5}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "FileChange", "id": "f1", "changes": {"/w/a.md": {"type": "update", "unified_diff": "@@ -1 +1,2 @@\n-a\n+b\n+c"}}}, "completed_at_ms": 6}}
{"type": "event_msg", "payload": {"type": "task_complete", "duration_ms": 9000}}
{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "UserMessage", "id": "q2", "content": [{"type": "text", "text": "stop"}]}, "completed_at_ms": 10}}
{"type": "event_msg", "timestamp": "2026-11-07T10:00:11.000Z", "payload": {"type": "turn_aborted", "reason": "interrupted", "duration_ms": 1000}}
"""#

private let piLines = #"""
{"type": "session", "id": "s"}
{"type": "message", "id": "p1", "message": {"role": "user", "content": [{"type": "text", "text": "list it\n/tmp/isbell-uploads/0123abcd/b.png"}], "timestamp": 1}}
{"type": "message", "id": "", "message": {"role": "assistant", "model": "deepseek-v4.1-flash", "stopReason": "toolUse", "timestamp": 2, "content": [{"type": "thinking", "thinking": "ls will do"}, {"type": "toolCall", "id": "k1", "name": "edit", "arguments": {"path": "/w/b", "edits": [{"oldText": "x", "newText": "y\nz"}]}}]}}
{"type": "message", "id": "", "message": {"role": "toolResult", "toolCallId": "k1", "content": [{"type": "text", "text": "not found"}], "isError": true, "timestamp": 3}}
{"type": "message", "id": "", "message": {"role": "assistant", "stopReason": "error", "errorMessage": "503", "timestamp": 4, "content": []}}
"""#

private func asked(_ id: String, _ text: String) -> ChatTurn {
    ChatTurn(id: id, you: Asked(text: text), at: 0, took: nil, model: nil, items: [])
}

@Test func whatWasSentShowsUntilATurnAfterItsAnchorHasIt() {
    let hi = Sent(text: "hi", at: 1, after: .turn("a"))
    #expect(unrecorded([hi], turns: [asked("a", "hi")]) == [hi], "the same words before it are another turn")
    #expect(unrecorded([hi], turns: [asked("a", "x"), asked("b", "hi")]).isEmpty)
    // The agent may change what it was given, as pasted text it folds: the next turn asked is it.
    #expect(unrecorded([hi], turns: [asked("a", "x"), asked("b", "hello")]).isEmpty)
}

@Test func sentBeforeTheRecordWasReadIsKnownOnlyByItsWords() {
    let hi = Sent(text: "hi", at: 1, after: .notRead)
    #expect(unrecorded([hi], turns: nil) == [hi])
    #expect(unrecorded([hi], turns: [asked("a", "hello")]) == [hi])
    #expect(unrecorded([hi], turns: [asked("a", "hello"), asked("b", "hi")]).isEmpty)
}

@Test func mergedSendsInsideOneTurnAreBothRecorded() {
    let first = Sent(text: "one", at: 1, after: .turn("a"))
    let second = Sent(text: "two", at: 2, after: .turn("a"))
    #expect(unrecorded([first, second], turns: [asked("a", "prev"), asked("b", "one\ntwo")]).isEmpty)
}

@Test func eachTurnTakesOneSentInOrder() {
    let one = Sent(text: "one", at: 1, after: .start)
    let two = Sent(text: "two", at: 2, after: .start)
    #expect(unrecorded([one, two], turns: [asked("a", "one")]) == [two])
    #expect(unrecorded([one, two], turns: [asked("a", "x")]) == [two], "the first sent takes the first turn")
    #expect(unrecorded([one, two], turns: [asked("a", "x"), asked("b", "y")]).isEmpty)
}

@Test func sentWithUploadsIsComparedByItsWords() {
    let shot = Sent(text: "look\n/tmp/isbell-uploads/0123abcd/a.png", at: 1, after: .notRead)
    #expect(unrecorded([shot], turns: [asked("a", "look")]).isEmpty)
}

@Test func agysTurnsStripRequestShellUnwrapArgsAndAlignGenericResults() {
    #expect(readsRecord("agy"))
    let turns = read("agy", agyLines)
    #expect(turns.count == 2)
    let (first, second) = (turns[0], turns[1])
    #expect(first.id == "step 1")
    #expect(first.you == Asked(text: "Fix the test in a.ts"))
    #expect(first.model == "gemini-4-neon-high")
    #expect(first.took == 10_000)
    #expect(first.items == [
        .thinking("Inspect the file first.", ms: nil),
        .tool(ToolItem(id: "2:0", name: "Read", target: "/w/a.ts", output: "1: export const x = 1", error: false, done: true)),
        .tool(ToolItem(id: "2:1", name: "Bash", target: "pnpm test", output: "FAIL a.test.ts", error: true, done: true)),
        .tool(ToolItem(id: "5:0", name: "Edit", target: "/w/a.ts", output: "Applied edit.", error: false, edit: EditCount(add: 1, del: 2), done: true)),
        .tool(ToolItem(id: "5:1", name: "Write", target: "/w/b.ts", output: "Created file.", error: false, edit: EditCount(add: 3, del: 0), done: true)),
        .text("Fixed **a.ts**."),
    ])
    #expect(second.you == Asked(text: "truncated prompt"))
    #expect(second.items == [
        .tool(ToolItem(id: "11:0", name: "Edit", target: "/w/multi.ts", output: "Applied 2 edits.", error: false, edit: EditCount(add: 3, del: 3), done: true)),
        .tool(ToolItem(id: "11:1", name: "WebSearch", target: "isbell agy", error: false, done: false)),
        .note(.failed, text: "API error: broken pipe"),
        .note(.interrupted, text: nil),
    ])

    let literal = read("agy", #"""
    {"step_index": 0, "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE", "created_at": "2026-12-05T15:00:05Z", "content": "<USER_REQUEST>\nCheck </USER_REQUEST> handling\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>"}
    {"step_index": 1, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-05T15:00:05Z", "content": "OK"}
    """#)
    #expect(literal.count == 1)
    #expect(literal[0].you?.text == "Check </USER_REQUEST> handling")
    #expect(literal[0].took == nil)
}

private let agyLines = #"""
{"step_index": 0, "source": "MODEL", "type": "GENERIC", "status": "DONE", "created_at": "2026-12-05T15:00:00Z", "content": "orphan"}
{"step_index": 1, "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE", "created_at": "2026-12-05T15:00:01Z", "content": "<USER_REQUEST>\nFix the test in a.ts\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>"}
{"step_index": 2, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-05T15:00:02Z", "model": "gemini-4-neon-high", "thinking": "Inspect the file first.\n", "tool_calls": [{"name": "read_file", "args": {"Path": "\"/w/a.ts\""}}, {"name": "run_command", "args": {"CommandLine": "\"pnpm test\\n--run\""}}]}
{"step_index": 3, "source": "MODEL", "type": "GENERIC", "status": "DONE", "created_at": "2026-12-05T15:00:03Z", "content": "Created At: 2026-12-05T23:00:02+08:00\nCompleted At: 2026-12-05T23:00:03+08:00\n1: export const x = 1"}
{"step_index": 4, "source": "MODEL", "type": "GENERIC", "status": "ERROR", "error": "exit status 1", "created_at": "2026-12-05T15:00:04Z", "content": "Created At: 2026-12-05T23:00:03+08:00\nCompleted At: 2026-12-05T23:00:04+08:00\nFAIL a.test.ts"}
{"step_index": 5, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-05T15:00:05Z", "model": "gemini-4-neon-high", "tool_calls": [{"name": "edit_file", "args": {"Path": "\"/w/a.ts\"", "Target": "\"const x = 1\\nconst y = 2\"", "Replacement": "\"const x = 2\""}}, {"name": "write_file", "args": {"Path": "\"/w/b.ts\"", "Content": "\"line1\\nline2\\nline3\""}}]}
{"step_index": 6, "source": "MODEL", "type": "GENERIC", "status": "DONE", "created_at": "2026-12-05T15:00:06Z", "content": "Applied edit."}
{"step_index": 7, "source": "MODEL", "type": "GENERIC", "status": "DONE", "created_at": "2026-12-05T15:00:07Z", "content": "Created file."}
{"step_index": 8, "source": "SYSTEM", "type": "SYSTEM_MESSAGE", "status": "DONE", "created_at": "2026-12-05T15:00:08Z", "content": "internal"}
{"step_index": 9, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-05T15:00:11Z", "model": "gemini-4-neon-high", "content": "Fixed **a.ts**."}
{"step_index": 10, "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE", "created_at": "2026-12-05T15:00:20Z", "content": "<USER_REQUEST>\ntruncated prompt"}
{"step_index": 11, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "created_at": "2026-12-05T15:00:21Z", "tool_calls": [{"name": "edit_file", "args": {"Path": "\"/w/multi.ts\"", "Edits": "[{\"Target\":\"a\\nb\",\"Replacement\":\"c\"},{\"Target\":\"d\",\"Replacement\":\"e\\nf\"}]"}}, {"name": "search_web", "args": {"query": "\"isbell agy\""}}]}
{"step_index": 12, "source": "MODEL", "type": "GENERIC", "status": "DONE", "created_at": "2026-12-05T15:00:22Z", "content": "Applied 2 edits."}
{"step_index": 13, "source": "SYSTEM", "type": "ERROR_MESSAGE", "status": "DONE", "created_at": "2026-12-05T15:00:23Z", "error": "API error: broken pipe"}
{"step_index": 14, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "CANCELED", "created_at": "2026-12-05T15:00:24Z"}
"""#
