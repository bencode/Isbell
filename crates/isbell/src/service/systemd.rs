//! The gateway as a systemd user unit (Linux): started with the user's session, restarted after a
//! failure, and left stopped after a clean exit (another gateway took the machine over).

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use anyhow::{Context, Result, bail};

use super::Status;
use crate::env_path;

const UNIT: &str = "isbell-gateway.service";

pub(super) fn file(home: &Path) -> PathBuf {
    env_path("XDG_CONFIG_HOME")
        .unwrap_or_else(|| home.join(".config"))
        .join("systemd/user")
        .join(UNIT)
}

/// Writes the unit to `file` for `exe` with `path_env` as its PATH, logging to `log`, enables it
/// and (re)starts it.
pub(super) fn install(
    exe: &Path,
    path_env: &OsStr,
    home: &Path,
    file: &Path,
    log: &Path,
) -> Result<()> {
    std::fs::write(file, unit(exe, path_env, home, log))
        .with_context(|| format!("cannot write {}", file.display()))?;
    systemctl(&["daemon-reload"])?;
    systemctl(&["enable", UNIT])?;
    restart()
}

/// Asked for by hand, it is not held to how often the service started of late: past 5 times in 10 s,
/// as a version that crashed leaves it, systemd would refuse, and leave it stopped.
pub(super) fn restart() -> Result<()> {
    // Fails for a unit systemd has not loaded, which has no count either.
    let _ = systemctl(&["reset-failed", UNIT]);
    systemctl(&["restart", UNIT])
}

#[cfg(unix)]
pub(super) fn runs(file: &Path, exe: &Path) -> Result<bool> {
    let unit =
        std::fs::read_to_string(file).with_context(|| format!("cannot read {}", file.display()))?;
    Ok(unit.lines().any(|line| line == exec_start(exe)))
}

fn exec_start(exe: &Path) -> String {
    format!("ExecStart={} gateway run", quoted(&exe.to_string_lossy()).replace('$', "$$"))
}

/// Stops the service and disables it, when its unit is there.
pub(super) fn stop(file: &Path) -> Result<()> {
    if file.exists() {
        systemctl(&["disable", "--now", UNIT])?;
    }
    Ok(())
}

/// Has systemd read the units again, after one was removed.
pub(super) fn reload() -> Result<()> {
    systemctl(&["daemon-reload"])
}

pub(super) fn status(file: &Path) -> Result<Status> {
    let installed = file.exists();
    let pid = match installed {
        true => {
            let shown = output(&["show", "--property", "MainPID", "--value", UNIT])?;
            // 0 while it is not running.
            shown.trim().parse().ok().filter(|&pid| pid != 0)
        }
        false => None,
    };
    Ok(Status { installed, running: pid.is_some(), pid })
}

/// Whether this user's services run without them logged in (loginctl enable-linger).
pub(super) fn lingers() -> Result<bool> {
    let uid = super::uid().to_string();
    let output = Command::new("loginctl")
        .args(["show-user", &uid, "--property", "Linger", "--value"])
        .output()
        .context("cannot run loginctl")?;
    if !output.status.success() {
        bail!("loginctl show-user failed: {}", String::from_utf8_lossy(&output.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim() == "yes")
}

/// The unit; see systemd.service(5). `%` starts a specifier everywhere, and `$` a variable in
/// ExecStart, so both are doubled; the quoted values escape `\` and `"`.
fn unit(exe: &Path, path_env: &OsStr, home: &Path, log: &Path) -> String {
    let exec_start = exec_start(exe);
    let path = quoted(&format!("PATH={}", path_env.to_string_lossy()));
    let home = plain(&home.to_string_lossy());
    let log = plain(&log.to_string_lossy());
    format!(
        "[Unit]
Description=Isbell gateway

[Service]
{exec_start}
# systemd's own PATH would find neither herdr nor the agents.
Environment={path}
WorkingDirectory={home}
# Not after a clean exit: another gateway took the machine over.
Restart=on-failure
# The herdr server the gateway started outlives the service, and so does the install script that
# restarts it.
KillMode=process
StandardOutput=append:{log}
StandardError=append:{log}

[Install]
WantedBy=default.target
"
    )
}

fn plain(value: &str) -> String {
    value.replace('%', "%%")
}

fn quoted(value: &str) -> String {
    format!("\"{}\"", plain(value).replace('\\', "\\\\").replace('"', "\\\""))
}

fn systemctl(args: &[&str]) -> Result<()> {
    output(args).map(drop)
}

fn output(args: &[&str]) -> Result<String> {
    let Output { status, stdout, stderr } = Command::new("systemctl")
        .arg("--user")
        .args(args)
        .output()
        .context("cannot run systemctl")?;
    if !status.success() {
        bail!("systemctl --user {} failed: {}", args[0], String::from_utf8_lossy(&stderr).trim());
    }
    Ok(String::from_utf8_lossy(&stdout).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_unit_keeps_paths_and_path_as_given() {
        let unit = unit(
            Path::new("/home/ada/my $bin/isbell"),
            OsStr::new("/home/ada/100%/bin:/usr/bin"),
            Path::new("/home/ada"),
            Path::new("/home/ada/.local/state/isbell/gateway.log"),
        );
        assert!(unit.contains("ExecStart=\"/home/ada/my $$bin/isbell\" gateway run\n"));
        assert!(unit.contains("Environment=\"PATH=/home/ada/100%%/bin:/usr/bin\"\n"));
        assert!(unit.contains("StandardOutput=append:/home/ada/.local/state/isbell/gateway.log\n"));
        assert!(unit.contains("KillMode=process\n"));
    }
}
