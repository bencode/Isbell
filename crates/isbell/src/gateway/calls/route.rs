//! What a caller's frames ask of the gateway, and the frames that answer them: the mapping between
//! the wire protocol and calls / stream input. Frames here carry no routing fields.

use isbell_proto::frame::{DataKind, Frame, Header, RpcError};
use serde_json::Value;

use crate::gateway::rpc;
use crate::gateway::stream::{Input, Output};

/// The methods a gateway serves. A new method gets a variant here and its handler in
/// `Calls::start` (`calls/mod.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Herdr,
    StartAgent,
    LaunchAgent,
    PaneProcesses,
    PaneForeground,
    Terminal,
    FileList,
    FileSearch,
    FileRead,
    FileWrite,
    FileUpload,
    GitWorktrees,
    SkillsList,
    PushKey,
    PushSubscribe,
    RtcOffer,
    System,
    ShareStart,
    ShareLink,
    ShareStop,
    AgentSharePut,
    AgentShareList,
    AgentShareLink,
    AgentShareStop,
    Upgrade,
}

impl Method {
    pub(super) const ALL: [Method; 25] = [
        Method::Herdr,
        Method::StartAgent,
        Method::LaunchAgent,
        Method::PaneProcesses,
        Method::PaneForeground,
        Method::Terminal,
        Method::FileList,
        Method::FileSearch,
        Method::FileRead,
        Method::FileWrite,
        Method::FileUpload,
        Method::GitWorktrees,
        Method::SkillsList,
        Method::PushKey,
        Method::PushSubscribe,
        Method::RtcOffer,
        Method::System,
        Method::ShareStart,
        Method::ShareLink,
        Method::ShareStop,
        Method::AgentSharePut,
        Method::AgentShareList,
        Method::AgentShareLink,
        Method::AgentShareStop,
        Method::Upgrade,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Method::Herdr => "herdr",
            Method::StartAgent => "isbell.agent.start",
            Method::LaunchAgent => "isbell.agent.launch",
            Method::PaneProcesses => "isbell.pane.processes",
            Method::PaneForeground => "isbell.pane.foreground",
            Method::Terminal => "isbell.terminal",
            Method::FileList => "isbell.file.list",
            Method::FileSearch => "isbell.file.search",
            Method::FileRead => "isbell.file.read",
            Method::FileWrite => "isbell.file.write",
            Method::FileUpload => "isbell.file.upload",
            Method::GitWorktrees => "isbell.git.worktrees",
            Method::SkillsList => "isbell.skills.list",
            Method::PushKey => "isbell.push.key",
            Method::PushSubscribe => "isbell.push.subscribe",
            Method::RtcOffer => "isbell.rtc.offer",
            Method::System => "isbell.system",
            Method::ShareStart => "isbell.share.start",
            Method::ShareLink => "isbell.share.link",
            Method::ShareStop => "isbell.share.stop",
            Method::AgentSharePut => "isbell.agentShare.put",
            Method::AgentShareList => "isbell.agentShare.list",
            Method::AgentShareLink => "isbell.agentShare.link",
            Method::AgentShareStop => "isbell.agentShare.stop",
            Method::Upgrade => "isbell.upgrade",
        }
    }

    fn parse(m: &str) -> Option<Method> {
        Method::ALL.into_iter().find(|method| method.name() == m)
    }
}

/// Methods advertised in `caps`: the herdr methods passed through, and the gateway's own.
pub fn methods() -> Vec<String> {
    let own = Method::ALL.into_iter().filter(|m| *m != Method::Herdr).map(Method::name);
    rpc::ALLOWED.iter().copied().chain(own).map(str::to_owned).collect()
}

/// What a frame from a caller asks of the gateway.
#[derive(Debug, PartialEq)]
pub enum Inbound {
    /// `method` is the unknown name when the gateway does not serve it.
    Call {
        id: u64,
        method: Result<Method, String>,
        p: Value,
    },
    Input {
        id: u64,
        input: Input,
    },
    Ignore(&'static str),
}

/// Maps a frame without routing fields (the link has taken them off) to what it asks for.
pub fn route(frame: Frame) -> Inbound {
    let input = |id, input| Inbound::Input { id, input };
    match frame.header {
        Header::Call { id, m, p, .. } => {
            Inbound::Call { id, method: Method::parse(&m).ok_or(m), p }
        }
        Header::Data { id, k, cols, rows, .. } => match (k, cols, rows) {
            (DataKind::Input, ..) => input(id, Input::Bytes(frame.body.unwrap_or_default())),
            (DataKind::Resize, Some(cols @ 1..), Some(rows @ 1..)) => {
                input(id, Input::Resize(cols, rows))
            }
            (DataKind::Pointer, ..) => input(id, Input::Pointer(frame.body.unwrap_or_default())),
            (DataKind::Ping, ..) => input(id, Input::Ping),
            (DataKind::Chunk, ..) => input(id, Input::Chunk(frame.body.unwrap_or_default())),
            (DataKind::Resize | DataKind::Frame, ..) => Inbound::Ignore("invalid stream frame"),
        },
        Header::Credit { id, n, .. } => input(id, Input::Credit(n)),
        Header::End { id, .. } => input(id, Input::Close),
        _ => Inbound::Ignore("unexpected frame"),
    }
}

pub fn response_frame(id: u64, result: Result<Value, RpcError>) -> Frame {
    let (ok, r, e) = match result {
        Ok(r) => (true, Some(r), None),
        Err(e) => (false, None, Some(e)),
    };
    Frame::new(Header::Res { id, ok, r, e, mid: None, to: None })
}

pub fn output_frame(id: u64, output: Output) -> Frame {
    match output {
        Output::Frame { body, full, cols, rows } => {
            data(id, DataKind::Frame, Some((full, cols, rows)), body)
        }
        Output::Chunk(body) => data(id, DataKind::Chunk, None, body),
        Output::Credit(n) => Frame::new(Header::Credit { id, n, mid: None, from: None, to: None }),
        Output::End(e) => Frame::new(Header::End { id, e, mid: None, from: None, to: None }),
    }
}

/// A data frame; a terminal frame also says whether it repaints and the screen size.
fn data(id: u64, k: DataKind, screen: Option<(bool, u16, u16)>, body: Vec<u8>) -> Frame {
    let (full, cols, rows) = (screen.map(|s| s.0), screen.map(|s| s.1), screen.map(|s| s.2));
    let header = Header::Data { id, k, full, cols, rows, mid: None, from: None, to: None };
    Frame { header, body: Some(body) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use isbell_proto::frame::Route;
    use serde_json::json;

    fn call(m: &str) -> Frame {
        Frame::new(Header::Call { id: 1, m: m.into(), p: json!({}), mid: None, from: None })
    }

    fn data(k: DataKind, cols: Option<u16>, rows: Option<u16>, body: Option<&[u8]>) -> Frame {
        let header =
            Header::Data { id: 2, k, full: None, cols, rows, mid: None, from: None, to: None };
        Frame { header, body: body.map(<[u8]>::to_vec) }
    }

    fn input(input: Input) -> Inbound {
        Inbound::Input { id: 2, input }
    }

    #[test]
    fn routes_calls_by_method() {
        let routed = |m| match route(call(m)) {
            Inbound::Call { id: 1, method, .. } => method,
            other => panic!("expected a call, got {other:?}"),
        };
        assert_eq!(routed("isbell.terminal"), Ok(Method::Terminal));
        assert_eq!(routed("herdr"), Ok(Method::Herdr));
        assert_eq!(routed("isbell.rtc.offer"), Ok(Method::RtcOffer));
        assert_eq!(
            routed("agent.list"),
            Err("agent.list".into()),
            "herdr methods go through `herdr`"
        );
    }

    #[test]
    fn routes_client_stream_frames_to_input() {
        assert_eq!(
            route(data(DataKind::Input, None, None, Some(b"ls"))),
            input(Input::Bytes(b"ls".to_vec()))
        );
        assert_eq!(
            route(data(DataKind::Resize, Some(100), Some(30), None)),
            input(Input::Resize(100, 30))
        );
        assert_eq!(
            route(data(DataKind::Pointer, None, None, Some(b"{}"))),
            input(Input::Pointer(b"{}".to_vec()))
        );
        assert_eq!(route(data(DataKind::Ping, None, None, None)), input(Input::Ping));
        let end = Header::End { id: 2, e: None, mid: None, from: None, to: None };
        assert_eq!(route(Frame::new(end)), input(Input::Close));
        assert!(matches!(
            route(data(DataKind::Resize, Some(0), Some(30), None)),
            Inbound::Ignore(_)
        ));
        assert!(matches!(route(data(DataKind::Frame, None, None, Some(b"x"))), Inbound::Ignore(_)));
        assert_eq!(
            route(data(DataKind::Chunk, None, None, Some(b"part"))),
            input(Input::Chunk(b"part".to_vec()))
        );
        let credit = Header::Credit { id: 2, n: 4096, mid: None, from: None, to: None };
        assert_eq!(route(Frame::new(credit)), input(Input::Credit(4096)));
    }

    #[test]
    fn answers_carry_no_route() {
        let res = response_frame(1, Err(RpcError::new("herdr_unavailable", "x")));
        assert!(matches!(res.header, Header::Res { id: 1, ok: false, .. }));
        assert_eq!(res.header.route(), Some(Route::default()));
        let output = Output::Frame { body: b"hi".to_vec(), full: true, cols: 80, rows: 24 };
        let frame = output_frame(2, output);
        assert!(matches!(
            frame.header,
            Header::Data {
                id: 2,
                k: DataKind::Frame,
                full: Some(true),
                cols: Some(80),
                rows: Some(24),
                ..
            }
        ));
        assert_eq!(frame.header.route(), Some(Route::default()));
        assert_eq!(frame.body.as_deref(), Some(&b"hi"[..]));
        let chunk = output_frame(3, Output::Chunk(vec![7; 10]));
        assert!(matches!(chunk.header, Header::Data { id: 3, k: DataKind::Chunk, .. }));
        assert_eq!(chunk.body, Some(vec![7; 10]));
        let credit = output_frame(4, Output::Credit(512));
        assert!(matches!(credit.header, Header::Credit { id: 4, n: 512, .. }));
    }

    #[test]
    fn advertises_herdr_methods_and_its_own() {
        let methods = methods();
        assert!(methods.iter().any(|m| m == "agent.list"));
        assert!(methods.iter().any(|m| m == "isbell.terminal"));
        assert!(methods.iter().any(|m| m == "isbell.rtc.offer"), "clients look for direct links");
        assert!(methods.iter().any(|m| m == "isbell.file.list"), "clients look for the files view");
        assert!(methods.iter().any(|m| m == "isbell.git.worktrees"), "clients look for worktrees");
        assert!(methods.iter().any(|m| m == "isbell.skills.list"), "clients look for skills");
        assert!(methods.iter().any(|m| m == "isbell.system"), "clients look for machine facts");
        assert!(
            methods.iter().any(|m| m == "isbell.pane.processes"),
            "clients look for agent starts"
        );
        assert!(
            methods.iter().any(|m| m == "isbell.pane.foreground"),
            "clients look for batch shell foreground state"
        );
        assert!(!methods.iter().any(|m| m == "herdr"));
    }
}
