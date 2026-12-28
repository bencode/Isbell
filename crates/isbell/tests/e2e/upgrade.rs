//! A gateway on trial, as the one that tries it out starts it.

use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use isbell::client::{Session, SessionEvent};
use isbell_proto::state::UpgradePhase;

use crate::checks::{Events, next_event};
use crate::harness::{Harness, OLD_HOOK};

/// It says so, leaves the agents' hook alone, and ends with the process that started it.
pub async fn on_trial(session: &Session, events: &mut Events, harness: &Harness) {
    let home = tempfile::tempdir().unwrap();
    let hook = home.path().join(".isbell/hooks/agent-hook.sh");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(&hook, OLD_HOOK).unwrap();
    let mut gateway = Command::new(env!("CARGO_BIN_EXE_isbell"))
        .args(["gateway", "run", "--trial-of", "0.0.1"])
        .env("HOME", home.path())
        .env("ISBELL_CONFIG_DIR", home.path())
        .env("ISBELL_RELAY", &harness.url)
        .env("ISBELL_KEY", harness.id.key_string())
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let (mid, upgrade) = loop {
        if let SessionEvent::State(state) = next_event(events).await
            && state.machine.id != harness.machine.id
        {
            break (state.machine.id.clone(), state.upgrade.clone().expect("it is on trial"));
        }
    };
    assert_eq!((upgrade.from.as_str(), upgrade.phase), ("0.0.1", UpgradePhase::Trial));
    let again =
        session.call(&mid, "isbell.upgrade", serde_json::json!({}), None).await.unwrap_err();
    assert_eq!(again.code, "upgrade_failed");
    assert_eq!(std::fs::read_to_string(&hook).unwrap(), OLD_HOOK);

    drop(gateway.stdin.take());
    let left = Instant::now();
    while gateway.try_wait().unwrap().is_none() {
        assert!(left.elapsed() < Duration::from_secs(5), "it goes on without its parent");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
