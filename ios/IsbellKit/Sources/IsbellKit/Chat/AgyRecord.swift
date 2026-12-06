// Antigravity CLI (agy)'s transcript (a JSON line per step): user inputs wrapped in
// <USER_REQUEST>, planner responses with thinking, text and tool calls whose args are JSON-encoded
// strings, followed in order by GENERIC tool result steps. As web/src/model/chat/agy.ts.

import Foundation

/// agy's tools by Claude Code's names, as the chat shows them.
private let tools: [String: String] = [
    "run_command": "Bash",
    "read_file": "Read",
    "write_file": "Write",
    "edit_file": "Edit",
    "search_web": "WebSearch",
    "invoke_subagent": "Agent",
]

private func unwrapRequest(_ raw: String) -> String {
    if let match = raw.firstMatch(of: /^\s*<USER_REQUEST>\r?\n?([\s\S]*)\r?\n?<\/USER_REQUEST>/) {
        return String(match.1)
    }
    return raw.replacing(/^\s*<USER_REQUEST>\r?\n?/, with: "")
}

/// Each value in agy's transcript `tool_calls[].args` is stored as a JSON-encoded string.
private func unwrapValue(_ value: JSON) -> JSON {
    guard case .string(let s) = value else { return value }
    return (try? JSONDecoder().decode(JSON.self, from: Data(s.utf8))) ?? value
}

private func unwrapArgs(_ raw: JSON?) -> [String: JSON]? {
    guard case .object(let fields)? = raw else { return nil }
    return fields.mapValues(unwrapValue)
}

/// Maps agy tool arguments onto Claude Code's field names so `targetOf` and `editOf` work unchanged.
private func inputOf(_ name: String, _ raw: JSON?) -> JSON? {
    guard let args = unwrapArgs(raw) else { return nil }
    var out = args
    if name == "Bash", let cmd = args["CommandLine"] { out["command"] = cmd }
    if (name == "Read" || name == "Write" || name == "Edit"), let path = args["Path"] {
        out["file_path"] = path
    }
    if name == "Write", let content = args["Content"] { out["content"] = content }
    if name == "Edit" {
        if let target = args["Target"] { out["old_string"] = target }
        if let replacement = args["Replacement"] { out["new_string"] = replacement }
        if case .array? = args["Edits"] {
            let mapped: [JSON] = objects(args["Edits"]).map { e in
                var item: [String: JSON] = [:]
                if let t = e["Target"] { item["old_string"] = t }
                if let r = e["Replacement"] { item["new_string"] = r }
                return .object(item)
            }
            out["edits"] = .array(mapped)
        }
    }
    if name == "Agent", let desc = args["Role"] ?? args["Prompt"] {
        out["description"] = desc
    }
    return .object(out)
}

func agyEntries(_ lines: [JSON]) -> [Entry] {
    var out: [Entry] = []
    var pendingTools: [String] = []
    var turnStartAt: Int64 = 0
    var stepSeq: Int64 = 0

    for line in lines where isObject(line) {
        let type = text(line["type"])
        let status = text(line["status"])
        let at = isoTime(line["created_at"])
        let stepIndex = number(line["step_index"])
        let step = stepIndex ?? stepSeq
        stepSeq += 1

        switch type {
        case "USER_INPUT":
            pendingTools.removeAll()
            turnStartAt = at
            let words = unwrapRequest(text(line["content"]))
            let (said, images) = splitUploads(words)
            if said.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && images.isEmpty { continue }
            let id = stepIndex.map { "step \($0)" } ?? String(at != 0 ? at : step)
            out.append(.you(id: id, at: at, Asked(text: said, images: images)))

        case "PLANNER_RESPONSE":
            pendingTools.removeAll()
            let model = text(line["model"])
            if !model.isEmpty { out.append(.model(model)) }
            let thinking = text(line["thinking"]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !thinking.isEmpty { out.append(.item(at: at, .thinking(thinking, ms: nil))) }
            let content = text(line["content"])
            if !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                out.append(.item(at: at, .text(content)))
            }
            let calls = objects(line["tool_calls"])
            for (i, call) in calls.enumerated() {
                let rawName = text(call["name"])
                if rawName.isEmpty { continue }
                let name = tools[rawName] ?? rawName
                let input = inputOf(name, call["args"])
                let id = "\(step):\(i)"
                pendingTools.append(id)
                out.append(.item(at: at, .tool(ToolItem(
                    id: id, name: name, target: targetOf(name, input),
                    error: false, edit: editOf(name, input), done: false
                ))))
            }
            if status == "CANCELED" {
                out.append(.item(at: at, .note(.interrupted, text: nil)))
            } else if status == "ERROR" {
                let err = text(line["error"])
                out.append(.item(at: at, .note(.failed, text: err.isEmpty ? nil : err)))
            }
            if calls.isEmpty && status == "DONE" {
                let took: Int64? = turnStartAt > 0 && at > turnStartAt ? at - turnStartAt : nil
                out.append(.end(took: took))
            }

        case "GENERIC" where text(line["source"]) == "MODEL":
            guard !pendingTools.isEmpty else { continue }
            let id = pendingTools.removeFirst()
            let stripped = text(line["content"]).replacing(/^(?:(?:Created|Completed) At: [^\r\n]*\r?\n)+/, with: "")
            let errText = text(line["error"])
            let isError = status == "ERROR" || status == "CANCELED" || !errText.isEmpty
            out.append(.result(id: id, output: stripped.isEmpty ? errText : stripped, error: isError))

        case "ERROR_MESSAGE":
            let err = text(line["error"])
            let msg = err.isEmpty ? text(line["content"]) : err
            out.append(.item(at: at, .note(.failed, text: msg.isEmpty ? nil : msg)))

        default:
            break
        }
    }

    return out
}
