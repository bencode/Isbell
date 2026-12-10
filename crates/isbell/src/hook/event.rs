//! What an agent tells its hook, as Claude Code tells it: agy's own events are told the same way
//! here; pi's extension tells them so itself.

use std::path::Path;
use std::sync::LazyLock;

use serde_json::{Map, Value, json};

use super::store::collapse;

pub struct Event {
    /// `hook_event_name`.
    pub event: Option<String>,
    pub session: Option<String>,
    pub cwd: Option<String>,
    /// Where the agent keeps the conversation itself, which the chat is read from.
    pub transcript: Option<String>,
    pub prompt: Option<String>,
    /// A subagent's event (`agent_id`), which stands for neither the session nor its pane.
    pub subagent: bool,
    pub tool: Option<String>,
    pub tool_input: Value,
    pub mode: Option<String>,
}

fn text(e: &Value, key: &str) -> Option<String> {
    e[key].as_str().map(str::to_owned)
}

impl Event {
    pub fn of(agent: &str, e: Value) -> Event {
        if agent == "agy" {
            return agy(&e);
        }
        Event {
            event: text(&e, "hook_event_name"),
            session: text(&e, "session_id"),
            cwd: text(&e, "cwd"),
            transcript: text(&e, "transcript_path"),
            prompt: text(&e, "prompt"),
            subagent: truthy(&e["agent_id"]),
            tool: text(&e, "tool_name"),
            tool_input: e["tool_input"].clone(),
            mode: text(&e, "permission_mode").filter(|m| !m.is_empty()),
        }
    }

    /// What the session was asked, when this is a prompt the user gave: Claude Code submits a
    /// background task's end itself.
    pub fn asked(&self) -> Option<&str> {
        let prompt = self.prompt.as_deref().filter(|_| self.is("UserPromptSubmit"))?;
        (!prompt.is_empty() && !prompt.starts_with("<task-notification>")).then_some(prompt)
    }

    pub fn is(&self, name: &str) -> bool {
        self.event.as_deref() == Some(name)
    }
}

/// As Python takes a value to be true.
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => !o.is_empty(),
    }
}

/// agy's camelCase events, by the names Claude Code gives them.
fn agy(e: &Value) -> Event {
    let event = match e["hookEventName"].as_str() {
        Some("SessionStart") => Some("SessionStart"),
        Some("PreInvocation") => Some("UserPromptSubmit"),
        Some("Stop") => Some("Stop"),
        _ => None,
    };
    let cwd = e["cwd"]
        .as_str()
        .filter(|c| Path::new(c).is_absolute())
        .or_else(|| e["workspacePaths"][0].as_str());
    let prompt = (event == Some("UserPromptSubmit"))
        .then(|| unwrap_user_request(e["lastUserInput"].as_str().unwrap_or_default()));
    Event {
        event: event.map(str::to_owned),
        session: text(e, "conversationId"),
        cwd: cwd.map(str::to_owned),
        transcript: e["transcriptPath"].as_str().and_then(full_transcript),
        prompt,
        subagent: false,
        tool: None,
        tool_input: Value::Null,
        mode: None,
    }
}

/// agy's prompt, out of the `<USER_REQUEST>` it wraps it in.
fn unwrap_user_request(s: &str) -> String {
    let rest = s.trim_start();
    let Some(rest) = rest.strip_prefix("<USER_REQUEST>") else { return s.to_owned() };
    let rest = rest.strip_prefix("\r\n").or_else(|| rest.strip_prefix('\n')).unwrap_or(rest);
    // As agent-hook.sh has it, the line break before the closing tag stays: prompts are collapsed.
    rest.rfind("</USER_REQUEST>").map_or(rest, |end| &rest[..end]).to_owned()
}

/// agy writes a truncated transcript.jsonl beside an untruncated transcript_full.jsonl.
fn full_transcript(path: &str) -> Option<String> {
    let path = Path::new(path);
    if !path.is_absolute() {
        return None;
    }
    if path.file_name().is_some_and(|n| n == "transcript.jsonl") {
        let full = path.with_file_name("transcript_full.jsonl");
        if full.exists() {
            return Some(full.to_string_lossy().into_owned());
        }
    }
    Some(path.to_string_lossy().into_owned())
}

static CLEAR_TOOL: LazyLock<Map<String, Value>> =
    LazyLock::new(|| map(json!({"isbell_tool": null, "isbell_target": null})));
static CLEAR_WAIT: LazyLock<Map<String, Value>> =
    LazyLock::new(|| map(json!({"isbell_wait_tool": null, "isbell_wait_target": null})));

fn map(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => unreachable!("an object"),
    }
}

fn with(mut base: Map<String, Value>, more: &[&Map<String, Value>]) -> Map<String, Value> {
    for m in more {
        base.extend(m.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    base
}

/// What the event tells herdr of the pane: what the turn was asked, the tool it runs, the tool it
/// asks leave to run; none for an event that tells nothing.
pub fn tokens(agent: &str, e: &Event) -> Option<Map<String, Value>> {
    let named = || named(agent, e.tool.as_deref().unwrap_or_default(), &e.tool_input);
    let found = match e.event.as_deref()? {
        "SessionStart" => with(map(json!({"isbell_ask": null})), &[&CLEAR_TOOL, &CLEAR_WAIT]),
        "UserPromptSubmit" => {
            let prompt = e.prompt.as_deref().unwrap_or_default();
            // Claude Code submits a background task's end itself; the question stays the user's.
            if prompt.starts_with("<task-notification>") {
                with(Map::new(), &[&CLEAR_TOOL, &CLEAR_WAIT])
            } else {
                with(map(json!({"isbell_ask": collapse(prompt)})), &[&CLEAR_TOOL, &CLEAR_WAIT])
            }
        }
        "PreToolUse" => {
            let (tool, on) = named();
            // A request turned down never reaches PostToolUse; the next tool means it is over.
            let on = on.map(|on| collapse(&on));
            with(map(json!({"isbell_tool": tool, "isbell_target": on})), &[&CLEAR_WAIT])
        }
        "PermissionRequest" => {
            let (tool, on) = named();
            map(json!({"isbell_wait_tool": tool, "isbell_wait_target": on.map(|on| collapse(&on))}))
        }
        "PostToolUse" => CLEAR_WAIT.clone(),
        "Stop" => with(Map::new(), &[&CLEAR_TOOL, &CLEAR_WAIT]),
        _ => return None,
    };
    Some(found)
}

/// The tool by the name the board knows, and what it works on: a Codex patch is an edit.
fn named(agent: &str, tool: &str, input: &Value) -> (String, Option<String>) {
    if tool == "apply_patch" {
        let patch = input["command"].as_str().unwrap_or_default();
        let files: Vec<&str> = patch
            .lines()
            .filter_map(|l| {
                ["*** Add File: ", "*** Update File: ", "*** Delete File: "]
                    .iter()
                    .find_map(|p| l.strip_prefix(p))
            })
            .map(|f| base_name(f.trim()))
            .collect();
        return ("Edit".into(), (!files.is_empty()).then(|| files.join(", ")));
    }
    (tool.to_owned(), target(agent, tool, input))
}

/// What the tool works on, as one short line.
fn target(agent: &str, tool: &str, i: &Value) -> Option<String> {
    if !i.is_object() {
        return None;
    }
    let s = |key: &str| i[key].as_str().filter(|v| !v.is_empty()).map(str::to_owned);
    let file = |key: &str| s(key).map(|p| base_name(&p).to_owned()).filter(|n| !n.is_empty());
    match tool {
        // Codex's description, when it asks leave, is why its sandbox stopped the command.
        "Bash" if agent == "codex" => i["command"].as_str().map(str::to_owned),
        "Bash" => s("description").or_else(|| i["command"].as_str().map(str::to_owned)),
        "Read" | "Write" | "Edit" | "MultiEdit" => file("file_path"),
        "NotebookEdit" => file("notebook_path"),
        "Grep" | "Glob" => i["pattern"].as_str().map(str::to_owned),
        "WebFetch" => i["url"].as_str().map(str::to_owned),
        "WebSearch" => i["query"].as_str().map(str::to_owned),
        "Agent" | "Task" => i["description"].as_str().map(str::to_owned),
        "ExitPlanMode" => {
            let plan = i["plan"].as_str().unwrap_or_default();
            let line = plan.lines().find(|l| !l.trim().is_empty()).unwrap_or_default();
            Some(line.trim_start_matches('#').trim().to_owned()).filter(|l| !l.is_empty())
        }
        _ => None,
    }
}

/// The last part of a path, `/` or (as Python's `os.path.basename` has it on Windows) `\`.
fn base_name(path: &str) -> &str {
    let separators: &[char] = if cfg!(windows) { &['/', '\\'] } else { &['/'] };
    path.rsplit(separators).next().unwrap_or(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn claude(e: Value) -> Event {
        Event::of("claude", e)
    }

    #[test]
    fn a_tool_is_told_by_what_it_works_on() {
        let e = claude(json!({"hook_event_name": "PreToolUse", "tool_name": "Edit",
            "tool_input": {"file_path": "/a/b/c.rs"}}));
        let found = tokens("claude", &e).unwrap();
        assert_eq!(found["isbell_tool"], "Edit");
        assert_eq!(found["isbell_target"], "c.rs");
        assert_eq!(found["isbell_wait_tool"], Value::Null);
        assert!(!found.contains_key("isbell_ask"));
    }

    #[test]
    fn a_codex_patch_is_an_edit_of_its_files() {
        let patch = "*** Begin Patch\n*** Update File: /w/a.rs\n@@\n*** Add File: /w/b.rs\n";
        let e = Event::of(
            "codex",
            json!({"hook_event_name": "PermissionRequest",
            "tool_name": "apply_patch", "tool_input": {"command": patch}}),
        );
        let found = tokens("codex", &e).unwrap();
        assert_eq!(
            (found["isbell_wait_tool"].as_str(), found["isbell_wait_target"].as_str()),
            (Some("Edit"), Some("a.rs, b.rs"))
        );
    }

    #[test]
    fn a_prompt_is_asked_unless_the_agent_sent_it_itself() {
        let ask = |p: &str| claude(json!({"hook_event_name": "UserPromptSubmit", "prompt": p}));
        assert_eq!(ask("fix\n  it").asked(), Some("fix\n  it"));
        assert_eq!(tokens("claude", &ask("fix\n  it")).unwrap()["isbell_ask"], "fix it");
        assert_eq!(ask("<task-notification>x").asked(), None);
        assert!(
            !tokens("claude", &ask("<task-notification>x")).unwrap().contains_key("isbell_ask")
        );
        assert_eq!(claude(json!({"hook_event_name": "Stop", "prompt": "x"})).asked(), None);
        assert!(tokens("claude", &claude(json!({"hook_event_name": "Notification"}))).is_none());
    }

    #[test]
    fn agy_is_told_as_claude_code() {
        let e = Event::of(
            "agy",
            json!({"hookEventName": "PreInvocation", "conversationId": "c1",
            "cwd": "rel", "workspacePaths": ["/w/p"],
            "lastUserInput": "<USER_REQUEST>\nhello\n</USER_REQUEST>"}),
        );
        assert!(e.is("UserPromptSubmit"));
        assert_eq!((e.session.as_deref(), e.cwd.as_deref()), (Some("c1"), Some("/w/p")));
        assert_eq!(e.asked(), Some("hello\n"));
        assert_eq!(unwrap_user_request("  <USER_REQUEST>\nhi"), "hi");
        assert_eq!(unwrap_user_request("plain"), "plain");
    }

    #[test]
    fn a_plan_is_told_by_its_first_line() {
        let i = json!({"plan": "\n## Make it so\nthen"});
        assert_eq!(target("claude", "ExitPlanMode", &i).as_deref(), Some("Make it so"));
        let bash = json!({"command": "ls", "description": "List"});
        assert_eq!(target("claude", "Bash", &bash).as_deref(), Some("List"));
        assert_eq!(target("codex", "Bash", &bash).as_deref(), Some("ls"));
    }
}
