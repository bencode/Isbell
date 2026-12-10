//! The sessions the agents have had, kept in `~/.isbell/sessions` as `record` in agent-hook.sh
//! keeps them, for Isbell to list and resume: per project (`<key>/`), each session's file
//! (`sessions/<agent>-<id>.json`), a line in the month it began (`months/YYYY-MM.jsonl`), the
//! latest (`recent.json`); and the roots every project is reached from (`roots.json`).

use std::fs::{DirBuilder, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};
use sha1::{Digest, Sha1};

use super::event::Event;
use crate::paths::to_wire;
use crate::platform::Private;

/// Kept of a session's prompts, and of its sessions newest first, per project.
const PROMPT_MAX: usize = 200;
const RECENT_MAX: usize = 50;

/// What `record` needs from outside the event.
pub struct Context<'a> {
    pub store: &'a Path,
    pub agent: &'a str,
    /// Milliseconds.
    pub now: u64,
    /// `YYYY-MM` of `now`, in local time.
    pub month: &'a str,
    /// The command Isbell started the agent with (`ISBELL_LAUNCH`), which resumes it the same way.
    pub launch: Option<&'a str>,
}

/// Keeps the session, its project, and its place among the project's latest, once it is asked
/// something.
pub fn record(e: &Event, cx: &Context) -> std::io::Result<()> {
    if !(e.is("UserPromptSubmit") || e.is("Stop")) || e.subagent {
        return Ok(());
    }
    let (Some(sid), Some(cwd)) = (e.session.as_deref(), e.cwd.as_deref()) else { return Ok(()) };
    // Agents report where they work as an absolute path; another has no project to be found from.
    if sid.is_empty() || !Path::new(cwd).is_absolute() {
        return Ok(());
    }
    let cwd = to_wire(cwd);
    let transcript = e.transcript.as_deref().filter(|t| Path::new(t).is_absolute()).map(to_wire);
    let asked = e.asked().map(|p| collapse(p).chars().take(PROMPT_MAX).collect::<String>());
    let asked = asked.filter(|a| !a.is_empty());

    dir(cx.store)?;
    let root = to_wire(crate::book::project::root_of(Path::new(trimmed(&cwd))));
    let key = key_of(&root);
    let project = cx.store.join(&key);
    let path = project.join("sessions").join(format!("{}-{sid}.json", cx.agent));
    let mut session = match load(&path, Value::Null)? {
        Value::Object(session) => session,
        _ => {
            let Some(asked) = &asked else { return Ok(()) };
            let session = Map::from_iter([
                ("agent".into(), cx.agent.into()),
                ("id".into(), sid.into()),
                ("cwd".into(), cwd.into()),
                ("first".into(), asked.as_str().into()),
                ("started".into(), cx.now.into()),
            ]);
            begun(&project, cx.month, &session, cx.launch)?;
            session
        }
    };
    if let Some(asked) = asked {
        session.insert("last".into(), asked.into());
    }
    if let Some(transcript) = transcript {
        session.insert("transcript".into(), transcript.into());
    }
    if let Some(launch) = cx.launch {
        session.insert("launch".into(), launch.into());
    }
    session.insert("updated".into(), cx.now.into());
    let session = Value::Object(session);
    put(&path, &session)?;

    // Agents in one project end their turns together: the shared lists change one at a time.
    let lock =
        OpenOptions::new().write(true).create(true).private().open(cx.store.join(".lock"))?;
    lock.lock()?;
    let recent_path = project.join("recent.json");
    let ours = |s: &Value| s["agent"] == cx.agent && s["id"] == sid;
    let others = match load(&recent_path, json!([]))? {
        Value::Array(list) => list.into_iter().filter(|s| !ours(s)).take(RECENT_MAX - 1).collect(),
        _ => Vec::new(),
    };
    put(&recent_path, &Value::Array([vec![session], others].concat()))?;
    let roots_path = cx.store.join("roots.json");
    let mut roots = match load(&roots_path, json!({}))? {
        Value::Object(roots) => roots,
        _ => Map::new(),
    };
    roots.insert(root, json!({"key": key, "updated": cx.now}));
    put(&roots_path, &Value::Object(roots))
}

/// The new session's line in the month it began.
fn begun(
    project: &Path,
    month: &str,
    session: &Map<String, Value>,
    launch: Option<&str>,
) -> std::io::Result<()> {
    let mut line = session.clone();
    if let Some(launch) = launch {
        line.insert("launch".into(), launch.into());
    }
    let months = project.join("months");
    dir(&months)?;
    let mut file = OpenOptions::new()
        .append(true)
        .create(true)
        .private()
        .open(months.join(format!("{month}.jsonl")))?;
    file.write_all(format!("{}\n", Value::Object(line)).as_bytes())
}

/// The project's directory in the store: readable, and unique by the hash of its root.
pub fn key_of(root: &str) -> String {
    let mut slug = String::new();
    for c in root.chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c);
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug = &slug[slug.len().saturating_sub(48)..];
    let hex: String =
        Sha1::digest(root.as_bytes()).iter().take(4).map(|b| format!("{b:02x}")).collect();
    format!("{}-{hex}", slug.trim_matches('-'))
}

/// Runs of white space as one space, and none at either end: white space as Python's `\s` has it,
/// the separators U+001C to U+001F with it.
pub fn collapse(text: &str) -> String {
    let space = |c: char| c.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&c);
    text.split(space).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

/// A directory without the `/` it may end in, a root keeping its own (`/`, `C:/`).
fn trimmed(dir: &str) -> &str {
    let bare = dir.trim_end_matches('/');
    if bare.is_empty() || bare.ends_with(':') {
        &dir[..(bare.len() + 1).min(dir.len())]
    } else {
        bare
    }
}

/// The file's value; `default` when it is not there, or was left unreadable (written over again).
/// Any other failure to read it stops the record, which would otherwise start the file over.
fn load(path: &Path, default: Value) -> std::io::Result<Value> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_else(|err| {
            eprintln!("isbell hook: starting {} over, as it cannot be read: {err}", path.display());
            default
        })),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(default),
        Err(err) => Err(err),
    }
}

/// Writes `value` whole or not at all, readable by the owner alone, as prompts can be private.
fn put(path: &Path, value: &Value) -> std::io::Result<()> {
    dir(path.parent().expect("a file in the store"))?;
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    let mut file =
        OpenOptions::new().write(true).create(true).truncate(true).private().open(&tmp)?;
    file.write_all(&serde_json::to_vec(value).expect("JSON values serialize"))?;
    drop(file);
    std::fs::rename(&tmp, path)
}

/// The directory and those above it, the owner's alone where made here.
fn dir(path: &Path) -> std::io::Result<()> {
    DirBuilder::new().recursive(true).private().create(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_project_is_keyed_as_the_shell_hook_keys_it() {
        // From `key_of` in integrations/agent-hook.sh.
        let golden = [
            ("/Users/me/work/Isbell", "Users-me-work-Isbell-824cab8c"),
            ("/", "-42099b4a"),
            ("/home/u/a b/c.d", "home-u-a-b-c-d-f9f0a32d"),
            ("/Users/me/项目/x", "Users-me-x-58d0ac47"),
            (
                "/Users/me/a-very-long-directory-name/that/keeps/going/and/going/forever/project",
                "name-that-keeps-going-and-going-forever-project-c66486e2",
            ),
            ("C:/Users/qijun/work/isbell", "C-Users-qijun-work-isbell-47f1ace8"),
            ("/tmp/x--y__z", "tmp-x-y-z-56f4c70e"),
        ];
        for (root, key) in golden {
            assert_eq!(key_of(root), key, "{root}");
        }
    }

    #[test]
    fn a_directory_loses_its_trailing_slash_but_a_root_keeps_it() {
        assert_eq!(trimmed("/a/b/"), "/a/b");
        assert_eq!(trimmed("/a/b"), "/a/b");
        assert_eq!(trimmed("/"), "/");
        assert_eq!(trimmed("C:/"), "C:/");
        assert_eq!(trimmed("C:/x/"), "C:/x");
    }
}
