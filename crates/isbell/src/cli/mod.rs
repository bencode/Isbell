//! Command line: `isbell <resource> <verb> [target]`.

mod agent;
mod archive;
mod file;
mod gateway;
mod goal;
mod machine;
mod message;
mod output;
mod role;
mod space;
mod target;
mod task;
mod terminal;
pub(crate) mod upgrade;
mod watch;

use clap::{Parser, Subcommand};
use isbell_proto::identity::Identity;
use isbell_proto::state::{MachineState, Upgrade};

use crate::book::{BookError, Choice, Extra};
use crate::client::Session;
use crate::config::{Config, Paths, resolve_relay};
use output::{CliError, Output};
use target::resolve_machine;

#[derive(Parser)]
#[command(name = "isbell", version, about = "Remote access to herdr agents across your machines")]
pub struct Cli {
    /// Relay WebSocket URL.
    #[arg(long, global = true, env = "ISBELL_RELAY")]
    relay: Option<String>,
    /// Space key (defaults to this machine's key file).
    #[arg(long, global = true, env = "ISBELL_KEY", hide_env_values = true)]
    key: Option<String>,
    /// Print JSON even on a terminal.
    #[arg(long, global = true)]
    json: bool,
    /// How terminals and files reach a machine.
    #[arg(long, global = true, value_enum, default_value_t = Transport::Auto)]
    transport: Transport,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// The space this machine belongs to.
    #[command(subcommand)]
    Space(space::SpaceCmd),
    /// This machine's gateway: run it, or run it as a service.
    #[command(subcommand)]
    Gateway(gateway::GatewayCmd),
    /// Machines in the space.
    #[command(subcommand)]
    Machine(machine::MachineCmd),
    /// Agents on the space's machines.
    #[command(subcommand)]
    Agent(agent::AgentCmd),
    /// Files on the space's machines.
    #[command(subcommand)]
    File(file::FileCmd),
    /// Remote terminals: attach to a pane, or open a new shell.
    #[command(subcommand)]
    Terminal(terminal::TerminalCmd),
    /// Tell the user something, in this machine's messages; agents follow it up.
    #[command(subcommand)]
    Message(message::MessageCmd),
    /// Agents' names on this machine: a name is a role, its sessions its memory.
    #[command(subcommand)]
    Role(role::RoleCmd),
    /// The user's goals on this machine.
    #[command(subcommand)]
    Goal(goal::GoalCmd),
    /// The tasks of the user's goals on this machine, each with the one who handles it now.
    #[command(subcommand)]
    Task(task::TaskCmd),
    /// Goals and tasks put away once ended, one file each archiving.
    #[command(subcommand)]
    Archive(archive::ArchiveCmd),
    /// Stream presence and agent status changes as NDJSON.
    Watch,
    /// Upgrade isbell to the latest release and restart its gateway service.
    Upgrade {
        /// Only see that this isbell runs here, and say its version: what an upgrade asks of a
        /// release before trying it out.
        #[arg(long, hide = true)]
        check: bool,
    },
}

#[derive(Clone, Copy, PartialEq, Eq, clap::ValueEnum)]
enum Transport {
    /// A direct link when one can be opened, else the relay.
    Auto,
    /// A direct link, or fail.
    Direct,
    /// Always the relay.
    Relay,
}

/// Shared state for one command invocation.
pub struct Ctx {
    out: Output,
    paths: Paths,
    config: Config,
    relay: String,
    key: Option<String>,
    transport: Transport,
}

impl Ctx {
    fn identity(&self) -> Result<Identity, CliError> {
        if let Some(key) = &self.key {
            return Identity::parse(key).map_err(|err| CliError::new("bad_key", err.to_string()));
        }
        self.paths.read_key()?.ok_or_else(|| {
            CliError::new(
                "no_space",
                "no space key: run `isbell space init`, `isbell space join <key>`, or pass --key",
            )
        })
    }

    /// This machine's id, once its gateway has run.
    fn own_machine(&self) -> Option<&str> {
        self.config.machine.as_ref().map(|m| m.id.as_str())
    }

    async fn session(&self) -> Result<Session, CliError> {
        Session::connect(&self.relay, &self.identity()?)
            .await
            .map_err(|err| CliError::new("relay_error", err.to_string()))
    }

    /// Connects, then finds machine `query` by name or id prefix.
    async fn machine(&self, query: &str) -> Result<(Session, MachineState), CliError> {
        let session = self.session().await?;
        let state = resolve_machine(&session.machines(), query)?.0.clone();
        Ok((session, state))
    }

    /// Opens a direct link to machine `mid` as `--transport` asks; streams to it use the link.
    async fn reach(&self, session: &Session, mid: &str) -> Result<(), CliError> {
        if self.transport == Transport::Relay {
            return Ok(());
        }
        match session.direct(mid, &self.config.stun()).await {
            Ok(_) => Ok(()),
            Err(err) if self.transport == Transport::Auto => {
                tracing::warn!("direct link failed ({}: {}); using the relay", err.code, err.msg);
                Ok(())
            }
            Err(err) => Err(err.into()),
        }
    }
}

/// What a gateway on trial quits with once it has proved itself.
pub const PROVED: i32 = 10;

/// What the process does once the command is done.
pub enum After {
    Quit,
    /// Try this release out in this gateway's stead.
    #[cfg(unix)]
    Try(crate::upgrade::Prepared),
    /// This gateway, on trial, proved itself.
    Proved,
}

/// Runs the command; the gateway again, told how it went, after a release that did not hold.
#[cfg_attr(windows, expect(clippy::never_loop, reason = "the install script upgrades there"))]
pub fn main() {
    let mut upgrade = None;
    loop {
        let runtime = tokio::runtime::Runtime::new().expect("an async runtime");
        let after = runtime.block_on(run(Cli::parse(), upgrade.take()));
        runtime.shutdown_timeout(std::time::Duration::from_secs(5));
        match after {
            Ok(After::Quit) => return,
            Ok(After::Proved) => std::process::exit(PROVED),
            #[cfg(unix)]
            Ok(After::Try(prepared)) => match crate::upgrade::try_out(prepared) {
                Ok(program) => crate::upgrade::become_program(&program),
                Err(went) => upgrade = Some(went),
            },
            Err(err) => err.exit(),
        }
    }
}

pub async fn run(cli: Cli, upgrade: Option<Upgrade>) -> Result<After, CliError> {
    let paths = Paths::resolve()?;
    let config = paths.load()?;
    let ctx = Ctx {
        out: Output::new(cli.json),
        relay: resolve_relay(cli.relay.as_deref(), &config),
        paths,
        config,
        key: cli.key,
        transport: cli.transport,
    };
    let done = match cli.command {
        Command::Space(cmd) => space::run(&ctx, cmd),
        Command::Gateway(cmd) => return gateway::run(ctx, cmd, upgrade).await,
        Command::Machine(cmd) => machine::run(&ctx, cmd).await,
        Command::Agent(cmd) => agent::run(&ctx, cmd).await,
        Command::File(cmd) => file::run(&ctx, cmd).await,
        Command::Terminal(cmd) => terminal::run(&ctx, cmd).await,
        Command::Message(cmd) => message::run(&ctx, cmd),
        Command::Role(cmd) => role::run(&ctx, cmd).await,
        Command::Goal(cmd) => goal::run(&ctx, cmd),
        Command::Task(cmd) => task::run(&ctx, cmd),
        Command::Archive(cmd) => archive::run(&ctx, cmd),
        Command::Watch => watch::run(&ctx).await,
        Command::Upgrade { check } => upgrade::run(&ctx, check).await,
    };
    done.map(|()| After::Quit)
}

impl From<BookError> for CliError {
    fn from(err: BookError) -> Self {
        CliError::new(err.code, err.message)
    }
}

/// A text option: `-` reads it from standard input, without the line breaks at its end.
fn text_arg(text: Option<String>) -> Result<Option<String>, CliError> {
    match text.as_deref() {
        Some("-") => {
            let mut input = String::new();
            std::io::Read::read_to_string(&mut std::io::stdin(), &mut input)
                .map_err(|err| CliError::new("io", format!("cannot read standard input: {err}")))?;
            Ok(Some(input.trim_end_matches(['\r', '\n']).to_owned()))
        }
        _ => Ok(text),
    }
}

/// A `file:` or `project:` link as books keep it: absolute, a project as its root. `''` stays,
/// for an update to clear the link.
fn book_link(link: &str) -> Result<String, CliError> {
    match link.split_once(':') {
        _ if link.is_empty() => Ok(String::new()),
        Some(("file", path)) => {
            let file = std::fs::canonicalize(path)
                .ok()
                .filter(|p| p.is_file() || p.is_dir())
                .ok_or_else(|| CliError::new("not_found", format!("no file {path}")))?;
            Ok(format!("file:{}", file.display()))
        }
        Some(("project", path)) => Ok(format!("project:{}", project_root(path)?)),
        _ => Err(CliError::new(
            "invalid",
            format!("link {link:?} is neither file:<path> nor project:<path>"),
        )),
    }
}

/// The root of the project the directory is in, as books keep projects. `''` stays, for an update
/// to clear the project.
fn project_root(dir: &str) -> Result<String, CliError> {
    if dir.is_empty() {
        return Ok(String::new());
    }
    let real = std::fs::canonicalize(dir)
        .ok()
        .filter(|p| p.is_dir())
        .ok_or_else(|| CliError::new("not_found", format!("no directory {dir}")))?;
    Ok(crate::book::project::root_of(&real).to_string_lossy().into_owned())
}

/// A `--choice` option: `label` or `label::prompt` (split on the first `::`).
fn parse_choice(s: &str) -> Result<Choice, String> {
    let (label, prompt) = match s.split_once("::") {
        Some((label, prompt)) => {
            let prompt = prompt.trim();
            if prompt.is_empty() {
                return Err("choice prompt after `::` cannot be empty".into());
            }
            (label.trim(), Some(prompt.to_owned()))
        }
        None => (s.trim(), None),
    };
    if label.is_empty() {
        return Err("choice label cannot be empty".into());
    }
    Ok(Choice { label: label.to_owned(), prompt, extra: Extra::new() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn choice_spec_splits_optional_prompt_on_first_double_colon() {
        assert_eq!(
            parse_choice("  Analyze first  ").unwrap(),
            Choice { label: "Analyze first".into(), prompt: None, extra: Extra::new() }
        );
        assert_eq!(
            parse_choice("Plan :: Read code::module and write a design").unwrap(),
            Choice {
                label: "Plan".into(),
                prompt: Some("Read code::module and write a design".into()),
                extra: Extra::new(),
            }
        );
        assert!(parse_choice("").is_err());
        assert!(parse_choice("::prompt").is_err());
        assert!(parse_choice("Label::   ").is_err());
    }

    #[test]
    fn a_file_link_may_be_a_directory() {
        let dir = tempfile::tempdir().unwrap();
        let real = std::fs::canonicalize(dir.path()).unwrap();
        let link = |path: &std::path::Path| book_link(&format!("file:{}", path.display()));
        assert_eq!(link(dir.path()).unwrap(), format!("file:{}", real.display()));
        assert_eq!(link(&dir.path().join("gone")).unwrap_err().code, "not_found");
    }
}
