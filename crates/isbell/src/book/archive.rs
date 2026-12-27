//! Goals and tasks put away once ended: each archiving moves them, with their details, out of
//! `goals.json` and `tasks/` into one file of `archive/`, as `archive/2026-12-11-G4.json`, and a
//! restore moves them back. Being archived is no state: a task stays done or dropped. Ids are
//! never given again, archived or not.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use super::goals::{self, Goal, Goals, Task, TaskDetail};
use super::{Book, BookError, Books, Extra, Version};

pub const DIR: &str = "archive";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Archive {
    pub version: Version,
    pub archived_at: u64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub goals: Vec<Goal>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tasks: Vec<Archived>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Archived {
    pub task: Task,
    #[serde(default)]
    pub detail: TaskDetail,
    #[serde(flatten)]
    pub extra: Extra,
}

impl Archive {
    fn ids(&self) -> (BTreeSet<u64>, BTreeSet<u64>) {
        (self.goals.iter().map(|g| g.id).collect(), self.tasks.iter().map(|a| a.task.id).collect())
    }
}

/// What archiving the goal takes: it, the goals under it and all their tasks, every one ended.
pub fn goal_part(book: &Goals, id: u64) -> Result<(Vec<u64>, Vec<u64>), BookError> {
    book.goal(id).ok_or_else(|| BookError::not_found(format!("no goal G{id}")))?;
    let goals = book.subtree(id);
    if let Some(g) = goals.iter().filter_map(|g| book.goal(*g)).find(|g| g.ended_at.is_none()) {
        return Err(BookError::invalid(format!("goal G{} is open: end it first", g.id)));
    }
    let tasks: Vec<_> = book.tasks.iter().filter(|t| goals.contains(&t.goal)).collect();
    if let Some(t) = tasks.iter().find(|t| !t.state.ended()) {
        return Err(BookError::invalid(format!("task T{} is not ended: end it first", t.id)));
    }
    Ok((goals, tasks.iter().map(|t| t.id).collect()))
}

/// What archiving the tasks takes: each there and ended.
pub fn tasks_part(book: &Goals, ids: &[u64]) -> Result<Vec<u64>, BookError> {
    for id in ids {
        let t = book.task(*id).ok_or_else(|| BookError::not_found(format!("no task T{id}")))?;
        if !t.state.ended() {
            return Err(BookError::invalid(format!("task T{id} is not ended: end it first")));
        }
    }
    let mut ids = ids.to_vec();
    ids.sort();
    ids.dedup();
    Ok(ids)
}

/// Archives the goals and tasks, inside `Books::change`: writes the archive first, and gives the
/// book without them, the archive's name and the detail files to take out once the book is
/// written. Run again after being cut short, it writes the same archive again.
pub fn archive(
    books: &Books,
    book: Goals,
    goals: &[u64],
    tasks: &[u64],
    now: u64,
    date: &str,
) -> Result<(Goals, String, Vec<String>), BookError> {
    let archived = tasks
        .iter()
        .map(|id| {
            let task = book.task(*id).cloned().expect("archived tasks are in the book");
            Ok(Archived { task, detail: goals::detail(books, &book, *id)?, extra: Extra::new() })
        })
        .collect::<Result<Vec<_>, BookError>>()?;
    let archive = Archive {
        version: Version,
        archived_at: now,
        goals: goals.iter().filter_map(|id| book.goal(*id).cloned()).collect(),
        tasks: archived,
        extra: Extra::new(),
    };
    let ids = archive.ids();
    let name = match list(books)?.into_iter().find(|(_, a)| a.ids() == ids) {
        Some((name, _)) => name,
        None => free_name(books, date, goals, tasks)?,
    };
    books.put_file(&format!("{DIR}/{name}"), &archive)?;
    let mut next = book;
    next.goals.retain(|g| !goals.contains(&g.id));
    next.tasks.retain(|t| !tasks.contains(&t.id));
    next.check()?;
    Ok((next, name, tasks.iter().map(|id| goals::detail_file(*id)).collect()))
}

/// Restores an archive, inside `Books::change`: writes the details first, and gives the book with
/// the goals and tasks back. Its file is to be taken out once the book is written, and with it the
/// `Extra` of the archive itself: only the goals', the tasks' and their details' come back.
pub fn restore(books: &Books, book: Goals, name: &str) -> Result<Goals, BookError> {
    let archive = read(books, name)?;
    let mut next = book;
    for g in &archive.goals {
        if next.goal(g.id).is_some() {
            return Err(BookError::invalid(format!("goal G{} is not archived", g.id)));
        }
    }
    for a in &archive.tasks {
        if next.task(a.task.id).is_some() {
            return Err(BookError::invalid(format!("task T{} is not archived", a.task.id)));
        }
    }
    next.goals.extend(archive.goals.iter().cloned());
    next.tasks.extend(archive.tasks.iter().map(|a| a.task.clone()));
    next.check().map_err(|e| BookError {
        code: e.code,
        message: format!("{name} cannot come back: {}", e.message),
    })?;
    for a in &archive.tasks {
        goals::save_detail(books, &mut next, a.task.id, &a.detail)?;
    }
    Ok(next)
}

/// The archives, by name, the oldest first.
pub fn list(books: &Books) -> Result<Vec<(String, Archive)>, BookError> {
    let mut all = books
        .list_files(DIR)?
        .into_iter()
        .filter(|n| n.ends_with(".json"))
        .map(|n| read(books, &n).map(|a| (n, a)))
        .collect::<Result<Vec<_>, BookError>>()?;
    all.sort_by_key(|(_, a)| a.archived_at);
    Ok(all)
}

/// The archive of that name in `archive/`.
pub fn read(books: &Books, name: &str) -> Result<Archive, BookError> {
    if name.contains(['/', '\\']) || name.starts_with('.') {
        return Err(BookError::invalid(format!("{name:?} is not the name of an archive")));
    }
    books
        .read_file(&format!("{DIR}/{name}"))?
        .ok_or_else(|| BookError::not_found(format!("no archive {name}")))
}

/// The archive holding the task, with its name.
pub fn find_task(books: &Books, id: u64) -> Result<Option<(String, Archive)>, BookError> {
    Ok(list(books)?.into_iter().find(|(_, a)| a.tasks.iter().any(|t| t.task.id == id)))
}

/// A name for a new archive, as `2026-12-11-G4.json` or `2026-12-11-T8-T9.json`, not taken.
fn free_name(books: &Books, date: &str, goals: &[u64], tasks: &[u64]) -> Result<String, BookError> {
    let what = match (goals.first(), tasks) {
        (Some(g), _) => format!("G{g}"),
        (None, [t]) => format!("T{t}"),
        (None, [first, .., last]) => format!("T{first}-T{last}"),
        (None, []) => return Err(BookError::invalid("nothing to archive")),
    };
    let taken = books.list_files(DIR)?;
    let name =
        (1..)
            .map(|n| {
                if n == 1 {
                    format!("{date}-{what}.json")
                } else {
                    format!("{date}-{what}-{n}.json")
                }
            })
            .find(|n| !taken.contains(n))
            .expect("a free name");
    Ok(name)
}

impl Archive {
    /// The goals of the archive and those above them still in the book, for a task's chain.
    pub fn chain<'a>(&'a self, book: &'a Goals, goal: u64) -> Vec<&'a Goal> {
        let find = |id: u64| self.goals.iter().find(|g| g.id == id).or_else(|| book.goal(id));
        let mut chain: Vec<_> = std::iter::successors(find(goal), |g| find(g.parent?))
            .take(self.goals.len() + book.goals.len() + 1)
            .collect();
        chain.reverse();
        chain
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::goals::{Actor, GoalState, TaskChange, TaskState};

    fn books() -> (tempfile::TempDir, Books) {
        let dir = tempfile::tempdir().unwrap();
        let books = Books::at(dir.path().to_path_buf());
        (dir, books)
    }

    fn goal(title: &str) -> Goal {
        Goal {
            id: 0,
            parent: None,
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

    fn task(goal: u64) -> Task {
        Task {
            id: 0,
            goal,
            title: "t".into(),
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

    /// G1 done with T1 done, its detail written; the book written.
    fn ended(books: &Books) {
        books
            .change(|books, book: Goals| {
                let (book, g) = goals::add_goal(book, goal("G"), 1)?;
                let by = Actor::user();
                let (book, d, t) = goals::add_task(book, task(g), TaskDetail::default(), &by, 1)?;
                let done = TaskChange { state: Some(TaskState::Done), ..TaskChange::default() };
                let (mut book, d) = goals::update_task(book, d, t, done, &by, 2)?;
                goals::save_detail(books, &mut book, t, &d)?;
                let ended = goals::GoalChange {
                    state: Some(GoalState::Done),
                    ..goals::GoalChange::default()
                };
                Ok((goals::update_goal(book, g, ended, 3)?, ()))
            })
            .unwrap();
    }

    fn archive_g1(books: &Books) -> (String, Vec<String>) {
        books
            .change(|books, book: Goals| {
                let (gs, ts) = goal_part(&book, 1)?;
                let (book, name, gone) = archive(books, book, &gs, &ts, 4, "2026-12-11")?;
                Ok((book, (name, gone)))
            })
            .unwrap()
    }

    #[test]
    fn a_goal_goes_to_the_archive_with_its_tasks_and_comes_back() {
        let (dir, books) = books();
        ended(&books);
        let (name, gone) = archive_g1(&books);
        gone.iter().for_each(|f| books.remove_file(f).unwrap());
        assert_eq!(name, "2026-12-11-G1.json");
        let book = books.read::<Goals>().unwrap();
        assert!(book.goals.is_empty() && book.tasks.is_empty());
        assert!(!dir.path().join("tasks/T1.json").exists());
        let (_, a) = find_task(&books, 1).unwrap().unwrap();
        assert_eq!(a.tasks[0].detail.activity.len(), 2, "created, then done");

        books.change(|books, book: Goals| Ok((restore(books, book, &name)?, ()))).unwrap();
        let book = books.read::<Goals>().unwrap();
        assert_eq!((book.goals.len(), book.tasks.len()), (1, 1));
        assert!(dir.path().join("tasks/T1.json").exists());
    }

    #[test]
    fn only_what_ended_is_archived() {
        let (_dir, books) = books();
        books
            .change(|_, book: Goals| {
                let (book, g) = goals::add_goal(book, goal("G"), 1)?;
                let (book, _, _) =
                    goals::add_task(book, task(g), TaskDetail::default(), &Actor::user(), 1)?;
                Ok((book, ()))
            })
            .unwrap();
        let book = books.read::<Goals>().unwrap();
        assert!(goal_part(&book, 1).is_err());
        assert!(tasks_part(&book, &[1]).is_err());
    }

    #[test]
    fn archiving_again_after_being_cut_short_writes_the_same_archive() {
        let (_dir, books) = books();
        ended(&books);
        // Cut short: the archive written, the book not.
        let book = books.read::<Goals>().unwrap();
        let (gs, ts) = goal_part(&book, 1).unwrap();
        archive(&books, book, &gs, &ts, 4, "2026-12-11").unwrap();
        let (name, _) = archive_g1(&books);
        assert_eq!(name, "2026-12-11-G1.json");
        assert_eq!(list(&books).unwrap().len(), 1);
    }
}
