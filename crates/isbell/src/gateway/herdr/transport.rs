//! The connection to the herdr server: a Unix domain socket, or on Windows the named pipe herdr
//! names after the same `socket` (`\\.\pipe\<socket>`), as its own clients do.

#[cfg(unix)]
pub type Stream = tokio::net::UnixStream;

#[cfg(windows)]
pub type Stream = tokio::net::windows::named_pipe::NamedPipeClient;

#[cfg(unix)]
pub async fn connect(socket: &std::path::Path) -> std::io::Result<Stream> {
    tokio::net::UnixStream::connect(socket).await
}

#[cfg(windows)]
pub async fn connect(socket: &std::path::Path) -> std::io::Result<Stream> {
    use std::time::{Duration, Instant};
    use tokio::net::windows::named_pipe::ClientOptions;

    /// All of the server's pipe instances are taken: another is made as soon as one is.
    const ERROR_PIPE_BUSY: i32 = 231;
    const BUSY_FOR: Duration = Duration::from_secs(2);

    let name = pipe_name(socket);
    let deadline = Instant::now() + BUSY_FOR;
    loop {
        match ClientOptions::new().open(&name) {
            Err(err)
                if err.raw_os_error() == Some(ERROR_PIPE_BUSY) && Instant::now() < deadline =>
            {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            opened => return opened,
        }
    }
}

/// herdr reports its endpoint as a path-like name; the pipe is that name in the pipe namespace.
#[cfg(windows)]
pub fn pipe_name(socket: &std::path::Path) -> String {
    let name = socket.to_string_lossy();
    match name.starts_with(r"\\.\pipe\") {
        true => name.into_owned(),
        false => format!(r"\\.\pipe\{name}"),
    }
}

/// A server at `socket` for tests, on whichever transport this system has.
#[cfg(test)]
pub mod fake {
    use std::path::{Path, PathBuf};

    /// An endpoint name no other test uses, under `dir` on Unix.
    pub fn endpoint(dir: &Path) -> PathBuf {
        #[cfg(unix)]
        {
            dir.join("herdr.sock")
        }
        #[cfg(windows)]
        {
            let _ = dir;
            PathBuf::from(format!("isbell-test-{:016x}", rand::random::<u64>()))
        }
    }

    #[cfg(unix)]
    pub struct Listener(tokio::net::UnixListener);

    #[cfg(windows)]
    pub struct Listener {
        name: String,
        next: tokio::net::windows::named_pipe::NamedPipeServer,
    }

    #[cfg(unix)]
    pub type Conn = tokio::net::UnixStream;
    #[cfg(windows)]
    pub type Conn = tokio::net::windows::named_pipe::NamedPipeServer;

    impl Listener {
        pub fn bind(socket: &Path) -> Self {
            #[cfg(unix)]
            {
                Self(tokio::net::UnixListener::bind(socket).unwrap())
            }
            #[cfg(windows)]
            {
                use tokio::net::windows::named_pipe::ServerOptions;
                let name = super::pipe_name(socket);
                let next = ServerOptions::new().first_pipe_instance(true).create(&name).unwrap();
                Self { name, next }
            }
        }

        pub async fn accept(&mut self) -> Conn {
            #[cfg(unix)]
            {
                self.0.accept().await.unwrap().0
            }
            #[cfg(windows)]
            {
                use tokio::net::windows::named_pipe::ServerOptions;
                self.next.connect().await.unwrap();
                let next = ServerOptions::new().create(&self.name).unwrap();
                std::mem::replace(&mut self.next, next)
            }
        }
    }
}
