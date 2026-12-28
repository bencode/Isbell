//! Upgrading the isbell install.sh installed (macOS and Linux). The new release is downloaded and its
//! signature checked, beside the one in use. The gateway then disconnects and runs it as its child, a
//! gateway in its stead. Once that has proved itself, this one puts it in its place and becomes it;
//! else it stops it and goes on as it was. The isbell in place is thus always one that works.

mod release;

use std::fs::{self, File};
use std::io;
use std::os::fd::BorrowedFd;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use isbell_proto::state::{Upgrade, UpgradePhase};

pub use self::release::{Prepared, prepare};
use crate::cli::PROVED;
use crate::env_path;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// How long the new version has to prove itself.
const WITHIN: Duration = Duration::from_secs(300);
/// EX_TEMPFAIL: a failure, for the service manager to start the program again.
const FAILED: i32 = 75;

/// The isbell install.sh installs, the only one that upgrades itself.
#[derive(Clone)]
pub struct Place {
    exe: PathBuf,
    lock: PathBuf,
}

impl Place {
    /// Where this program is, if install.sh put it there.
    pub fn of_this_program() -> Result<Place, String> {
        let home = env_path("HOME").ok_or("HOME is not set")?;
        let exe = home.join(".local/bin/isbell");
        let this = std::env::current_exe().map_err(|err| err.to_string())?;
        let linked = fs::symlink_metadata(&exe).is_ok_and(|m| m.is_symlink());
        let same = matches!((this.canonicalize(), exe.canonicalize()), (Ok(a), Ok(b)) if a == b);
        match same && !linked {
            true => Ok(Place { exe, lock: home.join(".isbell/upgrade.lock") }),
            false => Err(format!(
                "this isbell is {}, not one install.sh put in {}: update it the way it got there",
                this.display(),
                exe.display()
            )),
        }
    }

    /// Where a release is unpacked and tried. Not install.sh's `.isbell.new`: run meanwhile, it would
    /// put another program there than the one that proves itself.
    fn next(&self) -> PathBuf {
        self.exe.with_file_name(".isbell.next")
    }

    /// One upgrade at a time; let go when dropped, or by the kernel with the process.
    fn lock(&self) -> io::Result<Option<File>> {
        let file = File::options().create(true).truncate(false).write(true).open(&self.lock)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(fs::TryLockError::WouldBlock) => Ok(None),
            Err(fs::TryLockError::Error(err)) => Err(err),
        }
    }
}

/// Runs what was prepared as the gateway in this one's stead, this one being disconnected, and puts
/// it in this one's place once it has proved itself: the program to become. Else how it went.
pub fn try_out(prepared: Prepared) -> Result<PathBuf, Upgrade> {
    try_within(prepared, WITHIN)
}

fn try_within(prepared: Prepared, within: Duration) -> Result<PathBuf, Upgrade> {
    let Prepared { version, place, .. } = &prepared;
    let next = place.next();
    let placed = prove(&next, within).and_then(|()| {
        fs::rename(&next, &place.exe).map_err(|err| {
            tracing::error!(%err, "cannot put the new isbell in place");
            UpgradePhase::Failed
        })
    });
    match placed {
        Ok(()) => Ok(place.exe.clone()),
        Err(phase) => {
            let _ = fs::remove_file(&next);
            Err(Upgrade { from: VERSION.into(), to: version.clone(), phase })
        }
    }
}

/// The clock stops while the machine sleeps.
fn prove(program: &Path, within: Duration) -> Result<(), UpgradePhase> {
    let started = Instant::now();
    let mut command = Command::new(program);
    // Its standard input ends with this process, and it with that (`cli::gateway`).
    command.args(std::env::args_os().skip(1)).args(["--trial-of", VERSION]).stdin(Stdio::piped());
    let mut child = command.spawn().map_err(|err| {
        tracing::error!(%err, "cannot start the new isbell");
        UpgradePhase::Crashed
    })?;
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.code() == Some(PROVED) => return Ok(()),
            Ok(Some(status)) => {
                tracing::error!(%status, "the new isbell quit");
                return Err(UpgradePhase::Crashed);
            }
            _ if started.elapsed() > within => {
                tracing::error!("the new isbell did not stay connected; stopping it");
                let _ = child.kill();
                let _ = child.wait();
                return Err(UpgradePhase::Offline);
            }
            _ => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// Turns this process into the program at `exe`, run with the same arguments. Not by quitting for
/// the service manager to start it: systemd gives up on a service that starts 5 times in 10 s, which
/// a new version that crashes comes to. To be called with the async runtime shut down.
pub fn become_program(exe: &Path) -> ! {
    // Children the runtime killed as it shut down, which nothing else would ever collect.
    std::thread::sleep(Duration::from_millis(50));
    while let Ok(Some(_)) = rustix::process::wait(rustix::process::WaitOptions::NOHANG) {}
    // Some of macOS' own handles, as a name lookup opens, would stay open in the new program.
    for entry in fs::read_dir("/dev/fd").into_iter().flatten().flatten() {
        let fd = entry.file_name().to_str().and_then(|name| name.parse::<i32>().ok());
        if let Some(fd) = fd.filter(|fd| *fd > 2) {
            // SAFETY: only sets a flag on it, which fails when it was closed meanwhile.
            let fd = unsafe { BorrowedFd::borrow_raw(fd) };
            let _ = rustix::io::fcntl_setfd(fd, rustix::io::FdFlags::CLOEXEC);
        }
    }
    let err = Command::new(exe).args(std::env::args_os().skip(1)).exec();
    tracing::error!(%err, exe = %exe.display(), "cannot become the other version; quitting");
    std::process::exit(FAILED)
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    /// How trying a new isbell goes that is this script, and what is then in place, if the program
    /// still is.
    fn try_script(
        script: &str,
        spoil: impl Fn(&Place),
    ) -> (Result<PathBuf, Upgrade>, Option<String>) {
        let dir = tempfile::tempdir().unwrap();
        let place = Place { exe: dir.path().join("isbell"), lock: dir.path().join("lock") };
        fs::write(&place.exe, "old").unwrap();
        fs::write(place.next(), format!("#!/bin/sh\n{script}\n")).unwrap();
        fs::set_permissions(place.next(), fs::Permissions::from_mode(0o755)).unwrap();
        spoil(&place);
        let prepared = Prepared::for_test("9.0.0", &place);
        let went = try_within(prepared, Duration::from_millis(1500));
        assert!(!place.next().exists(), "nothing is left beside it");
        (went, fs::read_to_string(&place.exe).ok())
    }

    fn phase(went: Result<PathBuf, Upgrade>) -> UpgradePhase {
        let upgrade = went.unwrap_err();
        assert_eq!((upgrade.from.as_str(), upgrade.to.as_str()), (VERSION, "9.0.0"));
        upgrade.phase
    }

    #[test]
    fn one_that_proves_itself_takes_the_place() {
        let (went, placed) = try_script(&format!("exit {PROVED}"), |_| {});
        assert!(went.unwrap().ends_with("isbell"));
        assert!(placed.unwrap().starts_with("#!/bin/sh"));
    }

    #[test]
    fn one_that_quits_does_not() {
        for script in ["exit 1", "exit 0", "kill -9 $$"] {
            let (went, placed) = try_script(script, |_| {});
            assert_eq!((phase(went), placed.as_deref()), (UpgradePhase::Crashed, Some("old")));
        }
    }

    #[test]
    fn one_that_does_not_start_does_not() {
        let (went, placed) = try_script("", |place| fs::remove_file(place.next()).unwrap());
        assert_eq!((phase(went), placed.as_deref()), (UpgradePhase::Crashed, Some("old")));
    }

    #[test]
    fn one_that_hangs_is_stopped() {
        let start = Instant::now();
        let (went, placed) = try_script("trap '' TERM; exec sleep 60", |_| {});
        assert_eq!((phase(went), placed.as_deref()), (UpgradePhase::Offline, Some("old")));
        assert!(start.elapsed() < Duration::from_secs(20), "it was killed, not waited for");
    }

    #[test]
    fn one_that_cannot_be_put_in_place_did_not_crash() {
        let (went, _) = try_script(&format!("exit {PROVED}"), |place| {
            fs::remove_file(&place.exe).unwrap();
            fs::create_dir(&place.exe).unwrap();
        });
        assert_eq!(phase(went), UpgradePhase::Failed);
    }

    #[test]
    fn one_upgrade_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let place = Place { exe: dir.path().join("isbell"), lock: dir.path().join("lock") };
        let held = place.lock().unwrap();
        assert!(held.is_some() && place.lock().unwrap().is_none());
        drop(held);
        assert!(place.lock().unwrap().is_some());
    }
}
