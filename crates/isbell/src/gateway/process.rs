//! `isbell.pane.processes`: the processes in a pane's foreground, as herdr lists them, with when each
//! started, which herdr does not say. A client matches an agent that reports no session to the
//! record it wrote since it started.
//! `isbell.pane.foreground`: lightweight batch foreground inspection across many panes without
//! touching `sysinfo`, keeping `shell_pid` and `cmdline` so the web can tell running shells from
//! idle ones in one roundtrip.

use std::collections::{BTreeMap, HashSet};

use futures_util::stream::{self, StreamExt};
use isbell_proto::frame::RpcError;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

use super::herdr::{Herdr, REQUEST_TIMEOUT};

const FOREGROUND_CONCURRENCY: usize = 8;
const MAX_FOREGROUND_PANES: usize = 256;

#[derive(Debug, Deserialize)]
struct Listed {
    pid: u32,
    name: String,
    #[serde(default)]
    argv: Option<Vec<String>>,
    #[serde(default)]
    cwd: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
struct Process {
    pid: u32,
    name: String,
    argv: Option<Vec<String>>,
    cwd: Option<String>,
    /// Unix milliseconds.
    started: Option<u64>,
}

pub async fn processes(herdr: &Herdr, p: Value) -> Result<Value, RpcError> {
    #[derive(Deserialize)]
    struct Params {
        pane_id: String,
    }
    let Params { pane_id } = serde_json::from_value(p).map_err(RpcError::bad_request)?;
    let info = herdr
        .request("pane.process_info", json!({ "pane_id": pane_id }), Some(REQUEST_TIMEOUT))
        .await?;
    let unexpected =
        |why: String| RpcError::new("protocol", format!("unexpected herdr process list: {why}"));
    let found = info.pointer("/process_info/foreground_processes").cloned();
    let listed: Vec<Listed> =
        serde_json::from_value(found.ok_or_else(|| unexpected("none given".into()))?)
            .map_err(|err| unexpected(err.to_string()))?;
    // Reading the process table may take a moment: off the async workers.
    let found = tokio::task::spawn_blocking(move || with_started(listed))
        .await
        .map_err(|err| RpcError::new("internal", err.to_string()))??;
    Ok(json!({ "processes": found }))
}

#[derive(Debug, Deserialize)]
struct ForegroundListed {
    pid: u32,
    name: String,
    #[serde(default)]
    argv: Option<Vec<String>>,
    #[serde(default)]
    cmdline: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
struct ForegroundProcess {
    pid: u32,
    name: String,
    argv: Option<Vec<String>>,
    cmdline: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
struct PaneForeground {
    shell_pid: Option<u32>,
    processes: Vec<ForegroundProcess>,
}

pub async fn foreground(herdr: &Herdr, p: Value) -> Result<Value, RpcError> {
    #[derive(Deserialize)]
    struct Params {
        pane_ids: Vec<String>,
    }
    let Params { pane_ids } = serde_json::from_value(p).map_err(RpcError::bad_request)?;
    let ids = dedupe_pane_ids(pane_ids);
    let results: Vec<(String, Option<PaneForeground>)> = stream::iter(ids)
        .map(|pane_id| async move {
            let info = match herdr
                .request("pane.process_info", json!({ "pane_id": pane_id }), Some(REQUEST_TIMEOUT))
                .await
            {
                Ok(info) => info,
                Err(err) => {
                    tracing::debug!(pane_id, %err, "skipping pane in foreground batch");
                    return (pane_id, None);
                }
            };
            let parsed = parse_foreground(&info);
            if parsed.is_none() {
                tracing::debug!(pane_id, "unexpected pane.process_info shape in foreground batch");
            }
            (pane_id, parsed)
        })
        .buffer_unordered(FOREGROUND_CONCURRENCY)
        .collect()
        .await;
    let panes: BTreeMap<String, PaneForeground> =
        results.into_iter().filter_map(|(id, fg)| fg.map(|v| (id, v))).collect();
    Ok(json!({ "panes": panes }))
}

fn dedupe_pane_ids(pane_ids: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    pane_ids
        .into_iter()
        .filter(|id| !id.is_empty() && seen.insert(id.clone()))
        .take(MAX_FOREGROUND_PANES)
        .collect()
}

fn parse_foreground(info: &Value) -> Option<PaneForeground> {
    let pi = info.get("process_info").filter(|v| v.is_object())?;
    let shell_pid = pi.get("shell_pid").and_then(Value::as_u64).and_then(|v| u32::try_from(v).ok());
    let listed: Vec<ForegroundListed> = match pi.get("foreground_processes") {
        Some(v) if !v.is_null() => serde_json::from_value(v.clone()).ok()?,
        _ => Vec::new(),
    };
    let processes = listed
        .into_iter()
        .map(|p| ForegroundProcess { pid: p.pid, name: p.name, argv: p.argv, cmdline: p.cmdline })
        .collect();
    Some(PaneForeground { shell_pid, processes })
}

fn with_started(listed: Vec<Listed>) -> Result<Vec<Process>, RpcError> {
    let pids: Vec<Pid> = listed.iter().map(|p| Pid::from_u32(p.pid)).collect();
    let mut sys = System::new()
        .map_err(|err| RpcError::new("unavailable", format!("cannot read this system: {err}")))?;
    sys.refresh_processes_specifics(
        ProcessesToUpdate::Some(&pids),
        true,
        ProcessRefreshKind::nothing(),
    );
    let started = |pid: u32| sys.process(Pid::from_u32(pid)).map(|p| p.start_time() * 1000);
    Ok(listed
        .into_iter()
        .map(|p| Process {
            started: started(p.pid),
            pid: p.pid,
            name: p.name,
            argv: p.argv,
            cwd: p.cwd,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_when_a_process_started() {
        let me = Listed { pid: std::process::id(), name: "isbell".into(), argv: None, cwd: None };
        let found = with_started(vec![me]).unwrap();
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap();
        assert!(found[0].started.is_some_and(|ms| ms > 0 && u128::from(ms) <= now.as_millis()));
    }

    #[test]
    fn parses_pane_foreground_with_shell_pid_and_processes() {
        let info = json!({
            "process_info": {
                "pane_id": "w1:p2",
                "shell_pid": 100,
                "foreground_processes": [
                    { "pid": 100, "name": "zsh", "argv": ["-zsh"], "cmdline": "-zsh" },
                    { "pid": 205, "name": "node", "argv": ["node", "/proj/vite.js"], "cmdline": "node /proj/vite.js" }
                ]
            }
        });
        assert_eq!(
            parse_foreground(&info),
            Some(PaneForeground {
                shell_pid: Some(100),
                processes: vec![
                    ForegroundProcess {
                        pid: 100,
                        name: "zsh".into(),
                        argv: Some(vec!["-zsh".into()]),
                        cmdline: Some("-zsh".into()),
                    },
                    ForegroundProcess {
                        pid: 205,
                        name: "node".into(),
                        argv: Some(vec!["node".into(), "/proj/vite.js".into()]),
                        cmdline: Some("node /proj/vite.js".into()),
                    },
                ],
            })
        );
    }

    #[test]
    fn parses_empty_or_null_foreground_processes_and_rejects_missing_envelope() {
        let empty = json!({ "process_info": { "pane_id": "w1:p1", "shell_pid": null } });
        assert_eq!(
            parse_foreground(&empty),
            Some(PaneForeground { shell_pid: None, processes: vec![] })
        );
        assert_eq!(parse_foreground(&json!({})), None);
        assert_eq!(parse_foreground(&json!({ "process_info": null })), None);
    }

    #[test]
    fn dedupes_and_caps_pane_ids_preserving_order() {
        let mut raw = vec!["p2".into(), "".into(), "p1".into(), "p2".into()];
        for i in 0..300 {
            raw.push(format!("x{i}"));
        }
        let ids = dedupe_pane_ids(raw);
        assert_eq!(ids.len(), MAX_FOREGROUND_PANES);
        assert_eq!(&ids[..3], ["p2", "p1", "x0"]);
    }
}
