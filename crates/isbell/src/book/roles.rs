//! What agents are called across sessions: a name is a role, and the sessions that took it are its
//! memory. A role may report to another, its lead. As Jun's roles: a role is `open` from when an
//! agent takes it until that agent ends while herdr keeps running, so one still open that no agent
//! runs was cut short (herdr or the machine went down) and can be brought back. Whether a role runs
//! now is told by its live sessions.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::caller::{Agent, Caller};
use super::{Book, BookError, Version, is_line};

pub const MAX_NAME: usize = 64;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Roles {
    pub version: Version,
    pub roles: Vec<Role>,
    /// Each in the order it took its role.
    pub sessions: Vec<Session>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Role {
    pub id: u64,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead: Option<u64>,
    /// Taken by an agent that has not ended since; see the module.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub open: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Session {
    pub role: u64,
    pub agent: Agent,
    pub id: String,
    /// The agent's directory, when not its default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub home: Option<String>,
    /// Pi's session file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub dir: String,
    /// When it took the role, in milliseconds since the epoch.
    pub at: u64,
}

/// An agent session running now, as herdr reports it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Live {
    pub agent: Agent,
    pub session: String,
    pub pane: String,
    /// Its herdr name, the one agent-talk addresses it by.
    pub name: Option<String>,
}

/// What tells names apart: their case does not.
fn key(name: &str) -> String {
    name.to_lowercase()
}

impl Roles {
    pub fn named(&self, name: &str) -> Option<&Role> {
        self.roles.iter().find(|r| key(&r.name) == key(name))
    }

    pub fn role(&self, id: u64) -> Option<&Role> {
        self.roles.iter().find(|r| r.id == id)
    }

    /// The role whose memory has the session.
    pub fn of(&self, agent: Agent, id: &str) -> Option<&Role> {
        let s = self.sessions.iter().find(|s| s.agent == agent && s.id == id)?;
        self.role(s.role)
    }

    /// The role's sessions, the latest first.
    pub fn memory(&self, role: u64) -> Vec<&Session> {
        self.sessions.iter().rev().filter(|s| s.role == role).collect()
    }

    /// The roles reporting to `lead`, directly or through others, each after the one it reports to.
    pub fn team(&self, lead: u64) -> Vec<&Role> {
        let direct = self.roles.iter().filter(|r| r.lead == Some(lead));
        direct.flat_map(|r| std::iter::once(r).chain(self.team(r.id))).collect()
    }

    /// Whether `role` reports to `lead`, directly or through others; a role is its own here.
    fn reports_to(&self, role: u64, lead: u64) -> bool {
        let mut chain = std::iter::successors(Some(role), |r| self.role(*r)?.lead);
        chain.by_ref().take(self.roles.len() + 1).any(|r| r == lead)
    }
}

/// The session of the caller, as a role keeps it.
pub fn session_of(caller: &Caller, now: u64) -> Session {
    let path = |p: &std::path::PathBuf| p.to_string_lossy().into_owned();
    Session {
        role: 0,
        agent: caller.agent,
        id: caller.session.clone(),
        home: caller.home.as_ref().map(path),
        path: caller.path.as_ref().map(path),
        dir: path(&caller.dir),
        at: now,
    }
}

/// Whether `name` is one a role can have. `@` in front is kept for names that are no agent's,
/// as `@user`.
pub fn check_name(name: &str) -> Result<(), BookError> {
    if !is_line(name, MAX_NAME)
        || name.trim() != name
        || name.chars().all(|c| c.is_ascii_digit())
        || name.starts_with('@')
    {
        return Err(BookError::invalid(format!(
            "a name is one line of 1 to {MAX_NAME} bytes, not a number, with no space around it \
             and no @ in front"
        )));
    }
    Ok(())
}

/// The book with the session given to the role of the name: a new role if there is none, else
/// that role taken on, its memory the session's, unless another of its sessions runs now. The
/// session leaves the role it was in; a role it was alone in is renamed instead.
pub fn take(book: Roles, name: &str, session: Session, live: &[Live]) -> Result<Roles, BookError> {
    check_name(name)?;
    let existing = book.named(name).cloned();
    if let Some(role) = &existing {
        if book.of(session.agent, &session.id).is_some_and(|mine| mine.id == role.id) {
            return Ok(book);
        }
        let running = live
            .iter()
            .find(|l| book.memory(role.id).iter().any(|s| s.agent == l.agent && s.id == l.session));
        if let Some(l) = running {
            return Err(BookError::invalid(format!(
                "{} is taken by the agent in pane {}",
                role.name, l.pane
            )));
        }
    }
    // A role's only session taking a name no role has renames the role: it keeps its lead.
    let sole =
        book.of(session.agent, &session.id).map(|r| r.id).filter(|r| book.memory(*r).len() == 1);
    if let (None, Some(id)) = (&existing, sole) {
        let mut book = book;
        book.roles.iter_mut().filter(|r| r.id == id).for_each(|r| {
            r.name = name.to_owned();
            r.open = true;
        });
        return Ok(book);
    }
    let mut book = leave(book, session.agent, &session.id);
    let role = existing.unwrap_or_else(|| {
        let id = book.roles.iter().map(|r| r.id).max().unwrap_or(0) + 1;
        let role = Role { id, name: name.to_owned(), lead: None, open: true };
        book.roles.push(role.clone());
        role
    });
    book.roles.iter_mut().filter(|r| r.id == role.id).for_each(|r| r.open = true);
    book.sessions.push(Session { role: role.id, ..session });
    Ok(book)
}

/// The book with the session `after`, which the agent that ran `before` runs since a clear, in the
/// same role, unless it took one itself.
pub fn carry_on(mut book: Roles, before: &Live, after: &Live, now: u64) -> Roles {
    if before.agent != after.agent || book.of(after.agent, &after.session).is_some() {
        return book;
    }
    let last = book.sessions.iter().find(|s| s.agent == before.agent && s.id == before.session);
    if let Some(last) = last.cloned() {
        book.sessions.push(Session { id: after.session.clone(), path: None, at: now, ..last });
    }
    book
}

/// The roles that agents in `live` run, by their ids.
pub fn running(book: &Roles, live: &[Live]) -> HashSet<u64> {
    live.iter().filter_map(|l| book.of(l.agent, &l.session)).map(|r| r.id).collect()
}

/// Opens the `running` roles and closes those whose agent `ended`, saying whether that changed the
/// book. A role both ran and ended, its session moved to another agent, stays open.
pub fn keep_open(book: &mut Roles, running: &HashSet<u64>, ended: &HashSet<u64>) -> bool {
    let changed = opens_differ(book, running, ended);
    for r in &mut book.roles {
        r.open = open_now(r, running, ended);
    }
    changed
}

/// Whether `keep_open` changes the book.
pub fn opens_differ(book: &Roles, running: &HashSet<u64>, ended: &HashSet<u64>) -> bool {
    book.roles.iter().any(|r| open_now(r, running, ended) != r.open)
}

fn open_now(role: &Role, running: &HashSet<u64>, ended: &HashSet<u64>) -> bool {
    running.contains(&role.id) || (role.open && !ended.contains(&role.id))
}

/// The open roles no agent in `live` runs, leads before the roles reporting to them.
pub fn cut_short<'a>(book: &'a Roles, live: &[Live]) -> Vec<&'a Role> {
    let now = running(book, live);
    let waiting = |r: &&Role| r.open && !now.contains(&r.id);
    let tops = book.roles.iter().filter(|r| r.lead.is_none_or(|l| book.role(l).is_none()));
    let ordered = tops.flat_map(|r| std::iter::once(r).chain(book.team(r.id)));
    ordered.filter(waiting).collect()
}

/// The book with the session out of its role. A role left with none goes, and every lead it was.
pub fn leave(mut book: Roles, agent: Agent, id: &str) -> Roles {
    let Some(role) = book.of(agent, id).map(|r| r.id) else {
        return book;
    };
    book.sessions.retain(|s| s.agent != agent || s.id != id);
    if book.memory(role).is_empty() {
        book.roles.retain(|r| r.id != role);
        book.roles.iter_mut().filter(|r| r.lead == Some(role)).for_each(|r| r.lead = None);
    }
    book
}

/// The book with the role reporting to `lead`, or to none. The latest lead wins: a role that led
/// this one, itself or through others, stops reporting to it.
pub fn set_lead(mut book: Roles, role: u64, lead: Option<&str>) -> Result<Roles, BookError> {
    let lead = match lead {
        None => None,
        Some(name) => {
            let l =
                book.named(name).ok_or_else(|| BookError::not_found(format!("no role {name}")))?;
            if l.id == role {
                return Err(BookError::invalid("a role cannot lead itself"));
            }
            Some(l.id)
        }
    };
    // The one in the lead's chain that reports to this role: its report would close a loop.
    let looped = lead.and_then(|lead| {
        std::iter::successors(Some(lead), |r| book.role(*r)?.lead)
            .take(book.roles.len())
            .find(|r| book.role(*r).and_then(|x| x.lead) == Some(role))
    });
    for r in &mut book.roles {
        if r.id == role {
            r.lead = lead;
        } else if Some(r.id) == looped {
            r.lead = None;
        }
    }
    Ok(book)
}

impl Book for Roles {
    const FILE: &'static str = "roles.json";

    fn check(&self) -> Result<(), BookError> {
        let (mut ids, mut names) = (HashSet::new(), HashSet::new());
        for r in &self.roles {
            if r.id < 1 || !ids.insert(r.id) {
                return Err(BookError::invalid(format!(
                    "role {:?}: id {} is not its own",
                    r.name, r.id
                )));
            }
            if !is_line(&r.name, MAX_NAME) || !names.insert(key(&r.name)) {
                return Err(BookError::invalid(format!(
                    "role {}: name {:?} is not its own",
                    r.id, r.name
                )));
            }
        }
        let mut seen = HashSet::new();
        for s in &self.sessions {
            if s.id.is_empty() || !seen.insert((s.agent, s.id.as_str())) || !ids.contains(&s.role) {
                return Err(BookError::invalid(format!(
                    "{} session {:?} is not one of its own, in a role that is there",
                    s.agent.as_str(),
                    s.id
                )));
            }
        }
        for r in &self.roles {
            if !self.sessions.iter().any(|s| s.role == r.id) {
                return Err(BookError::invalid(format!("role {} has no session", r.name)));
            }
            if let Some(lead) = r.lead
                && (!ids.contains(&lead) || self.reports_to(lead, r.id))
            {
                return Err(BookError::invalid(format!(
                    "role {}: lead {lead} is no role it can report to",
                    r.name
                )));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(id: &str) -> Session {
        Session {
            role: 0,
            agent: Agent::Claude,
            id: id.into(),
            home: None,
            path: None,
            dir: "/w".into(),
            at: 1,
        }
    }

    fn named(names: &[(&str, &str)]) -> Roles {
        names
            .iter()
            .fold(Roles::default(), |b, (name, id)| take(b, name, session(id), &[]).unwrap())
    }

    fn lead_of<'a>(book: &'a Roles, name: &str) -> Option<&'a str> {
        let lead = book.named(name)?.lead?;
        book.role(lead).map(|r| r.name.as_str())
    }

    fn live(id: &str) -> Live {
        Live { agent: Agent::Claude, session: id.into(), pane: "w1:p1".into(), name: None }
    }

    #[test]
    fn a_role_goes_on_in_the_session_a_clear_starts() {
        let book = named(&[("Hertz", "a"), ("Euler", "e")]);
        let of = |b: &Roles, id: &str| b.of(Agent::Claude, id).map(|r| r.name.clone());
        let on = carry_on(book.clone(), &live("a"), &live("b"), 9);
        assert_eq!(of(&on, "b").as_deref(), Some("Hertz"));
        assert_eq!(on.memory(1)[0].id, "b", "its latest");
        assert_eq!(on.check().map_err(|e| e.message), Ok(()));

        let kept = carry_on(on.clone(), &live("a"), &live("b"), 10);
        assert_eq!(kept.sessions, on.sessions, "taken already, as by the agent's hook");
        let own = carry_on(book.clone(), &live("a"), &live("e"), 9);
        assert_eq!(of(&own, "e").as_deref(), Some("Euler"), "in a role of its own");
        assert_eq!(carry_on(book.clone(), &live("x"), &live("b"), 9).sessions, book.sessions);
    }

    #[test]
    fn a_renamed_session_moves_and_a_role_left_with_none_goes() {
        let names = |b: &Roles| b.roles.iter().map(|r| r.name.clone()).collect::<Vec<_>>();
        let book = named(&[("Euler", "s1"), ("Euler", "s2"), ("Gauss", "s1")]);
        assert_eq!(names(&book), ["Euler", "Gauss"]);
        assert_eq!(book.of(Agent::Claude, "s1").unwrap().name, "Gauss");
        let book = take(book, "Euler", session("s1"), &[]).unwrap();
        assert_eq!(names(&book), ["Euler"], "Gauss lost its only session");
        assert!(book.check().is_ok());
        let book = leave(leave(book, Agent::Claude, "s1"), Agent::Claude, "s2");
        assert!(book.roles.is_empty() && book.sessions.is_empty());
    }

    #[test]
    fn a_role_is_taken_on_only_while_none_of_its_sessions_runs() {
        let book = named(&[("Euler", "s1")]);
        let err = take(book, "euler", session("s2"), &[live("s1")]).unwrap_err();
        assert!(err.message.contains("w1:p1"), "{}", err.message);
        let book = named(&[("Euler", "s1")]);
        let book = take(book, "euler", session("s2"), &[live("s9")]).unwrap();
        let euler = book.named("Euler").unwrap().id;
        assert_eq!(
            book.memory(euler).iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            ["s2", "s1"]
        );
    }

    #[test]
    fn names_that_do_not_hold_are_refused() {
        ["", "42", " Euler", "@user", "two\nlines", &"x".repeat(MAX_NAME + 1)].iter().for_each(
            |name| assert!(take(Roles::default(), name, session("s1"), &[]).is_err(), "{name:?}"),
        );
        assert!(take(Roles::default(), "麦克斯韦", session("s1"), &[]).is_ok());
    }

    #[test]
    fn a_role_is_open_from_its_taking_until_its_agent_ends() {
        let book = named(&[("Euler", "s1"), ("Gauss", "s2")]);
        assert!(book.roles.iter().all(|r| r.open), "taken by a running agent");
        let (euler, gauss) = (book.named("Euler").unwrap().id, book.named("Gauss").unwrap().id);
        let none = HashSet::new();
        assert!(!keep_open(&mut named(&[("Euler", "s1")]), &HashSet::from([1]), &none));
        let mut book = book;
        assert!(keep_open(&mut book, &HashSet::from([gauss]), &HashSet::from([euler])));
        assert!(!book.named("Euler").unwrap().open && book.named("Gauss").unwrap().open);
        // herdr went down: none ended, so Gauss stays open though nothing runs it.
        assert!(!keep_open(&mut book, &none, &none));
        assert!(keep_open(&mut book, &HashSet::from([euler]), &none));
        assert!(book.named("Euler").unwrap().open);
    }

    #[test]
    fn roles_cut_short_come_leads_first() {
        let book = named(&[("C", "c"), ("A", "a"), ("B", "b")]);
        let id = |b: &Roles, n: &str| b.named(n).unwrap().id;
        let (a, c) = (id(&book, "A"), id(&book, "C"));
        let book = set_lead(book, c, Some("A")).unwrap(); // C → A
        let names = |rs: Vec<&Role>| rs.iter().map(|r| r.name.clone()).collect::<Vec<_>>();
        assert_eq!(names(cut_short(&book, &[live("b")])), ["A", "C"]);
        let mut book = book;
        assert!(keep_open(&mut book, &HashSet::new(), &HashSet::from([a])));
        assert_eq!(names(cut_short(&book, &[])), ["C", "B"]);
        assert!(book.check().is_ok());
    }

    #[test]
    fn a_book_without_open_reads_and_one_closed_writes_none() {
        let text = r#"{"version":1,"roles":[{"id":1,"name":"Euler"}],"sessions":[{"role":1,"agent":"claude","id":"s1","dir":"/w","at":1}]}"#;
        let book: Roles = serde_json::from_str(text).unwrap();
        assert!(!book.roles[0].open);
        assert!(!serde_json::to_string(&book).unwrap().contains("open"));
    }

    #[test]
    fn the_latest_lead_wins() {
        let book = named(&[("A", "a"), ("B", "b"), ("C", "c")]);
        let id = |b: &Roles, n: &str| b.named(n).unwrap().id;
        let book = set_lead(book, 2, Some("A")).unwrap(); // B → A
        let book = set_lead(book, 3, Some("B")).unwrap(); // C → B → A
        assert_eq!(book.team(1).iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["B", "C"]);
        let a = id(&book, "A");
        let book = set_lead(book, a, Some("C")).unwrap(); // A → C, so B stops reporting to A
        assert_eq!(
            (lead_of(&book, "A"), lead_of(&book, "B"), lead_of(&book, "C")),
            (Some("C"), None, Some("B"))
        );
        assert!(book.check().is_ok());
        assert!(set_lead(book, a, Some("A")).is_err());
    }

    #[test]
    fn renaming_a_role_alone_in_its_session_keeps_its_lead() {
        let book = set_lead(named(&[("A", "a"), ("B", "b")]), 2, Some("A")).unwrap();
        let book = take(book, "B2", session("b"), &[]).unwrap();
        assert_eq!(lead_of(&book, "B2"), Some("A"));
        assert!(book.named("B").is_none());
    }

    #[test]
    fn a_lead_that_goes_leaves_its_reports_with_none() {
        let book = set_lead(named(&[("A", "a"), ("B", "b")]), 2, Some("A")).unwrap();
        let book = leave(book, Agent::Claude, "a");
        assert_eq!(book.named("B").unwrap().lead, None);
    }
}
