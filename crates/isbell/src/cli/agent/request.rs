//! What each agent command asks of herdr on the target machine: the method, its params, and how
//! long to wait for the answer.

use std::time::Duration;

use clap::ValueEnum;
use isbell_proto::state::{Agent, AgentStatus, MachineState};
use serde_json::{Map, Value, json};

use crate::book::live::LABEL;
use crate::cli::output::CliError;

/// What sets a label, let through by gateways since labels came.
pub const LABEL_METHOD: &str = "pane.report_metadata";

/// Slightly above the gateway's 30s so its own timeout error arrives first.
const CALL_TIMEOUT: Duration = Duration::from_secs(35);
/// The gateway's worst case: workspace 30s + busy retries 10s + start 35s + ready 30s + prompt 30s
/// = 135s, plus a margin so its own error arrives first.
pub const START_TIMEOUT: Duration = Duration::from_secs(150);
const WAIT_MARGIN: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, ValueEnum)]
pub enum Source {
    Visible,
    Recent,
    RecentUnwrapped,
}

impl Source {
    fn as_str(self) -> &'static str {
        match self {
            Source::Visible => "visible",
            Source::Recent => "recent",
            Source::RecentUnwrapped => "recent_unwrapped",
        }
    }
}

#[derive(Clone, Copy, ValueEnum)]
pub enum Status {
    Idle,
    Working,
    Blocked,
    Done,
    Unknown,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Status::Idle => "idle",
            Status::Working => "working",
            Status::Blocked => "blocked",
            Status::Done => "done",
            Status::Unknown => "unknown",
        }
    }
}

/// A herdr method call, sent through the gateway's `herdr` passthrough.
pub struct HerdrRequest {
    pub method: &'static str,
    pub params: Value,
    pub timeout: Option<Duration>,
}

impl HerdrRequest {
    pub fn passthrough(&self) -> Value {
        json!({"method": self.method, "params": self.params})
    }
}

/// What to wait for: any of `until` (herdr's default when empty), for up to `timeout_ms` (herdr
/// waits indefinitely when unset).
pub struct WaitSpec {
    pub until: Vec<Status>,
    pub timeout_ms: Option<u64>,
}

impl WaitSpec {
    /// Only the keys that are set, so herdr applies its own defaults.
    fn fields(&self) -> Map<String, Value> {
        let statuses: Vec<&str> = self.until.iter().map(|s| s.as_str()).collect();
        let until = (!statuses.is_empty()).then(|| ("until".to_owned(), json!(statuses)));
        let timeout = self.timeout_ms.map(|ms| ("timeout_ms".to_owned(), json!(ms)));
        until.into_iter().chain(timeout).collect()
    }

    /// As long as herdr waits, plus a margin so its own answer arrives first.
    fn call_timeout(&self) -> Option<Duration> {
        self.timeout_ms.map(|ms| Duration::from_millis(ms) + WAIT_MARGIN)
    }
}

fn request(method: &'static str, params: Value, timeout: Option<Duration>) -> HerdrRequest {
    HerdrRequest { method, params, timeout }
}

pub fn read(agent: &str, source: Source, lines: Option<u32>, ansi: bool) -> HerdrRequest {
    let format = if ansi { "ansi" } else { "text" };
    let params = json!({
        "target": agent, "source": source.as_str(), "lines": lines,
        "format": format, "strip_ansi": !ansi,
    });
    request("agent.read", params, Some(CALL_TIMEOUT))
}

pub fn prompt(agent: &str, text: &str, wait: Option<WaitSpec>) -> HerdrRequest {
    match wait {
        None => request("agent.prompt", json!({"target": agent, "text": text}), Some(CALL_TIMEOUT)),
        Some(spec) => {
            let params = json!({"target": agent, "text": text, "wait": spec.fields()});
            request("agent.prompt", params, spec.call_timeout())
        }
    }
}

pub fn wait(agent: &str, spec: WaitSpec) -> HerdrRequest {
    let target = ("target".to_owned(), json!(agent));
    let params = [target].into_iter().chain(spec.fields()).collect();
    request("agent.wait", Value::Object(params), spec.call_timeout())
}

pub fn send_keys(agent: &str, keys: Vec<String>) -> HerdrRequest {
    request("agent.send_keys", json!({"target": agent, "keys": keys}), Some(CALL_TIMEOUT))
}

pub fn rename(agent: &str, name: Option<String>) -> HerdrRequest {
    request("agent.rename", json!({"target": agent, "name": name}), Some(CALL_TIMEOUT))
}

/// The longest label, in characters: herdr cuts what is longer, without a word.
const MAX_LABEL: usize = 80;

pub fn check_label(text: &str) -> Result<(), CliError> {
    let fits = !text.trim().is_empty() && text.chars().count() <= MAX_LABEL;
    if fits && !text.chars().any(char::is_control) {
        return Ok(());
    }
    let message = format!("a label is one line of 1 to {MAX_LABEL} characters");
    Err(CliError::new("bad_label", message))
}

/// Labels the pane, or clears its label. Without a `seq`, so that the last written holds: herdr
/// would drop one from a machine whose clock is behind the last writer's.
pub fn label(pane_id: &str, text: Option<&str>) -> HerdrRequest {
    let params = json!({"pane_id": pane_id, "source": "isbell-label", "tokens": {LABEL: text}});
    request(LABEL_METHOD, params, Some(CALL_TIMEOUT))
}

pub fn close(pane_id: &str) -> HerdrRequest {
    request("pane.close", json!({"pane_id": pane_id}), Some(CALL_TIMEOUT))
}

pub fn list() -> HerdrRequest {
    request("agent.list", json!({}), Some(CALL_TIMEOUT))
}

/// The command that ends an agent of `kind` cleanly, keeping its session to resume; none for a kind
/// not known.
pub fn exit_command(kind: Option<&str>) -> Option<&'static str> {
    match kind? {
        "claude" | "agy" => Some("/exit"),
        "codex" | "pi" => Some("/quit"),
        _ => None,
    }
}

/// The keys that type `text` into an agent's input and send it, as the user would: herdr takes a
/// prompt (`agent.prompt`) only from an agent it saw start, and an exit command ends any.
pub fn typed(text: &str) -> Vec<String> {
    text.chars().map(String::from).chain(["enter".to_owned()]).collect()
}

pub fn get(agent: &str) -> HerdrRequest {
    request("agent.get", json!({"target": agent}), Some(CALL_TIMEOUT))
}

/// The status of the agent herdr's `agent.get` answered with, as herdr has it now: unknown when it
/// says none.
pub fn status_in(got: &Value) -> AgentStatus {
    serde_json::from_value(got["agent"]["agent_status"].clone()).unwrap_or(AgentStatus::Unknown)
}

/// Why the agent `label` names cannot be stopped as it stands: one at work or asking would lose
/// what it does.
pub fn stop_refused(label: &str, status: AgentStatus) -> Option<CliError> {
    let busy = match status {
        AgentStatus::Idle | AgentStatus::Done => return None,
        AgentStatus::Working => "it is working",
        AgentStatus::Blocked => "it is waiting for an answer",
        AgentStatus::Unknown => "its status is not known",
    };
    let message = format!("{label} is not stopped: {busy}; stop it once it is idle");
    Some(CliError::new("agent_busy", message))
}

/// Whether herdr's `agent.list` still has an agent of `kind` in the pane.
pub fn runs_in(list: &Value, pane_id: &str, kind: Option<&str>) -> bool {
    let agents = list["agents"].as_array().map_or(&[][..], Vec::as_slice);
    agents.iter().any(|a| a["pane_id"] == pane_id && kind.is_none_or(|k| a["agent"] == k))
}

/// An agent of `state` by pane id or herdr name, else by its name: the role it runs as, in any case.
pub fn find_agent<'s>(state: &'s MachineState, agent: &str) -> Result<&'s Agent, CliError> {
    let agents = &state.agents;
    let role =
        |a: &&Agent| a.role.as_ref().is_some_and(|r| r.to_lowercase() == agent.to_lowercase());
    let found = agents
        .iter()
        .find(|a| a.pane_id == agent || a.name.as_deref() == Some(agent))
        .or_else(|| agents.iter().find(role));
    found.ok_or_else(|| {
        let message = format!("no agent {agent:?} on {}", state.machine.name);
        CliError::new("agent_not_found", message)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_is_stopped_by_its_own_command_and_only_when_idle_or_done() {
        assert_eq!(exit_command(Some("claude")), Some("/exit"));
        assert_eq!(exit_command(Some("codex")), Some("/quit"));
        assert_eq!(exit_command(Some("pi")), Some("/quit"));
        assert_eq!(exit_command(Some("vim")), None);
        assert_eq!(typed("/quit"), ["/", "q", "u", "i", "t", "enter"]);
        assert!(stop_refused("Euler", AgentStatus::Idle).is_none());
        assert!(stop_refused("Euler", AgentStatus::Done).is_none());
        assert!(stop_refused("Euler", AgentStatus::Working).is_some());
        assert!(stop_refused("Euler", AgentStatus::Blocked).is_some());
        // As herdr has it now, which the published state may not have caught up with.
        let got = |status: &str| json!({"agent": {"pane_id": "p1", "agent_status": status}});
        assert_eq!(status_in(&got("working")), AgentStatus::Working);
        assert_eq!(status_in(&got("idle")), AgentStatus::Idle);
        assert_eq!(status_in(&got("thinking")), AgentStatus::Unknown);
        assert_eq!(status_in(&json!({})), AgentStatus::Unknown);
        let list = json!({"agents": [{"pane_id": "p1", "agent": "claude"}]});
        assert!(runs_in(&list, "p1", Some("claude")));
        assert!(!runs_in(&list, "p1", Some("codex")) && !runs_in(&list, "p2", None));
    }

    #[test]
    fn a_label_is_a_line_herdr_keeps_whole() {
        let refused = |text: &str| check_label(text).err().map(|e| e.code);
        assert!(refused(&"写".repeat(80)).is_none());
        for bad in ["写".repeat(81), "a\nb".into(), "  ".into(), String::new()] {
            assert_eq!(refused(&bad).as_deref(), Some("bad_label"), "{bad:?}");
        }
    }

    #[test]
    fn wait_specs_carry_only_what_is_set() {
        let spec = |until: Vec<Status>, timeout_ms| WaitSpec { until, timeout_ms };
        assert_eq!(wait("a", spec(vec![], None)).params, json!({"target": "a"}));
        assert_eq!(wait("a", spec(vec![], None)).timeout, None, "waits as long as herdr does");
        let both = wait("a", spec(vec![Status::Idle, Status::Blocked], Some(5000)));
        assert_eq!(
            both.params,
            json!({"target": "a", "until": ["idle", "blocked"], "timeout_ms": 5000})
        );
        assert_eq!(both.timeout, Some(Duration::from_millis(5000) + WAIT_MARGIN));
    }

    #[test]
    fn prompts_wait_only_when_asked() {
        let quick = prompt("a", "hi", None);
        assert_eq!(
            (quick.params, quick.timeout),
            (json!({"target": "a", "text": "hi"}), Some(CALL_TIMEOUT))
        );
        let waiting = prompt("a", "hi", Some(WaitSpec { until: vec![], timeout_ms: None }));
        assert_eq!(
            (waiting.params, waiting.timeout),
            (json!({"target": "a", "text": "hi", "wait": {}}), None)
        );
    }

    #[test]
    fn an_agent_is_found_by_pane_or_herdr_name_before_its_role() {
        let state: MachineState = serde_json::from_value(json!({
            "machine": {"id": "m", "name": "mini", "hostname": "mini", "os": "macos", "version": "0"},
            "boot": 0, "rev": 0, "herdr": {"status": "ready"},
            "caps": {"methods": [], "agentKinds": []}, "shares": [],
            "agents": [
                {"paneId": "w1:p1", "name": "euler", "status": "idle", "statusSince": 0},
                {"paneId": "w2:p1", "role": "Euler", "status": "idle", "statusSince": 0},
            ],
        }))
        .unwrap();
        let pane = |agent| find_agent(&state, agent).map(|a| a.pane_id.as_str()).ok();
        assert_eq!(pane("euler"), Some("w1:p1"), "a herdr name first");
        assert_eq!(pane("EULER"), Some("w2:p1"), "then a role, in any case");
        assert_eq!(pane("w2:p1"), Some("w2:p1"));
        assert_eq!(pane("gauss"), None);
    }

    #[test]
    fn reads_text_unless_ansi_is_kept() {
        let text = read("a", Source::RecentUnwrapped, Some(5), false).params;
        assert_eq!(
            text,
            json!({"target": "a", "source": "recent_unwrapped", "lines": 5, "format": "text", "strip_ansi": true})
        );
        let ansi = read("a", Source::Visible, None, true).params;
        assert_eq!((&ansi["format"], &ansi["strip_ansi"]), (&json!("ansi"), &json!(false)));
    }
}
