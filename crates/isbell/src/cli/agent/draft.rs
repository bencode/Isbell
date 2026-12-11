//! Whether an agent's input holds text the user typed and has not sent, as its screen shows it: the
//! screen read with its styles (`agent.read` as ansi). Agents show the hints in an empty input, a
//! placeholder or a suggested prompt, dim; the user's text is not. Antigravity CLI shows them in a
//! color instead, and the user's text in the terminal's own. After Jun's `agent.HasDraft`.

/// How many of the screen's last rows hold the input.
const TAIL_LINES: usize = 40;

pub fn has_draft(kind: Option<&str>, screen: &str) -> bool {
    let agy = kind == Some("agy");
    // The rows as shown, and the same with what agy shows in a color left out too.
    let (shown, typed) = (typed_text(screen, false), typed_text(screen, agy));
    let shown: Vec<&str> = shown.split('\n').collect();
    let typed: Vec<&str> = typed.split('\n').collect();
    let mut end = shown.len().min(typed.len());
    while end > 0 && shown[end - 1].trim().is_empty() {
        end -= 1;
    }
    let start = end.saturating_sub(TAIL_LINES);
    let (shown, typed) = (&shown[start..end], &typed[start..end]);
    match kind {
        Some("codex") => codex_draft(typed),
        Some("claude") => box_draft(shown, typed, "❯!", false), // its prompt, ! in shell mode
        // Its prompt, ! in shell mode; its background tasks show in a box of their own under the input.
        Some("agy") => box_draft(shown, typed, ">!", true),
        _ => box_draft(shown, typed, "", false),
    }
}

/// The input agents show in a box between two rules, past the prompt the box starts with, if one
/// of `prompts`. The input is the last box on the screen, or, when other boxes may sit `under` it,
/// the last that starts with a prompt as shown.
fn box_draft(shown: &[&str], typed: &[&str], prompts: &str, under: bool) -> bool {
    let mut bottom: Option<usize> = None;
    for i in (0..shown.len()).rev() {
        if !shown[i].trim().starts_with("──") {
            continue;
        }
        if let Some(b) = bottom
            && (!under || starts_with_any(shown[i + 1], prompts))
        {
            let input = typed[i + 1..b].join("\n");
            let mut input = input.trim();
            if starts_with_any(input, prompts) {
                let first = input.chars().next().map_or(0, char::len_utf8);
                input = input[first..].trim();
            }
            return !input.is_empty();
        }
        bottom = Some(i);
    }
    false
}

fn starts_with_any(line: &str, prompts: &str) -> bool {
    line.trim().chars().next().is_some_and(|c| prompts.contains(c))
}

/// Codex's input is the last line that starts with its `›`: a draft starts on it.
fn codex_draft(lines: &[&str]) -> bool {
    lines
        .iter()
        .rev()
        .find_map(|line| line.trim_start().strip_prefix('›'))
        .is_some_and(|rest| !rest.trim().is_empty())
}

/// The screen's text, a line each row, with the escapes left out, dim text as blanks, and text in a
/// foreground color of its own too if `color_hints`.
fn typed_text(screen: &str, color_hints: bool) -> String {
    let mut out = String::with_capacity(screen.len());
    let mut style = Style::default();
    let mut chars = screen.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        match c {
            '\x1b' if i + 1 < screen.len() => {
                let (end, params) = escape(screen, i);
                if let Some(params) = params {
                    style = sgr_style(params, style);
                }
                while chars.peek().is_some_and(|&(j, _)| j < end) {
                    chars.next();
                }
            }
            '\n' => out.push('\n'),
            c if (c as u32) < 0x20 || c == '\x7f' => {}
            _ if style.dim || color_hints && style.color => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

/// Where the escape at `s[i]` ends and, for a CSI that sets the style (SGR), its parameters, "0"
/// for none.
fn escape(s: &str, i: usize) -> (usize, Option<&str>) {
    let b = s.as_bytes();
    match b[i + 1] {
        b'[' => {
            let mut j = i + 2;
            while j < b.len() && !(0x40..=0x7e).contains(&b[j]) {
                j += 1;
            }
            if j >= b.len() {
                return (b.len(), None);
            }
            let params = &s[i + 2..j];
            if b[j] != b'm' || params.contains(['<', '=', '>', '?']) {
                return (j + 1, None);
            }
            (j + 1, Some(if params.is_empty() { "0" } else { params }))
        }
        // A string, up to BEL or ST.
        b']' | b'P' | b'_' | b'^' | b'X' => {
            for j in i + 2..b.len() {
                if b[j] == 0x07 {
                    return (j + 1, None);
                }
                if b[j] == 0x1b && b.get(j + 1) == Some(&b'\\') {
                    return (j + 2, None);
                }
            }
            (b.len(), None)
        }
        b'(' | b')' | b'*' | b'+' | b'#' | b'%' => ((i + 3).min(b.len()), None),
        _ => (i + 2, None),
    }
}

/// What of the style of text tells a hint: dim, or in a foreground color rather than the
/// terminal's own.
#[derive(Clone, Copy, Default)]
struct Style {
    dim: bool,
    color: bool,
}

/// The style of text after the SGR parameters, `style` before them.
fn sgr_style(params: &str, mut style: Style) -> Style {
    let fields: Vec<&str> = params.split(';').collect();
    let mut k = 0;
    while k < fields.len() {
        let field = fields[k];
        let code: u32 = field.split(':').next().and_then(|c| c.parse().ok()).unwrap_or(0);
        match code {
            0 => style = Style::default(),
            22 => style.dim = false,
            2 => style.dim = true,
            39 => style.color = false,
            30..=37 | 90..=97 => style.color = true,
            // A color, its parameters after it unless given with colons.
            38 | 48 | 58 => {
                if code == 38 {
                    style.color = true;
                }
                if !field.contains(':') && k + 1 < fields.len() {
                    match fields[k + 1] {
                        "5" => k += 2,
                        "2" => k += 4,
                        _ => {}
                    }
                }
            }
            _ => {}
        }
        k += 1;
    }
    style
}

#[cfg(test)]
mod tests {
    use super::has_draft;

    /// A screen as herdr gives it: a row each, styles reset before each run.
    fn vt(rows: &[&str]) -> String {
        format!("{}\x1b[5;3H\x1b[0m", rows.join("\r\n"))
    }

    const RULE: &str = "\x1b[0m\x1b[38;2;136;136;136m──────────\x1b[0m";
    const PI_RULE: &str = "\x1b[0m\x1b[38;5;5m──────────\x1b[0m";
    const LABELLED: &str = "\x1b[0m\x1b[38;2;136;136;136m────── fix-parser ─\x1b[0m";
    const CLAUDE_STATUS: &str = "  ➜ jun git:(main) | Opus | tokens:0k";
    const PI_CWD: &str = "\x1b[0m\x1b[2m~/work/jun (main)\x1b[0m";

    #[test]
    fn a_draft_is_what_the_user_typed_in_the_input_and_not_a_hint() {
        let cases: &[(&str, &str, String, bool)] = &[
            (
                "claude empty",
                "claude",
                vt(&["⏺ Done.", "", RULE, "❯ ", RULE, CLAUDE_STATUS]),
                false,
            ),
            (
                "claude placeholder",
                "claude",
                vt(&[
                    "",
                    RULE,
                    "❯ \x1b[0m\x1b[2mTry \"edit app.go to…\"\x1b[0m",
                    RULE,
                    CLAUDE_STATUS,
                ]),
                false,
            ),
            (
                "claude suggestion, in 256 colors and dim",
                "claude",
                vt(&[
                    "",
                    LABELLED,
                    "❯ \x1b[0m\x1b[38;5;246;2mrun the tests\x1b[0m",
                    RULE,
                    CLAUDE_STATUS,
                ]),
                false,
            ),
            ("claude draft", "claude", vt(&["", RULE, "❯ hi draft", RULE, CLAUDE_STATUS]), true),
            (
                "claude draft under a labelled rule",
                "claude",
                vt(&["", LABELLED, "❯ 可以的，提PR", RULE, CLAUDE_STATUS]),
                true,
            ),
            (
                "claude draft on its second line",
                "claude",
                vt(&["", RULE, "❯ ", "  and then", RULE, CLAUDE_STATUS]),
                true,
            ),
            (
                "claude draft in bold",
                "claude",
                vt(&["", RULE, "❯ \x1b[0m\x1b[1;2m\x1b[22mhi\x1b[0m", RULE, CLAUDE_STATUS]),
                true,
            ),
            (
                "claude shell mode, empty",
                "claude",
                vt(&[
                    "",
                    RULE,
                    "\x1b[0m\x1b[38;2;253;93;177m!\x1b[0m ",
                    RULE,
                    "\x1b[0m\x1b[2m  ! for shell mode\x1b[0m",
                ]),
                false,
            ),
            (
                "claude shell mode draft",
                "claude",
                vt(&["", RULE, "\x1b[0m\x1b[38;2;253;93;177m!\x1b[0m ls", RULE]),
                true,
            ),
            ("pi draft that starts like a prompt", "pi", vt(&["", PI_RULE, "!", PI_RULE]), true),
            (
                "claude no input box",
                "claude",
                vt(&["Do you want to proceed?", "❯ 1. Yes", "  2. No"]),
                false,
            ),
            (
                "codex placeholder",
                "codex",
                vt(&[
                    "› fix the bug",
                    "",
                    "• Fixed.",
                    "",
                    "\x1b[0m\x1b[1m›\x1b[0m \x1b[0m\x1b[2mAsk Codex to do anything\x1b[0m",
                    "",
                    "  ? for shortcuts",
                ]),
                false,
            ),
            (
                "codex draft",
                "codex",
                vt(&[
                    "› fix the bug",
                    "",
                    "• Fixed.",
                    "",
                    "\x1b[0m\x1b[1m›\x1b[0m hi draft",
                    "",
                    "  tab to queue message",
                ]),
                true,
            ),
            ("pi empty", "pi", vt(&["Done.", PI_RULE, "", PI_RULE, PI_CWD]), false),
            ("pi working, empty", "pi", vt(&["── ⠦ Working ──", "", PI_RULE, PI_CWD]), false),
            (
                "pi draft",
                "pi",
                vt(&["Done.", PI_RULE, "hi draft\x1b[0m\x1b[7m \x1b[0m", PI_RULE, PI_CWD]),
                true,
            ),
            ("agy empty", "agy", vt(&["Done.", "", RULE, "> ", RULE, "? for shortcuts"]), false),
            (
                "agy placeholder",
                "agy",
                vt(&["", RULE, "> \x1b[0m\x1b[2mAsk anything...\x1b[0m", RULE, "? for shortcuts"]),
                false,
            ),
            (
                "agy draft",
                "agy",
                vt(&["", RULE, "> fix the parser", RULE, "? for shortcuts"]),
                true,
            ),
            ("agy shell mode, empty", "agy", vt(&["", RULE, "! ", RULE, "? for shortcuts"]), false),
            (
                "agy shell mode draft",
                "agy",
                vt(&["", RULE, "! git status", RULE, "? for shortcuts"]),
                true,
            ),
            (
                "agy no input box",
                "agy",
                vt(&["Run this command?", "> 1. Yes, allow", "  2. No, deny"]),
                false,
            ),
            // What agy 1.5.25 shows, its hints in a color, the user's text in the terminal's own.
            (
                "agy placeholder in a color",
                "agy",
                include_str!("testdata/agy-placeholder.vt").into(),
                false,
            ),
            (
                "agy shell mode draft, as shown",
                "agy",
                include_str!("testdata/agy-shell-draft.vt").into(),
                true,
            ),
            (
                "agy pasted draft with a file",
                "agy",
                include_str!("testdata/agy-pasted-draft.vt").into(),
                true,
            ),
            (
                "agy placeholder over a background task",
                "agy",
                include_str!("testdata/agy-tasks-placeholder.vt").into(),
                false,
            ),
            (
                "agy draft over a background task",
                "agy",
                include_str!("testdata/agy-tasks-draft.vt").into(),
                true,
            ),
            (
                "strings and colors with colons skipped",
                "claude",
                vt(&[
                    "\x1b]8;;https://x\x07link\x1b]8;;\x1b\\",
                    RULE,
                    "❯ \x1b[0m\x1b[38:2::1:2:3;2mhint\x1b[0m",
                    RULE,
                ]),
                false,
            ),
        ];
        for (name, kind, screen, want) in cases {
            assert_eq!(has_draft(Some(kind), screen), *want, "{name}");
        }
    }
}
