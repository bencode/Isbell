//! Isbell's agent hook, built into isbell (`isbell hook`): what integrations/agent-hook.sh does
//! with Python, for machines without it, Windows above all. Both keep the same records and tell
//! herdr the same things; the script's EVENTS and AGY_EVENTS are the events registered here too.

pub mod event;
#[cfg(all(test, unix))]
mod parity;
pub mod register;
pub mod report;
pub mod store;

use std::sync::LazyLock;

/// The shell hook, which the gateway keeps installed as new as itself (gateway/hook.rs).
pub(crate) const SCRIPT: &str = include_str!("../../../../integrations/agent-hook.sh");

/// The events registered with Claude Code and Codex, and with agy.
pub static EVENTS: LazyLock<Vec<&'static str>> = LazyLock::new(|| listed("EVENTS"));
pub static AGY_EVENTS: LazyLock<Vec<&'static str>> = LazyLock::new(|| listed("AGY_EVENTS"));

/// `NAME="a b c"` in the script, as its words.
fn listed(name: &str) -> Vec<&'static str> {
    let prefix = format!("{name}=\"");
    let line = SCRIPT.lines().find_map(|l| l.strip_prefix(prefix.as_str()));
    line.and_then(|l| l.strip_suffix('"'))
        .expect("agent-hook.sh lists the events")
        .split_whitespace()
        .collect()
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, clap::ValueEnum)]
pub enum Agent {
    Claude,
    Codex,
    Pi,
    Agy,
}

impl Agent {
    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Pi => "pi",
            Agent::Agy => "agy",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_events_are_the_scripts() {
        assert_eq!(EVENTS.first(), Some(&"SessionStart"));
        assert!(EVENTS.contains(&"PermissionRequest"));
        assert_eq!(*AGY_EVENTS, ["SessionStart", "PreInvocation", "Stop"]);
    }
}
