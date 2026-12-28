//! Upgrades this machine by itself every so often, where its user asked for that: the browser writes
//! `on` in `~/.isbell/auto-upgrade`.

use std::path::Path;
use std::time::Duration;

use super::upgrade::Upgrader;
use super::workspace;

/// Not as the gateway starts: a version that did not hold would be tried again at once.
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// Runs for as long as the gateway does.
pub async fn run(upgrader: Upgrader) {
    let Some(file) = workspace::expand_home("~/.isbell/auto-upgrade") else { return };
    loop {
        due(&file).await;
        // It logs why not, as when there is nothing newer.
        let _ = upgrader.upgrade().await;
    }
}

/// Waits until it is time and the file says `on`.
async fn due(file: &Path) {
    loop {
        tokio::time::sleep(EVERY).await;
        if std::fs::read_to_string(file).is_ok_and(|text| text.trim() == "on") {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn only_after_a_while_and_only_when_on() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("auto-upgrade");
        let is_due = async |within| tokio::time::timeout(within, due(&file)).await.is_ok();
        assert!(!is_due(EVERY * 3).await, "there is no file");
        std::fs::write(&file, "off\n").unwrap();
        assert!(!is_due(EVERY * 3).await);
        std::fs::write(&file, "on\n").unwrap();
        assert!(!is_due(EVERY / 2).await, "it just started");
        assert!(is_due(EVERY * 2).await);
    }
}
