//! What the books keep across versions: every file, read and written back, holds what it held, the
//! fields this isbell does not know included. How the last release reads what this one writes:
//! `tests/book_compat.sh`.

use std::fmt::Debug;
use std::path::PathBuf;

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use super::archive::{self, Archive};
use super::caller::Agent;
use super::goals::{
    self, Actor, GoalChange, Goals, TaskChange, TaskDetail, TaskState, detail, detail_file,
};
use super::messages::{self, Draft, Kind, Messages, Reply, Update};
use super::roles::{self, Roles, Session};
use super::{Book, Books, Extra};

/// The books as files hold them, with every field there is: a new one is added here.
fn goals() -> Value {
    json!({
        "version": 2, "lastGoal": 3, "lastTask": 6,
        "goals": [
            {"id": 1, "title": "Ship", "outcome": "Shipped", "state": "open", "text": "Why",
             "link": "project:/w", "due": "2026-11-28", "period": "2026-W48", "createdAt": 1},
            {"id": 2, "parent": 1, "title": "Try", "outcome": "Tried", "state": "done",
             "createdAt": 2, "endedAt": 3},
        ],
        "tasks": [
            {"id": 1, "goal": 1, "title": "Build", "state": "doing", "project": "/w",
             "owner": "Ada", "priority": "P0", "due": "2026-11-28", "createdAt": 1, "startedAt": 2,
             "choices": [{"label": "Go", "prompt": "Go on"}, {"label": "Stop"}]},
            {"id": 2, "goal": 1, "title": "Later", "state": "backlog", "createdAt": 1},
            {"id": 3, "goal": 1, "title": "Next", "state": "todo", "owner": "@user",
             "priority": "P1", "createdAt": 1},
            {"id": 4, "goal": 1, "title": "Look", "state": "review", "createdAt": 1, "startedAt": 2},
            {"id": 5, "goal": 2, "title": "Over", "state": "done", "createdAt": 1, "startedAt": 2,
             "endedAt": 3},
            {"id": 6, "goal": 2, "title": "Not so", "state": "dropped", "createdAt": 1, "endedAt": 3},
        ],
    })
}

fn task_session() -> Value {
    json!({"role": "Ada", "agent": "pi", "id": "s", "home": "/h", "path": "/h/s.jsonl", "dir": "/w",
           "at": 1})
}

fn task_detail() -> Value {
    json!({
        "outcome": "Built", "text": "How", "link": "file:/w/a.md",
        "activity": [
            {"at": 1, "by": "@user", "kind": "created"},
            {"at": 2, "by": "Ada", "session": "s", "kind": "state", "from": "todo", "to": "doing"},
            {"at": 3, "by": "Ada", "kind": "owner", "from": "Bob", "to": "Ada"},
            {"at": 4, "by": "Ada", "kind": "owner"},
            {"at": 5, "by": "Ada", "kind": "change", "field": "title", "from": "Make", "to": "Build"},
            {"at": 6, "by": "Ada", "kind": "change", "field": "due"},
            {"at": 7, "by": "Ada", "session": "s", "kind": "note", "text": "Half way"},
        ],
        "sessions": [task_session(), {"agent": "claude", "id": "t", "dir": "/w", "at": 2}],
    })
}

fn archived() -> Value {
    let book = goals();
    json!({
        "version": 1, "archivedAt": 9,
        "goals": [book["goals"][1]],
        "tasks": [{"task": book["tasks"][4], "detail": task_detail()}],
    })
}

fn messages() -> Value {
    json!({
        "version": 1, "last": 4,
        "messages": [
            {"id": 4, "time": 4, "kind": "ask", "title": "Merge?", "text": "It is ready",
             "link": "session:claude:s",
             "from": {"agent": "claude", "session": "s", "pane": "w1:p1", "role": "Ada", "dir": "/w"},
             "replies": [{"time": 5, "text": "Yes", "role": "Ada"}, {"time": 6, "text": "Done"}],
             "choices": [{"label": "Merge", "prompt": "Merge it"}, {"label": "Wait"}]},
            {"id": 3, "time": 3, "kind": "warn", "title": "Failed", "task": 1,
             "from": {"agent": "codex", "session": "u", "dir": "/w"}},
            {"id": 2, "time": 2, "kind": "done", "text": "Released"},
            {"id": 1, "time": 1, "kind": "info", "title": "Hi"},
        ],
    })
}

fn roles() -> Value {
    json!({
        "version": 1,
        "roles": [{"id": 1, "name": "Ada", "open": true}, {"id": 2, "name": "Bob", "lead": 1}],
        "sessions": [
            {"role": 1, "agent": "pi", "id": "s", "home": "/h", "path": "/h/s.jsonl", "dir": "/w",
             "at": 1},
            {"role": 2, "agent": "agy", "id": "t", "dir": "/w", "at": 2},
        ],
    })
}

/// The value with a field a newer isbell might add in each object, an activity's aside.
fn from_newer(v: &Value) -> Value {
    match v {
        Value::Object(o) => {
            let mut o: serde_json::Map<_, _> =
                o.iter().map(|(k, v)| (k.clone(), from_newer(v))).collect();
            if !o.contains_key("by") {
                o.insert("later".into(), json!({"a": [1, null, "x"]}));
            }
            Value::Object(o)
        }
        Value::Array(a) => a.iter().map(from_newer).collect(),
        _ => v.clone(),
    }
}

/// `file` read as a `T` and written back holds the same; and when every field in it is `known`,
/// none was taken for one of a newer isbell.
fn kept<T: Serialize + DeserializeOwned + Debug>(what: &str, file: &Value, known: bool) -> T {
    let read: T = serde_json::from_str(&file.to_string()).unwrap_or_else(|e| panic!("{what}: {e}"));
    // Written and read as text, for a field written twice to show.
    let text = serde_json::to_string(&read).unwrap();
    serde_json::from_str::<T>(&text).unwrap_or_else(|e| panic!("{what}, written: {e}"));
    let written: Value = serde_json::from_str(&text).unwrap();
    assert!(written == *file, "{what} does not hold what it held:\n{file:#}\n{written:#}");
    // An `Extra` holding something, as `Debug` prints it.
    let unknown = format!("{read:?}").contains("extra: {\"");
    assert!(!(known && unknown), "{what} has a field that no struct names: {read:?}");
    read
}

fn kept_book<B: Book + Debug>(file: &Value, known: bool) {
    kept::<B>(B::FILE, file, known).check().unwrap();
}

fn all_kept(newer: bool) {
    let as_read = |v: Value| if newer { from_newer(&v) } else { v };
    kept_book::<Goals>(&as_read(goals()), !newer);
    kept_book::<Messages>(&as_read(messages()), !newer);
    kept_book::<Roles>(&as_read(roles()), !newer);
    kept::<TaskDetail>("a task's detail", &as_read(task_detail()), !newer);
    kept::<Archive>("an archive", &as_read(archived()), !newer);
}

/// Fails when a field is renamed in the code and no longer in the files: `Extra` takes the old
/// name, so nothing else would say so.
#[test]
fn every_file_is_written_back_as_it_was_read_and_each_field_is_known() {
    all_kept(false);
}

#[test]
fn a_field_of_a_newer_isbell_is_kept_wherever_it_is() {
    all_kept(true);
}

/// How many objects still hold the field `from_newer` gave them.
fn later(v: &impl Serialize) -> usize {
    serde_json::to_string(v).unwrap().matches(r#""later":"#).count()
}

fn newer<B: Book>(file: Value) -> B {
    serde_json::from_value(from_newer(&file)).unwrap()
}

#[test]
fn the_fields_of_a_newer_isbell_stay_through_changes_to_goals_and_tasks() {
    let book: Goals = newer(goals());
    let d: TaskDetail = serde_json::from_value(from_newer(&task_detail())).unwrap();
    let all = later(&book) + later(&d);
    let me = Actor { by: "Ada".into(), session: Some("s".into()) };

    let change = GoalChange { title: Some("Sail".into()), rank: 1, ..GoalChange::default() };
    let book = goals::update_goal(book, 1, change, 9).unwrap();
    let change = TaskChange { state: Some(TaskState::Review), rank: 2, ..TaskChange::default() };
    let (book, d) = goals::update_task(book, d, 1, change, &me, 9).unwrap();
    let (book, d) = goals::claim(book, d, 1, "Ada", &me, 9).unwrap();
    let d = goals::note(d, "Seen".into(), &me, 9).unwrap();
    let book = goals::rename_owner(book, "Ada", "Eve");
    assert_eq!(later(&book) + later(&d), all);
}

#[test]
fn the_fields_of_a_newer_isbell_stay_through_archiving_and_back() {
    let dir = tempfile::tempdir().unwrap();
    let books = Books::at(dir.path().into());
    let mut book: Goals = newer(goals());
    let d: TaskDetail = serde_json::from_value(from_newer(&task_detail())).unwrap();
    goals::save_detail(&books, &mut book, 5, &d).unwrap();
    let all = later(&book);
    let (book, name, files) =
        archive::archive(&books, book, &[2], &[5, 6], 9, "2026-12-26").unwrap();
    for file in files {
        books.remove_file(&file).unwrap();
    }
    let book = archive::restore(&books, book, &name).unwrap();
    assert_eq!(later(&book), all);
    assert_eq!(detail(&books, &book, 5).unwrap(), d);
}

#[test]
fn the_fields_of_a_newer_isbell_stay_through_changes_to_messages() {
    let book: Messages = newer(messages());
    let all = later(&book);
    let draft = Draft {
        kind: Kind::Info,
        title: Some("New".into()),
        text: None,
        link: None,
        task: None,
        from: None,
        choices: Vec::new(),
    };
    let (book, _) = messages::send(book, draft, 9).unwrap();
    let reply = Reply { time: 9, text: "Seen".into(), role: None, extra: Extra::new() };
    let book = messages::update(book, 4, Update { reply: Some(reply), ..Update::default() });
    assert_eq!(later(&book.unwrap()), all);
}

#[test]
fn the_fields_of_a_newer_isbell_stay_as_a_session_moves_to_another_role() {
    let mut file = roles();
    let more = json!({"role": 2, "agent": "claude", "id": "u", "dir": "/w", "at": 3});
    file["sessions"].as_array_mut().unwrap().push(more);
    let book: Roles = newer(file);
    let all = later(&book);
    let session = Session {
        role: 0,
        agent: Agent::Claude,
        id: "u".into(),
        home: None,
        path: None,
        dir: "/w".into(),
        at: 9,
        extra: Extra::new(),
    };
    let book = roles::take(book, "Ada", session, &[]).unwrap();
    let ada = book.named("Ada").unwrap().id;
    let book = roles::set_lead(book, ada, None).unwrap();
    assert_eq!((later(&book), book.memory(ada).len()), (all, 2));
}

/// So nothing that must not be lost may be added to an activity.
#[test]
fn a_field_of_a_newer_isbell_in_an_activity_is_read_past_and_lost() {
    let newer = json!({"activity": [{"at": 1, "by": "Ada", "kind": "created", "later": 1}]});
    let read: TaskDetail = serde_json::from_value(newer).unwrap();
    let written = serde_json::to_value(&read).unwrap();
    assert_eq!(written, json!({"activity": [{"at": 1, "by": "Ada", "kind": "created"}]}));
}

#[test]
fn a_field_that_must_be_there_is_still_missed_when_misspelled() {
    let refused = |file: Value, field: &str| {
        let err = serde_json::from_value::<Goals>(file).unwrap_err().to_string();
        assert!(err.contains(&format!("missing field `{field}`")), "{err}");
    };
    let mut book = goals();
    let goal = book["goals"][0].as_object_mut().unwrap();
    let title = goal.remove("title").unwrap();
    goal.insert("titel".into(), title);
    refused(book, "title");
    let mut book = goals();
    let task = book["tasks"][0].as_object_mut().unwrap();
    let state = task.remove("state").unwrap();
    task.insert("sate".into(), state);
    refused(book, "state");
}

/// Version 1 held each task's detail in the book: written as version 2, the detail is in its file
/// and the fields of a newer isbell are still the task's.
#[test]
fn a_book_of_version_1_keeps_everything_as_version_2() {
    let mut old = from_newer(&json!({
        "version": 1, "lastGoal": 1, "lastTask": 1,
        "goals": [{"id": 1, "title": "Ship", "outcome": "Shipped", "state": "open", "createdAt": 1}],
        "tasks": [{"id": 1, "goal": 1, "title": "Build", "state": "todo", "createdAt": 1,
                   "outcome": "Built", "text": "How", "link": "file:/w/a.md",
                   "sessions": [task_session()]}],
    }));
    let dir = tempfile::tempdir().unwrap();
    let books = Books::at(dir.path().into());
    std::fs::write(books.path::<Goals>(), old.to_string()).unwrap();
    books.change(|_, book: Goals| Ok((book, ()))).unwrap();

    let task = old["tasks"][0].as_object_mut().unwrap();
    let moved: serde_json::Map<_, _> = ["outcome", "text", "link", "sessions"]
        .into_iter()
        .map(|k| (k.to_owned(), task.remove(k).unwrap()))
        .collect();
    old["version"] = json!(2);
    let read = |file: &str| -> Value {
        serde_json::from_slice(&std::fs::read(dir.path().join(file)).unwrap()).unwrap()
    };
    assert_eq!(read(Goals::FILE), old);
    assert_eq!(read(&detail_file(1)), Value::Object(moved));
}

/// Over real books, which hold what no example thinks of:
/// `ISBELL_BOOKS=<a copy of ~/.isbell> cargo test -p isbell --lib real_books -- --ignored`
#[test]
#[ignore = "needs ISBELL_BOOKS, a copy of real books"]
fn real_books_are_written_back_as_they_were_read() {
    let dir = PathBuf::from(std::env::var_os("ISBELL_BOOKS").expect("ISBELL_BOOKS is set"));
    let books = Books::at(dir.clone());
    let read = |file: &str| -> Value {
        serde_json::from_slice(&std::fs::read(dir.join(file)).unwrap()).unwrap()
    };
    kept_book::<Goals>(&read(Goals::FILE), true);
    kept_book::<Messages>(&read(Messages::FILE), true);
    kept_book::<Roles>(&read(Roles::FILE), true);
    let archives = books.list_files("archive").unwrap();
    for name in &archives {
        kept::<Archive>(name, &read(&format!("archive/{name}")), true);
    }
    let details = books.list_files("tasks").unwrap();
    for name in &details {
        kept::<TaskDetail>(name, &read(&format!("tasks/{name}")), true);
    }
    let book = books.read::<Goals>().unwrap();
    for t in &book.tasks {
        detail(&books, &book, t.id).unwrap();
    }
    println!("{} tasks, {} details, {} archives", book.tasks.len(), details.len(), archives.len());
}
