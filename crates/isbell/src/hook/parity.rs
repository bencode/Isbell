//! The records agent-hook.sh keeps with Python and those `isbell hook` keeps are the same: the same
//! events, given to both, leave the same files in their stores, but for the times they were kept.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::{Value, json};

use super::event::Event;
use super::store::{Context, record};
use super::{Agent, SCRIPT};

/// The script's Python reporter.
fn python_report() -> &'static str {
    let start = SCRIPT.find("REPORT=$(cat <<'PY'\n").unwrap() + "REPORT=$(cat <<'PY'\n".len();
    let end = start + SCRIPT[start..].find("\nPY\n)").unwrap();
    &SCRIPT[start..end]
}

/// The files under `store`, each as its JSON values without the times in them.
fn contents(store: &Path) -> BTreeMap<String, Vec<Value>> {
    let mut found = BTreeMap::new();
    let mut dirs = vec![store.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                dirs.push(path);
                continue;
            }
            let name = path.strip_prefix(store).unwrap().to_string_lossy().into_owned();
            if name == ".lock" {
                continue;
            }
            let text = std::fs::read_to_string(&path).unwrap();
            let values = text.lines().map(|l| untimed(serde_json::from_str(l).unwrap())).collect();
            found.insert(name, values);
        }
    }
    found
}

fn untimed(v: Value) -> Value {
    match v {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .filter(|(k, _)| !["started", "updated"].contains(&k.as_str()))
                .map(|(k, v)| (k, untimed(v)))
                .collect(),
        ),
        Value::Array(list) => Value::Array(list.into_iter().map(untimed).collect()),
        other => other,
    }
}

#[test]
fn the_shell_hook_and_isbell_keep_the_same_records() {
    if Command::new("python3").arg("-V").output().is_err() {
        eprintln!("no python3: nothing to compare with");
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let work = dir.path().canonicalize().unwrap().join("work");
    let repo = work.join("app");
    let sub = repo.join("src").join("deep");
    let plain = work.join("notes");
    // A worktree of the repository, its .git a file naming where git keeps it.
    let tree = work.join("app-fix");
    for d in [&sub, &repo.join(".git").join("worktrees").join("app-fix"), &plain, &tree] {
        std::fs::create_dir_all(d).unwrap();
    }
    let gitdir = format!("gitdir: {}/.git/worktrees/app-fix\n", repo.display());
    std::fs::write(tree.join(".git"), gitdir).unwrap();
    let tree = tree.to_str().unwrap();
    let (repo, sub, plain) =
        (repo.to_str().unwrap(), sub.to_str().unwrap(), plain.to_str().unwrap());
    let events = [
        (Agent::Claude, json!({"hook_event_name": "SessionStart", "session_id": "s1", "cwd": sub})),
        (Agent::Claude, json!({"hook_event_name": "Stop", "session_id": "s1", "cwd": sub})),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "s1", "cwd": sub,
            "prompt": "  fix\n the   build ", "transcript_path": "/t/s1.jsonl"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "s1", "cwd": sub,
            "prompt": "<task-notification>done</task-notification>"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "s1", "cwd": sub,
            "prompt": "and the tests ".repeat(30), "agent_id": "sub"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "s1", "cwd": sub,
            "prompt": "and the tests ".repeat(30)}),
        ),
        (
            Agent::Codex,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "c1",
            "cwd": format!("{repo}/"), "prompt": "review"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "n1", "cwd": plain,
            "prompt": "jot"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "r1", "cwd": "rel",
            "prompt": "lost"}),
        ),
        (
            Agent::Agy,
            json!({"hookEventName": "PreInvocation", "conversationId": "a1",
            "workspacePaths": [repo], "lastUserInput": "<USER_REQUEST>\nhi there\n</USER_REQUEST>"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "w1", "cwd": tree,
            "prompt": "fix it in the worktree"}),
        ),
        (
            Agent::Claude,
            json!({"hook_event_name": "UserPromptSubmit", "session_id": "u1", "cwd": plain,
            "prompt": format!("\u{1c}café\u{a0} {}", "日本語のテキスト ".repeat(30))}),
        ),
        (Agent::Claude, json!({"hook_event_name": "Stop", "session_id": "s1", "cwd": sub})),
    ];
    let launch = "claude --resume s1";
    let month = chrono::Local::now().format("%Y-%m").to_string();

    let python_home = dir.path().join("python");
    for (agent, e) in &events {
        let mut child = Command::new("python3")
            .args(["-c", python_report(), agent.name()])
            .env("HOME", &python_home)
            .env("ISBELL_LAUNCH", launch)
            .env_remove("HERDR_ENV")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(e.to_string().as_bytes()).unwrap();
        assert!(child.wait().unwrap().success());
    }

    let ours = dir.path().join("isbell").join(".isbell").join("sessions");
    for (agent, e) in &events {
        let cx = Context {
            store: &ours,
            agent: agent.name(),
            now: crate::now_ms(),
            month: &month,
            launch: Some(launch),
        };
        record(&Event::of(*agent, e.clone()), &cx).unwrap();
    }

    let theirs = contents(&python_home.join(".isbell").join("sessions"));
    assert!(theirs.keys().any(|k| k.ends_with("claude-s1.json")), "{:?}", theirs.keys());
    assert_eq!(contents(&ours), theirs);
}
