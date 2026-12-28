//! The gateway as a launchd user agent (macOS): started at login, restarted after a failure, and
//! left stopped after a clean exit (another gateway took the machine over).

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use serde::Serialize;

use super::Status;

const LABEL: &str = "dev.fmap.isbell.gateway";
/// How long a stopped service has to be gone. launchd kills it after 5 s at the latest.
const GONE_WITHIN: Duration = Duration::from_secs(30);

/// What launchd runs; see launchd.plist(5).
#[derive(Serialize)]
#[serde(rename_all = "PascalCase")]
struct Agent {
    label: &'static str,
    program_arguments: Vec<PathBuf>,
    /// launchd's own PATH would find neither herdr nor the agents.
    environment_variables: BTreeMap<&'static str, String>,
    run_at_load: bool,
    keep_alive: KeepAlive,
    /// The herdr server the gateway started outlives the service.
    abandon_process_group: bool,
    working_directory: PathBuf,
    standard_out_path: PathBuf,
    standard_error_path: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "PascalCase")]
struct KeepAlive {
    /// false: restart only after a failure.
    successful_exit: bool,
}

pub(super) fn file(home: &Path) -> PathBuf {
    home.join("Library/LaunchAgents").join(format!("{LABEL}.plist"))
}

/// Writes the service to `plist` for `exe` with `path_env` as its PATH, logging to `log`, and
/// (re)starts it.
pub(super) fn install(
    exe: &Path,
    path_env: &OsStr,
    home: &Path,
    plist: &Path,
    log: &Path,
) -> Result<()> {
    stop()?;
    plist::to_file_xml(plist, &agent(exe, path_env, home, log))
        .context("cannot write the service file")?;
    load(plist)
}

/// Loaded anew rather than kickstarted: launchd can hold the old program's code hash for the
/// service, and then refuses to start another.
#[cfg(unix)]
pub(super) fn restart(plist: &Path) -> Result<()> {
    stop()?;
    load(plist)
}

fn load(plist: &Path) -> Result<()> {
    launchctl(&["bootstrap", &domain(), &plist.to_string_lossy()])
}

#[cfg(unix)]
pub(super) fn runs(plist: &Path, exe: &Path) -> Result<bool> {
    let agent = plist::Value::from_file(plist).context("cannot read the service file")?;
    let program =
        agent.as_dictionary().and_then(|d| d.get("ProgramArguments")?.as_array()?.first());
    Ok(program.and_then(plist::Value::as_string) == exe.to_str())
}

/// Stops the service, when it is loaded, and waits for it to be gone: bootout returns before that,
/// and to load the service again by then fails ("Bootstrap failed: 5").
pub(super) fn stop() -> Result<()> {
    if !loaded()? {
        return Ok(());
    }
    launchctl(&["bootout", &target()])?;
    let asked = Instant::now();
    while loaded()? && asked.elapsed() < GONE_WITHIN {
        std::thread::sleep(Duration::from_millis(200));
    }
    Ok(())
}

pub(super) fn status(file: &Path) -> Result<Status> {
    let installed = file.exists();
    let printed = print()?;
    let pid = match printed.status.success() {
        true => pid(&String::from_utf8_lossy(&printed.stdout)),
        false => None,
    };
    Ok(Status { installed, running: pid.is_some(), pid })
}

fn agent(exe: &Path, path_env: &OsStr, home: &Path, log: &Path) -> Agent {
    Agent {
        label: LABEL,
        program_arguments: vec![exe.to_owned(), "gateway".into(), "run".into()],
        environment_variables: BTreeMap::from([("PATH", path_env.to_string_lossy().into_owned())]),
        run_at_load: true,
        keep_alive: KeepAlive { successful_exit: false },
        abandon_process_group: true,
        working_directory: home.to_owned(),
        standard_out_path: log.to_owned(),
        standard_error_path: log.to_owned(),
    }
}

/// This user's login session, where user agents run.
fn domain() -> String {
    format!("gui/{}", super::uid())
}

fn target() -> String {
    format!("{}/{LABEL}", domain())
}

fn loaded() -> Result<bool> {
    Ok(print()?.status.success())
}

/// `launchctl print` of the service; it fails while the service is not loaded.
fn print() -> Result<Output> {
    Command::new("launchctl").args(["print", &target()]).output().context("cannot run launchctl")
}

/// The service's own `pid = …` line (one tab deep), present while it runs.
fn pid(printed: &str) -> Option<u32> {
    printed.lines().find_map(|line| line.strip_prefix("\tpid = ")?.parse().ok())
}

fn launchctl(args: &[&str]) -> Result<()> {
    let output = Command::new("launchctl").args(args).output().context("cannot run launchctl")?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        bail!("launchctl {} failed: {}", args[0], stderr.trim());
    }
    Ok(())
}
