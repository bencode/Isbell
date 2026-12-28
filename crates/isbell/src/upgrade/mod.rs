//! Upgrading the isbell install.sh installed (macOS and Linux): the new release is downloaded, its
//! signature checked and the program tried beside the one in use, then takes its place. The gateway
//! becomes it without quitting (`become_program`), and goes back to the old one when the new one
//! keeps crashing or does not reach the relay (`state`, `watch`).

mod release;
mod state;

use std::fs;
use std::os::fd::BorrowedFd;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

use isbell_proto::state::{Upgrade, UpgradePhase, UpgradeWhy};
use tokio::sync::watch;

pub use self::release::{Prepared, prepare};
pub use self::state::{Place, Start};
use crate::now_ms;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// How long the new version stays connected to the relay to have proved itself, and how long after
/// it starts it has for that.
const STEADY: Duration = Duration::from_secs(60);
const WITHIN: Duration = Duration::from_secs(300);
/// EX_TEMPFAIL: a failure, for the service manager to start the program again.
const FAILED: i32 = 75;

/// Puts what was prepared in the place of this program. `trial`: a gateway starts as it next, and
/// has to prove itself.
pub fn swap(place: &Place, prepared: &Prepared, trial: bool) -> std::io::Result<()> {
    let upgrade = Upgrade {
        from: VERSION.into(),
        to: prepared.version.clone(),
        phase: UpgradePhase::Trial,
        tries: 0,
        why: None,
        at: now_ms(),
    };
    if trial {
        place.write(&upgrade)?;
    }
    let swapped = keep_old(place).and_then(|()| fs::rename(&prepared.program, &place.exe));
    if swapped.is_err() && trial {
        place.settle(&upgrade, UpgradePhase::NotSwapped)?;
    }
    swapped
}

/// A second name for the program in use, which a rename then takes the first from.
fn keep_old(place: &Place) -> std::io::Result<()> {
    match fs::remove_file(place.old()) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    fs::hard_link(&place.exe, place.old())
}

/// Watches a version on trial, `online` telling whether it is connected to the relay: true once it
/// was so for long enough, false when its time ran out. The clock stops while the machine sleeps.
pub async fn proves_itself(mut online: watch::Receiver<bool>) -> bool {
    let steady = async {
        loop {
            if online.wait_for(|on| *on).await.is_err() {
                return std::future::pending().await;
            }
            tokio::select! {
                () = tokio::time::sleep(STEADY) => return,
                _ = online.wait_for(|on| !*on) => {}
            }
        }
    };
    tokio::time::timeout(WITHIN, steady).await.is_ok()
}

/// Gives the version on trial up, for the caller to become the old one; false when there is none to
/// go back to, and it stays.
pub fn give_up(place: &Place, upgrade: &Upgrade) -> bool {
    place
        .go_back(upgrade, UpgradeWhy::Offline)
        .inspect_err(|err| tracing::error!(%err, "cannot go back to the old isbell"))
        .is_ok()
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
        assert!(watched.await.unwrap());
        assert_eq!(start.elapsed().as_secs(), 180);
    }

    #[tokio::test(start_paused = true)]
    async fn five_minutes_without_one_do_not() {
        let (tx, rx) = watch::channel(false);
        let start = tokio::time::Instant::now();
        assert!(!proves_itself(rx).await);
        assert_eq!(start.elapsed().as_secs(), 300);
        drop(tx);
    }

    #[test]
    fn a_swap_keeps_the_old_program_beside() {
        let home = tempfile::tempdir().unwrap();
        let place = Place::at(home.path());
        fs::create_dir_all(place.exe.parent().unwrap()).unwrap();
        fs::write(&place.exe, "old").unwrap();
        let program = place.beside(".isbell.new");
        fs::write(&program, "new").unwrap();
        let prepared = Prepared::for_test("9.0.0", program, place.lock().unwrap().unwrap());
        swap(&place, &prepared, true).unwrap();
        let read = |path: &Path| fs::read_to_string(path).unwrap();
        assert_eq!((read(&place.exe), read(&place.old())), ("new".into(), "old".into()));
        assert_eq!(place.read().unwrap().to, "9.0.0");
        // The new program gone, as after a disk error: nothing changes, and that is told.
        assert!(swap(&place, &prepared, true).is_err());
        assert_eq!(read(&place.exe), "new");
        assert_eq!(place.read().unwrap().phase, UpgradePhase::NotSwapped);
    }
}
