//! The books agents keep on this machine, in `~/.isbell`: their messages to the user, their roles,
//! and the user's goals and tasks. Agents write them through `isbell message|role|goal|task`;
//! readers only read them.
//!
//! A command reads a book whole, changes it with a pure function, checks the result and replaces
//! the file, all under one lock, so that agents writing at once never lose each other's changes. A
//! reader needs no lock: a book is replaced by a rename, so it reads the old file or the new one.

pub mod archive;
pub mod caller;
#[cfg(test)]
mod compat;
pub mod goals;
pub mod live;
pub mod messages;
pub mod project;
pub mod roles;

use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::Private;

/// How long a command waits for another to finish with the books before it gives up.
const LOCK_WAIT: Duration = Duration::from_secs(5);
const LOCK_RETRY: Duration = Duration::from_millis(20);

/// One of the books: its file, an empty book for before the file is there, and what must hold.
pub trait Book: Serialize + DeserializeOwned + Default {
    const FILE: &'static str;
    fn check(&self) -> Result<(), BookError>;

    /// What has to be written before the book itself, under the same lock: files the book was
    /// read with but no longer holds, as the details of a book of an older version.
    fn before_write(&self, _books: &Books) -> Result<(), BookError> {
        Ok(())
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct BookError {
    pub code: &'static str,
    pub message: String,
}

impl BookError {
    /// A change the book's rules refuse, or input that does not hold their forms.
    pub fn invalid(message: impl Into<String>) -> Self {
        Self { code: "invalid", message: message.into() }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self { code: "not_found", message: message.into() }
    }

    fn io(path: &Path, err: std::io::Error) -> Self {
        Self { code: "io", message: format!("{}: {err}", path.display()) }
    }
}

/// The fields of an object of the books that this isbell does not know: a newer one wrote them
/// before this machine went back to this one. They are kept and written back as they are, for the
/// newer one to find. Only fields can be new to an isbell: a value it does not know, as a state or
/// a version, still leaves the file unreadable, so a release has to read one before another
/// writes it.
pub type Extra = BTreeMap<String, Value>;

/// The file format's version: a book of another one is refused, not guessed at.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(try_from = "u8", into = "u8")]
pub struct Version;

impl TryFrom<u8> for Version {
    type Error = String;
    fn try_from(v: u8) -> Result<Self, String> {
        if v == 1 { Ok(Version) } else { Err(format!("version {v} is not one isbell knows")) }
    }
}

impl From<Version> for u8 {
    fn from(_: Version) -> u8 {
        1
    }
}

/// The directory of the books.
pub struct Books {
    dir: PathBuf,
}

impl Books {
    /// `~/.isbell`, where the books of this machine are.
    pub fn home() -> Result<Self, BookError> {
        std::env::home_dir()
            .map(|home| Self::at(home.join(".isbell")))
            .ok_or_else(|| BookError::invalid("cannot find the home directory"))
    }

    pub fn at(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// Where book `B` is kept.
    pub fn path<B: Book>(&self) -> PathBuf {
        self.dir.join(B::FILE)
    }

    /// The book as it is; empty before its file is there.
    pub fn read<B: Book>(&self) -> Result<B, BookError> {
        let path = self.path::<B>();
        let data = match fs::read(&path) {
            Ok(data) => data,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(B::default()),
            Err(err) => return Err(BookError::io(&path, err)),
        };
        let unreadable = |message: String| BookError {
            code: "unreadable",
            message: format!("{}: {message}", path.display()),
        };
        let book: B = serde_json::from_slice(&data).map_err(|err| unreadable(err.to_string()))?;
        book.check().map_err(|err| unreadable(err.message))?;
        Ok(book)
    }

    /// Changes the book: `change` gets it as it is and gives it back changed, with what to answer.
    /// The book is written only when the change is accepted and the result holds; other books
    /// read inside `change` are read under the same lock.
    pub fn change<B: Book, R>(
        &self,
        change: impl FnOnce(&Self, B) -> Result<(B, R), BookError>,
    ) -> Result<R, BookError> {
        let _lock = self.lock(LOCK_WAIT)?;
        let (next, answer) = change(self, self.read::<B>()?)?;
        self.put(&next)?;
        Ok(answer)
    }

    /// Writes another book inside `change`, under its lock: checked, after what it writes first.
    pub fn put<B: Book>(&self, book: &B) -> Result<(), BookError> {
        book.check()?;
        book.before_write(self)?;
        self.write(B::FILE, book)
    }

    /// A file of the books other than a book, as `tasks/T1.json`; none before it is there.
    pub fn read_file<T: DeserializeOwned>(&self, file: &str) -> Result<Option<T>, BookError> {
        let path = self.dir.join(file);
        let data = match fs::read(&path) {
            Ok(data) => data,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(BookError::io(&path, err)),
        };
        serde_json::from_slice(&data).map(Some).map_err(|err| BookError {
            code: "unreadable",
            message: format!("{}: {err}", path.display()),
        })
    }

    /// Writes a file of the books other than a book; only inside `change`, under its lock.
    pub fn put_file(&self, file: &str, value: &impl Serialize) -> Result<(), BookError> {
        self.write(file, value)
    }

    /// Takes out a file of the books; one not there is no error. Only inside `change`.
    pub fn remove_file(&self, file: &str) -> Result<(), BookError> {
        let path = self.dir.join(file);
        match fs::remove_file(&path) {
            Err(err) if err.kind() != ErrorKind::NotFound => Err(BookError::io(&path, err)),
            _ => Ok(()),
        }
    }

    /// The names of the files in a folder of the books, sorted; none before it is there.
    pub fn list_files(&self, folder: &str) -> Result<Vec<String>, BookError> {
        let path = self.dir.join(folder);
        let entries = match fs::read_dir(&path) {
            Ok(entries) => entries,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(err) => return Err(BookError::io(&path, err)),
        };
        let mut names: Vec<_> = entries
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| !n.starts_with('.'))
            .collect();
        names.sort();
        Ok(names)
    }

    /// The lock every change takes; it is let go when dropped, or by the kernel when the process
    /// ends, so a command that dies never leaves the books locked.
    fn lock(&self, wait: Duration) -> Result<File, BookError> {
        self.ensure_dir()?;
        let path = self.dir.join(".book.lock");
        let file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .private()
            .open(&path)
            .map_err(|err| BookError::io(&path, err))?;
        let deadline = Instant::now() + wait;
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(file),
                Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                    std::thread::sleep(LOCK_RETRY)
                }
                Err(TryLockError::WouldBlock) => {
                    return Err(BookError {
                        code: "book_busy",
                        message: format!(
                            "another command held {} for {}s: try again",
                            path.display(),
                            wait.as_secs()
                        ),
                    });
                }
                Err(TryLockError::Error(err)) => return Err(BookError::io(&path, err)),
            }
        }
    }

    /// Replaces the file whole: a reader sees the old one or the new one, never a part.
    fn write(&self, file: &str, book: &impl Serialize) -> Result<(), BookError> {
        let path = self.dir.join(file);
        let dir = path.parent().unwrap_or(&self.dir);
        if dir != self.dir {
            fs::DirBuilder::new()
                .recursive(true)
                .private()
                .create(dir)
                .map_err(|err| BookError::io(dir, err))?;
        }
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let tmp = dir.join(format!(".{name}.{}", std::process::id()));
        let data = serde_json::to_vec_pretty(book).expect("books serialize");
        let written = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .private()
            .open(&tmp)
            .and_then(|mut f| f.write_all(&data).and_then(|()| f.sync_all()))
            .and_then(|()| fs::rename(&tmp, &path));
        written.map_err(|err| {
            match fs::remove_file(&tmp) {
                Err(left) if left.kind() != ErrorKind::NotFound => {
                    tracing::warn!(%left, path = %tmp.display(), "cannot remove a book's temporary file")
                }
                _ => {}
            }
            BookError::io(&path, err)
        })
    }

    fn ensure_dir(&self) -> Result<(), BookError> {
        fs::DirBuilder::new()
            .recursive(true)
            .private()
            .create(&self.dir)
            .map_err(|err| BookError::io(&self.dir, err))
    }
}

/// One line of 1 to `limit` bytes, not blank.
pub fn is_line(s: &str, limit: usize) -> bool {
    !s.trim().is_empty() && !s.contains(['\r', '\n']) && s.len() <= limit
}

pub const MAX_CHOICES: usize = 6;
pub const MAX_CHOICE_LABEL: usize = 120;
pub const MAX_CHOICE_PROMPT: usize = 2048;

/// One next-step option offered on a task or a standalone message.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct Choice {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// At most `MAX_CHOICES` unique non-blank single-line labels, each with an optional prompt.
pub fn check_choices(choices: &[Choice]) -> Result<(), String> {
    if choices.len() > MAX_CHOICES {
        return Err(format!("at most {MAX_CHOICES} choices"));
    }
    let mut seen = std::collections::HashSet::new();
    for c in choices {
        if !is_line(&c.label, MAX_CHOICE_LABEL) {
            return Err(format!(
                "each choice label must be one line of 1 to {MAX_CHOICE_LABEL} bytes"
            ));
        }
        if !seen.insert(c.label.trim()) {
            return Err(format!("duplicate choice label {:?}", c.label.trim()));
        }
        if let Some(prompt) = &c.prompt
            && (prompt.trim().is_empty() || prompt.len() > MAX_CHOICE_PROMPT)
        {
            return Err(format!("each choice prompt must have 1 to {MAX_CHOICE_PROMPT} bytes"));
        }
    }
    Ok(())
}

/// What a link names: `file:<absolute path>` or `project:<absolute path>`, the root of a project;
/// for messages also `session:<agent>:<id>`.
pub fn check_link(link: &str, session: bool) -> Result<(), BookError> {
    let absolute = |p: &str| Path::new(p).is_absolute();
    let ok = match link.split_once(':') {
        Some(("file" | "project", path)) => absolute(path),
        Some(("session", rest)) if session => rest
            .split_once(':')
            .is_some_and(|(agent, id)| caller::Agent::parse(agent).is_some() && !id.is_empty()),
        _ => false,
    };
    if ok {
        Ok(())
    } else if session {
        Err(BookError::invalid(format!(
            "link {link:?} is none of session:<agent>:<id>, file:<absolute path> or project:<absolute path>"
        )))
    } else {
        Err(BookError::invalid(format!(
            "link {link:?} is neither file:<absolute path> nor project:<absolute path>"
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Default, Serialize, Deserialize)]
    struct Tally {
        version: Version,
        items: Vec<u32>,
    }

    impl Book for Tally {
        const FILE: &'static str = "tally.json";
        fn check(&self) -> Result<(), BookError> {
            if self.items.contains(&0) { Err(BookError::invalid("no zeros")) } else { Ok(()) }
        }
    }

    fn add(books: &Books, n: u32) -> Result<(), BookError> {
        books.change(|_, mut t: Tally| {
            t.items.push(n);
            Ok((t, ()))
        })
    }

    #[test]
    fn a_change_replaces_the_book_and_one_that_breaks_it_is_not_written() {
        let dir = tempfile::tempdir().unwrap();
        let books = Books::at(dir.path().to_path_buf());
        add(&books, 1).unwrap();
        assert_eq!(add(&books, 0).unwrap_err().code, "invalid");
        assert_eq!(books.read::<Tally>().unwrap().items, [1]);
    }

    #[test]
    fn a_book_that_cannot_be_read_is_left_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let books = Books::at(dir.path().to_path_buf());
        fs::write(dir.path().join("tally.json"), r#"{"version":2,"items":[]}"#).unwrap();
        assert_eq!(add(&books, 1).unwrap_err().code, "unreadable");
        let kept = fs::read_to_string(dir.path().join("tally.json")).unwrap();
        assert_eq!(kept, r#"{"version":2,"items":[]}"#);
    }

    #[test]
    fn changes_at_once_all_stay() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        let writers: Vec<_> = (1..=8)
            .map(|n| {
                let path = path.clone();
                std::thread::spawn(move || add(&Books::at(path), n))
            })
            .collect();
        writers.into_iter().for_each(|w| w.join().unwrap().unwrap());
        let mut items = Books::at(path).read::<Tally>().unwrap().items;
        items.sort();
        assert_eq!(items, (1..=8).collect::<Vec<_>>());
    }

    #[test]
    fn a_lock_held_too_long_is_busy() {
        let dir = tempfile::tempdir().unwrap();
        let books = Books::at(dir.path().to_path_buf());
        let _held = books.lock(LOCK_WAIT).unwrap();
        // flock locks belong to the open file, so a second open in this process waits too.
        let err = books.lock(Duration::from_millis(100)).unwrap_err();
        assert_eq!(err.code, "book_busy");
    }

    #[test]
    fn links_name_sessions_only_where_asked() {
        assert!(check_link("file:/a/b.md", false).is_ok());
        assert!(check_link("project:/a", false).is_ok());
        assert!(check_link("file:b.md", false).is_err());
        assert!(check_link("session:claude:1f2e", false).is_err());
        assert!(check_link("session:claude:1f2e", true).is_ok());
        assert!(check_link("session:emacs:1f2e", true).is_err());
    }

    #[test]
    fn choices_hold_their_bounds_and_uniqueness() {
        let choice = |label: &str, prompt: Option<&str>| Choice {
            label: label.into(),
            prompt: prompt.map(Into::into),
            extra: Extra::new(),
        };
        assert!(check_choices(&[]).is_ok());
        assert!(check_choices(&[choice("Run tests", Some("Run vitest"))]).is_ok());
        assert!(check_choices(&[choice("", None)]).is_err());
        assert!(check_choices(&[choice("a\nb", None)]).is_err());
        assert!(check_choices(&[choice("a", Some("   "))]).is_err());
        assert!(check_choices(&[choice("Same", None), choice(" Same ", None)]).is_err());
        let too_many: Vec<_> = (0..=MAX_CHOICES).map(|i| choice(&format!("c{i}"), None)).collect();
        assert!(check_choices(&too_many).is_err());
    }
}
