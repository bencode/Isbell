//! The agent sessions running now on this machine, from herdr: what Isbell's agent hook reports of
//! each pane (`isbell_agent`, `isbell_session`), else the session herdr's own integration made out
//! (`agent_session`), for an agent started where Isbell's hook is not installed. And the role a
//! pane's agent runs as, which `isbell role name` leaves on its pane (`isbell_role`).

use std::collections::HashMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use super::caller::{Agent, Caller};
use super::roles::{Live, Roles, Session};
use crate::env_path;
use crate::gateway::herdr::{Herdr, HerdrError, REQUEST_TIMEOUT};

/// The sessions herdr runs, by the socket of the pane the command runs in (or
/// `$ISBELL_HERDR_SOCKET`). Outside herdr, or with herdr not answering, none: said on stderr, as
/// sessions there cannot be told running.
pub async fn sessions() -> Vec<Live> {
    let Some(socket) = env_path("HERDR_SOCKET_PATH").or_else(|| env_path("ISBELL_HERDR_SOCKET"))
    else {
        tracing::warn!("not in a herdr pane: no agent session is known to run");
        return Vec::new();
    };
    match Herdr::new(socket).request("agent.list", json!({}), Some(REQUEST_TIMEOUT)).await {
        Ok(list) => of_list(&list),
        Err(err) => {
            tracing::warn!(code = %err.code, message = %err.message, "herdr did not list its agents");
            Vec::new()
        }
    }
}

/// The role's name on the pane of the agent that took it: what the pages, the agent commands and
/// the pushes call it, without reading the roles.
const ROLE: &str = "isbell_role";
/// The session that took it: a role left by one before it (a new agent, `/clear`) does not hold.
const ROLE_SESSION: &str = "isbell_role_session";
/// What the pane's agent is on now, as `isbell agent label` leaves it: the pane's, whichever agent
/// runs there, until it is cleared, or the pane or herdr ends.
pub const LABEL: &str = "isbell_label";

/// Leaves on the pane of the command the role `name` the session `caller` runs as, or none. Outside
/// herdr there is no pane to leave it on; herdr not taking it is said on stderr, the role taken all
/// the same.
pub async fn report_role(caller: &Caller, name: Option<&str>) {
    let (Some(socket), Ok(pane)) = (env_path("HERDR_SOCKET_PATH"), std::env::var("HERDR_PANE_ID"))
    else {
        return;
    };
    let mut tokens = role_tokens(caller.agent, &caller.session, name);
    // The session runs in the pane, as the hook says when it is installed: the role holds for it.
    if name.is_some() {
        tokens["isbell_session"] = json!(caller.session);
    }
    if let Err(err) = leave_role(&Herdr::new(socket), &pane, caller.agent, tokens).await {
        tracing::warn!(code = %err.code, message = %err.message, "herdr did not take the role's name");
    }
}

/// What leaves on a pane the role `name` its `agent`'s `session` runs as, or clears it.
pub fn role_tokens(agent: Agent, session: &str, name: Option<&str>) -> Value {
    match name {
        // Which agent too: a role left in a pane holds for that agent alone.
        Some(name) => json!({"isbell_agent": agent.as_str(), ROLE: name, ROLE_SESSION: session}),
        None => json!({ROLE: null, ROLE_SESSION: null}),
    }
}

/// How long herdr gets to take a role: the gateway's state, and `isbell role name`, wait on it.
const ROLE_WRITE_TIMEOUT: Duration = Duration::from_secs(2);

/// Leaves `tokens` (`role_tokens`) on `pane`.
pub async fn leave_role(
    herdr: &Herdr,
    pane: &str,
    agent: Agent,
    tokens: Value,
) -> Result<(), HerdrError> {
    let seq = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
    // A source of its own: herdr drops a report whose seq is older than the last one from its
    // source, and the hook reports from other processes meanwhile. Tokens of all sources merge.
    let source = format!("isbell-role:{}", agent.as_str());
    let params = json!({"pane_id": pane, "source": source, "seq": seq, "tokens": tokens});
    herdr.request("pane.report_metadata", params, Some(ROLE_WRITE_TIMEOUT)).await.map(|_| ())
}

/// The agents of herdr's `agents` whose pane does not show the role roles.json gives their session,
/// with that role (none: to clear). The pane's is a copy, which herdr loses on its restart and a
/// writer racing another can leave wrong. Of sessions of one role running at once, the latest
/// session's pane shows it.
pub fn to_mend(agents: &[Value], book: &Roles) -> Vec<(Live, Option<String>)> {
    let running: Vec<_> = agents
        .iter()
        .filter_map(|a| {
            let live = live_of(a)?;
            let taken = book.of(live.agent, &live.session).and_then(|role| {
                let mine = |s: &&Session| s.agent == live.agent && s.id == live.session;
                Some((book.memory(role.id).iter().position(mine)?, role))
            });
            Some((live, role_in(a), taken))
        })
        .collect();
    // Where each role's latest running session is in its memory, the latest first.
    let mut latest: HashMap<u64, usize> = HashMap::new();
    for (at, role) in running.iter().filter_map(|(_, _, taken)| *taken) {
        latest.entry(role.id).and_modify(|l| *l = (*l).min(at)).or_insert(at);
    }
    running
        .into_iter()
        .filter_map(|(live, shown, taken)| {
            let want = taken
                .filter(|(at, role)| latest[&role.id] == *at)
                .map(|(_, role)| role.name.clone());
            (shown != want).then_some((live, want))
        })
        .collect()
}

/// The role the agent in a pane runs as, from herdr's account of it: the one its session left there.
pub fn role_in(a: &Value) -> Option<String> {
    let live = live_of(a)?;
    let tokens = &a["tokens"];
    // Where `live_of` fell back to herdr's session, the role may still be another agent's.
    let ours = tokens["isbell_agent"].as_str().unwrap_or("claude") == live.agent.as_str();
    let taken = tokens[ROLE_SESSION].as_str() == Some(live.session.as_str());
    let name = tokens[ROLE].as_str().filter(|n| !n.is_empty())?;
    (ours && taken).then(|| name.to_owned())
}

/// The label on an agent's pane, from herdr's account of it.
pub fn label_in(a: &Value) -> Option<String> {
    a["tokens"][LABEL].as_str().filter(|l| !l.is_empty()).map(str::to_owned)
}

fn of_list(list: &Value) -> Vec<Live> {
    list["agents"].as_array().into_iter().flatten().filter_map(live_of).collect()
}

/// The session the agent in a pane runs, from herdr's account of it (an item of `agent.list`, or
/// what `agent.get` answers with), if it is known to run one.
pub fn live_of(a: &Value) -> Option<Live> {
    let agent = Agent::parse(a["agent"].as_str()?)?;
    let tokens = &a["tokens"];
    // What the hook left outlives its agent in the pane: it holds for the one that made it.
    // The hook's first version, for Claude Code alone, did not say which.
    let ours = tokens["isbell_agent"].as_str().unwrap_or("claude") == agent.as_str();
    let session = ours
        .then(|| tokens["isbell_session"].as_str())
        .flatten()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| herdr_session(&a["agent_session"], agent))?;
    Some(Live {
        agent,
        session,
        pane: a["pane_id"].as_str()?.to_owned(),
        name: a["name"].as_str().map(str::to_owned),
    })
}

/// The session herdr made out for the agent in the pane now: its id, or the file it is kept in,
/// named `<time>_<id>.jsonl` (pi's).
fn herdr_session(session: &Value, agent: Agent) -> Option<String> {
    if session["agent"].as_str()? != agent.as_str() {
        return None;
    }
    let value = session["value"].as_str().filter(|v| !v.is_empty())?;
    match session["kind"].as_str()? {
        "id" => Some(value.to_owned()),
        "path" => {
            let stem = std::path::Path::new(value).file_stem()?.to_str()?;
            stem.rsplit_once('_').map(|(_, id)| id.to_owned())
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pane_counts_when_the_hook_reported_its_session() {
        let list = json!({"agents": [
            {"pane_id": "w1:p1", "agent": "pi", "name": "pi-yimi", "tokens": {"isbell_agent": "pi", "isbell_session": "01a1"}},
            {"pane_id": "w1:p2", "agent": "claude", "name": "claude-x", "tokens": {}},
        ]});
        let live = of_list(&list);
        assert_eq!(live.len(), 1);
        assert_eq!(
            (live[0].agent, live[0].session.as_str(), live[0].pane.as_str()),
            (Agent::Pi, "01a1", "w1:p1")
        );
    }

    #[test]
    fn without_the_hook_herdrs_own_session_counts() {
        let list = json!({"agents": [
            {"pane_id": "w1:p1", "agent": "claude", "tokens": null,
             "agent_session": {"agent": "claude", "kind": "id", "source": "herdr:claude", "value": "c1"}},
            {"pane_id": "w1:p2", "agent": "pi",
             "agent_session": {"agent": "pi", "kind": "path", "source": "herdr:pi",
                               "value": "/h/.pi/agent/sessions/--w--/2026-11-01T03-29-35-314Z_p2.jsonl"}},
            // A token left by the pi that ran there before, and nothing from herdr: not running.
            {"pane_id": "w1:p3", "agent": "codex", "tokens": {"isbell_agent": "pi", "isbell_session": "old"}},
        ]});
        let live: Vec<_> =
            of_list(&list).into_iter().map(|l| (l.agent, l.session, l.pane)).collect();
        assert_eq!(
            live,
            [
                (Agent::Claude, "c1".to_owned(), "w1:p1".to_owned()),
                (Agent::Pi, "p2".to_owned(), "w1:p2".to_owned()),
            ]
        );
    }

    #[test]
    fn a_pane_shows_the_role_the_roles_give_its_session() {
        let book: Roles = serde_json::from_value(json!({"version": 1,
        "roles": [{"id": 1, "name": "Euler"}, {"id": 2, "name": "Gauss"}],
        "sessions": [
            {"role": 1, "agent": "claude", "id": "old", "dir": "/w", "at": 1},
            {"role": 1, "agent": "claude", "id": "new", "dir": "/w", "at": 2},
            {"role": 2, "agent": "claude", "id": "g", "dir": "/w", "at": 3},
        ]}))
        .unwrap();
        let bare = |pane: &str, session: &str| {
            json!({"pane_id": pane, "agent": "claude",
                "tokens": {"isbell_agent": "claude", "isbell_session": session}})
        };
        let named = |pane: &str, session: &str, role: &str| {
            json!({"pane_id": pane, "agent": "claude", "tokens": {
                "isbell_agent": "claude", "isbell_session": session,
                "isbell_role": role, "isbell_role_session": session}})
        };
        let mend = |agents: &[Value]| -> Vec<(String, Option<String>)> {
            to_mend(agents, &book).into_iter().map(|(l, name)| (l.pane, name)).collect()
        };
        let set = |pane: &str, name: &str| (pane.to_owned(), Some(name.to_owned()));
        let clear = |pane: &str| (pane.to_owned(), None);
        assert_eq!(mend(&[bare("p1", "g")]), [set("p1", "Gauss")], "lost");
        assert_eq!(mend(&[named("p1", "g", "Gauss")]), [], "as it is");
        assert_eq!(mend(&[bare("p1", "nobody")]), [], "a session that took none");
        assert_eq!(mend(&[named("p1", "g", "Euler")]), [set("p1", "Gauss")], "another name");
        assert_eq!(mend(&[named("p1", "nobody", "Euler")]), [clear("p1")], "a role it left");
        assert_eq!(
            mend(&[bare("p1", "old"), bare("p2", "new")]),
            [set("p2", "Euler")],
            "the latest session's"
        );
        assert_eq!(
            mend(&[named("p1", "old", "Euler"), named("p2", "new", "Euler")]),
            [clear("p1")],
            "one pane for a role"
        );
    }

    #[test]
    fn a_role_holds_for_the_session_that_left_it() {
        let pane = |agent: &str, session: &str| {
            json!({"pane_id": "w1:p1", "agent": "claude", "tokens": {
                "isbell_agent": agent, "isbell_session": session,
                "isbell_role": "Euler", "isbell_role_session": "s1",
            }})
        };
        assert_eq!(role_in(&pane("claude", "s1")).as_deref(), Some("Euler"));
        assert_eq!(role_in(&pane("claude", "s2")), None, "a session after it, as after /clear");
        assert_eq!(role_in(&pane("codex", "s1")), None, "left by another agent");
        let herdrs = json!({"pane_id": "w1:p1", "agent": "claude",
            "tokens": {"isbell_role": "Euler", "isbell_role_session": "c1"},
            "agent_session": {"agent": "claude", "kind": "id", "value": "c1"}});
        assert_eq!(role_in(&herdrs).as_deref(), Some("Euler"), "the session as herdr made it out");
    }

    #[test]
    fn agy_pane_counts_from_hook_or_herdr_session() {
        let list = json!({"agents": [
            {"pane_id": "w1:p1", "agent": "agy", "tokens": {"isbell_agent": "agy", "isbell_session": "a1"}},
            {"pane_id": "w1:p2", "agent": "agy", "tokens": null,
             "agent_session": {"agent": "agy", "kind": "id", "source": "herdr:agy", "value": "a2"}},
        ]});
        let live: Vec<_> =
            of_list(&list).into_iter().map(|l| (l.agent, l.session, l.pane)).collect();
        assert_eq!(
            live,
            [
                (Agent::Agy, "a1".to_owned(), "w1:p1".to_owned()),
                (Agent::Agy, "a2".to_owned(), "w1:p2".to_owned()),
            ]
        );
    }
}
