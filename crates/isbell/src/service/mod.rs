//! The gateway as a login service: a launchd user agent on macOS, a systemd user unit on Linux.
//! Either starts it now and again after a failure, and leaves it stopped after a clean exit (another
//! gateway took the machine over). Both are built everywhere, for their tests to run on any system.

mod launchd;
mod systemd;

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::Serialize;

use crate::env_path;

/// Whether this system has a service manager isbell knows.
pub const SUPPORTED: bool = cfg!(any(target_os = "macos", target_os = "linux"));
const LINUX: bool = cfg!(target_os = "linux");

#[derive(Debug, Serialize)]
pub struct Files {
    /// What the service manager reads: the launchd plist, or the systemd unit.
    pub file: PathBuf,
    pub log: PathBuf,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub installed: bool,
    pub running: bool,
    pub pid: Option<u32>,
}

/// Writes the service for `exe` with `path_env` as its PATH, and (re)starts it.
pub fn install(exe: &Path, path_env: &OsStr) -> Result<Files> {
    let home = home()?;
    let files = Files { file: file(&home), log: log_dir(&home).join("gateway.log") };
    for dir in [files.file.parent(), files.log.parent()].into_iter().flatten() {
        std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
    }
    match LINUX {
        true => systemd::install(exe, path_env, &home, &files.file, &files.log)?,
        false => launchd::install(exe, path_env, &home, &files.file, &files.log)?,
    }
    Ok(files)
}

/// Stops the service and removes it; false when it was not installed.
pub fn uninstall() -> Result<bool> {
    let file = file(&home()?);
    match LINUX {
        true => systemd::stop(&file)?,
        false => launchd::stop()?,
    }
    match std::fs::remove_file(&file) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(err).with_context(|| format!("cannot remove {}", file.display())),
    }
    if LINUX {
        systemd::reload()?;
    }
    Ok(true)
}

pub fn status() -> Result<Status> {
    let file = file(&home()?);
    match LINUX {
        true => systemd::status(&file),
        false => launchd::status(&file),
    }
}

/// Whether the installed service runs `exe`.
#[cfg(unix)]
pub fn runs(exe: &Path) -> Result<bool> {
    let file = file(&home()?);
    match file.exists() {
        true if LINUX => systemd::runs(&file, exe),
        true => launchd::runs(&file, exe),
        false => Ok(false),
    }
}

/// Stops the service and starts it again as it is installed.
#[cfg(unix)]
pub fn restart() -> Result<()> {
    match LINUX {
        true => systemd::restart(),
        false => launchd::restart(&file(&home()?)),
    }
}

/// Whether the service stops when the user logs out, and waits for them to log in after a boot:
/// a systemd user unit does unless the user lingers.
pub fn stops_at_logout() -> Result<bool> {
    match LINUX {
        true => systemd::lingers().map(|lingers| !lingers),
        false => Ok(false),
    }
}

/// Where isbell writes its logs: ~/Library/Logs/isbell on macOS, $XDG_STATE_HOME/isbell (by default
/// ~/.local/state/isbell) on Linux, %LOCALAPPDATA%\isbell\logs on Windows, as install.ps1 has it.
pub fn log_dir(home: &Path) -> PathBuf {
    if cfg!(windows) {
        let local = env_path("LOCALAPPDATA").unwrap_or_else(|| home.join("AppData").join("Local"));
        return local.join("isbell").join("logs");
    }
    match LINUX {
        true => {
            env_path("XDG_STATE_HOME").unwrap_or_else(|| home.join(".local/state")).join("isbell")
        }
        false => home.join("Library/Logs/isbell"),
    }
}

fn file(home: &Path) -> PathBuf {
    match LINUX {
        true => systemd::file(home),
        false => launchd::file(home),
    }
}

/// This user's id, which names their launchd domain and their systemd lingering. Never asked for
/// where there is no service manager isbell knows.
fn uid() -> u32 {
    #[cfg(unix)]
    return rustix::process::getuid().as_raw();
    #[cfg(windows)]
    unreachable!("no service manager here")
}

fn home() -> Result<PathBuf> {
    env_path("HOME").context("HOME is not set")
}
