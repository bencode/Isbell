//! `isbell hook report <agent>`: what the agent runs on each event, its event on standard input.
//! Never in the agent's way: whatever fails is said on standard error, and the hook exits 0.

use std::io::Read;
use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use super::Agent;
use super::event::{Event, tokens};
use super::store::{self, Context};

/// herdr answers at once, or not at all: the agent waits on its hook.
const HERDR_TIMEOUT: Duration = Duration::from_millis(500);

pub async fn run(agent: Agent) {
    let mut input = String::new();
    let event = std::io::stdin()
        .read_to_string(&mut input)
        .map_err(|err| err.to_string())
        .and_then(|_| serde_json::from_str::<Value>(&input).map_err(|err| err.to_string()));
    match event {
        Ok(event) => report(agent, Event::of(agent, event)).await,
        Err(err) => eprintln!("isbell hook: {err}"),
    }
    // agy waits for an answer, which lets it carry on.
    if agent == Agent::Agy {
        println!("{{}}");
    }
}

async fn report(agent: Agent, e: Event) {
    let launch = std::env::var("ISBELL_LAUNCH").ok();
    let month = chrono::Local::now().format("%Y-%m").to_string();
    if let Some(home) = crate::platform::home() {
        let store = home.join(".isbell").join("sessions");
        let cx = Context {
            store: &store,
            agent: agent.name(),
            now: crate::now_ms(),
            month: &month,
            launch: launch.as_deref().map(str::trim).filter(|l| !l.is_empty()),
        };
        if let Err(err) = store::record(&e, &cx) {
            // The session is missing from Isbell's list, and the agent's hook output says why.
            eprintln!("isbell hook: cannot record the session: {err}");
        }
    }
    if let Err(err) = tell_herdr(agent, &e).await {
        // The board shows less, and the agent's hook output says why.
        eprintln!("isbell hook: {err}");
    }
}

/// Tells herdr, for the pane the agent runs in, what the event says of it.
async fn tell_herdr(agent: Agent, e: &Event) -> Result<(), String> {
    let env = |name| std::env::var(name).ok().filter(|v| !v.is_empty());
    let (Some("1"), Some(pane), Some(socket)) =
        (env("HERDR_ENV").as_deref(), env("HERDR_PANE_ID"), env("HERDR_SOCKET_PATH"))
    else {
        return Ok(());
    };
    // A subagent's events would stand in for what the session itself is doing.
    if e.subagent || (agent == Agent::Codex && in_codex_daemon()) {
        return Ok(());
    }
    let Some(mut found) = tokens(agent, e) else { return Ok(()) };
    // Which agent reported, so what one leaves in a pane says nothing of the next there.
    found.insert("isbell_agent".into(), agent.name().into());
    // Which session runs in the pane, so Isbell's list can lead to it rather than start it again.
    found.insert("isbell_session".into(), e.session.clone().into());
    if let Some(mode) = &e.mode {
        found.insert("isbell_mode".into(), mode.as_str().into());
    }
    // An empty value tells herdr to forget the token, as none does.
    for v in found.values_mut() {
        if v.as_str() == Some("") {
            *v = Value::Null;
        }
    }
    let seq = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos() as u64);
    let request = json!({
        "id": format!("isbell:{}:{seq}", agent.name()),
        "method": "pane.report_metadata",
        "params": {"pane_id": pane, "source": format!("isbell:{}", agent.name()), "seq": seq, "tokens": found},
    });
    let answer = tokio::time::timeout(HERDR_TIMEOUT, ask(Path::new(&socket), &request))
        .await
        .map_err(|_| "herdr did not answer".to_owned())?
        .map_err(|err| format!("cannot reach herdr: {err}"))?;
    match serde_json::from_str::<Value>(&answer) {
        Ok(answer) if !answer["error"].is_null() => {
            Err(format!("herdr refused the report: {}", answer["error"]))
        }
        _ => Ok(()),
    }
}

async fn ask(socket: &Path, request: &Value) -> std::io::Result<String> {
    let stream = crate::gateway::herdr::transport::connect(socket).await?;
    let (read, mut write) = tokio::io::split(stream);
    write.write_all(format!("{request}\n").as_bytes()).await?;
    let mut answer = String::new();
    BufReader::new(read).read_line(&mut answer).await?;
    Ok(answer)
}

/// Whether Codex's shared daemon runs the hook, not the codex in the pane: the daemon serves
/// every session, with the env of the terminal that first started it, so its HERDR_PANE_ID, if
/// any, names some other pane. The nearest codex above the hook says which.
fn in_codex_daemon() -> bool {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let Ok(mut system) = System::new() else { return false };
    let mut process = |pid: Pid| {
        let kind = ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always);
        system.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), false, kind);
        system.process(pid).map(|p| (p.parent(), p.cmd().to_vec()))
    };
    let Ok(me) = sysinfo::get_current_pid() else { return false };
    let mut above = process(me).and_then(|(parent, _)| parent);
    for _ in 0..4 {
        let Some((parent, argv)) = above.and_then(&mut process) else { return false };
        if argv.first().map(Path::new).and_then(Path::file_stem).is_some_and(|p| p == "codex") {
            return argv.get(1).is_some_and(|a| a == "app-server");
        }
        above = parent;
    }
    false
}
