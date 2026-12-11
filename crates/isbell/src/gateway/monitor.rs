//! Follows the local herdr server and publishes this machine's state whenever it changes. The watch
//! channel holds the last state published; a new one is published only when it differs.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use isbell_proto::state::{Agent, HerdrState, MachineState, ShareInfo};
use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Interval;

use super::herdr::{self, Herdr, HerdrError};
use super::share::Shares;
use super::state::{Reporter, derive_agents, next_state, snapshot_agents};
use super::{AbortOnDrop, HerdrSlot, nudge};
use crate::book::Books;
use crate::book::live;
use crate::book::roles::{self, Roles};
use crate::now_ms;

const POLL_EVERY: Duration = Duration::from_secs(10);
const DEBOUNCE: Duration = Duration::from_millis(150);
const REDISCOVER_EVERY: Duration = Duration::from_secs(5);
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(10);
/// Pause before resubscribing after herdr rejected or broke a subscription.
const RESUBSCRIBE_PAUSE: Duration = Duration::from_secs(1);

type States = watch::Sender<Option<MachineState>>;

/// Runs forever: (re)discovers herdr, then follows it until it fails. A refresh request (herdr
/// events, a started agent) publishes the current state early.
pub async fn run(
    reporter: Reporter,
    slot: HerdrSlot,
    states: States,
    refresh: mpsc::Sender<()>,
    mut refresh_rx: mpsc::Receiver<()>,
    shares: Arc<Shares>,
) {
    loop {
        match herdr::discover().await {
            Ok((herdr, herdr_state)) => {
                *slot.write().expect("herdr slot poisoned") = Some(herdr.clone());
                tracing::info!(version = ?herdr_state.version, "herdr connected");
                let followed = Following {
                    herdr: &herdr,
                    herdr_state,
                    reporter: &reporter,
                    states: &states,
                    shares: &shares,
                };
                let err = followed.run(&refresh, &mut refresh_rx).await;
                tracing::warn!(%err, "lost herdr");
                *slot.write().expect("herdr slot poisoned") = None;
            }
            Err(herdr_state) => {
                if publish(&reporter, &states, herdr_state.clone(), Vec::new(), shares.infos()) {
                    tracing::warn!(status = ?herdr_state.status, "herdr not available");
                }
            }
        }
        // Also after losing herdr: it may still report itself running while not answering.
        tokio::time::sleep(REDISCOVER_EVERY).await;
    }
}

/// Publishes the state for `herdr_state` and `agents` if it changed; true when it did.
fn publish(
    reporter: &Reporter,
    states: &States,
    herdr_state: HerdrState,
    agents: Vec<Agent>,
    shares: Vec<ShareInfo>,
) -> bool {
    states.send_if_modified(|current| {
        match next_state(reporter, current.as_ref(), herdr_state, agents, shares) {
            Some(state) => {
                *current = Some(state);
                true
            }
            None => false,
        }
    })
}

/// A herdr server being followed.
struct Following<'a> {
    herdr: &'a Herdr,
    herdr_state: HerdrState,
    reporter: &'a Reporter,
    states: &'a States,
    shares: &'a Shares,
}

impl Following<'_> {
    /// Publishes state on herdr events (debounced) and every poll interval, until herdr fails.
    async fn run(
        self,
        refresh: &mpsc::Sender<()>,
        refresh_rx: &mut mpsc::Receiver<()>,
    ) -> HerdrError {
        let mut watcher: Option<(Vec<String>, AbortOnDrop<()>)> = None;
        let mut poll = tokio::time::interval(POLL_EVERY);
        let mut mend = Mend::default();
        loop {
            let snapshot = match self.snapshot().await {
                Ok(snapshot) => snapshot,
                Err(err) => return err,
            };
            mend.run(self.herdr, &snapshot).await;
            mend.keep_open(&snapshot).await;
            let agents = match self.agents(&snapshot) {
                Ok(agents) => agents,
                Err(err) => return err,
            };
            let panes: Vec<String> = agents.iter().map(|a| a.pane_id.clone()).collect();
            publish(
                self.reporter,
                self.states,
                self.herdr_state.clone(),
                agents,
                self.shares.infos(),
            );
            // A finished watcher has lost its subscription; changed panes need a new one.
            let watching =
                watcher.as_ref().filter(|(_, task)| !task.0.is_finished()).map(|(p, _)| p);
            if watching != Some(&panes) {
                let task = spawn_watcher(self.herdr.clone(), panes.clone(), refresh.clone());
                watcher = Some((panes, AbortOnDrop(task)));
            }
            next_refresh(&mut poll, refresh_rx).await;
        }
    }

    async fn snapshot(&self) -> Result<Value, HerdrError> {
        self.herdr.request("session.snapshot", json!({}), Some(SNAPSHOT_TIMEOUT)).await
    }

    fn agents(&self, snapshot: &Value) -> Result<Vec<Agent>, HerdrError> {
        let infos = snapshot_agents(snapshot).map_err(HerdrError::protocol)?;
        let published = self.states.borrow();
        let prev = published.as_ref().map_or(&[][..], |s| &s.agents);
        Ok(derive_agents(infos, prev, now_ms()))
    }
}

/// How long a role's agent is gone from a herdr server that runs before the role ended: not for a
/// moment herdr does not see it, nor as the machine goes down, agents before herdr.
const ENDED_AFTER: Duration = Duration::from_secs(15);

/// The roles in `ran` that no agent has run for `ENDED_AFTER`, `running` noted as run at `now`.
/// They stay in `ran` until the book has them closed.
fn ended(ran: &mut HashMap<u64, Instant>, running: &HashSet<u64>, now: Instant) -> HashSet<u64> {
    for &id in running {
        ran.insert(id, now);
    }
    ran.iter()
        .filter(|&(_, &at)| now.duration_since(at) >= ENDED_AFTER)
        .map(|(&id, _)| id)
        .collect()
}

/// Keeps each pane's role as roles.json has it for the pane's session (see `live::to_mend`). The
/// roles are read again only when their file changed; each pane's session is looked at once in
/// each, and again until herdr takes its role, which the log says once.
#[derive(Default)]
struct Mend {
    /// When the roles' file read last was changed, none before it was there; none before any read.
    read: Option<Option<SystemTime>>,
    book: Option<Roles>,
    looked: HashSet<(String, String)>,
    /// Those whose role herdr did not take, said in the log.
    failed: HashSet<(String, String)>,
    /// When each role an agent ran at a snapshot of this herdr server was last run; none before its
    /// first snapshot.
    ran: Option<HashMap<u64, Instant>>,
}

impl Mend {
    async fn run(&mut self, herdr: &Herdr, snapshot: &Value) {
        let agents = snapshot["snapshot"]["agents"].as_array().map_or(&[][..], Vec::as_slice);
        let Some(book) = self.book() else { return };
        let mended = live::to_mend(agents, book);
        let mut here: HashSet<_> =
            agents.iter().filter_map(live::live_of).map(|l| (l.pane, l.session)).collect();
        self.failed.retain(|at| here.contains(at));
        for (l, name) in mended {
            let at = (l.pane.clone(), l.session.clone());
            if self.looked.contains(&at) {
                continue;
            }
            if !self.failed.contains(&at) {
                tracing::info!(pane = %l.pane, role = ?name, "setting a pane's role as the roles have it");
            }
            let tokens = live::role_tokens(l.agent, &l.session, name.as_deref());
            match live::leave_role(herdr, &l.pane, l.agent, tokens).await {
                Ok(()) => {
                    self.failed.remove(&at);
                }
                Err(err) => {
                    if !self.failed.contains(&at) {
                        tracing::warn!(pane = %l.pane, code = %err.code, message = %err.message, "herdr did not take a pane's role");
                    }
                    here.remove(&at);
                    self.failed.insert(at);
                }
            }
        }
        self.looked = here;
    }

    /// Keeps the roles' `open` (book/roles.rs): a role an agent runs is open, and one whose agent
    /// is gone for `ENDED_AFTER` while this same herdr server runs ended. Nothing ends at the first
    /// snapshot of a server, so the roles that ran when herdr or the machine went down stay open.
    async fn keep_open(&mut self, snapshot: &Value) {
        let agents = snapshot["snapshot"]["agents"].as_array().map_or(&[][..], Vec::as_slice);
        let live: Vec<_> = agents.iter().filter_map(live::live_of).collect();
        let Some(running) = self.book().map(|book| roles::running(book, &live)) else { return };
        let ended = match &mut self.ran {
            Some(ran) => ended(ran, &running, Instant::now()),
            None => {
                self.ran = Some(running.iter().map(|&id| (id, Instant::now())).collect());
                HashSet::new()
            }
        };
        if self.book().is_some_and(|book| roles::opens_differ(book, &running, &ended)) {
            let gone = ended.clone();
            let written = tokio::task::spawn_blocking(move || {
                // As the book stands by then: unchanged, it is written as it was.
                Books::home()?.change(|_, mut book: Roles| {
                    roles::keep_open(&mut book, &running, &gone);
                    Ok((book, ()))
                })
            })
            .await;
            let failed = match written {
                Ok(Ok(_)) => None,
                Ok(Err(err)) => Some(err.message),
                Err(err) => Some(err.to_string()),
            };
            if let Some(error) = failed {
                // Kept as ended, to be closed at the next snapshot.
                tracing::warn!(%error, "cannot keep which roles are open");
                return;
            }
        }
        if let Some(ran) = &mut self.ran {
            ran.retain(|id, _| !ended.contains(id));
        }
    }

    /// The roles as they are, read again when their file changed; none when they cannot be read.
    fn book(&mut self) -> Option<&Roles> {
        let books = Books::home().ok()?;
        let changed = std::fs::metadata(books.path::<Roles>()).and_then(|m| m.modified()).ok();
        if self.read != Some(changed) {
            self.read = Some(changed);
            self.looked.clear();
            self.book = books
                .read::<Roles>()
                .inspect_err(|err| tracing::warn!(error = %err.message, "cannot read the roles"))
                .ok();
        }
        self.book.as_ref()
    }
}

/// Requests a refresh for every herdr event; when the subscription ends, the refresh it requests
/// last makes the monitor subscribe again.
fn spawn_watcher(herdr: Herdr, panes: Vec<String>, refresh: mpsc::Sender<()>) -> JoinHandle<()> {
    tokio::spawn(async move {
        let watched = async {
            let mut events = herdr.subscribe(&panes).await?;
            while events.next().await?.is_some() {
                nudge(&refresh);
            }
            Ok::<_, HerdrError>(())
        };
        if let Err(err) = watched.await {
            tracing::debug!(%err, "herdr subscription ended");
            tokio::time::sleep(RESUBSCRIBE_PAUSE).await;
        }
        nudge(&refresh);
    })
}

/// Waits for the next poll tick or refresh request; requests arriving meanwhile are merged.
async fn next_refresh(poll: &mut Interval, refresh_rx: &mut mpsc::Receiver<()>) {
    tokio::select! {
        _ = poll.tick() => {}
        Some(()) = refresh_rx.recv() => {
            tokio::time::sleep(DEBOUNCE).await;
            while refresh_rx.try_recv().is_ok() {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_role_ends_once_its_agent_is_gone_a_while() {
        let start = Instant::now();
        let mut ran = HashMap::from([(1, start), (2, start)]);
        let now: HashSet<u64> = [1].into();
        assert!(ended(&mut ran, &now, start + Duration::from_secs(5)).is_empty());
        assert_eq!(ended(&mut ran, &now, start + ENDED_AFTER), HashSet::from([2]));
        // Not yet closed in the book, it is ended again, as often as it takes.
        assert_eq!(ended(&mut ran, &now, start + ENDED_AFTER * 2), HashSet::from([2]));
        ran.remove(&2);
        // The one running ends a while after it went.
        assert_eq!(ended(&mut ran, &HashSet::new(), start + ENDED_AFTER * 3), HashSet::from([1]));
    }
}
