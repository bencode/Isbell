//! `isbell hook`: Isbell's agent hook, registered with an agent to run as this isbell.

use std::path::PathBuf;

use clap::Subcommand;

use super::output::CliError;
use crate::hook::register::{self, Action};
use crate::hook::{Agent, report};

#[derive(Subcommand)]
pub enum HookCmd {
    /// Register the hook with the agent: it records each session in ~/.isbell/sessions, and tells
    /// herdr what the agent's pane is doing.
    Install(Spec),
    /// Take the hook out of the agent's config.
    Uninstall(Spec),
    /// Say whether the hook is registered with the agent for every event.
    Status(Spec),
    /// What the agent runs on each event, its event on standard input.
    #[command(hide = true)]
    Report { agent: Agent },
}

#[derive(clap::Args)]
pub struct Spec {
    agent: Agent,
    /// The agent's config directory, if not its own default.
    #[arg(long)]
    config_dir: Option<PathBuf>,
}

impl Spec {
    fn path(self) -> Result<(Agent, PathBuf), CliError> {
        let path = register::config_file(self.agent, self.config_dir).ok_or_else(|| {
            CliError::new("no_home", "no home directory to find the agent's config in")
        })?;
        Ok((self.agent, path))
    }
}

pub async fn run(cmd: HookCmd) -> Result<(), CliError> {
    let failed = |msg: String| CliError::new("hook_error", msg);
    match cmd {
        HookCmd::Report { agent } => report::run(agent.name()).await,
        HookCmd::Install(spec) => {
            let (agent, path) = spec.path()?;
            let exe = std::env::current_exe()
                .map_err(|err| failed(format!("cannot find isbell: {err}")))?;
            println!("{}", register::change(agent, &path, &exe, Action::Install).map_err(failed)?);
            println!("Sessions are recorded in ~/.isbell/sessions, for Isbell to list and resume.");
            println!("{}", after_install(agent));
        }
        HookCmd::Uninstall(spec) => {
            let (agent, path) = spec.path()?;
            println!(
                "{}",
                register::change(agent, &path, &PathBuf::new(), Action::Uninstall)
                    .map_err(failed)?
            );
        }
        HookCmd::Status(spec) => {
            let (agent, path) = spec.path()?;
            let (all, said) = register::status(agent, &path).map_err(failed)?;
            if !all {
                return Err(CliError::new("not_registered", said));
            }
            println!("{said}");
        }
    }
    Ok(())
}

fn after_install(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => {
            "Claude Code sessions started from now on report; running ones do once restarted."
        }
        Agent::Codex => {
            "Codex asks to trust the new hooks when it next starts: choose Trust all. They report from\n\
             Codex started with --no-daemon, as Isbell starts it; its shared daemon runs them outside the pane."
        }
        Agent::Pi => {
            "pi sessions started from now on report; running ones do once restarted. For its status on\n\
             the board, herdr's own integration: herdr integration install pi."
        }
        Agent::Agy => {
            "agy sessions started from now on report; running ones do once restarted. For its status on\n\
             the board, herdr's own integration: herdr integration install antigravity-cli."
        }
    }
}
