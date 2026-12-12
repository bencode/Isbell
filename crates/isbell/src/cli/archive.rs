//! `isbell archive …`: goals and tasks put away once ended (`~/.isbell/archive/`), one file each
//! archiving. `goal archive` and `task archive` put them away; this lists and restores them.

use chrono::Local;
use clap::Subcommand;
use serde::Serialize;

use super::Ctx;
use super::output::CliError;
use crate::book::archive::{self, Archive};
use crate::book::goals::Goals;
use crate::book::{BookError, Books};
use crate::now_ms;

#[derive(Subcommand)]
pub enum ArchiveCmd {
    /// The archives as JSON, the oldest first: each one's name, when, and the goals and tasks in it.
    List,
    /// Move an archive's goals and tasks back, with their details, and take the archive out.
    Restore { name: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Listed {
    name: String,
    archived_at: u64,
    goals: Vec<Item>,
    tasks: Vec<Item>,
}

#[derive(Serialize)]
struct Item {
    id: u64,
    title: String,
}

impl Listed {
    fn of(name: String, a: Archive) -> Self {
        Listed {
            name,
            archived_at: a.archived_at,
            goals: a.goals.into_iter().map(|g| Item { id: g.id, title: g.title }).collect(),
            tasks: a
                .tasks
                .into_iter()
                .map(|t| Item { id: t.task.id, title: t.task.title })
                .collect(),
        }
    }
}

pub fn run(ctx: &Ctx, cmd: ArchiveCmd) -> Result<(), CliError> {
    let books = Books::home()?;
    match cmd {
        ArchiveCmd::List => {
            let all: Vec<_> =
                archive::list(&books)?.into_iter().map(|(n, a)| Listed::of(n, a)).collect();
            ctx.out.json(&all);
        }
        ArchiveCmd::Restore { name } => {
            books.change(|books, book: Goals| Ok((archive::restore(books, book, &name)?, ())))?;
            // Once the book holds them again; cut short before, the file stays to be taken out.
            books.remove_file(&format!("{}/{name}", archive::DIR))?;
        }
    }
    Ok(())
}

/// Archives what `pick` takes from the book, goal ids and task ids, and gives the archive's name.
/// The archive is written before the book; the details of its tasks are taken out after.
pub(super) fn put_away(
    books: &Books,
    pick: impl FnOnce(&Goals) -> Result<(Vec<u64>, Vec<u64>), BookError>,
) -> Result<String, CliError> {
    let date = Local::now().format("%Y-%m-%d").to_string();
    let (name, gone) = books.change(|books, book: Goals| {
        let (goal_ids, task_ids) = pick(&book)?;
        let (book, name, gone) =
            archive::archive(books, book, &goal_ids, &task_ids, now_ms(), &date)?;
        Ok((book, (name, gone)))
    })?;
    for file in gone {
        books.remove_file(&file)?;
    }
    Ok(name)
}
