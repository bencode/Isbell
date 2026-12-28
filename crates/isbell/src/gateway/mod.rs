//! `isbell gateway run`: keeps this machine's herdr state reported to the relay and serves requests.

mod agent_share;
#[cfg(unix)]
mod auto_upgrade;
mod calls;
mod direct;
mod file;
mod git;
pub(crate) mod herdr;
mod hook;
mod launch;
mod link;
mod loops;
mod monitor;
mod process;
mod push;
mod rpc;
mod share;
mod skills;
mod state;
mod stream;
mod system;
mod terminal;
mod upgrade;
mod uplink;
mod workspace;

use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use isbell_proto::identity::Identity;
use isbell_proto::state::{Caps, MachineInfo, Upgrade, UpgradePhase};
use tokio::sync::{mpsc, watch};

use self::agent_share::AgentShares;
use self::calls::{Calls, Sharing};
use self::herdr::Herdr;
use self::push::Push;
use self::share::Shares;
use self::state::Reporter;
use self::upgrade::{Upgrader, proves_itself};
use crate::cli::After;
use crate::relay::RelayError;
use crate::{AbortOnDrop, now_ms};

pub struct GatewayOptions {
    pub relay: String,
    pub identity: Identity,
    pub machine: MachineInfo,
    /// STUN servers for direct links.
    pub ice: Vec<String>,
    /// Where files sent for agents go.
    pub uploads: PathBuf,
    /// Where the phones subscribed to pushes are kept.
    pub push: PathBuf,
    /// This gateway is on trial, or what became of the one it tried.
    pub upgrade: Option<Upgrade>,
}

/// Shared between the monitor (which discovers herdr) and the calls.
type HerdrSlot = Arc<RwLock<Option<Herdr>>>;

#[derive(Debug, thiserror::Error)]
pub enum GatewayError {
    #[error(transparent)]
    Relay(#[from] RelayError),
    /// The herdr monitor ended, which only a bug can cause; state would never be reported again.
    #[error("the herdr monitor stopped unexpectedly")]
    MonitorStopped,
}

/// Makes `~/.isbell`, where the browser keeps this machine's list of projects: a file write needs
/// its directory to exist, and nothing else makes this one on a machine without the agent hooks.
fn make_state_dir() {
    let Some(dir) = workspace::expand_home("~/.isbell") else {
        tracing::warn!("HOME is not set, so this machine cannot list projects");
        return;
    };
    if let Err(err) = std::fs::create_dir_all(&dir) {
        tracing::error!(dir = %dir.display(), %err, "cannot make the directory for this machine's projects");
    }
}

/// Makes this process's stdout and stderr no longer inherited by what it starts. Windows hands a
/// child every handle marked inheritable, whatever the child's own stdio. The service's cmd points
/// them at gateway.log, and the herdr server this starts outlives it (across an upgrade): holding the
/// log, it would keep the next gateway's cmd from opening it. Children given `Stdio::inherit` still
/// get them, as the standard library duplicates them for the child.
#[cfg(windows)]
fn stop_inheriting_stdio() {
    use std::os::windows::io::AsRawHandle;
    unsafe extern "system" {
        fn SetHandleInformation(handle: *mut std::ffi::c_void, mask: u32, flags: u32) -> i32;
    }
    const HANDLE_FLAG_INHERIT: u32 = 1;
    for (name, handle) in [
        ("stdout", std::io::stdout().as_raw_handle()),
        ("stderr", std::io::stderr().as_raw_handle()),
    ] {
        // SAFETY: a handle of this process's, or null, which the call refuses.
        if unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0) } == 0 {
            let err = std::io::Error::last_os_error();
            tracing::warn!(%err, name, "cannot stop children inheriting it");
        }
    }
}

/// Runs until another gateway takes over this machine, the relay URL / origin is unusable, or the
/// monitor dies; or until this gateway has a new version to try out, or, on trial, has proved itself.
pub async fn run(opts: GatewayOptions) -> Result<After, GatewayError> {
    #[cfg(windows)]
    stop_inheriting_stdio();
    make_state_dir();
    let slot: HerdrSlot = Arc::default();
    let (states, states_rx) = watch::channel(None);
    let (refresh, refresh_rx) = mpsc::channel(1);
    let path = std::env::var_os("PATH");
    let caps = Caps { methods: calls::methods(), agent_kinds: state::agent_kinds(path.as_deref()) };
    let trial = opts.upgrade.as_ref().is_some_and(|u| u.phase == UpgradePhase::Trial);
    // The agents' hooks only move forward: not for a version that may not stay.
    let _hook = (!trial).then(|| AbortOnDrop(tokio::spawn(hook::refresh())));
    let (ready, mut after) = mpsc::channel(1);
    let upgrader = Upgrader { trial, ready };
    #[cfg(unix)]
    let _auto_upgrade =
        (!trial).then(|| AbortOnDrop(tokio::spawn(auto_upgrade::run(upgrader.clone()))));
    let reporter = Reporter {
        machine: opts.machine.clone(),
        caps,
        boot: now_ms(),
        upgrade: opts.upgrade.clone(),
    };
    let (online, online_rx) = watch::channel(false);
    let shares = Shares::new(
        refresh.clone(),
        opts.relay.clone(),
        opts.ice.clone(),
        opts.machine.version.clone(),
    );
    let monitor = monitor::run(
        reporter,
        Arc::clone(&slot),
        states,
        refresh.clone(),
        refresh_rx,
        Arc::clone(&shares),
    );
    let mut monitor = AbortOnDrop(tokio::spawn(monitor));
    let push = Arc::new(Push::new(&opts.identity, opts.push.clone(), &opts.relay));
    let _push = AbortOnDrop(tokio::spawn(push::run(Arc::clone(&push), states_rx.clone())));
    let messages = push::messages::run(Arc::clone(&push), states_rx.clone());
    let _messages = AbortOnDrop(tokio::spawn(messages));
    let _loops = AbortOnDrop(tokio::spawn(loops::run(Arc::clone(&slot), states_rx.clone())));
    let agent_shares = AgentShares::new(
        opts.identity.sid(),
        opts.relay.clone(),
        opts.ice.clone(),
        opts.machine.clone(),
        Arc::clone(&slot),
        states_rx.clone(),
        opts.uploads.clone(),
    );
    let (inbox, inbox_rx) = mpsc::unbounded_channel();
    tracing::info!(uploads = %opts.uploads.display(), "files sent for agents go here");
    let calls = Calls::new(
        slot,
        refresh,
        opts.ice.clone(),
        opts.uploads.clone(),
        push,
        Sharing { files: shares, agents: agent_shares },
        upgrader,
        inbox.clone(),
    );
    let _calls = AbortOnDrop(tokio::spawn(calls::run(calls, inbox_rx)));
    tokio::select! {
        result = uplink::run(&opts.relay, &opts.identity, &opts.machine, inbox, states_rx, &online) => {
            Err(result.expect_err("the uplink runs until it is refused").into())
        }
        Some(after) = after.recv() => Ok(after),
        () = proves_itself(online_rx), if trial => Ok(After::Proved),
        joined = &mut monitor.0 => {
            if let Err(err) = joined {
                tracing::error!(%err, "herdr monitor failed");
            }
            Err(GatewayError::MonitorStopped)
        }
    }
}

/// Asks the monitor to publish the current state soon; one pending request is enough.
fn nudge(refresh: &mpsc::Sender<()>) {
    if refresh.try_send(()).is_err() {
        tracing::trace!("refresh already pending");
    }
}
