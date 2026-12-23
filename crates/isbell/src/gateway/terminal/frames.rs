//! herdr's terminal session protocol (NDJSON on the child's stdio) and how its frames are coalesced
//! into stream output, as the client's credit allows.

use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use isbell_proto::flow::{Credit, MAX_CHUNK, WINDOW};
use isbell_proto::frame::RpcError;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::Instant;

use crate::gateway::stream::{Input, Output};

const COALESCE_FOR: Duration = Duration::from_millis(50);
const COALESCE_BYTES: usize = 32 * 1024;
/// Output held for a client that granted no credit; a client further behind is too slow to keep.
const BACKLOG: usize = WINDOW as usize;

/// What herdr reports on the session's stdout.
#[derive(Debug, PartialEq)]
pub enum Event {
    Frame {
        bytes: Vec<u8>,
        full: bool,
        cols: u16,
        rows: u16,
    },
    /// Why, when herdr says.
    Closed(Option<String>),
}

/// What a client's input asks of the session.
#[derive(Debug, PartialEq)]
pub enum Command {
    /// One NDJSON line for the session's stdin (observe sessions have none and ignore it).
    Write(Value),
    /// Give control back to herdr and end the session.
    Release,
    /// The client can take `n` more bytes.
    Grant(u64),
    Nothing,
}

pub fn command(input: Input) -> Command {
    match input {
        Input::Bytes(bytes) => {
            Command::Write(json!({"type": "terminal.input", "bytes": BASE64.encode(bytes)}))
        }
        Input::Resize(cols, rows) => {
            Command::Write(json!({"type": "terminal.resize", "cols": cols, "rows": rows}))
        }
        Input::Pointer(body) => match pointer_line(&body) {
            Ok(line) => Command::Write(line),
            Err(err) => {
                tracing::debug!(%err, "ignoring a pointer event");
                Command::Nothing
            }
        },
        Input::Credit(n) => Command::Grant(n),
        Input::Ping | Input::Chunk(_) => Command::Nothing,
        Input::Close => Command::Release,
    }
}

/// A click or a turn of the wheel, at a cell counted from 0. herdr encodes it as the program in the
/// pane asked, or drops a click it did not ask for, or scrolls its own history.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Pointer {
    Mouse {
        action: MouseAction,
        column: u16,
        row: u16,
        #[serde(default)]
        modifiers: u8,
    },
    Scroll {
        direction: Direction,
        lines: u16,
        column: u16,
        row: u16,
        #[serde(default)]
        modifiers: u8,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum MouseAction {
    Down,
    Up,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Direction {
    Up,
    Down,
}

/// herdr's line for a pointer event, as `terminal.mouse` or `terminal.scroll`.
fn pointer_line(body: &[u8]) -> Result<Value, String> {
    let pointer: Pointer = serde_json::from_slice(body).map_err(|err| err.to_string())?;
    Ok(match pointer {
        Pointer::Mouse { action, column, row, modifiers } => {
            let action = match action {
                MouseAction::Down => "down",
                MouseAction::Up => "up",
            };
            json!({"type": "terminal.mouse", "action": action, "button": "left", "column": column, "row": row, "modifiers": modifiers})
        }
        Pointer::Scroll { lines: 0, .. } => return Err("a scroll of no lines".into()),
        Pointer::Scroll { direction, lines, column, row, modifiers } => {
            let direction = match direction {
                Direction::Up => "up",
                Direction::Down => "down",
            };
            json!({"type": "terminal.scroll", "direction": direction, "lines": lines, "column": column, "row": row, "modifiers": modifiers})
        }
    })
}

pub fn release_command() -> Value {
    json!({"type": "terminal.release"})
}

/// One read from the session's stdout: a line, or end of output (the session closed).
pub fn read_event(line: std::io::Result<Option<String>>) -> Result<Event, String> {
    match line {
        Ok(Some(line)) => parse_line(&line),
        Ok(None) => Ok(Event::Closed(None)),
        Err(err) => Err(err.to_string()),
    }
}

pub fn parse_line(line: &str) -> Result<Event, String> {
    #[derive(Deserialize)]
    #[serde(tag = "type")]
    enum Line {
        #[serde(rename = "terminal.frame")]
        Frame {
            bytes: String,
            #[serde(default)]
            full: bool,
            width: u16,
            height: u16,
        },
        #[serde(rename = "terminal.closed")]
        Closed {
            #[serde(default)]
            reason: Option<String>,
        },
    }
    match serde_json::from_str::<Line>(line)
        .map_err(|err| format!("unexpected herdr output: {err}"))?
    {
        Line::Frame { bytes, full, width, height } => Ok(Event::Frame {
            bytes: BASE64.decode(bytes).map_err(|err| format!("bad frame bytes: {err}"))?,
            full,
            cols: width,
            rows: height,
        }),
        Line::Closed { reason } => Ok(Event::Closed(reason)),
    }
}

/// Outputs a frame at once after a quiet spell, as a key's echo is, then coalesces what follows for
/// up to 50ms or 32KiB; in chunks of at most 64KiB, while the client has credit; without it, output
/// waits, up to `BACKLOG`.
#[derive(Default)]
pub struct Coalescer {
    bytes: Vec<u8>,
    full: bool,
    size: (u16, u16),
    /// The size last sent to the client.
    sent_size: Option<(u16, u16)>,
    /// When output last went to the client.
    sent_at: Option<Instant>,
    deadline: Option<Instant>,
    credit: Credit,
}

impl Coalescer {
    /// Adds an event seen at `now`: the output due at once, and whether the stream ended (its end
    /// is the last output).
    pub fn push(self, event: Event, now: Instant) -> (Self, Vec<Output>, bool) {
        match event {
            Event::Frame { bytes, full, cols, rows } => {
                let due = self.sent_at.map_or(now, |at| now.max(at + COALESCE_FOR));
                let mut pending = self.bytes;
                pending.extend(bytes);
                let next = Coalescer {
                    bytes: pending,
                    full: self.full || full,
                    size: (cols, rows),
                    deadline: self.deadline.or(Some(due)),
                    ..self
                };
                let waiting = next.credit.available() == 0;
                if waiting && next.bytes.len() > BACKLOG {
                    let slow = RpcError::new("slow_client", "the client fell too far behind");
                    return (next, vec![Output::End(Some(slow))], true);
                }
                if waiting || next.bytes.len() < COALESCE_BYTES {
                    return (next, Vec::new(), false);
                }
                let (next, output) = next.flush(now);
                (next, output, false)
            }
            Event::Closed(_) => {
                let (next, mut output) = self.flush(now);
                output.push(Output::End(None));
                (next, output, true)
            }
        }
    }

    pub fn grant(self, n: u64) -> Self {
        Coalescer { credit: self.credit.granted(n), ..self }
    }

    /// Pending output, whatever the credit (it spends what there is); a repaint or resize goes out
    /// even with no bytes.
    pub fn flush(self, now: Instant) -> (Self, Vec<Output>) {
        let (cols, rows) = self.size;
        let changed = !self.bytes.is_empty() || self.full || self.sent_size != Some(self.size);
        let chunks: Vec<&[u8]> = match (changed, self.bytes.is_empty()) {
            (false, _) => Vec::new(),
            (true, true) => vec![&[]],
            (true, false) => self.bytes.chunks(MAX_CHUNK).collect(),
        };
        let output: Vec<Output> = chunks
            .into_iter()
            .enumerate()
            .map(|(i, chunk)| Output::Frame {
                body: chunk.to_vec(),
                full: self.full && i == 0,
                cols,
                rows,
            })
            .collect();
        let next = Coalescer {
            size: self.size,
            sent_size: Some(self.size),
            sent_at: if output.is_empty() { self.sent_at } else { Some(now) },
            credit: self.credit.spent(self.bytes.len() as u64),
            ..Coalescer::default()
        };
        (next, output)
    }

    /// When pending output is due; never while the client has no credit for it.
    pub fn deadline(&self) -> Option<Instant> {
        self.deadline.filter(|_| self.credit.available() > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(bytes: Vec<u8>, full: bool, cols: u16) -> Event {
        Event::Frame { bytes, full, cols, rows: 24 }
    }

    fn credited() -> Coalescer {
        Coalescer::default().grant(WINDOW)
    }

    /// (body length, full, cols) of each output frame.
    fn shapes(output: &[Output]) -> Vec<(usize, bool, u16)> {
        output
            .iter()
            .filter_map(|o| match o {
                Output::Frame { body, full, cols, .. } => Some((body.len(), *full, *cols)),
                Output::Chunk(_) | Output::Credit(_) | Output::End(_) => None,
            })
            .collect()
    }

    #[test]
    fn parses_frames_and_close() {
        let line = r#"{"type":"terminal.frame","seq":3,"encoding":"ansi","width":80,"height":24,"full":true,"bytes":"aGk="}"#;
        assert_eq!(parse_line(line), Ok(frame(b"hi".to_vec(), true, 80)));
        assert_eq!(
            parse_line(r#"{"type":"terminal.closed","reason":"exit"}"#),
            Ok(Event::Closed(Some("exit".into())))
        );
        assert_eq!(read_event(Ok(None)), Ok(Event::Closed(None)));
        assert!(parse_line(r#"{"type":"terminal.other"}"#).is_err());
        assert!(
            parse_line(r#"{"type":"terminal.frame","width":1,"height":1,"bytes":"!"}"#).is_err()
        );
    }

    #[test]
    fn a_frame_after_a_quiet_spell_goes_at_once_and_those_behind_it_together() {
        let now = Instant::now();
        let small = || frame(vec![1; 10], false, 80);
        let (out, _, _) = credited().push(small(), now);
        assert_eq!(out.deadline(), Some(now), "nothing was sent just before it");
        let (out, output) = out.flush(now);
        assert_eq!(shapes(&output), [(10, false, 80)]);
        assert_eq!(out.deadline(), None);

        let next = now + COALESCE_FOR;
        let (out, output, _) = out.push(small(), now + COALESCE_FOR / 4);
        assert!(output.is_empty());
        assert_eq!(out.deadline(), Some(next));
        let (out, output, _) = out.push(small(), now + COALESCE_FOR / 2);
        assert!(output.is_empty());
        assert_eq!(out.deadline(), Some(next), "a later frame does not put it off");
        let (out, output) = out.flush(next);
        assert_eq!(shapes(&output), [(20, false, 80)]);

        let later = next + COALESCE_FOR * 2;
        let (out, _, _) = out.push(small(), later);
        assert_eq!(out.deadline(), Some(later), "quiet again");
    }

    #[test]
    fn repaints_and_resizes_are_sent_even_without_bytes() {
        let now = Instant::now();
        let step = |out: Coalescer, full, cols| {
            let (pushed, _, _) = out.push(frame(Vec::new(), full, cols), now);
            pushed.flush(now)
        };
        let (out, first_size) = step(credited(), false, 80);
        let (out, nothing_new) = step(out, false, 80);
        let (out, repaint) = step(out, true, 80);
        let (_, resize) = step(out, false, 100);
        assert_eq!(shapes(&first_size), [(0, false, 80)]);
        assert!(nothing_new.is_empty());
        assert_eq!(shapes(&repaint), [(0, true, 80)]);
        assert_eq!(shapes(&resize), [(0, false, 100)]);
    }

    #[test]
    fn large_output_goes_out_at_once_in_bounded_chunks() {
        let big = vec![7u8; MAX_CHUNK * 2 + 10];
        let (out, output, closed) = credited().push(frame(big.clone(), true, 80), Instant::now());
        assert!(!closed && out.deadline().is_none());
        assert_eq!(
            shapes(&output).iter().map(|(len, full, _)| (*len, *full)).collect::<Vec<_>>(),
            [(MAX_CHUNK, true), (MAX_CHUNK, false), (10, false)]
        );
        let bodies = output.into_iter().flat_map(|o| match o {
            Output::Frame { body, .. } => body,
            Output::Chunk(_) | Output::Credit(_) | Output::End(_) => Vec::new(),
        });
        assert!(bodies.eq(big));
    }

    #[test]
    fn close_flushes_pending_output_then_ends() {
        let now = Instant::now();
        let (out, _, _) = credited().push(frame(vec![1; 5], false, 80), now);
        let (_, output, closed) = out.push(Event::Closed(None), now);
        assert!(closed);
        assert_eq!(shapes(&output), [(5, false, 80)]);
        assert!(matches!(output.last(), Some(Output::End(None))));
    }

    #[test]
    fn output_waits_for_credit() {
        let now = Instant::now();
        let (out, output, _) =
            Coalescer::default().push(frame(vec![1; COALESCE_BYTES * 2], false, 80), now);
        assert!(output.is_empty(), "no credit, nothing sent");
        assert_eq!(out.deadline(), None, "nothing to wake up for");
        let out = out.grant(100);
        assert_eq!(out.deadline(), Some(now));
        let (out, output) = out.flush(now);
        let sent: usize = shapes(&output).iter().map(|(len, ..)| len).sum();
        assert_eq!(sent, COALESCE_BYTES * 2, "all of it, even past the credit");
        let (out, output, _) = out.push(frame(vec![2; 10], false, 80), now);
        assert!(output.is_empty() && out.deadline().is_none(), "the flush spent the credit");
    }

    #[test]
    fn a_client_too_far_behind_ends_the_stream() {
        let now = Instant::now();
        let (out, _, ended) = Coalescer::default().push(frame(vec![1; BACKLOG], false, 80), now);
        assert!(!ended, "up to the backlog is held");
        let (_, output, ended) = out.push(frame(vec![1], false, 80), now);
        assert!(ended);
        assert!(matches!(&output[..], [Output::End(Some(e))] if e.code == "slow_client"));
        let big = frame(vec![1; BACKLOG * 2], false, 80);
        let (_, _, ended) = credited().push(big, now);
        assert!(!ended, "a client with credit takes even a large frame");
    }

    #[test]
    fn maps_client_input_to_session_commands() {
        assert_eq!(
            command(Input::Bytes(b"hi".to_vec())),
            Command::Write(json!({"type": "terminal.input", "bytes": "aGk="}))
        );
        assert_eq!(
            command(Input::Resize(100, 30)),
            Command::Write(json!({"type": "terminal.resize", "cols": 100, "rows": 30}))
        );
        assert_eq!(command(Input::Credit(5)), Command::Grant(5));
        assert_eq!(
            command(Input::Pointer(
                br#"{"type":"mouse","action":"down","column":12,"row":5,"modifiers":2}"#.to_vec()
            )),
            Command::Write(json!({
                "type": "terminal.mouse", "action": "down", "button": "left",
                "column": 12, "row": 5, "modifiers": 2
            }))
        );
        assert_eq!(
            command(Input::Pointer(
                br#"{"type":"scroll","direction":"up","lines":3,"column":0,"row":7}"#.to_vec()
            )),
            Command::Write(json!({
                "type": "terminal.scroll", "direction": "up", "lines": 3,
                "column": 0, "row": 7, "modifiers": 0
            }))
        );
        for bad in [
            &br#"{"type":"scroll","direction":"up","lines":0,"column":0,"row":0}"#[..],
            br#"{"type":"mouse","action":"drag","column":0,"row":0}"#,
            br#"{"type":"mouse","action":"up","column":-1,"row":0}"#,
            b"not json",
        ] {
            assert_eq!(command(Input::Pointer(bad.to_vec())), Command::Nothing, "{bad:?}");
        }
        assert_eq!(command(Input::Ping), Command::Nothing);
        assert_eq!(command(Input::Close), Command::Release);
    }
}
