//! `isbell.upgrade`: upgrades this machine for a client that asks from afar.
//!
//! On macOS and Linux the gateway does it itself: it puts the new release in its place and becomes
//! it, which ends this connection before the call is answered; an answer means it goes on as it was.
//! The new gateway then has to prove itself, and the machine's state tells how that goes.
//!
//! On Windows it runs the install script, which restarts the gateway: there too, an answer means it
//! was not restarted.

use std::path::PathBuf;
use std::sync::Arc;

use isbell_proto::frame::RpcError;
use isbell_proto::state::Upgrade;
use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};

use super::hook;

fn failed(message: impl Into<String>) -> RpcError {
    RpcError::new("upgrade_failed", message)
}

#[cfg(unix)]
mod in_place {
    use isbell_proto::state::UpgradePhase as Phase;

    use super::*;
    use crate::gateway::nudge;
    use crate::service;
    use crate::upgrade::{self, Place, VERSION};

    pub struct Upgrader {
        /// What to replace, or why this isbell does not upgrade itself.
        place: Result<Place, String>,
        report: watch::Sender<Option<Upgrade>>,
        refresh: mpsc::Sender<()>,
        /// Told the program to become.
        replaced: mpsc::Sender<PathBuf>,
    }

    impl Upgrader {
        pub fn new(refresh: mpsc::Sender<()>) -> (Self, mpsc::Receiver<PathBuf>) {
            let (replaced, rx) = mpsc::channel(1);
            let place = Place::of_this_program();
            let report = watch::Sender::new(place.as_ref().ok().and_then(Place::read));
            (Self { place, report, refresh, replaced }, rx)
        }

        pub fn report(&self) -> watch::Receiver<Option<Upgrade>> {
            self.report.subscribe()
        }

        /// A new version on trial proves itself, or is given up. The agents' hooks, which only move
        /// forward, are brought to this version once it is to stay.
        pub async fn settle(self: Arc<Self>, online: watch::Receiver<bool>) {
            let trial = self.report.borrow().clone();
            let trial = trial.filter(|u| u.phase == Phase::Trial && u.to == VERSION);
            let (Ok(place), Some(trial)) = (&self.place, trial) else {
                return hook::refresh();
            };
            tracing::info!(from = %trial.from, "this version is on trial");
            if !upgrade::proves_itself(online).await && upgrade::give_up(place, &trial) {
                tracing::error!("not connected to the relay for long enough; going back");
                let _ = self.replaced.send(place.exe.clone()).await;
                return;
            }
            match place.settle(&trial, Phase::Done) {
                Ok(done) => {
                    tracing::info!("this version works; it stays");
                    self.report.send_replace(Some(done));
                    nudge(&self.refresh);
                }
                Err(err) => tracing::error!(%err, "cannot write upgrade.json"),
            }
            hook::refresh();
            hook::register().await;
        }

        pub async fn upgrade(&self) -> Result<Value, RpcError> {
            let place = self.place.as_ref().map_err(failed)?;
            if self.report.borrow().as_ref().is_some_and(|u| u.phase == Phase::Trial) {
                return Err(failed("this version is still proving itself; try again in a while"));
            }
            tracing::info!("upgrading isbell");
            let prepared = upgrade::prepare(place, None).await.map_err(|err| {
                tracing::warn!("the upgrade failed: {err:#}");
                failed(format!("{err:#}"))
            })?;
            let Some(prepared) = prepared else {
                return Err(failed(format!("isbell {VERSION} is already the latest release")));
            };
            // Without a service manager to start it again after a crash, nothing would count its tries.
            let kept = service::status()
                .inspect_err(|err| {
                    tracing::warn!("cannot tell whether this is the service: {err:#}")
                })
                .is_ok_and(|status| status.pid == Some(std::process::id()));
            upgrade::swap(place, &prepared, kept)
                .map_err(|err| failed(format!("cannot put the new isbell in place: {err}")))?;
            if !kept {
                let log =
                    format!("isbell {} is installed: start the gateway again", prepared.version);
                tracing::warn!("{log}");
                return Ok(json!({"restarted": false, "log": log}));
            }
            tracing::info!(version = %prepared.version, "becoming the new version");
            let _ = self.replaced.send(place.exe.clone()).await;
            // This process ends before that is told.
            std::future::pending().await
        }
    }
}
#[cfg(unix)]
pub use in_place::Upgrader;

#[cfg(windows)]
pub struct Upgrader(mpsc::Sender<PathBuf>);

#[cfg(windows)]
impl Upgrader {
    pub fn new(_refresh: mpsc::Sender<()>) -> (Self, mpsc::Receiver<PathBuf>) {
        let (replaced, rx) = mpsc::channel(1);
        (Self(replaced), rx)
    }

    pub fn report(&self) -> watch::Receiver<Option<Upgrade>> {
        watch::channel(None).1
    }

    pub async fn settle(self: Arc<Self>, _online: watch::Receiver<bool>) {
        hook::refresh();
        // Held, as the gateway takes the channel's end for nothing to become.
        self.0.closed().await;
    }

    pub async fn upgrade(&self) -> Result<Value, RpcError> {
        script::upgrade().await
    }
}

#[cfg(windows)]
mod script {
    use std::fs::File;
    use std::process::Stdio;

    use super::*;
    use crate::cli::upgrade::install_command;

    const TAIL_LINES: usize = 6;
    const TAIL_BYTES: usize = 800;

    pub async fn upgrade() -> Result<Value, RpcError> {
        let failed = |what: &str, err: std::io::Error| failed(format!("{what}: {err}"));
        let home = std::env::home_dir()
            .ok_or_else(|| RpcError::new("upgrade_failed", "there is no home directory"))?;
        let dir = crate::service::log_dir(&home);
        std::fs::create_dir_all(&dir)
            .map_err(|err| failed("cannot create the log directory", err))?;
        let path = dir.join("upgrade.log");
        let log = File::create(&path).map_err(|err| failed("cannot write upgrade.log", err))?;
        let err_log = log.try_clone().map_err(|err| failed("cannot write upgrade.log", err))?;
        let mut command = tokio::process::Command::from(install_command());
        command.stdin(Stdio::null()).stdout(log).stderr(err_log);
        tracing::info!(log = %path.display(), "upgrading isbell");
        let status =
            command.status().await.map_err(|err| failed("cannot run the install script", err))?;
        // Windows PowerShell writes in the console's code page, not UTF-8.
        let said = match std::fs::read(&path) {
            Ok(log) => tail(&String::from_utf8_lossy(&log)),
            Err(err) => {
                tracing::warn!(%err, log = %path.display(), "cannot read upgrade.log");
                String::new()
            }
        };
        if status.success() {
            tracing::warn!(%said, "installed, but the gateway service was not restarted");
            Ok(json!({"restarted": false, "log": said}))
        } else {
            tracing::warn!(%status, %said, "the upgrade failed");
            Err(RpcError::new("upgrade_failed", said))
        }
    }

    /// The end of what the script said: its last lines, cut to a size a page shows.
    fn tail(log: &str) -> String {
        let lines: Vec<&str> = log.trim_end().lines().collect();
        let last = lines[lines.len().saturating_sub(TAIL_LINES)..].join("\n");
        match last.len() > TAIL_BYTES {
            true => {
                let cut = (last.len() - TAIL_BYTES..last.len())
                    .find(|&i| last.is_char_boundary(i))
                    .unwrap_or(0);
                last[cut..].to_owned()
            }
            false => last,
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn tail_keeps_the_last_lines_within_a_size() {
            assert_eq!(tail(""), "");
            assert_eq!(tail("a\nb\n"), "a\nb");
            let many = (1..=10).map(|n| n.to_string()).collect::<Vec<_>>().join("\n");
            assert_eq!(tail(&many), "5\n6\n7\n8\n9\n10");
            let long = "é".repeat(TAIL_BYTES);
            let cut = tail(&long);
            assert!(cut.len() <= TAIL_BYTES && cut.chars().all(|c| c == 'é'));
        }
    }
}
