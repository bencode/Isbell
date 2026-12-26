//! `isbell task …`: the tasks of the user's goals on this machine (`~/.isbell/goals.json`, each
//! one's detail in `~/.isbell/tasks/`), each with the one who handles it now. What is done to one
//! is kept in its activity; an agent that adds or changes one is recorded in its `sessions`.

use clap::{Args, Subcommand};
use serde::Serialize;

use super::output::CliError;
use super::{Ctx, book_link, parse_choice, project_root, text_arg};
use crate::book::archive;
use crate::book::caller::{self, Caller};
use crate::book::goals::{
    self, Actor, Goal, Goals, Priority, Shown, Task, TaskChange, TaskDetail, TaskFilter,
    TaskSession, TaskState, Whole,
};
use crate::book::messages::{self, Kind, Messages};
use crate::book::roles::{self, Roles};
use crate::book::{BookError, Books, Choice, Extra};
use crate::now_ms;

#[derive(Subcommand)]
pub enum TaskCmd {
    /// The tasks not ended as JSON, by their goals, as lists show them; without their detail.
    List {
        /// Ended ones too.
        #[arg(long, conflicts_with = "state")]
        all: bool,
        /// Those in this state (repeatable).
        #[arg(long, value_enum)]
        state: Vec<TaskState>,
        /// Those its owner handles, whatever its case; `@user` for the user's.
        #[arg(long)]
        owner: Option<String>,
        /// Those of the project this directory is in.
        #[arg(long)]
        project: Option<String>,
        /// That goal's, and those of the goals under it.
        #[arg(long)]
        goal: Option<u64>,
        /// Text in the title, outcome or text, whatever its case.
        #[arg(long = "match")]
        matches: Option<String>,
    },
    /// A task, whole, with its goal and those above it, the top one first; from the archive once
    /// archived.
    Show {
        id: u64,
        /// How many of its latest activities: a number, or `all`.
        #[arg(long, default_value = "20", value_parser = shown)]
        activity: ActivityShown,
    },
    /// Add a task to a goal, the last of its, to do or in the backlog; prints its id.
    Add {
        title: String,
        #[arg(long)]
        goal: u64,
        /// `backlog` for one not yet decided on; todo by default.
        #[arg(long, value_enum)]
        state: Option<TaskState>,
        #[command(flatten)]
        fields: Fields,
    },
    /// Change a task; `''` clears an optional field.
    Update {
        id: u64,
        #[arg(long)]
        title: Option<String>,
        /// Move it to another goal, the last of its unless `--rank` places it.
        #[arg(long)]
        goal: Option<u64>,
        #[arg(long, value_enum)]
        state: Option<TaskState>,
        /// Its place among its goal's tasks, from 1.
        #[arg(long, default_value_t = 0)]
        rank: usize,
        /// Clear existing next-step choices.
        #[arg(long, conflicts_with = "choices")]
        clear_choices: bool,
        #[command(flatten)]
        fields: Fields,
    },
    /// Take a task to do it now: one not ended that no one else handles. Refused, with who has
    /// it, when it is taken.
    Claim { id: u64 },
    /// Add a note to a task's activity: a handover, a review, what was handed in.
    Note {
        id: u64,
        /// At most 4 KiB; `-` reads standard input. Longer goes in a file the note names.
        text: String,
    },
    /// Move ended tasks to a new file of the archive; prints its name.
    Archive {
        #[arg(required = true)]
        ids: Vec<u64>,
    },
    /// Take out a task in the backlog or to do; drop any other instead.
    Delete { id: u64 },
}

#[derive(Args)]
pub struct Fields {
    /// What counts as done, in one line.
    #[arg(long)]
    outcome: Option<String>,
    /// Who handles it now: an agent's name, or `@user` for the user.
    #[arg(long)]
    owner: Option<String>,
    /// The project it is of, as a directory in it; by default the caller's.
    #[arg(long)]
    project: Option<String>,
    /// P0 urgent, P1 important, P2 as the rest.
    #[arg(long, value_parser = level)]
    priority: Option<Level>,
    /// The date it is due, as 2026-11-28.
    #[arg(long)]
    due: Option<String>,
    /// `file:<path>` or `project:<path>`: one link, as to a folder or a file listing the rest.
    #[arg(long)]
    link: Option<String>,
    /// At most 4 KiB; `-` reads standard input. Longer goes in a file it links to.
    #[arg(long)]
    text: Option<String>,
    /// Next-step choice shown to the user (`label` or `label::prompt`; repeatable, max 6).
    #[arg(long = "choice", value_parser = parse_choice)]
    choices: Vec<Choice>,
}

/// A priority as given: P2 is none.
#[derive(Clone)]
struct Level(Option<Priority>);

fn level(s: &str) -> Result<Level, String> {
    match s.to_ascii_uppercase().as_str() {
        "P0" => Ok(Level(Some(Priority::P0))),
        "P1" => Ok(Level(Some(Priority::P1))),
        "P2" => Ok(Level(None)),
        _ => Err("one of P0, P1 or P2".into()),
    }
}

/// How many activities `task show` gives: some, or all.
#[derive(Clone, Copy)]
pub struct ActivityShown(Option<usize>);

fn shown(s: &str) -> Result<ActivityShown, String> {
    match s {
        "all" => Ok(ActivityShown(None)),
        n => n.parse().map(|n| ActivityShown(Some(n))).map_err(|_| "a number, or all".into()),
    }
}

/// A task out of the archive, as `task show` gives it.
#[derive(Serialize)]
struct FromArchive<'a> {
    goals: Vec<&'a Goal>,
    tasks: Vec<Whole>,
    archive: String,
}

pub fn run(ctx: &Ctx, cmd: TaskCmd) -> Result<(), CliError> {
    let books = Books::home()?;
    let caller = caller::this();
    match cmd {
        TaskCmd::List { all, state, owner, project, goal, matches } => {
            let book = books.read::<Goals>()?;
            let project = project.as_deref().map(project_root).transpose()?;
            let filter = TaskFilter { states: state, all, owner, project, goal };
            let mut tasks = Vec::new();
            for t in goals::select_tasks(&book, &filter) {
                if matches.is_none()
                    || goals::matches(&matches, t, &goals::detail(&books, &book, t.id)?)
                {
                    tasks.push(t);
                }
            }
            ctx.out.json(&tasks);
        }
        TaskCmd::Show { id, activity } => {
            let book = books.read::<Goals>()?;
            let limit = |mut d: TaskDetail| {
                if let Some(n) = activity.0 {
                    d.activity.drain(..d.activity.len().saturating_sub(n));
                }
                d
            };
            if let Some(task) = book.task(id) {
                let whole =
                    Whole { task: task.clone(), detail: limit(goals::detail(&books, &book, id)?) };
                ctx.out.json(&Shown { goals: book.chain(task.goal), tasks: vec![whole] });
            } else if let Some((name, a)) = archive::find_task(&books, id)? {
                let found = a.tasks.iter().find(|t| t.task.id == id).expect("found it there");
                let whole = Whole { task: found.task.clone(), detail: limit(found.detail.clone()) };
                let goals = a.chain(&book, found.task.goal);
                ctx.out.json(&FromArchive { goals, tasks: vec![whole], archive: name });
            } else {
                return Err(CliError::new("not_found", format!("no task T{id}")));
            }
        }
        TaskCmd::Add { title, goal, state, fields } => {
            let project = project_root(fields.project.as_deref().unwrap_or("."))?;
            let task = Task {
                id: 0,
                goal,
                title,
                project: Some(project).filter(|p| !p.is_empty()),
                owner: fields.owner.filter(|o| !o.is_empty()),
                state: state.unwrap_or(TaskState::Todo),
                priority: fields.priority.and_then(|l| l.0),
                due: fields.due.filter(|d| !d.is_empty()),
                created_at: 0,
                started_at: None,
                ended_at: None,
                choices: fields.choices,
                extra: Extra::new(),
            };
            let detail = TaskDetail {
                outcome: fields.outcome.filter(|o| !o.is_empty()),
                text: text_arg(fields.text)?.filter(|t| !t.is_empty()),
                link: fields.link.as_deref().map(book_link).transpose()?.filter(|l| !l.is_empty()),
                ..TaskDetail::default()
            };
            let id = books.change(|books, book| {
                let (by, _) = actor(books, caller.as_ref())?;
                let (mut book, detail, id) = goals::add_task(book, task, detail, &by, now_ms())?;
                let detail = touched(books, detail, caller.as_ref())?;
                goals::save_detail(books, &mut book, id, &detail)?;
                Ok((book, id))
            })?;
            println!("{id}");
        }
        TaskCmd::Update { id, title, goal, state, rank, clear_choices, fields } => {
            let choices = if clear_choices {
                Some(Vec::new())
            } else if !fields.choices.is_empty() {
                Some(fields.choices)
            } else {
                None
            };
            let change = TaskChange {
                title,
                outcome: fields.outcome,
                text: text_arg(fields.text)?,
                link: fields.link.as_deref().map(book_link).transpose()?,
                project: fields.project.as_deref().map(project_root).transpose()?,
                owner: fields.owner,
                due: fields.due,
                goal,
                state,
                priority: fields.priority.map(|l| l.0),
                rank,
                choices,
            };
            change_task(&books, id, caller.as_ref(), |book, detail, by, _| {
                goals::update_task(book, detail, id, change, by, now_ms())
            })?;
        }
        TaskCmd::Claim { id } => {
            change_task(&books, id, caller.as_ref(), |book, detail, by, me| {
                let me = me.ok_or_else(|| BookError {
                    code: "not_named",
                    message: "only a named agent takes a task: name yourself with isbell role name"
                        .into(),
                })?;
                goals::claim(book, detail, id, &me, by, now_ms())
            })?;
        }
        TaskCmd::Note { id, text } => {
            let text = text_arg(Some(text))?.unwrap_or_default();
            change_task(&books, id, caller.as_ref(), |book, detail, by, _| {
                Ok((book, goals::note(detail, text, by, now_ms())?))
            })?;
        }
        TaskCmd::Archive { ids } => {
            let name = super::archive::put_away(&books, |book| {
                Ok((Vec::new(), archive::tasks_part(book, &ids)?))
            })?;
            println!("{name}");
        }
        TaskCmd::Delete { id } => {
            books.change(|_, book| Ok((goals::delete_task(book, id)?, ())))?;
            // Once the book no longer holds it, as archiving does: cut short, a file stays unused.
            books.remove_file(&goals::detail_file(id))?;
        }
    }
    Ok(())
}

/// Changes the task and its detail under the books' lock, recording the caller's session, then
/// makes done the asks about it once the user has nothing more to do on it. `change` gets the
/// caller's name, when it has one.
fn change_task(
    books: &Books,
    id: u64,
    caller: Option<&Caller>,
    change: impl FnOnce(
        Goals,
        TaskDetail,
        &Actor,
        Option<String>,
    ) -> Result<(Goals, TaskDetail), BookError>,
) -> Result<(), CliError> {
    let settle = books.change(|books, book: Goals| {
        let was =
            book.task(id).cloned().ok_or_else(|| BookError::not_found(format!("no task T{id}")))?;
        let (by, me) = actor(books, caller)?;
        let detail = goals::detail(books, &book, id)?;
        let (mut book, detail) = change(book, detail, &by, me)?;
        let detail = touched(books, detail, caller)?;
        goals::save_detail(books, &mut book, id, &detail)?;
        let now = book.task(id).expect("still there");
        let user_done = was.owner.as_deref() == Some(goals::USER) && now.owner != was.owner;
        let settle = (now.state.ended() && !was.state.ended()) || user_done;
        Ok((book, settle))
    })?;
    if settle && asks_about(books, id)? {
        books.change(|_, book: Messages| {
            Ok((messages::settle_asks(book.clone(), id).unwrap_or(book), ()))
        })?;
    }
    Ok(())
}

/// Whether an ask about the task waits for the user.
fn asks_about(books: &Books, id: u64) -> Result<bool, BookError> {
    let book = books.read::<Messages>()?;
    Ok(book.messages.iter().any(|m| m.task == Some(id) && m.kind == Kind::Ask))
}

/// Who acts: the caller's name, its runtime's when it has none, or the user outside any agent;
/// and the caller's name, when it has one.
fn actor(books: &Books, caller: Option<&Caller>) -> Result<(Actor, Option<String>), BookError> {
    let Some(caller) = caller else { return Ok((Actor::user(), None)) };
    let role = books.read::<Roles>()?.of(caller.agent, &caller.session).map(|r| r.name.clone());
    let by = Actor {
        by: role.clone().unwrap_or_else(|| caller.agent.as_str().to_owned()),
        session: Some(caller.session.clone()),
    };
    Ok((by, role))
}

/// The detail with the caller's session recorded, with its role then.
fn touched(
    books: &Books,
    detail: TaskDetail,
    caller: Option<&Caller>,
) -> Result<TaskDetail, BookError> {
    let Some(caller) = caller else { return Ok(detail) };
    let s = roles::session_of(caller, now_ms());
    let role = books.read::<Roles>()?.of(caller.agent, &caller.session).map(|r| r.name.clone());
    let session = TaskSession {
        role,
        agent: s.agent,
        id: s.id,
        home: s.home,
        path: s.path,
        dir: s.dir,
        at: s.at,
        extra: s.extra,
    };
    Ok(goals::touch(detail, session))
}
