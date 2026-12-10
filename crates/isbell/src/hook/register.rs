//! The hook in each agent's own config, as agent-hook.sh registers it, run as this isbell:
//! Claude Code's and Codex's `hooks`, agy's `isbell` hooks, and pi's extension, which runs it.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use super::{AGY_EVENTS, Agent, EVENTS, SCRIPT};
use crate::paths::to_wire;
use crate::platform::Private;

/// The agent's config file: in `config_dir` when given, else where the agent keeps it.
pub fn config_file(agent: Agent, config_dir: Option<PathBuf>) -> Option<PathBuf> {
    let (file, env, default) = match agent {
        Agent::Claude => ("settings.json", "CLAUDE_CONFIG_DIR", ".claude"),
        Agent::Codex => ("hooks.json", "CODEX_HOME", ".codex"),
        Agent::Pi => ("extensions/isbell-agent-hook.ts", "PI_CODING_AGENT_DIR", ".pi/agent"),
        Agent::Agy => ("hooks.json", "AGY_CONFIG_DIR", ".gemini/config"),
    };
    // Joined by part, so a Windows path says `\` throughout.
    let join = |dir: PathBuf, rel: &str| rel.split('/').fold(dir, |dir, part| dir.join(part));
    let dir = config_dir
        .or_else(|| crate::env_path(env))
        .or_else(|| crate::platform::home().map(|h| join(h, default)))?;
    Some(join(dir, file))
}

/// What the agent runs: this isbell, by the path it was started from.
pub fn command(exe: &Path, agent: Agent) -> String {
    format!("{} hook report {}", shell_word(exe), agent.name())
}

/// `exe` as one word to the shell an agent runs its hooks in. On Windows that is Git Bash, else
/// PowerShell, which take a path differently once it is quoted: one with nothing either reads goes
/// as it is, or by its short (8.3) name, which has no spaces; quoted, as Git Bash takes it, only
/// when neither does.
fn shell_word(exe: &Path) -> String {
    let plain = |p: &str| p.chars().all(|c| c.is_ascii_alphanumeric() || "/:._-~".contains(c));
    let wire = to_wire(exe);
    if cfg!(unix) {
        return format!("'{}'", wire.replace('\'', r"'\''"));
    }
    if plain(&wire) {
        return wire;
    }
    match crate::platform::short_path(exe).map(to_wire) {
        Some(short) if plain(&short) => short,
        _ => format!("\"{wire}\""),
    }
}

/// Whether a registered command is Isbell's hook: an isbell's `hook report`, or agent-hook.sh.
fn ours(command: &str) -> bool {
    command.contains("/.isbell/hooks/agent-hook.sh") || command.contains(" hook report ")
}

fn entry_ours(entry: &Value) -> bool {
    entry["hooks"].as_array().is_some_and(|hooks| hooks.iter().any(hook_ours))
}

fn hook_ours(hook: &Value) -> bool {
    hook["command"].as_str().is_some_and(ours)
}

pub enum Action<'a> {
    /// Register `isbell` as the hook.
    Install(&'a Path),
    Uninstall,
}

/// Registers the hook in the agent's config, or takes it out; what was done. The config's other
/// keys stay where they are.
pub fn change(agent: Agent, path: &Path, action: Action) -> Result<String, String> {
    if agent == Agent::Pi {
        return pi(path, action);
    }
    let mut cfg = read(path)?;
    let entry = |command: &str| json!({"type": "command", "command": command, "timeout": 5});
    match (agent, &action) {
        (Agent::Agy, Action::Install(exe)) => {
            let hook = json!([entry(&command(exe, agent))]);
            let spec = AGY_EVENTS.iter().map(|e| ((*e).to_owned(), hook.clone())).collect();
            cfg.insert("isbell".into(), Value::Object(spec));
        }
        (Agent::Agy, Action::Uninstall) => {
            cfg.shift_remove("isbell");
        }
        _ => {
            let hooks = match cfg.entry("hooks").or_insert_with(|| json!({})) {
                Value::Object(hooks) => hooks,
                _ => {
                    return Err(format!(
                        "cannot read {}: its hooks are not an object",
                        path.display()
                    ));
                }
            };
            for list in hooks.values_mut() {
                if let Value::Array(list) = list {
                    list.retain(|e| !entry_ours(e));
                }
            }
            hooks.retain(|_, list| list.as_array().is_none_or(|l| !l.is_empty()));
            if let Action::Install(exe) = action {
                let command = command(exe, agent);
                for event in EVENTS.iter() {
                    let list = hooks.entry(*event).or_insert_with(|| json!([]));
                    if let Value::Array(list) = list {
                        list.push(json!({"hooks": [entry(&command)]}));
                    }
                }
            }
            if hooks.is_empty() {
                cfg.shift_remove("hooks");
            }
        }
    }
    write(path, &cfg)?;
    Ok(match action {
        Action::Install(_) => format!("registered in {}", path.display()),
        Action::Uninstall => format!("removed from {}", path.display()),
    })
}

/// Whether the hook is registered for every event it reports, and what is.
pub fn status(agent: Agent, path: &Path) -> Result<(bool, String), String> {
    if agent == Agent::Pi {
        let there = path.is_file();
        let said = if there { "registered in" } else { "not registered in" };
        return Ok((there, format!("{said} {}", path.display())));
    }
    let cfg = read(path)?;
    let (events, have) = match agent {
        Agent::Agy => {
            let spec = cfg.get("isbell").unwrap_or(&Value::Null);
            let have = AGY_EVENTS.iter().filter(|e| list(&spec[**e]).iter().any(hook_ours)).count();
            (AGY_EVENTS.as_slice(), have)
        }
        _ => {
            let hooks = cfg.get("hooks").unwrap_or(&Value::Null);
            let have = EVENTS.iter().filter(|e| list(&hooks[**e]).iter().any(entry_ours)).count();
            (EVENTS.as_slice(), have)
        }
    };
    let said = format!("registered for {have} of {} events in {}", events.len(), path.display());
    Ok((have == events.len(), said))
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

/// pi loads every extension in its directory: Isbell's runs this isbell on pi's events.
fn pi(path: &Path, action: Action) -> Result<String, String> {
    let dir = path.parent().expect("an extension in a directory");
    match action {
        Action::Uninstall => {
            match std::fs::remove_file(path) {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(format!("cannot remove {}: {err}", path.display())),
            }
            Ok(format!("removed from {}", dir.display()))
        }
        Action::Install(exe) => {
            let text = pi_extension(&to_wire(exe)).ok_or("no pi extension in agent-hook.sh")?;
            std::fs::create_dir_all(dir)
                .map_err(|err| format!("cannot create {}: {err}", dir.display()))?;
            replace(path, text.as_bytes(), None)?;
            Ok(format!("registered in {}", path.display()))
        }
    }
}

/// agent-hook.sh's extension for pi, running `exe hook report pi` rather than the script.
fn pi_extension(exe: &str) -> Option<String> {
    // A Windows checkout may have given the script CRLF line ends.
    let script = SCRIPT.replace("\r\n", "\n");
    let start = script.find("  cat <<'TS'\n")? + "  cat <<'TS'\n".len();
    let text = &script[start..];
    let text = &text[..text.find("\nTS\n")? + 1];
    let hook = r#"const HOOK = path.join(os.homedir(), ".isbell/hooks/agent-hook.sh");"#;
    let spawn = r#"spawn("sh", [HOOK, "report", "pi"]"#;
    (text.contains(hook) && text.contains(spawn)).then(|| {
        let exe = serde_json::to_string(exe).expect("a string serializes");
        text.replace(hook, &format!("const HOOK = {exe};"))
            .replace(spawn, r#"spawn(HOOK, ["hook", "report", "pi"]"#)
            .replace("written by agent-hook.sh (install pi)", "written by `isbell hook install pi`")
            .replace("go to the same agent-hook.sh, which", "go to `isbell hook report pi`, which")
    })
}

fn read(path: &Path) -> Result<Map<String, Value>, String> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Map::new()),
        Err(err) => return Err(format!("cannot read {}: {err}", path.display())),
    };
    match serde_json::from_slice(&bytes) {
        Ok(Value::Object(cfg)) => Ok(cfg),
        Ok(_) => Err(format!("cannot read {}: expected a JSON object", path.display())),
        Err(err) => Err(format!("cannot read {}: {err}", path.display())),
    }
}

/// Settings can hold secrets (`env`): the file keeps its mode, and a new one is the owner's alone.
fn write(path: &Path, cfg: &Map<String, Value>) -> Result<(), String> {
    let dir = path.parent().expect("a config file in a directory");
    std::fs::create_dir_all(dir)
        .map_err(|err| format!("cannot create {}: {err}", dir.display()))?;
    let mut text = serde_json::to_string_pretty(cfg).expect("JSON values serialize");
    text.push('\n');
    let kept = std::fs::metadata(path).ok().map(|m| m.permissions());
    replace(path, text.as_bytes(), kept)
}

/// Written beside it and moved over it, so the agent never reads half of it.
fn replace(
    path: &Path,
    bytes: &[u8],
    permissions: Option<std::fs::Permissions>,
) -> Result<(), String> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".isbell-tmp");
    let tmp = PathBuf::from(tmp);
    let failed = |err: std::io::Error| format!("cannot write {}: {err}", path.display());
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .private()
        .open(&tmp)
        .map_err(failed)?;
    std::io::Write::write_all(&mut file, bytes).map_err(failed)?;
    drop(file);
    if let Some(permissions) = permissions {
        std::fs::set_permissions(&tmp, permissions).map_err(failed)?;
    }
    std::fs::rename(&tmp, path).map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = "/u/bin/isbell";

    #[test]
    fn installing_again_replaces_the_shell_hook_and_keeps_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let theirs = json!({"hooks": [{"type": "command", "command": "notify"}]});
        let shell = json!({"hooks": [{"type": "command",
            "command": "sh '/u/.isbell/hooks/agent-hook.sh' report claude"}]});
        // The hooks first: what follows them stays after them, in its order.
        let before = json!({"hooks": {"Stop": [theirs, shell.clone()], "SessionStart": [shell]},
            "model": "x", "env": {"A": "1"}, "statusLine": {}});
        std::fs::write(&path, before.to_string()).unwrap();

        change(Agent::Claude, &path, Action::Install(Path::new(EXE))).unwrap();
        let after: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(after["model"], "x");
        let stop = after["hooks"]["Stop"].as_array().unwrap();
        assert_eq!(stop.len(), 2);
        assert_eq!(stop[0]["hooks"][0]["command"], "notify");
        assert_eq!(stop[1]["hooks"][0]["command"], command(Path::new(EXE), Agent::Claude));
        assert!(status(Agent::Claude, &path).unwrap().0);
        let keys = |v: &Value| v.as_object().unwrap().keys().cloned().collect::<Vec<_>>();
        assert_eq!(keys(&after), ["hooks", "model", "env", "statusLine"]);

        change(Agent::Claude, &path, Action::Uninstall).unwrap();
        let after: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(
            after["hooks"],
            json!({"Stop": [{"hooks": [{"type": "command", "command": "notify"}]}]})
        );
        assert_eq!(keys(&after), ["hooks", "model", "env", "statusLine"]);
        assert!(!status(Agent::Claude, &path).unwrap().0);
    }

    #[test]
    fn agy_keeps_its_hooks_under_isbell() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config").join("hooks.json");
        change(Agent::Agy, &path, Action::Install(Path::new(EXE))).unwrap();
        let (all, said) = status(Agent::Agy, &path).unwrap();
        assert!(all, "{said}");
        change(Agent::Agy, &path, Action::Uninstall).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{}\n");
    }

    #[test]
    fn pi_runs_this_isbell() {
        let text = pi_extension("C:/Users/Jane Doe/isbell.exe").unwrap();
        assert!(text.contains(r#"const HOOK = "C:/Users/Jane Doe/isbell.exe";"#));
        assert!(text.contains(r#"spawn(HOOK, ["hook", "report", "pi"]"#));
        assert!(!text.contains("agent-hook.sh\");"));
    }

    #[test]
    fn the_command_is_quoted_for_the_shell_that_runs_it() {
        let cmd = command(Path::new("/opt/my isbell/isbell"), Agent::Codex);
        if cfg!(unix) {
            assert_eq!(cmd, "'/opt/my isbell/isbell' hook report codex");
            assert_eq!(shell_word(Path::new("/o'n/isbell")), r"'/o'\''n/isbell'");
        }
        assert!(ours(&cmd));
        assert!(!ours("notify-send done"));
    }

    #[test]
    fn an_unreadable_config_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{not json").unwrap();
        assert!(change(Agent::Claude, &path, Action::Install(Path::new(EXE))).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{not json");
    }
}
