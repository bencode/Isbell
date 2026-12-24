//! `isbell agent …`: agents on the space's machines, driven through herdr on each machine.

mod draft;
mod request;
mod view;

use clap::Subcommand;
use isbell_proto::state::MachineState;
use serde_json::{Value, json};

use self::request::{HerdrRequest, START_TIMEOUT, Source, Status, WaitSpec, find_agent};
use self::view::{list_json, list_rows, print_agent_result, print_ok, print_read};
use super::Ctx;
use super::output::{CliError, value_str};
use super::target::{parse_target, parse_target_or_own, resolve_machine};
use crate::book::roles;
use crate::client::Session;
use crate::now_ms;

#[derive(Subcommand)]
pub enum AgentCmd {
    /// List agents, optionally on one machine.
    List { machine: Option<String> },
    /// Show one agent as JSON.
    Get { target: String },
    /// Read the agent's terminal output.
    Read {
        target: String,
        #[arg(long, value_enum, default_value = "recent")]
        source: Source,
        #[arg(long)]
        lines: Option<u32>,
        /// Keep ANSI escape sequences.
        #[arg(long)]
        ansi: bool,
    },
    /// Send a prompt; with --wait, block until the agent settles.
    Prompt {
        target: String,
        text: String,
        #[arg(long)]
        wait: bool,
        /// Status to wait for (repeatable; default idle, done, blocked). Implies --wait.
        #[arg(long, value_enum)]
        until: Vec<Status>,
        /// Give up after this many milliseconds. Implies --wait.
        #[arg(long)]
        timeout: Option<u64>,
    },
    /// Block until the agent reaches a status.
    Wait {
        target: String,
        #[arg(long, value_enum)]
        until: Vec<Status>,
        #[arg(long)]
        timeout: Option<u64>,
    },
    /// Send keys such as enter, esc, up, down, tab, ctrl+c.
    SendKeys {
        target: String,
        #[arg(required = true)]
        keys: Vec<String>,
    },
    /// Start an agent in a new workspace. Quote `~` paths so they expand on the remote machine.
    Start {
        machine: String,
        #[arg(long)]
        cwd: String,
        #[arg(long)]
        kind: String,
        /// Its name: the role (`isbell role`) it is asked to take, before any --prompt. It is found
        /// by it (`<machine>/<name>`) once it took it.
        #[arg(long)]
        name: Option<String>,
        #[arg(long)]
        prompt: Option<String>,
        /// Extra arguments for the agent, after `--`.
        #[arg(last = true)]
        args: Vec<String>,
    },
    /// Start an agent by a command of your own, typed into a new workspace's shell, as a start
    /// template's (`reclaude`, `cc_glm && claude`); a session it started is resumed by it.
    Launch {
        machine: String,
        #[arg(long)]
        cwd: String,
        /// The agent the command brings up.
        #[arg(long)]
        kind: String,
        #[arg(long)]
        command: String,
        /// Its herdr name: a handle for these commands, not its name, which is its role.
        #[arg(long)]
        name: Option<String>,
        /// Extra arguments for the agent, after `--`.
        #[arg(last = true)]
        args: Vec<String>,
    },
    /// Set or clear an agent's herdr name: a handle for these commands, not its name, which is its
    /// role (`isbell role`).
    Rename {
        target: String,
        #[arg(required_unless_present = "clear")]
        name: Option<String>,
        #[arg(long, conflicts_with = "name")]
        clear: bool,
    },
    /// Say in a line what an agent is on now, for the user to see in the agent list; it takes the
    /// place of the last one. It stays while the agent rests, until cleared or its pane closes. The
    /// agent is not told.
    Label {
        /// `[<machine>/]<agent>`, on this machine when none is named; your own is `$HERDR_PANE_ID`.
        target: String,
        /// One line, at most 80 characters.
        #[arg(required_unless_present = "clear")]
        text: Option<String>,
        #[arg(long, conflicts_with = "text")]
        clear: bool,
    },
    /// Close the agent's pane.
    Close { target: String },
    /// End an idle agent cleanly, as its own exit command does, keeping its session (and its role)
    /// to resume, then close its pane. One working or asking is refused; one that does not end in
    /// time is left running, never killed.
    Stop { target: String },
}

pub async fn run(ctx: &Ctx, cmd: AgentCmd) -> Result<(), CliError> {
    match cmd {
        AgentCmd::List { machine } => list(ctx, machine.as_deref()).await,
        AgentCmd::Get { target } => get(ctx, &target).await,
        AgentCmd::Read { target, source, lines, ansi } => {
            let read = |_: &_, agent: &str| Ok(request::read(agent, source, lines, ansi));
            print_read(ctx, &call_agent(ctx, &target, read).await?)
        }
        AgentCmd::Prompt { target, text, wait, until, timeout } => {
            let waits = wait || !until.is_empty() || timeout.is_some();
            let spec = waits.then_some(WaitSpec { until, timeout_ms: timeout });
            let prompt = |_: &_, agent: &str| Ok(request::prompt(agent, &text, spec));
            print_agent_result(ctx, &call_agent(ctx, &target, prompt).await?)
        }
        AgentCmd::Wait { target, until, timeout } => {
            let spec = WaitSpec { until, timeout_ms: timeout };
            let wait = |_: &_, agent: &str| Ok(request::wait(agent, spec));
            print_agent_result(ctx, &call_agent(ctx, &target, wait).await?)
        }
        AgentCmd::SendKeys { target, keys } => {
            let send = |_: &_, agent: &str| Ok(request::send_keys(agent, keys));
            print_ok(ctx, &call_agent(ctx, &target, send).await?)
        }
        AgentCmd::Start { machine, cwd, kind, name, prompt, args } => {
            // Its name is a role, which it takes itself, asked first; herdr names it as it likes.
            if let Some(name) = &name {
                roles::check_name(name)?;
            }
            let ask = name.map(|name| format!("Name yourself {name}, as isbell-tools says."));
            let prompt = [ask, prompt].into_iter().flatten().collect::<Vec<_>>().join("\n\n");
            let prompt = (!prompt.is_empty()).then_some(prompt);
            let params = json!({"cwd": cwd, "kind": kind, "prompt": prompt, "args": args});
            start(ctx, &machine, "isbell.agent.start", params).await
        }
        AgentCmd::Launch { machine, cwd, kind, command, name, args } => {
            let params =
                json!({"cwd": cwd, "kind": kind, "command": command, "name": name, "args": args});
            start(ctx, &machine, "isbell.agent.launch", params).await
        }
        AgentCmd::Rename { target, name, clear } => {
            let rename = |_: &_, agent: &str| Ok(request::rename(agent, name.filter(|_| !clear)));
            print_agent_result(ctx, &call_agent(ctx, &target, rename).await?)
        }
        AgentCmd::Label { target, text, .. } => label(ctx, &target, text.as_deref()).await,
        AgentCmd::Stop { target } => stop(ctx, &target).await,
        AgentCmd::Close { target } => {
            let close =
                |state: &_, agent: &str| Ok(request::close(&find_agent(state, agent)?.pane_id));
            print_ok(ctx, &call_agent(ctx, &target, close).await?)
        }
    }
}

/// How long an agent has to end after its exit command, and how often that is looked at.
const STOP_WAIT: std::time::Duration = std::time::Duration::from_secs(8);
const STOP_POLL: std::time::Duration = std::time::Duration::from_millis(300);

async fn stop(ctx: &Ctx, target: &str) -> Result<(), CliError> {
    let (session, state, found) = open(ctx, target).await?;
    let agent = find_agent(&state, &found)?;
    if let Some(err) = request::stop_refused(agent.label(), agent.status) {
        return Err(err);
    }
    let kind = agent.kind.as_deref();
    let exit = request::exit_command(kind).ok_or_else(|| {
        CliError::new("agent_unknown", format!("{} is no agent isbell knows to end", agent.label()))
    })?;
    let (mid, pane) = (state.machine.id.as_str(), agent.pane_id.as_str());
    let call = |req: HerdrRequest| session.call(mid, "herdr", req.passthrough(), req.timeout);
    // The state the space publishes may lag by a few seconds: one that just took a prompt would
    // queue the exit command and end once its turn is over.
    let now = request::status_in(&call(request::get(pane)).await?);
    if let Some(err) = request::stop_refused(agent.label(), now) {
        return Err(err);
    }
    // The exit command would join what the user has typed there, and send it.
    let screen = call(request::read(pane, Source::Visible, None, true)).await?;
    if draft::has_draft(kind, &value_str(&screen["read"]["text"])) {
        let message = format!("{} has text in its input; ask the user", agent.label());
        return Err(CliError::new("agent_has_draft", message));
    }
    call(request::send_keys(pane, request::typed(exit))).await?;
    let deadline = tokio::time::Instant::now() + STOP_WAIT;
    while request::runs_in(&call(request::list()).await?, pane, kind) {
        if tokio::time::Instant::now() >= deadline {
            let message = format!(
                "{} did not end within {}s; its pane stays: look at it with `isbell agent read`",
                agent.label(),
                STOP_WAIT.as_secs()
            );
            return Err(CliError::new("agent_did_not_end", message));
        }
        tokio::time::sleep(STOP_POLL).await;
    }
    let closed = call(request::close(pane)).await?;
    if !ctx.out.json {
        println!(
            "stopped {}/{}",
            state.machine.name,
            agent.role.as_deref().unwrap_or(agent.label())
        );
    }
    print_ok(ctx, &closed)
}

/// Labels an agent, or with no `text` clears its label.
async fn label(ctx: &Ctx, target: &str, text: Option<&str>) -> Result<(), CliError> {
    if let Some(text) = text {
        request::check_label(text)?;
    }
    let target = parse_target_or_own(target, ctx.own_machine())?;
    let (session, state) = ctx.machine(target.machine).await?;
    let pane = &find_agent(&state, target.agent)?.pane_id;
    if !state.caps.methods.iter().any(|m| m == request::LABEL_METHOD) {
        let message =
            format!("isbell on {} is too old for labels: upgrade it there", state.machine.name);
        return Err(CliError::new("unsupported", message));
    }
    let req = request::label(pane, text);
    let done = session.call(&state.machine.id, "herdr", req.passthrough(), req.timeout).await?;
    print_ok(ctx, &done)
}

async fn get(ctx: &Ctx, target: &str) -> Result<(), CliError> {
    let (_, state, agent) = open(ctx, target).await?;
    ctx.out.json(find_agent(&state, &agent)?);
    Ok(())
}

/// Connects and resolves `<machine>/<agent>` to (session, machine state, herdr target): the pane of
/// the agent of that pane id, herdr name or role (`find_agent`), else the name as given, for herdr
/// to answer.
async fn open(ctx: &Ctx, target: &str) -> Result<(Session, MachineState, String), CliError> {
    let target = parse_target(target)?;
    let (session, state) = ctx.machine(target.machine).await?;
    let agent = find_agent(&state, target.agent).map_or(target.agent, |a| a.pane_id.as_str());
    let agent = agent.to_owned();
    Ok((session, state, agent))
}

/// Resolves the target, then sends the herdr request `build` makes for its machine and agent.
async fn call_agent(
    ctx: &Ctx,
    target: &str,
    build: impl FnOnce(&MachineState, &str) -> Result<HerdrRequest, CliError>,
) -> Result<Value, CliError> {
    let (session, state, agent) = open(ctx, target).await?;
    let req = build(&state, &agent)?;
    Ok(session.call(&state.machine.id, "herdr", req.passthrough(), req.timeout).await?)
}

/// Starts an agent by `method`, `isbell.agent.start` or `.launch`.
async fn start(ctx: &Ctx, machine: &str, method: &str, params: Value) -> Result<(), CliError> {
    let (session, state) = ctx.machine(machine).await?;
    let mid = &state.machine.id;
    let result = session.call(mid, method, params, Some(START_TIMEOUT)).await?;
    if ctx.out.json {
        ctx.out.json(&result);
    } else {
        let (name, pane) = (value_str(&result["name"]), value_str(&result["paneId"]));
        println!("started {}/{name} ({pane})", state.machine.name);
        if result["recognized"] == false {
            tracing::warn!(
                "the command ran, but herdr did not see the agent come up; its pane stays"
            );
        }
        if let Some(err) = result.get("promptError") {
            let (code, msg) = (value_str(&err["code"]), value_str(&err["msg"]));
            tracing::warn!("the agent runs, but its prompt was not sent ({code}: {msg})");
        }
    }
    Ok(())
}

async fn list(ctx: &Ctx, machine: Option<&str>) -> Result<(), CliError> {
    let session = ctx.session().await?;
    let all = session.machines();
    let machines = match machine {
        Some(query) => vec![resolve_machine(&all, query)?.clone()],
        None => all,
    };
    match ctx.out.json {
        true => ctx.out.json(&list_json(&machines)),
        false => ctx.out.table(
            &["MACHINE", "AGENT", "KIND", "STATUS", "SINCE", "LABEL", "CWD"],
            &list_rows(&machines, now_ms()),
        ),
    }
    Ok(())
}
