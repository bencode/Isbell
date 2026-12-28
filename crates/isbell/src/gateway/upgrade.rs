//! `isbell.upgrade`: upgrades this machine for a client that asks from afar.
//!
//! On macOS and Linux the gateway makes way for the new release and tries it out (`crate::upgrade`),
//! which ends this connection before the call is answered: an answer says why it does not. The
//! machine's state tells how it goes.
//!
//! On Windows it runs the install script, which restarts the gateway: there too, an answer means it
//! was not restarted.

#[cfg(windows)]
use std::fs::File;
#[cfg(windows)]
use std::process::Stdio;
use std::time::Duration;

use isbell_proto::frame::RpcError;
use serde_json::Value;
#[cfg(windows)]
use serde_json::json;
use tokio::sync::{mpsc, watch};

use crate::cli::After;
#[cfg(windows)]
use crate::cli::upgrade::install_command;

/// How long a new version stays connected to the relay to have proved itself.
const STEADY: Duration = Duration::from_secs(60);
#[cfg(windows)]
const TAIL_LINES: usize = 6;
#[cfg(windows)]
const TAIL_BYTES: usize = 800;

/// Upgrades this gateway when asked, unless it is itself on trial.
#[derive(Clone)]
#[cfg_attr(windows, expect(dead_code, reason = "the install script does it all there"))]
pub struct Upgrader {
    pub trial: bool,
    /// Told what to try out once this gateway is done.
    pub ready: mpsc::Sender<After>,
}

impl Upgrader {
    #[cfg(windows)]
    pub async fn upgrade(&self) -> Result<Value, RpcError> {
        run_installer().await
    }

    #[cfg(unix)]
    pub async fn upgrade(&self) -> Result<Value, RpcError> {
        use crate::upgrade::{Place, VERSION, prepare};
        let failed = |message: String| {
            tracing::warn!(%message, "not upgraded");
            RpcError::new("upgrade_failed", message)
        };
        if self.trial {
            return Err(failed(format!(
                "isbell {VERSION} is still being tried out; ask again later"
            )));
        }
        let place = Place::of_this_program().map_err(failed)?;
        tracing::info!("upgrading isbell");
        let prepared = prepare(&place).await.map_err(|err| failed(format!("{err:#}")))?;
        let Some(prepared) = prepared else {
            return Err(failed(format!("isbell {VERSION} is already the latest release")));
        };
        tracing::info!(version = %prepared.version, "trying the new version out");
        let _ = self.ready.send(After::Try(prepared)).await;
        // This connection ends before that is told.
        std::future::pending().await
    }
}

/// Done once `online`, whether this gateway is connected to the relay, was true for long enough.
pub async fn proves_itself(mut online: watch::Receiver<bool>) {
    loop {
        if online.wait_for(|on| *on).await.is_err() {
            return std::future::pending().await;
        }
        tokio::select! {
            () = tokio::time::sleep(STEADY) => return,
            _ = online.wait_for(|on| !*on) => {}
        }
    }
}

#[cfg(windows)]
async fn run_installer() -> Result<Value, RpcError> {
    let failed =
        |what: &str, err: std::io::Error| RpcError::new("upgrade_failed", format!("{what}: {err}"));
    let home = std::env::home_dir()
        .ok_or_else(|| RpcError::new("upgrade_failed", "there is no home directory"))?;
    let dir = crate::service::log_dir(&home);
    std::fs::create_dir_all(&dir).map_err(|err| failed("cannot create the log directory", err))?;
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
#[cfg(windows)]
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

    #[tokio::test(start_paused = true)]
    async fn a_minute_online_proves_it() {
        let (tx, rx) = watch::channel(false);
        let watched = tokio::spawn(proves_itself(rx));
        let start = tokio::time::Instant::now();
        // On and off within the minute, then on for good.
        for on in [true, false, true] {
            tokio::time::sleep(Duration::from_secs(40)).await;
            tx.send(on).unwrap();
        }
        watched.await.unwrap();
        assert_eq!(start.elapsed().as_secs(), 180);
    }

    #[cfg(windows)]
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
