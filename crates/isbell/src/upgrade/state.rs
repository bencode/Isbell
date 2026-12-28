//! An upgrade under way, or how the last one went, in `~/.isbell/upgrade.json`, and what a gateway
//! does about it as it starts:
//!
//! ```text
//! the new version, on trial, tried < 3 times  -> one more try; it runs, and has to prove itself
//! the new version, tried 3 times              -> back to the old one: it kept crashing
//! the old version, the new one never started  -> not swapped: cut short before that
//! the old version, the new one was tried      -> back: it was given up
//! ```

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use isbell_proto::state::{Upgrade, UpgradePhase as Phase, UpgradeWhy as Why};
use serde::{Deserialize, Serialize};

use crate::{env_path, now_ms};

const TRIES: u32 = 3;

/// The isbell install.sh installs, the only one that upgrades itself, and what an upgrade keeps
/// beside it, where a rename replaces a file whole.
#[derive(Debug, Clone)]
pub struct Place {
    pub exe: PathBuf,
    /// `~/.isbell`
    dir: PathBuf,
}

#[derive(Serialize, Deserialize)]
struct Record {
    /// The program it is about: a gateway run from elsewhere, as a build is, leaves it alone.
    exe: PathBuf,
    #[serde(flatten)]
    upgrade: Upgrade,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Start {
    Run,
    /// The old version is in place again: become it.
    Back,
}

impl Place {
    /// Where this program is, if install.sh put it there. Asked as it starts: Linux no longer knows
    /// a program's path once another took its place.
    pub fn of_this_program() -> Result<Place, String> {
        let home = env_path("HOME").ok_or("HOME is not set")?;
        let place = Place::at(&home);
        let this = std::env::current_exe().map_err(|err| err.to_string())?;
        let linked = fs::symlink_metadata(&place.exe).is_ok_and(|m| m.is_symlink());
        let same =
            matches!((this.canonicalize(), place.exe.canonicalize()), (Ok(a), Ok(b)) if a == b);
        match same && !linked {
            true => Ok(place),
            false => Err(format!(
                "this isbell is {}, not one install.sh put in {}: update it the way it got there",
                this.display(),
                place.exe.display()
            )),
        }
    }

    pub(super) fn at(home: &Path) -> Place {
        Place { exe: home.join(".local/bin/isbell"), dir: home.join(".isbell") }
    }

    pub(super) fn beside(&self, name: &str) -> PathBuf {
        self.exe.with_file_name(name)
    }

    /// The version an upgrade replaced, until the new one has proved itself.
    pub(super) fn old(&self) -> PathBuf {
        self.beside(".isbell.old")
    }

    /// One upgrade at a time; let go when dropped, or by the kernel with the process.
    pub(super) fn lock(&self) -> io::Result<Option<File>> {
        fs::create_dir_all(&self.dir)?;
        let file = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(self.dir.join("upgrade.lock"))?;
        match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(fs::TryLockError::WouldBlock) => Ok(None),
            Err(fs::TryLockError::Error(err)) => Err(err),
        }
    }

    fn file(&self) -> PathBuf {
        self.dir.join("upgrade.json")
    }

    /// The upgrade of this program under way, or the last one; `None` when there was none, or what
    /// is there cannot be read, which is logged.
    pub fn read(&self) -> Option<Upgrade> {
        let text = match fs::read(self.file()) {
            Ok(text) => text,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return None,
            Err(err) => {
                tracing::warn!(%err, "cannot read upgrade.json");
                return None;
            }
        };
        serde_json::from_slice::<Record>(&text)
            .inspect_err(|err| tracing::warn!(%err, "cannot read upgrade.json"))
            .ok()
            .filter(|record| record.exe == self.exe)
            .map(|record| record.upgrade)
    }

    /// On disk before it is in place, so a power cut leaves the last one or this one, whole.
    pub fn write(&self, upgrade: &Upgrade) -> io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        let record = Record { exe: self.exe.clone(), upgrade: upgrade.clone() };
        let tmp = self.dir.join("upgrade.json.tmp");
        let mut file = File::create(&tmp)?;
        file.write_all(&serde_json::to_vec(&record)?)?;
        file.sync_all()?;
        fs::rename(&tmp, self.file())?;
        File::open(&self.dir)?.sync_all()
    }

    /// Records how it ended.
    pub fn settle(&self, upgrade: &Upgrade, phase: Phase) -> io::Result<Upgrade> {
        let settled = Upgrade { phase, at: now_ms(), ..upgrade.clone() };
        self.write(&settled)?;
        if phase == Phase::Done
            && let Err(err) = fs::remove_file(self.old())
            && err.kind() != io::ErrorKind::NotFound
        {
            tracing::warn!(%err, "cannot remove the old isbell");
        }
        Ok(settled)
    }

    /// Puts the old version back, for this process to become it; it is the old version, on its start,
    /// that records it is back.
    pub fn go_back(&self, upgrade: &Upgrade, why: Why) -> io::Result<()> {
        fs::metadata(self.old())?;
        self.write(&Upgrade { why: Some(why), ..upgrade.clone() })?;
        fs::rename(self.old(), &self.exe)
    }

    /// What `version` of this program, starting as a gateway, does about an upgrade.
    pub fn start(&self, version: &str) -> Start {
        let Some(upgrade) = self.read().filter(|u| u.phase == Phase::Trial) else {
            return Start::Run;
        };
        let done = if version == upgrade.to {
            if upgrade.tries < TRIES {
                self.write(&Upgrade { tries: upgrade.tries + 1, ..upgrade })
            } else {
                match self.go_back(&upgrade, Why::Crashed) {
                    Ok(()) => return Start::Back,
                    // Nothing to go back to: the new version is all there is.
                    Err(err) => {
                        tracing::error!(%err, "cannot go back to the old isbell");
                        self.settle(&upgrade, Phase::Done).map(drop)
                    }
                }
            }
        } else if version == upgrade.from && upgrade.tries > 0 {
            self.settle(&upgrade, Phase::Back).map(drop)
        } else {
            self.settle(&upgrade, Phase::NotSwapped).map(drop)
        };
        if let Err(err) = done {
            tracing::error!(%err, "cannot write upgrade.json");
        }
        Start::Run
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place(phase: Phase, tries: u32) -> (tempfile::TempDir, Place) {
        let home = tempfile::tempdir().unwrap();
        let place = Place::at(home.path());
        fs::create_dir_all(place.exe.parent().unwrap()).unwrap();
        fs::write(&place.exe, "new").unwrap();
        fs::write(place.old(), "old").unwrap();
        let (from, to) = ("1.0.0".into(), "1.1.0".into());
        place.write(&Upgrade { from, to, phase, tries, why: None, at: 1 }).unwrap();
        (home, place)
    }

    fn after(place: &Place) -> (Phase, u32, Option<Why>) {
        let u = place.read().unwrap();
        (u.phase, u.tries, u.why)
    }

    #[test]
    fn the_new_version_is_tried_three_times_then_given_up() {
        let (_home, place) = place(Phase::Trial, 0);
        for tries in 1..=3 {
            assert_eq!(place.start("1.1.0"), Start::Run);
            assert_eq!(after(&place), (Phase::Trial, tries, None));
        }
        assert_eq!(place.start("1.1.0"), Start::Back);
        assert_eq!(fs::read_to_string(&place.exe).unwrap(), "old");
        assert_eq!(place.start("1.0.0"), Start::Run);
        assert_eq!(after(&place), (Phase::Back, 3, Some(Why::Crashed)));
        // From here on the old version is left alone.
        assert_eq!(place.start("1.0.0"), Start::Run);
        assert_eq!(after(&place), (Phase::Back, 3, Some(Why::Crashed)));
    }

    #[test]
    fn the_old_version_tells_a_swap_cut_short() {
        let (_home, place) = place(Phase::Trial, 0);
        assert_eq!(place.start("1.0.0"), Start::Run);
        assert_eq!(after(&place), (Phase::NotSwapped, 0, None));
    }

    #[test]
    fn with_no_old_version_left_the_new_one_stays() {
        let (_home, place) = place(Phase::Trial, 3);
        fs::remove_file(place.old()).unwrap();
        assert_eq!(place.start("1.1.0"), Start::Run);
        assert_eq!(after(&place).0, Phase::Done);
        assert_eq!(fs::read_to_string(&place.exe).unwrap(), "new");
    }

    #[test]
    fn settled_or_anothers_it_changes_nothing() {
        for phase in [Phase::Done, Phase::Back, Phase::NotSwapped] {
            let (_home, place) = place(phase, 2);
            assert_eq!(place.start("1.1.0"), Start::Run);
            assert_eq!(after(&place), (phase, 2, None));
        }
        let (_home, place) = place(Phase::Trial, 3);
        let build = Place { exe: "/build/isbell".into(), ..place.clone() };
        assert_eq!(build.start("1.1.0"), Start::Run);
        assert_eq!(after(&place), (Phase::Trial, 3, None));
        fs::write(place.file(), "half a rec").unwrap();
        assert_eq!(place.start("1.1.0"), Start::Run);
    }

    #[test]
    fn done_drops_the_old_version() {
        let (_home, place) = place(Phase::Trial, 1);
        place.settle(&place.read().unwrap(), Phase::Done).unwrap();
        assert!(!place.old().exists());
    }

    #[test]
    fn one_upgrade_at_a_time() {
        let (_home, place) = place(Phase::Done, 1);
        let held = place.lock().unwrap();
        assert!(held.is_some() && place.lock().unwrap().is_none());
        drop(held);
        assert!(place.lock().unwrap().is_some());
    }
}
