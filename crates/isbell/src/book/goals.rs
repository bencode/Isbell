//! What the user means to get done: goals, a tree of what and why, and the tasks they break into,
//! each with the one who handles it now. Jun's goals, as they are there: goals of one parent come
//! in the order of their importance, tasks of one goal in the order to do them, and an id is one
//! item's for good.
//!
//! `goals.json` holds the goals and what lists show of each task; the rest of a task, its detail
//! (what counts as done, its text and link, what happened to it and the sessions that touched it),
//! is in `tasks/T<id>.json`, read when the task is opened. A book of version 1 held the details in
//! `goals.json`: it is read as it is, and its details move out the first time it is written.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

use super::caller::Agent;
use super::{Book, BookError, Books, Choice, Extra, check_choices, check_link, is_line};

pub const MAX_TITLE: usize = 200;
pub const MAX_OUTCOME: usize = 500;
pub const MAX_TEXT: usize = 4096;
/// How an owner names the user, the one person; an agent's name never starts with `@`.
pub const USER: &str = "@user";
/// The folder of the tasks' details.
pub const TASKS_DIR: &str = "tasks";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum GoalState {
    Open,
    Done,
    Dropped,
}

/// Backlog: noted, not yet decided on. Review: handed in, waiting to be accepted. Any state may
/// follow any other.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum TaskState {
    Backlog,
    Todo,
    Doing,
    Review,
    Done,
    Dropped,
}

impl TaskState {
    pub fn ended(self) -> bool {
        matches!(self, TaskState::Done | TaskState::Dropped)
    }

    /// Before work on it starts: such a task has no `startedAt`.
    fn waiting(self) -> bool {
        matches!(self, TaskState::Backlog | TaskState::Todo)
    }

    fn name(self) -> &'static str {
        match self {
            TaskState::Backlog => "backlog",
            TaskState::Todo => "todo",
            TaskState::Doing => "doing",
            TaskState::Review => "review",
            TaskState::Done => "done",
            TaskState::Dropped => "dropped",
        }
    }
}

/// How much a task matters beside the others, whatever their goals. P2, as the rest, is kept as
/// none.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Priority {
    P0,
    P1,
}

/// The version `goals.json` is written in; 1, with the details inside, is still read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(into = "u8")]
pub struct GoalsVersion;

const GOALS_VERSION: u8 = 2;

impl From<GoalsVersion> for u8 {
    fn from(_: GoalsVersion) -> u8 {
        GOALS_VERSION
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "GoalsFile")]
pub struct Goals {
    pub version: GoalsVersion,
    pub last_goal: u64,
    pub last_task: u64,
    pub goals: Vec<Goal>,
    pub tasks: Vec<Task>,
    #[serde(flatten)]
    pub extra: Extra,
    /// The details a book of version 1 held, by task, until they are written out.
    #[serde(skip)]
    legacy: BTreeMap<u64, TaskDetail>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: u64,
    /// The goal it serves; none for a top one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<u64>,
    pub title: String,
    /// What counts as done.
    pub outcome: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// A date, as 2026-11-28.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
    /// The user's plan for it: a month as 2026-11, an ISO week as 2026-W48 or a day as 2026-11-23.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period: Option<String>,
    pub state: GoalState,
    pub created_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<u64>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// What lists show of a task; the rest is its `TaskDetail`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: u64,
    pub goal: u64,
    pub title: String,
    /// The root of its project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    /// Who handles it now: an agent's name, or `@user`; none while no one does.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    pub state: TaskState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<Priority>,
    /// A date, as 2026-11-28.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
    pub created_at: u64,
    /// When it first became doing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<u64>,
    /// When it became done or dropped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<u64>,
    /// Next-step options offered to the user for this task.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<Choice>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// The rest of a task, kept in `tasks/T<id>.json`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDetail {
    /// What counts as done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// What happened to it, the oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub activity: Vec<Activity>,
    /// The agent sessions that added or changed it, in the order they first did.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sessions: Vec<TaskSession>,
    #[serde(flatten)]
    pub extra: Extra,
}

impl TaskDetail {
    fn is_empty(&self) -> bool {
        *self == TaskDetail::default()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskSession {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub agent: Agent,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub home: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub dir: String,
    pub at: u64,
    #[serde(flatten)]
    pub extra: Extra,
}

/// One thing that happened to a task: when, by whom (an agent's name, or `@user`), in which
/// session, and what. It has no `Extra`: beside `what`, flattened too, that would take `what`'s own
/// fields as well and write them twice. A field new to this isbell is read past, and lost once the
/// task is written.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Activity {
    pub at: u64,
    pub by: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    #[serde(flatten)]
    pub what: What,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum What {
    Created,
    State {
        from: TaskState,
        to: TaskState,
    },
    Owner {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<String>,
    },
    Change {
        field: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<String>,
    },
    Note {
        text: String,
    },
}

/// Who acts: an agent's name (its runtime's where it has none), or `@user`, and its session.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Actor {
    pub by: String,
    pub session: Option<String>,
}

impl Actor {
    pub fn user() -> Self {
        Actor { by: USER.into(), session: None }
    }

    fn did(&self, at: u64, what: What) -> Activity {
        Activity { at, by: self.by.clone(), session: self.session.clone(), what }
    }
}

/// A task whole, as `task show` gives it.
#[derive(Clone, Debug, Serialize)]
pub struct Whole {
    #[serde(flatten)]
    pub task: Task,
    #[serde(flatten)]
    pub detail: TaskDetail,
}

/// `goals.json` as read: version 1 has each task's detail inside it, version 2 none.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoalsFile {
    version: u8,
    last_goal: u64,
    last_task: u64,
    goals: Vec<Goal>,
    tasks: Vec<TaskFile>,
    #[serde(flatten)]
    extra: Extra,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskFile {
    id: u64,
    goal: u64,
    title: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    owner: Option<String>,
    state: TaskState,
    #[serde(default)]
    priority: Option<Priority>,
    #[serde(default)]
    due: Option<String>,
    created_at: u64,
    #[serde(default)]
    started_at: Option<u64>,
    #[serde(default)]
    ended_at: Option<u64>,
    #[serde(default)]
    choices: Vec<Choice>,
    #[serde(default)]
    outcome: Option<String>,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    sessions: Vec<TaskSession>,
    #[serde(flatten)]
    extra: Extra,
}

impl TryFrom<GoalsFile> for Goals {
    type Error = String;

    fn try_from(f: GoalsFile) -> Result<Self, String> {
        if f.version != 1 && f.version != GOALS_VERSION {
            return Err(format!("version {} is not one isbell knows", f.version));
        }
        let mut legacy = BTreeMap::new();
        let mut tasks = Vec::with_capacity(f.tasks.len());
        for t in f.tasks {
            let detail = TaskDetail {
                outcome: t.outcome,
                text: t.text,
                link: t.link,
                activity: Vec::new(),
                sessions: t.sessions,
                extra: Extra::new(),
            };
            if !detail.is_empty() {
                if f.version != 1 {
                    return Err(format!("task {}: its detail is in tasks/T{}.json", t.id, t.id));
                }
                legacy.insert(t.id, detail);
            }
            tasks.push(Task {
                id: t.id,
                goal: t.goal,
                title: t.title,
                project: t.project,
                owner: t.owner,
                state: t.state,
                priority: t.priority,
                due: t.due,
                created_at: t.created_at,
                started_at: t.started_at,
                ended_at: t.ended_at,
                choices: t.choices,
                extra: t.extra,
            });
        }
        Ok(Goals {
            version: GoalsVersion,
            last_goal: f.last_goal,
            last_task: f.last_task,
            goals: f.goals,
            tasks,
            extra: f.extra,
            legacy,
        })
    }
}

/// Where a task's detail is kept, among the books.
pub fn detail_file(id: u64) -> String {
    format!("{TASKS_DIR}/T{id}.json")
}

/// The task's detail: from a book of version 1 still holding it, else its file; empty when it has
/// none.
pub fn detail(books: &Books, book: &Goals, id: u64) -> Result<TaskDetail, BookError> {
    if let Some(d) = book.legacy.get(&id) {
        return Ok(d.clone());
    }
    Ok(books.read_file(&detail_file(id))?.unwrap_or_default())
}

/// Writes the task's detail, inside `Books::change`, before the book: one a book of version 1 held
/// is then the book's no more.
pub fn save_detail(
    books: &Books,
    book: &mut Goals,
    id: u64,
    detail: &TaskDetail,
) -> Result<(), BookError> {
    check_detail(detail).map_err(|e| BookError::invalid(format!("task T{id}: {e}")))?;
    books.put_file(&detail_file(id), detail)?;
    book.legacy.remove(&id);
    Ok(())
}

/// What an update sets: `None` leaves a field, `Some("")` clears an optional one. `rank`, from 1,
/// places the goal among its siblings; 0 leaves it.
#[derive(Default)]
pub struct GoalChange {
    pub title: Option<String>,
    pub outcome: Option<String>,
    pub text: Option<String>,
    pub link: Option<String>,
    pub due: Option<String>,
    pub period: Option<String>,
    /// 0 for a top goal.
    pub parent: Option<u64>,
    pub state: Option<GoalState>,
    pub rank: usize,
}

/// What an update sets, as `GoalChange`; `priority: Some(None)` is P2.
#[derive(Default)]
pub struct TaskChange {
    pub title: Option<String>,
    pub outcome: Option<String>,
    pub text: Option<String>,
    pub link: Option<String>,
    pub project: Option<String>,
    pub owner: Option<String>,
    pub due: Option<String>,
    pub goal: Option<u64>,
    pub state: Option<TaskState>,
    pub priority: Option<Option<Priority>>,
    pub rank: usize,
    /// `None` keeps existing choices; `Some(vec![])` clears them; `Some(non_empty)` replaces them.
    pub choices: Option<Vec<Choice>>,
}

/// Which goals: those not ended, unless `states` or `all` says; `matches` in the title, outcome
/// or text, whatever its case.
#[derive(Default)]
pub struct GoalFilter {
    pub states: Vec<GoalState>,
    pub all: bool,
    pub matches: Option<String>,
}

/// Which tasks, as `GoalFilter`; `goal` takes that goal's and those of the goals under it. The
/// conditions all hold; `matches` is looked for in the title here, and in the detail by the caller.
#[derive(Default)]
pub struct TaskFilter {
    pub states: Vec<TaskState>,
    pub all: bool,
    pub owner: Option<String>,
    pub project: Option<String>,
    pub goal: Option<u64>,
}

/// What `goal show` and `task show` give: the goal and those above it, the top one first, and
/// the tasks shown.
#[derive(Serialize)]
pub struct Shown<'a, T: Serialize> {
    pub goals: Vec<&'a Goal>,
    pub tasks: Vec<T>,
}

impl Goals {
    pub fn goal(&self, id: u64) -> Option<&Goal> {
        self.goals.iter().find(|g| g.id == id)
    }

    pub fn task(&self, id: u64) -> Option<&Task> {
        self.tasks.iter().find(|t| t.id == id)
    }

    /// The goal and those above it, the top one first.
    pub fn chain(&self, goal: u64) -> Vec<&Goal> {
        let mut chain: Vec<_> = std::iter::successors(self.goal(goal), |g| self.goal(g.parent?))
            .take(self.goals.len() + 1)
            .collect();
        chain.reverse();
        chain
    }

    /// The goal and every goal under it, the goal first.
    pub fn subtree(&self, goal: u64) -> Vec<u64> {
        let mut ids = vec![goal];
        let mut i = 0;
        while i < ids.len() && ids.len() <= self.goals.len() {
            let parent = ids[i];
            ids.extend(self.goals.iter().filter(|g| g.parent == Some(parent)).map(|g| g.id));
            i += 1;
        }
        ids
    }

    /// The goals, each followed by those under it.
    fn tree_order(&self) -> Vec<&Goal> {
        fn walk<'a>(book: &'a Goals, parent: Option<u64>, order: &mut Vec<&'a Goal>) {
            for g in book.goals.iter().filter(|g| g.parent == parent) {
                if order.len() < book.goals.len() {
                    order.push(g);
                    walk(book, Some(g.id), order);
                }
            }
        }
        let mut order = Vec::new();
        walk(self, None, &mut order);
        order
    }
}

/// The book with an open goal added, the last of its siblings, and its id.
pub fn add_goal(book: Goals, mut g: Goal, now: u64) -> Result<(Goals, u64), BookError> {
    g.id = book.last_goal + 1;
    (g.state, g.created_at, g.ended_at) = (GoalState::Open, now, None);
    let id = g.id;
    let mut next = book;
    next.last_goal = id;
    next.goals.push(g);
    next.check()?;
    Ok((next, id))
}

/// The book with a task added, the last of its goal's, in the backlog or to do, with its detail
/// and its id.
pub fn add_task(
    book: Goals,
    mut t: Task,
    mut detail: TaskDetail,
    by: &Actor,
    now: u64,
) -> Result<(Goals, TaskDetail, u64), BookError> {
    book.goal(t.goal).ok_or_else(|| no_goal(t.goal))?;
    if !t.state.waiting() {
        return Err(BookError::invalid("a new task is in the backlog or to do"));
    }
    if let Some(owner) = &t.owner {
        check_owner(owner)?;
    }
    t.id = book.last_task + 1;
    (t.created_at, t.started_at, t.ended_at) = (now, None, None);
    detail.activity = vec![by.did(now, What::Created)];
    detail.sessions.clear();
    check_detail(&detail).map_err(BookError::invalid)?;
    let id = t.id;
    let mut next = book;
    next.last_task = id;
    next.tasks.push(t);
    next.check()?;
    Ok((next, detail, id))
}

/// The book with the goal changed. One moved to another parent goes last among its new siblings,
/// unless `rank` places it.
pub fn update_goal(book: Goals, id: u64, c: GoalChange, now: u64) -> Result<Goals, BookError> {
    let i = book.goals.iter().position(|g| g.id == id).ok_or_else(|| no_goal(id))?;
    let mut g = book.goals[i].clone();
    set(&mut g.title, c.title);
    set(&mut g.outcome, c.outcome);
    set_optional(&mut g.text, c.text);
    set_optional(&mut g.link, c.link);
    set_optional(&mut g.due, c.due);
    set_optional(&mut g.period, c.period);
    let parent = c.parent.map(|p| Some(p).filter(|p| *p != 0));
    let moved = parent.is_some_and(|p| p != g.parent);
    g.parent = parent.unwrap_or(g.parent);
    if let Some(state) = c.state.filter(|s| *s != g.state) {
        (g.state, g.ended_at) = (state, (state != GoalState::Open).then_some(now));
    }
    let siblings = g.parent;
    let mut next = book;
    next.goals = place(next.goals, i, g, moved, c.rank, |o| o.parent == siblings);
    next.check()?;
    Ok(next)
}

/// The book with the task changed, and its detail with what changed recorded. Its times follow
/// its state: doing first starts it, done or dropped ends it, backlog or todo starts it over.
pub fn update_task(
    book: Goals,
    detail: TaskDetail,
    id: u64,
    c: TaskChange,
    by: &Actor,
    now: u64,
) -> Result<(Goals, TaskDetail), BookError> {
    let i = book.tasks.iter().position(|t| t.id == id).ok_or_else(|| no_task(id))?;
    let (was, was_detail) = (book.tasks[i].clone(), detail);
    let (mut t, mut d) = (was.clone(), was_detail.clone());
    if let Some(owner) = c.owner.as_deref().filter(|o| !o.is_empty()) {
        check_owner(owner)?;
    }
    set(&mut t.title, c.title);
    set_optional(&mut d.outcome, c.outcome);
    set_optional(&mut d.text, c.text);
    set_optional(&mut d.link, c.link);
    set_optional(&mut t.project, c.project);
    set_optional(&mut t.owner, c.owner);
    set_optional(&mut t.due, c.due);
    let moved = c.goal.is_some_and(|g| g != t.goal);
    t.goal = c.goal.unwrap_or(t.goal);
    t.priority = c.priority.unwrap_or(t.priority);
    if let Some(state) = c.state.filter(|s| *s != t.state) {
        (t.state, t.ended_at) = (state, state.ended().then_some(now));
        if state.waiting() {
            t.started_at = None;
        } else if state == TaskState::Doing && t.started_at.is_none() {
            t.started_at = Some(now);
        }
    }
    match c.choices {
        Some(choices) => t.choices = choices,
        None if t.state.ended() => t.choices.clear(),
        None => {}
    }
    d.activity.extend(changes(&was, &was_detail, &t, &d).into_iter().map(|w| by.did(now, w)));
    check_detail(&d).map_err(|e| BookError::invalid(format!("task T{id}: {e}")))?;
    let siblings = t.goal;
    let mut next = book;
    next.tasks = place(next.tasks, i, t, moved, c.rank, |o| o.goal == siblings);
    next.check()?;
    Ok((next, d))
}

/// What changed from one task to the next, as activity.
fn changes(was: &Task, was_d: &TaskDetail, now: &Task, now_d: &TaskDetail) -> Vec<What> {
    let mut found = Vec::new();
    if was.state != now.state {
        found.push(What::State { from: was.state, to: now.state });
    }
    if was.owner != now.owner {
        found.push(What::Owner { from: was.owner.clone(), to: now.owner.clone() });
    }
    let level = |p: Option<Priority>| p.map(|p| format!("{p:?}"));
    let fields: [(&str, Option<String>, Option<String>); 8] = [
        ("title", Some(was.title.clone()), Some(now.title.clone())),
        ("outcome", was_d.outcome.clone(), now_d.outcome.clone()),
        ("text", was_d.text.clone(), now_d.text.clone()),
        ("link", was_d.link.clone(), now_d.link.clone()),
        ("due", was.due.clone(), now.due.clone()),
        ("priority", level(was.priority), level(now.priority)),
        ("goal", Some(format!("G{}", was.goal)), Some(format!("G{}", now.goal))),
        ("project", was.project.clone(), now.project.clone()),
    ];
    for (field, from, to) in fields {
        if from != to {
            found.push(What::Change { field: field.into(), from, to });
        }
    }
    found
}

/// The book with the task taken by `me`: one not ended that no one else handles. One waiting
/// becomes doing; one doing or in review keeps its state, as a reviewer's own is not sent back.
pub fn claim(
    book: Goals,
    detail: TaskDetail,
    id: u64,
    me: &str,
    by: &Actor,
    now: u64,
) -> Result<(Goals, TaskDetail), BookError> {
    let t = book.task(id).ok_or_else(|| no_task(id))?;
    let mine = t.owner.as_deref().is_none_or(|o| o.to_lowercase() == me.to_lowercase());
    if t.state.ended() || !mine {
        let owner = t.owner.as_deref().map_or("no one".into(), |o| o.to_string());
        return Err(BookError {
            code: "taken",
            message: format!("task T{id} is {} and handled by {owner}", t.state.name()),
        });
    }
    let change = TaskChange {
        owner: Some(me.into()),
        state: t.state.waiting().then_some(TaskState::Doing),
        ..TaskChange::default()
    };
    update_task(book, detail, id, change, by, now)
}

/// The detail with a note added.
pub fn note(
    mut detail: TaskDetail,
    text: String,
    by: &Actor,
    now: u64,
) -> Result<TaskDetail, BookError> {
    if text.trim().is_empty() || text.len() > MAX_TEXT {
        return Err(BookError::invalid(format!(
            "a note has 1 to {MAX_TEXT} bytes: write more in a file and note where it is"
        )));
    }
    detail.activity.push(by.did(now, What::Note { text }));
    Ok(detail)
}

/// The detail with the session recorded as one that touched the task, once.
pub fn touch(mut detail: TaskDetail, s: TaskSession) -> TaskDetail {
    if !detail.sessions.iter().any(|o| o.agent == s.agent && o.id == s.id) {
        detail.sessions.push(s);
    }
    detail
}

/// The book with the tasks an agent handled under its old name handled under its new one.
pub fn rename_owner(mut book: Goals, from: &str, to: &str) -> Goals {
    let from = from.to_lowercase();
    for t in &mut book.tasks {
        if t.owner.as_deref().is_some_and(|o| o.to_lowercase() == from) {
            t.owner = Some(to.into());
        }
    }
    book
}

/// The book without the goal, one nothing is under: any other is dropped instead, for its history
/// to stay.
pub fn delete_goal(mut book: Goals, id: u64) -> Result<Goals, BookError> {
    book.goal(id).ok_or_else(|| no_goal(id))?;
    if book.goals.iter().any(|g| g.parent == Some(id)) || book.tasks.iter().any(|t| t.goal == id) {
        return Err(BookError::invalid(format!(
            "goal G{id} has goals or tasks under it: set its state to dropped instead"
        )));
    }
    book.goals.retain(|g| g.id != id);
    Ok(book)
}

/// The book without the task, one in the backlog or to do: any other is dropped instead.
pub fn delete_task(mut book: Goals, id: u64) -> Result<Goals, BookError> {
    let state = book.task(id).ok_or_else(|| no_task(id))?.state;
    if !state.waiting() {
        return Err(BookError::invalid(format!(
            "task T{id} is {}: set its state to dropped instead",
            state.name()
        )));
    }
    book.tasks.retain(|t| t.id != id);
    Ok(book)
}

/// The goals the filter picks, in the tree's order.
pub fn select_goals<'a>(book: &'a Goals, f: &GoalFilter) -> Vec<&'a Goal> {
    let picked = |g: &&Goal| {
        picked(f.all, &f.states, g.state, g.state != GoalState::Open)
            && found(&f.matches, [Some(&g.title), Some(&g.outcome), g.text.as_ref()])
    };
    book.tree_order().into_iter().filter(picked).collect()
}

/// The tasks the filter picks, by their goals in the tree's order, then in their goal's.
pub fn select_tasks<'a>(book: &'a Goals, f: &TaskFilter) -> Vec<&'a Task> {
    let rank: HashMap<u64, usize> =
        book.tree_order().iter().enumerate().map(|(i, g)| (g.id, i)).collect();
    let under = |goal: u64| f.goal.is_none_or(|top| book.chain(goal).iter().any(|g| g.id == top));
    let same = |want: &Option<String>, have: &Option<String>| {
        want.as_ref()
            .is_none_or(|w| have.as_ref().is_some_and(|h| h.to_lowercase() == w.to_lowercase()))
    };
    let mut tasks: Vec<_> = book
        .tasks
        .iter()
        .filter(|t| {
            picked(f.all, &f.states, t.state, t.state.ended())
                && under(t.goal)
                && same(&f.owner, &t.owner)
                && same(&f.project, &t.project)
        })
        .collect();
    tasks.sort_by_key(|t| rank.get(&t.goal).copied().unwrap_or(usize::MAX));
    tasks
}

/// Whether `text` is in the task's title or detail, whatever its case; any task when none.
pub fn matches(text: &Option<String>, t: &Task, d: &TaskDetail) -> bool {
    found(text, [Some(&t.title), d.outcome.as_ref(), d.text.as_ref()])
}

/// Whether the state is one asked for: those given, all, or by default those not ended.
fn picked<S: PartialEq>(all: bool, states: &[S], state: S, ended: bool) -> bool {
    if states.is_empty() { all || !ended } else { states.contains(&state) }
}

fn found<const N: usize>(text: &Option<String>, fields: [Option<&String>; N]) -> bool {
    let Some(text) = text else { return true };
    let text = text.to_lowercase();
    fields.into_iter().flatten().any(|f| f.to_lowercase().contains(&text))
}

fn set(to: &mut String, from: Option<String>) {
    if let Some(from) = from {
        *to = from;
    }
}

fn set_optional(to: &mut Option<String>, from: Option<String>) {
    if let Some(from) = from {
        *to = Some(from).filter(|f| !f.is_empty());
    }
}

/// The items with the item, changed, back in: where it was, last when it moved to other siblings,
/// or at `rank` among its siblings.
fn place<T>(
    mut items: Vec<T>,
    i: usize,
    item: T,
    moved: bool,
    rank: usize,
    sibling: impl Fn(&T) -> bool,
) -> Vec<T> {
    if !moved && rank == 0 {
        items[i] = item;
        return items;
    }
    items.remove(i);
    let at = (rank > 0)
        .then(|| items.iter().enumerate().filter(|(_, o)| sibling(o)).nth(rank - 1).map(|(j, _)| j))
        .flatten()
        .unwrap_or(items.len());
    items.insert(at, item);
    items
}

fn no_goal(id: u64) -> BookError {
    BookError::not_found(format!("no goal G{id}"))
}

fn no_task(id: u64) -> BookError {
    BookError::not_found(format!("no task T{id}"))
}

impl Book for Goals {
    const FILE: &'static str = "goals.json";

    /// IDs are each one item's and none past the last given; a goal's parent is a goal not under
    /// it; a task's goal is there; fields hold their forms; a state goes with its times.
    fn check(&self) -> Result<(), BookError> {
        let mut goals = HashSet::new();
        for g in &self.goals {
            if g.id < 1 || g.id > self.last_goal || !goals.insert(g.id) {
                return Err(BookError::invalid(format!(
                    "goal {}: id is not its own, from 1 to the last given, {}",
                    g.id, self.last_goal
                )));
            }
            check_goal(g).map_err(|e| BookError::invalid(format!("goal G{}: {e}", g.id)))?;
        }
        for g in &self.goals {
            if let Some(parent) = g.parent
                && (!goals.contains(&parent) || self.chain(g.id).len() > self.goals.len())
            {
                return Err(BookError::invalid(format!(
                    "goal G{}: parent {parent} is no goal it can serve",
                    g.id
                )));
            }
        }
        let mut tasks = HashSet::new();
        for t in &self.tasks {
            if t.id < 1 || t.id > self.last_task || !tasks.insert(t.id) {
                return Err(BookError::invalid(format!(
                    "task {}: id is not its own, from 1 to the last given, {}",
                    t.id, self.last_task
                )));
            }
            if !goals.contains(&t.goal) {
                return Err(not_there(t));
            }
            check_task(t).map_err(|e| BookError::invalid(format!("task T{}: {e}", t.id)))?;
        }
        Ok(())
    }

    /// The details a book of version 1 held go to their files before it is written as version 2.
    fn before_write(&self, books: &Books) -> Result<(), BookError> {
        for (id, detail) in &self.legacy {
            if self.task(*id).is_some() {
                books.put_file(&detail_file(*id), detail)?;
            }
        }
        Ok(())
    }
}

fn not_there(t: &Task) -> BookError {
    BookError::not_found(format!("task T{}: goal {} is not there", t.id, t.goal))
}

fn check_goal(g: &Goal) -> Result<(), String> {
    if (g.state != GoalState::Open) != g.ended_at.is_some() {
        return Err("endedAt goes with done and dropped only".into());
    }
    if g.due.as_deref().is_some_and(|d| !is_date(d)) {
        return Err(format!(
            "due {:?} is not a date as 2026-11-28",
            g.due.as_deref().unwrap_or_default()
        ));
    }
    if g.period.as_deref().is_some_and(|p| !is_period(p)) {
        return Err(format!(
            "period {:?} is none of a month as 2026-11, an ISO week as 2026-W48 or a day as 2026-11-23",
            g.period.as_deref().unwrap_or_default()
        ));
    }
    check_fields(&g.title, Some(&g.outcome), g.text.as_deref(), g.link.as_deref())
}

fn check_task(t: &Task) -> Result<(), String> {
    if t.state.ended() != t.ended_at.is_some() {
        return Err("endedAt goes with done and dropped only".into());
    }
    if t.state.waiting() && t.started_at.is_some() {
        return Err("a task in the backlog or to do has no startedAt".into());
    }
    if t.due.as_deref().is_some_and(|d| !is_date(d)) {
        return Err(format!(
            "due {:?} is not a date as 2026-11-28",
            t.due.as_deref().unwrap_or_default()
        ));
    }
    if t.state.ended() && !t.choices.is_empty() {
        return Err("an ended task has no choices".into());
    }
    check_choices(&t.choices)?;
    check_fields(&t.title, None, None, None)
}

fn check_detail(d: &TaskDetail) -> Result<(), String> {
    let mut seen = HashSet::new();
    if let Some(s) =
        d.sessions.iter().find(|s| s.id.is_empty() || !seen.insert((s.agent, s.id.as_str())))
    {
        return Err(format!("{} session {:?} is not one of its own", s.agent.as_str(), s.id));
    }
    check_fields("-", d.outcome.as_ref(), d.text.as_deref(), d.link.as_deref())
}

/// An owner is `@user` or an agent's name: one line, not a number, no `@` in front.
fn check_owner(owner: &str) -> Result<(), BookError> {
    if owner == USER {
        return Ok(());
    }
    super::roles::check_name(owner).map_err(|_| {
        BookError::invalid(format!("owner {owner:?} is neither {USER} nor an agent's name"))
    })
}

/// What goals and tasks both have.
fn check_fields(
    title: &str,
    outcome: Option<&String>,
    text: Option<&str>,
    link: Option<&str>,
) -> Result<(), String> {
    if !is_line(title, MAX_TITLE) {
        return Err(format!("the title must be one line of 1 to {MAX_TITLE} bytes"));
    }
    if outcome.is_some_and(|o| !is_line(o, MAX_OUTCOME)) {
        return Err(format!("the outcome must be one line of 1 to {MAX_OUTCOME} bytes"));
    }
    if text.is_some_and(|t| t.len() > MAX_TEXT) {
        return Err(format!(
            "the text has more than {MAX_TEXT} bytes: write it in a file and link to that"
        ));
    }
    link.map_or(Ok(()), |l| check_link(l, false).map_err(|e| e.message))
}

pub fn is_date(s: &str) -> bool {
    s.len() == 10 && NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok()
}

/// A month, an ISO week of a year that has it, or a day.
fn is_period(s: &str) -> bool {
    let digits = |p: &str, n: usize| p.len() == n && p.bytes().all(|b| b.is_ascii_digit());
    let week =
        s.split_once("-W").filter(|(y, w)| digits(y, 4) && digits(w, 2)).and_then(|(y, w)| {
            NaiveDate::from_isoywd_opt(y.parse().ok()?, w.parse().ok()?, Weekday::Mon)
        });
    week.is_some() || (s.len() == 7 && is_date(&format!("{s}-01"))) || is_date(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn goal(title: &str, parent: Option<u64>) -> Goal {
        Goal {
            id: 0,
            parent,
            title: title.into(),
            outcome: "done".into(),
            text: None,
            link: None,
            due: None,
            period: None,
            state: GoalState::Open,
            created_at: 0,
            ended_at: None,
            extra: Extra::new(),
        }
    }

    fn task(title: &str, goal: u64) -> Task {
        Task {
            id: 0,
            goal,
            title: title.into(),
            project: None,
            owner: None,
            state: TaskState::Todo,
            priority: None,
            due: None,
            created_at: 0,
            started_at: None,
            ended_at: None,
            choices: Vec::new(),
            extra: Extra::new(),
        }
    }

    fn by(name: &str) -> Actor {
        Actor { by: name.into(), session: None }
    }

    fn state(s: TaskState) -> TaskChange {
        TaskChange { state: Some(s), ..TaskChange::default() }
    }

    /// Changes the task, its detail kept empty: what tests of the book alone need.
    fn update(b: Goals, id: u64, c: TaskChange, now: u64) -> Result<Goals, BookError> {
        update_task(b, TaskDetail::default(), id, c, &by("Euler"), now).map(|(b, _)| b)
    }

    fn add(b: Goals, t: Task) -> Result<(Goals, u64), BookError> {
        add_task(b, t, TaskDetail::default(), &by("Euler"), 1).map(|(b, _, id)| (b, id))
    }

    /// G1 with tasks T1, T2, T3.
    fn book() -> Goals {
        let (b, g) = add_goal(Goals::default(), goal("G", None), 1).unwrap();
        ["a", "b", "c"].iter().fold(b, |b, t| add(b, task(t, g)).unwrap().0)
    }

    fn titles(b: &Goals) -> Vec<&str> {
        b.tasks.iter().map(|t| t.title.as_str()).collect()
    }

    #[test]
    fn a_task_keeps_the_times_of_its_state() {
        let b = update(book(), 1, state(TaskState::Doing), 10).unwrap();
        let b = update(b, 1, state(TaskState::Review), 15).unwrap();
        let b = update(b, 1, state(TaskState::Done), 20).unwrap();
        let t = b.task(1).unwrap();
        assert_eq!((t.started_at, t.ended_at), (Some(10), Some(20)));
        let b = update(b, 1, state(TaskState::Doing), 30).unwrap();
        assert_eq!((b.task(1).unwrap().started_at, b.task(1).unwrap().ended_at), (Some(10), None));
        let b = update(b, 1, state(TaskState::Backlog), 40).unwrap();
        assert_eq!(b.task(1).unwrap().started_at, None);
    }

    #[test]
    fn a_new_task_is_in_the_backlog_or_to_do() {
        let t = Task { state: TaskState::Backlog, ..task("later", 1) };
        let (b, id) = add(book(), t).unwrap();
        assert_eq!(b.task(id).unwrap().state, TaskState::Backlog);
        assert!(add(book(), Task { state: TaskState::Doing, ..task("x", 1) }).is_err());
    }

    #[test]
    fn what_changes_is_recorded() {
        let (b, d, id) =
            add_task(book(), task("d", 1), TaskDetail::default(), &by("Euler"), 1).unwrap();
        assert_eq!(d.activity.iter().map(|a| &a.what).collect::<Vec<_>>(), [&What::Created]);
        let c = TaskChange {
            owner: Some(USER.into()),
            state: Some(TaskState::Review),
            due: Some("2026-12-20".into()),
            ..TaskChange::default()
        };
        let (_, d) = update_task(b, d, id, c, &by("Euler"), 2).unwrap();
        let whats: Vec<_> = d.activity.iter().skip(1).map(|a| a.what.clone()).collect();
        assert_eq!(
            whats,
            [
                What::State { from: TaskState::Todo, to: TaskState::Review },
                What::Owner { from: None, to: Some(USER.into()) },
                What::Change { field: "due".into(), from: None, to: Some("2026-12-20".into()) },
            ]
        );
        let json = serde_json::to_value(&d.activity[2]).unwrap();
        assert_eq!(json["kind"], "owner");
        assert_eq!(json["by"], "Euler");
    }

    #[test]
    fn a_task_is_claimed_by_one_only() {
        let (b, d) = claim(book(), TaskDetail::default(), 1, "Euler", &by("Euler"), 1).unwrap();
        let t = b.task(1).unwrap();
        assert_eq!((t.owner.as_deref(), t.state), (Some("Euler"), TaskState::Doing));
        let err = claim(b.clone(), d.clone(), 1, "Gauss", &by("Gauss"), 2).unwrap_err();
        assert_eq!(err.code, "taken");
        assert!(err.message.contains("Euler"));
        assert!(
            claim(b.clone(), d.clone(), 1, "euler", &by("Euler"), 3).is_ok(),
            "one's own again"
        );
        let review = update(b.clone(), 1, state(TaskState::Review), 4).unwrap();
        let (review, _) = claim(review, d.clone(), 1, "Euler", &by("Euler"), 5).unwrap();
        assert_eq!(
            review.task(1).unwrap().state,
            TaskState::Review,
            "a reviewer's own stays in review"
        );
        let b = update(b, 1, state(TaskState::Done), 4).unwrap();
        assert_eq!(claim(b, d, 1, "Euler", &by("Euler"), 5).unwrap_err().code, "taken");
    }

    #[test]
    fn notes_are_added_and_held_to_their_size() {
        let d = note(TaskDetail::default(), "handed in: PR 260".into(), &by("Euler"), 1).unwrap();
        assert_eq!(d.activity[0].what, What::Note { text: "handed in: PR 260".into() });
        assert!(note(d.clone(), " ".into(), &by("Euler"), 2).is_err());
        assert!(note(d, "x".repeat(MAX_TEXT + 1), &by("Euler"), 2).is_err());
    }

    #[test]
    fn an_owner_is_the_user_or_an_agent() {
        let owner = |o: &str| TaskChange { owner: Some(o.into()), ..TaskChange::default() };
        assert!(update(book(), 1, owner(USER), 1).is_ok());
        assert!(update(book(), 1, owner("利玛窦"), 1).is_ok());
        assert!(update(book(), 1, owner("@bob"), 1).is_err());
        assert!(update(book(), 1, owner(""), 1).is_ok(), "cleared");
    }

    #[test]
    fn a_rename_moves_the_tasks_along() {
        let owner = TaskChange { owner: Some("Euler".into()), ..TaskChange::default() };
        let b = update(book(), 2, owner, 1).unwrap();
        let b = rename_owner(b, "euler", "Gauss");
        assert_eq!(b.task(2).unwrap().owner.as_deref(), Some("Gauss"));
        assert_eq!(b.task(1).unwrap().owner, None);
    }

    #[test]
    fn a_book_of_version_1_moves_its_details_out_when_written() {
        let raw = r#"{"version":1,"lastGoal":1,"lastTask":1,"goals":[{"id":1,"title":"G","outcome":"ok","state":"open","createdAt":1}],"tasks":[{"id":1,"goal":1,"title":"T","outcome":"it works","text":"notes","state":"todo","createdAt":1,"sessions":[{"agent":"claude","id":"s1","dir":"/","at":1}]}]}"#;
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("goals.json"), raw).unwrap();
        let books = Books::at(dir.path().to_path_buf());
        let book = books.read::<Goals>().unwrap();
        let d = detail(&books, &book, 1).unwrap();
        assert_eq!((d.outcome.as_deref(), d.sessions.len()), (Some("it works"), 1));
        assert!(!dir.path().join("tasks/T1.json").exists(), "reading writes nothing");

        books.change(|_, book: Goals| Ok((book, ()))).unwrap();
        let written: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(dir.path().join("goals.json")).unwrap())
                .unwrap();
        assert_eq!(written["version"], 2);
        assert!(written["tasks"][0].get("outcome").is_none());
        let book = books.read::<Goals>().unwrap();
        assert_eq!(detail(&books, &book, 1).unwrap(), d);

        // Version 2 keeps no detail inside.
        let inside = raw.replace(r#""version":1"#, r#""version":2"#);
        assert!(serde_json::from_str::<Goals>(&inside).is_err());
        assert!(
            serde_json::from_str::<Goals>(&raw.replace(r#""version":1"#, r#""version":3"#))
                .is_err()
        );
    }

    #[test]
    fn rank_places_a_task_among_its_goals_and_a_moved_one_goes_last() {
        let b = update(book(), 3, TaskChange { rank: 1, ..TaskChange::default() }, 1).unwrap();
        assert_eq!(titles(&b), ["c", "a", "b"]);
        let (b, g2) = add_goal(b, goal("G2", None), 1).unwrap();
        let b = add(b, task("d", g2)).unwrap().0;
        let b = update(b, 3, TaskChange { goal: Some(g2), ..TaskChange::default() }, 1).unwrap();
        assert_eq!(titles(&b), ["a", "b", "d", "c"]);
        assert_eq!(
            select_tasks(&b, &TaskFilter { goal: Some(g2), ..TaskFilter::default() }).len(),
            2
        );
    }

    #[test]
    fn only_what_has_no_history_is_taken_out() {
        let b = update(book(), 1, state(TaskState::Doing), 1).unwrap();
        assert!(delete_task(b, 1).is_err());
        let b = update(book(), 1, state(TaskState::Backlog), 1).unwrap();
        assert!(delete_task(b, 1).is_ok());
        assert!(delete_goal(book(), 1).is_err());
        let b = (1..=3).fold(book(), |b, id| delete_task(b, id).unwrap());
        let b = delete_goal(b, 1).unwrap();
        let (b, id) = add_goal(b, goal("again", None), 1).unwrap();
        assert_eq!((id, b.last_task), (2, 3), "ids never come back");
    }

    #[test]
    fn a_goal_serves_none_under_it() {
        let (b, g2) = add_goal(book(), goal("under", Some(1)), 1).unwrap();
        assert_eq!(b.chain(g2).iter().map(|g| g.id).collect::<Vec<_>>(), [1, 2]);
        assert_eq!(b.subtree(1), [1, 2]);
        assert!(
            update_goal(b, 1, GoalChange { parent: Some(g2), ..GoalChange::default() }, 1).is_err()
        );
    }

    #[test]
    fn fields_hold_their_forms() {
        let ok = |p: &str| {
            let change = GoalChange { period: Some(p.into()), ..GoalChange::default() };
            update_goal(book(), 1, change, 1).is_ok()
        };
        assert!(ok("2026-11") && ok("2026-W48") && ok("2026-11-23") && ok(""));
        assert!(!ok("2026-W54") && !ok("2026-1") && !ok("next week"));
        let blank = TaskChange { title: Some(String::new()), ..TaskChange::default() };
        assert!(update(book(), 1, blank, 1).is_err());
        let link = TaskChange { link: Some("file:notes.md".into()), ..TaskChange::default() };
        assert!(update(book(), 1, link, 1).is_err());
        let due = |d: &str| TaskChange { due: Some(d.into()), ..TaskChange::default() };
        assert!(update(book(), 1, due("2026-12-20"), 1).is_ok());
        assert!(update(book(), 1, due("tomorrow"), 1).is_err());
    }

    #[test]
    fn lists_leave_ended_out_unless_asked() {
        let b = update(book(), 2, state(TaskState::Done), 1).unwrap();
        let b = update(b, 3, state(TaskState::Backlog), 1).unwrap();
        let open: Vec<_> = select_tasks(&b, &TaskFilter::default()).iter().map(|t| t.id).collect();
        assert_eq!(open, [1, 3], "the backlog is listed");
        assert_eq!(select_tasks(&b, &TaskFilter { all: true, ..TaskFilter::default() }).len(), 3);
        let d = TaskDetail { outcome: Some("Bigger".into()), ..TaskDetail::default() };
        assert!(matches(&Some("big".into()), b.task(1).unwrap(), &d));
        assert!(!matches(&Some("big".into()), b.task(1).unwrap(), &TaskDetail::default()));
    }

    #[test]
    fn task_choices_replace_clear_and_drop_when_ended() {
        let c = |label: &str| Choice { label: label.into(), prompt: None, extra: Extra::new() };
        let mut t = task("with choices", 1);
        t.choices = vec![c("Analyze"), c("Split")];
        let (b, id) = add(book(), t).unwrap();
        assert_eq!(b.task(id).unwrap().choices.len(), 2);
        let b = update(b, id, TaskChange { owner: Some("Euler".into()), ..Default::default() }, 2)
            .unwrap();
        assert_eq!(b.task(id).unwrap().choices.len(), 2);
        let b = update(
            b,
            id,
            TaskChange { choices: Some(vec![c("Execute")]), ..Default::default() },
            3,
        )
        .unwrap();
        assert_eq!(b.task(id).unwrap().choices, vec![c("Execute")]);
        let bad = TaskChange {
            state: Some(TaskState::Done),
            choices: Some(vec![c("Still here")]),
            ..Default::default()
        };
        assert!(update(b.clone(), id, bad, 4).is_err());
        let b = update(b, id, state(TaskState::Done), 4).unwrap();
        assert!(b.task(id).unwrap().choices.is_empty());
    }
}
