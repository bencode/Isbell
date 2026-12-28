//! `isbell gateway …`: the gateway in the foreground, or as a login service.

use std::io::Read;

use clap::Subcommand;
use isbell_proto::state::{Upgrade, UpgradePhase};
use serde_json::json;

use super::output::CliError;
use super::{After, Ctx};
use crate::config::MachineConfig;
use crate::gateway::{self, GatewayError, GatewayOptions};
use crate::relay::RelayError;
use crate::service;

#[derive(Subcommand)]
pub enum GatewayCmd {
    /// Run the gateway in the foreground.
    Run {
        /// Run on trial, for the gateway of this version, which started this one.
        #[arg(long, hide = true)]
        trial_of: Option<String>,
    },
    /// Run the gateway as a login service (launchd on macOS, systemd on Linux): now, at every login,
    /// and again after a failure.
    Install,
    /// Stop the service and remove it; the herdr server keeps running.
    Uninstall,
    /// Whether the service is installed and running.
    Status,
}

pub async fn run(ctx: Ctx, cmd: GatewayCmd, upgrade: Option<Upgrade>) -> Result<After, CliError> {
    if !matches!(cmd, GatewayCmd::Run { .. }) && !service::SUPPORTED {
        return Err(CliError::new(
            "unsupported",
            "the gateway service needs macOS (launchd) or Linux (systemd); elsewhere, run `isbell gateway run` under a supervisor of your own",
        ));
    }
    match cmd {
        GatewayCmd::Run { trial_of } => return run_gateway(ctx, trial_of, upgrade).await,
        GatewayCmd::Install => install(&ctx)?,
        GatewayCmd::Uninstall => uninstall(&ctx)?,
        GatewayCmd::Status => status(&ctx)?,
    }
    Ok(After::Quit)
}

async fn run_gateway(
    mut ctx: Ctx,
    trial_of: Option<String>,
    upgrade: Option<Upgrade>,
) -> Result<After, CliError> {
    if trial_of.is_some() {
        end_with_parent();
    }
    let trial =
        |from| Upgrade { from, to: env!("CARGO_PKG_VERSION").into(), phase: UpgradePhase::Trial };
    let identity = ctx.identity()?;
    let machine = match ctx.config.machine.clone() {
        Some(machine) => machine,
        None => {
            let machine = MachineConfig::generate();
            ctx.config.machine = Some(machine.clone());
            ctx.paths.save(&ctx.config)?;
            machine
        }
    };
    tracing::info!(machine = %machine.name, id = %machine.id, "starting gateway");
    let opts = GatewayOptions {
        relay: ctx.relay,
        identity,
        machine: machine.info(),
        ice: ctx.config.stun(),
        uploads: ctx.config.uploads(),
        push: ctx.paths.push_file(),
        upgrade: trial_of.map(trial).or(upgrade),
    };
    match gateway::run(opts).await {
        // A clean exit, so a service manager leaves the machine to the other gateway.
        Err(GatewayError::Relay(RelayError::Replaced)) => {
            tracing::warn!("another gateway took over this machine; exiting");
            Ok(After::Quit)
        }
        Err(err @ GatewayError::Relay(_)) => Err(CliError::new("relay_error", err.to_string())),
        Err(err @ GatewayError::MonitorStopped) => {
            Err(CliError::new("gateway_failed", err.to_string()))
        }
        Ok(after) => Ok(after),
    }
}

/// Ends this process with the one that tries it out: that one started again, the two would take the
/// machine from each other. A thread, as the runtime may hang.
fn end_with_parent() {
    std::thread::spawn(|| {
        let _ = std::io::stdin().read(&mut [0]);
        std::process::exit(1);
    });
}

/// Records this shell's PATH for the service, so it finds herdr and the agents.
fn install(ctx: &Ctx) -> Result<(), CliError> {
    ctx.identity()?;
    let exe = std::env::current_exe().map_err(anyhow::Error::from)?;
    let files = service::install(&exe, &std::env::var_os("PATH").unwrap_or_default())?;
    match ctx.out.json {
        true => ctx.out.json(&files),
        false => println!(
            "gateway service installed and started\n  {}\n  log: {}",
            files.file.display(),
            files.log.display()
        ),
    }
    // On standard error, which leaves the JSON alone.
    match service::stops_at_logout() {
        Ok(true) => eprintln!(
            "It runs while you are logged in. To keep it running after you log out, and start it at boot:\n  sudo loginctl enable-linger $USER"
        ),
        Ok(false) => {}
        Err(err) => {
            eprintln!("cannot tell whether the service keeps running after you log out: {err:#}")
        }
    }
    Ok(())
}

fn uninstall(ctx: &Ctx) -> Result<(), CliError> {
    let removed = service::uninstall()?;
    match (ctx.out.json, removed) {
        (true, _) => ctx.out.json(&json!({"removed": removed})),
        (false, true) => println!("gateway service stopped and removed"),
        (false, false) => println!("gateway service not installed"),
    }
    Ok(())
}

fn status(ctx: &Ctx) -> Result<(), CliError> {
    let status = service::status()?;
    match (ctx.out.json, &status) {
        (true, _) => ctx.out.json(&status),
        (false, service::Status { pid: Some(pid), .. }) => println!("running (pid {pid})"),
        (false, service::Status { installed: true, .. }) => println!("installed, not running"),
        (false, _) => println!("not installed"),
    }
    Ok(())
}
