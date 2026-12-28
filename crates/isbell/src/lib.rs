//! Isbell: a gateway that exposes this machine's herdr server through a relay, and the CLI that
//! reaches gateways from anywhere.

mod book;
pub mod cli;
pub mod client;
mod config;
pub mod gateway;
pub mod relay;
mod rtc;
mod service;
#[cfg(unix)]
mod upgrade;

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::task::JoinHandle;

/// `$name` as a path, when set and not empty.
pub(crate) fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Makes a file or directory readable by this user only, as it is created: by its mode on Unix. On
/// Windows it takes the permissions of the directory it is made in.
pub(crate) trait Private {
    fn private(&mut self) -> &mut Self;
}

impl Private for std::fs::OpenOptions {
    fn private(&mut self) -> &mut Self {
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(self, 0o600);
        self
    }
}

impl Private for std::fs::DirBuilder {
    fn private(&mut self) -> &mut Self {
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(self, 0o700);
        self
    }
}

/// Wall-clock milliseconds, the unit of every timestamp on the wire.
pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).expect("clock after epoch").as_millis() as u64
}

/// Ties a spawned task to its owner: dropping (or cancelling) the owner stops the task.
struct AbortOnDrop<T>(JoinHandle<T>);

impl<T> Drop for AbortOnDrop<T> {
    fn drop(&mut self) {
        self.0.abort();
    }
}
