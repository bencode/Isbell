//! Discovery of agent skills on this machine (`~/.agents/skills` and `<project>/.agents/skills`).
//! Each skill is a directory (or symlink to one) containing a `SKILL.md` file with optional YAML
//! frontmatter (`name`, `description`) and optional sibling `VERSION` file.

use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use isbell_proto::frame::RpcError;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::workspace::expand_home;

/// Cap the response size well below the relay's 1 MiB frame limit.
const MAX_SKILLS: usize = 500;
/// Frontmatter sits at the top of `SKILL.md`; reading more during listing wastes I/O.
const MAX_FRONTMATTER_BYTES: usize = 16 << 10;
/// Cap list-view descriptions; full `SKILL.md` content is read on demand via `isbell.file.read`.
const MAX_DESCRIPTION_BYTES: usize = 512;

#[derive(Deserialize)]
struct ListRequest {
    /// Absolute project root paths (leading `~` allowed) to scan `<project>/.agents/skills`.
    #[serde(default)]
    projects: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Project,
    Global,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEntry {
    pub name: String,
    pub description: String,
    pub scope: Scope,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    pub dir: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub has_subfiles: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub overrides_global: bool,
}

/// Lists skills from each requested `<project>/.agents/skills` (project-first) and
/// `~/.agents/skills` on this machine.
pub async fn list(p: Value) -> Result<Value, RpcError> {
    let req: ListRequest = serde_json::from_value(p).map_err(RpcError::bad_request)?;
    let mut projects = Vec::with_capacity(req.projects.len());
    let mut seen_projects = HashSet::new();
    for raw in req.projects {
        let resolved = expand_home(&raw)
            .filter(|path| path.is_absolute())
            .ok_or_else(|| RpcError::bad_request(format!("{raw} is not an absolute path")))?;
        if seen_projects.insert(resolved.clone()) {
            projects.push(resolved);
        }
    }
    let global_dir = expand_home("~/.agents/skills");
    let skills = tokio::task::spawn_blocking(move || scan_all(&projects, global_dir.as_deref()))
        .await
        .map_err(|err| RpcError::new("io_error", err.to_string()))?;
    Ok(json!({ "skills": skills }))
}

fn scan_all(projects: &[PathBuf], global_dir: Option<&Path>) -> Vec<SkillEntry> {
    let mut global_skills =
        global_dir.map(|dir| scan_dir(dir, Scope::Global, None)).unwrap_or_default();
    sort_entries(&mut global_skills);
    let global_names: HashSet<String> =
        global_skills.iter().map(|s| s.name.to_lowercase()).collect();

    let mut out = Vec::new();
    for project in projects {
        let project_str = project.to_string_lossy().into_owned();
        let skills_dir = project.join(".agents").join("skills");
        let mut entries = scan_dir(&skills_dir, Scope::Project, Some(&project_str));
        for entry in &mut entries {
            if global_names.contains(&entry.name.to_lowercase()) {
                entry.overrides_global = true;
            }
        }
        sort_entries(&mut entries);
        out.extend(entries);
    }
    out.extend(global_skills);
    out.truncate(MAX_SKILLS);
    out
}

fn sort_entries(entries: &mut [SkillEntry]) {
    entries.sort_by_cached_key(|e| (e.name.to_lowercase(), e.name.clone()));
}

fn scan_dir(root: &Path, scope: Scope, project: Option<&str>) -> Vec<SkillEntry> {
    let Ok(read_dir) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in read_dir.flatten() {
        let file_name = entry.file_name();
        let fallback_name = file_name.to_string_lossy();
        if fallback_name.starts_with('.') {
            continue;
        }
        let dir = entry.path();
        // Follow symlinks: `~/.agents/skills/<name>` is often a symlink to `~/.isbell/skills/<name>`.
        if !std::fs::metadata(&dir).is_ok_and(|m| m.is_dir()) {
            continue;
        }
        let skill_md = dir.join("SKILL.md");
        if !std::fs::metadata(&skill_md).is_ok_and(|m| m.is_file()) {
            continue;
        }
        let head = read_head(&skill_md, MAX_FRONTMATTER_BYTES).unwrap_or_default();
        let (fm_name, fm_desc) = parse_frontmatter(&head);
        let name =
            fm_name.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| fallback_name.into_owned());
        let description =
            fm_desc.map(|d| truncate_description(&d, MAX_DESCRIPTION_BYTES)).unwrap_or_default();
        out.push(SkillEntry {
            name,
            description,
            scope,
            project: project.map(str::to_owned),
            dir: dir.to_string_lossy().into_owned(),
            path: skill_md.to_string_lossy().into_owned(),
            has_subfiles: has_subfiles(&dir),
            version: read_version(&dir),
            overrides_global: false,
        });
    }
    out
}

fn read_head(path: &Path, limit: usize) -> std::io::Result<String> {
    let file = File::open(path)?;
    let mut buf = Vec::new();
    file.take(limit as u64).read_to_end(&mut buf)?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn has_subfiles(skill_dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(skill_dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        !name.starts_with('.') && name != "SKILL.md" && name != "VERSION"
    })
}

fn read_version(skill_dir: &Path) -> Option<String> {
    let head = read_head(&skill_dir.join("VERSION"), 64).ok()?;
    let line = head.lines().next()?.trim();
    (!line.is_empty()).then(|| line.to_owned())
}

/// Extracts `name` and `description` from leading YAML frontmatter (`---` ... `---` / `...`),
/// supporting plain strings, quoted strings, and YAML block scalars (`|`, `|-`, `>`, `>-`).
fn parse_frontmatter(head: &str) -> (Option<String>, Option<String>) {
    let head = head.strip_prefix('\u{feff}').unwrap_or(head);
    let mut lines = head.lines();
    if lines.next().map(str::trim) != Some("---") {
        return (None, None);
    }
    let mut fm_lines = Vec::new();
    let mut closed = false;
    for line in lines {
        let trimmed = line.trim();
        if trimmed == "---" || trimmed == "..." {
            closed = true;
            break;
        }
        fm_lines.push(line);
    }
    if !closed {
        return (None, None);
    }

    let mut name = None;
    let mut description = None;
    let mut i = 0;
    while i < fm_lines.len() {
        let line = fm_lines[i];
        if line.starts_with([' ', '\t'])
            || line.trim().is_empty()
            || line.trim_start().starts_with('#')
        {
            i += 1;
            continue;
        }
        let Some((key, rest)) = line.split_once(':') else {
            i += 1;
            continue;
        };
        let key = key.trim();
        let val = rest.trim();
        let parsed = if is_block_scalar(val) {
            let folded = val.starts_with('>');
            i += 1;
            let mut block = Vec::new();
            while i < fm_lines.len() {
                let b = fm_lines[i];
                if b.trim().is_empty() || b.starts_with([' ', '\t']) {
                    block.push(b);
                    i += 1;
                } else {
                    break;
                }
            }
            join_block_scalar(&block, folded)
        } else {
            i += 1;
            unquote_yaml(val)
        };
        match key {
            "name" if !parsed.is_empty() => name = Some(parsed),
            "description" if !parsed.is_empty() => description = Some(parsed),
            _ => {}
        }
    }
    (name, description)
}

fn is_block_scalar(val: &str) -> bool {
    matches!(val, "|" | "|-" | "|+" | ">" | ">-" | ">+")
}

fn join_block_scalar(lines: &[&str], folded: bool) -> String {
    let indent = lines
        .iter()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.len() - l.trim_start_matches([' ', '\t']).len())
        .min()
        .unwrap_or(0);
    let stripped: Vec<&str> = lines
        .iter()
        .map(|l| if l.len() >= indent { &l[indent..] } else { l.trim_start() })
        .collect();
    if folded {
        stripped.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ")
    } else {
        stripped.join("\n").trim().to_owned()
    }
}

fn unquote_yaml(val: &str) -> String {
    if val.len() >= 2 && val.starts_with('"') && val.ends_with('"') {
        let inner = &val[1..val.len() - 1];
        inner.replace("\\\"", "\"").replace("\\\\", "\\").replace("\\n", "\n").trim().to_owned()
    } else if val.len() >= 2 && val.starts_with('\'') && val.ends_with('\'') {
        val[1..val.len() - 1].replace("''", "'").trim().to_owned()
    } else {
        val.trim().to_owned()
    }
}

fn truncate_description(s: &str, max_bytes: usize) -> String {
    let normalized = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.len() <= max_bytes {
        return normalized;
    }
    let mut end = max_bytes.saturating_sub("…".len());
    while end > 0 && !normalized.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", normalized[..end].trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    #[cfg(unix)]
    fn write_skill(base: &Path, dir_name: &str, content: &str) -> PathBuf {
        let dir = base.join(dir_name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("SKILL.md"), content).unwrap();
        dir
    }

    #[test]
    fn parses_plain_quoted_and_multiline_frontmatter() {
        let (name, desc) = parse_frontmatter(
            "---\nname: \"bcd-review\"\ndescription: 'Two-pass review'\n---\n# Body\n",
        );
        assert_eq!(name.as_deref(), Some("bcd-review"));
        assert_eq!(desc.as_deref(), Some("Two-pass review"));

        let (name, desc) = parse_frontmatter(
            "---\nname: terp-assets\ndescription: |\n  Line one\n  Line two\n---\n",
        );
        assert_eq!(name.as_deref(), Some("terp-assets"));
        assert_eq!(desc.as_deref(), Some("Line one\nLine two"));

        let (name, desc) = parse_frontmatter(
            "---\nname: folded\ndescription: >-\n  First part\n  second part\n---\n",
        );
        assert_eq!(name.as_deref(), Some("folded"));
        assert_eq!(desc.as_deref(), Some("First part second part"));

        assert_eq!(parse_frontmatter("# No frontmatter"), (None, None));
    }

    #[test]
    fn truncates_utf8_description_on_char_boundary() {
        let long = "中".repeat(200);
        let cut = truncate_description(&long, 32);
        assert!(cut.len() <= 32);
        assert!(cut.ends_with('…'));
    }

    // Unix symlinks.
    #[cfg(unix)]
    #[test]
    fn scans_project_first_follows_symlinks_and_marks_overrides() {
        let tmp = tempfile::tempdir().unwrap();
        let global = tmp.path().join("global");
        let external = tmp.path().join("external-isbell-tools");
        let project = tmp.path().join("proj-a");
        let proj_skills = project.join(".agents/skills");
        std::fs::create_dir_all(&global).unwrap();
        std::fs::create_dir_all(&proj_skills).unwrap();

        // Global skill + symlinked multi-file skill with VERSION + broken symlink + junk file
        write_skill(
            &global,
            "bcd-review",
            "---\nname: bcd-review\ndescription: Global review\n---\n",
        );
        std::fs::create_dir_all(&external).unwrap();
        std::fs::write(
            external.join("SKILL.md"),
            "---\nname: isbell-tools\ndescription: Work with Isbell\n---\n",
        )
        .unwrap();
        std::fs::write(external.join("VERSION"), "0.15.0\n").unwrap();
        std::fs::write(external.join("update.sh"), "#!/bin/sh\n").unwrap();
        symlink(&external, global.join("isbell-tools")).unwrap();
        symlink(tmp.path().join("missing"), global.join("broken-link")).unwrap();
        std::fs::write(global.join(".DS_Store"), "x").unwrap();
        std::fs::create_dir(global.join("empty-dir")).unwrap();

        // Project skill shadowing global bcd-review + project-only skill with no frontmatter name
        write_skill(
            &proj_skills,
            "bcd-review",
            "---\nname: bcd-review\ndescription: Project review\n---\n",
        );
        let custom = write_skill(&proj_skills, "alpha-tool", "# No frontmatter\n");
        std::fs::write(custom.join("VERSION"), "1.0.0").unwrap();

        let entries = scan_all(std::slice::from_ref(&project), Some(&global));
        let summary: Vec<_> = entries
            .iter()
            .map(|e| {
                (e.scope, e.name.as_str(), e.overrides_global, e.has_subfiles, e.version.as_deref())
            })
            .collect();
        assert_eq!(
            summary,
            vec![
                (Scope::Project, "alpha-tool", false, false, Some("1.0.0")),
                (Scope::Project, "bcd-review", true, false, None),
                (Scope::Global, "bcd-review", false, false, None),
                (Scope::Global, "isbell-tools", false, true, Some("0.15.0")),
            ]
        );
    }

    #[tokio::test]
    async fn rejects_relative_project_paths() {
        let err = list(json!({ "projects": ["relative/dir"] })).await.unwrap_err();
        assert_eq!(err.code, "bad_request");
    }
}
