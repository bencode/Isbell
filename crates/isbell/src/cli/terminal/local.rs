//! The local terminal: its size, raw mode on the alternate screen, keystrokes, and resizes.

use std::io::Read;

use crossterm::terminal::{EnterAlternateScreen, LeaveAlternateScreen};
use tokio::sync::mpsc;

use crate::cli::output::CliError;

/// The local terminal size; some terminals report 0×0, so fall back to 80×24.
pub fn terminal_size() -> Result<(u16, u16), CliError> {
    let (cols, rows) = crossterm::terminal::size()
        .map_err(|err| CliError::new("not_a_terminal", err.to_string()))?;
    Ok(if cols == 0 || rows == 0 { (80, 24) } else { (cols, rows) })
}

/// Raw mode on the alternate screen, restored on drop (including on errors).
pub struct Screen {
    /// The console's input mode before, which raw mode and VT input change (Windows).
    #[cfg(windows)]
    input_mode: Option<u32>,
}

impl Screen {
    pub fn enter() -> Result<Screen, CliError> {
        let fail = |err: std::io::Error| CliError::new("not_a_terminal", err.to_string());
        #[cfg(windows)]
        let input_mode = console::input_mode();
        crossterm::terminal::enable_raw_mode().map_err(fail)?;
        let screen = Screen {
            #[cfg(windows)]
            input_mode,
        };
        // Keys as the escape sequences a remote terminal expects, read from stdin as bytes.
        #[cfg(windows)]
        console::enable_vt_input().map_err(fail)?;
        crossterm::execute!(std::io::stdout(), EnterAlternateScreen).map_err(fail)?;
        Ok(screen)
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        if let Err(err) = crossterm::execute!(std::io::stdout(), LeaveAlternateScreen) {
            tracing::warn!(%err, "cannot leave the alternate screen");
        }
        if let Err(err) = crossterm::terminal::disable_raw_mode() {
            tracing::warn!(%err, "cannot restore the terminal mode");
        }
        #[cfg(windows)]
        if let Some(mode) = self.input_mode {
            console::set_input_mode(mode);
        }
    }
}

/// Changes of the local terminal's size: SIGWINCH on Unix; Windows sends no signal for it, so its
/// size is looked at a few times a second.
pub struct Resizes {
    #[cfg(unix)]
    signal: Option<tokio::signal::unix::Signal>,
    #[cfg(windows)]
    every: tokio::time::Interval,
    #[cfg(windows)]
    last: Option<(u16, u16)>,
}

/// Resize notifications; none, with a warning, when the platform cannot provide them.
pub fn watch_resizes() -> Resizes {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let signal = signal(SignalKind::window_change())
            .inspect_err(|err| tracing::warn!(%err, "cannot watch for terminal resizes"))
            .ok();
        Resizes { signal }
    }
    #[cfg(windows)]
    {
        let mut every = tokio::time::interval(std::time::Duration::from_millis(250));
        every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        Resizes { every, last: terminal_size().ok() }
    }
}

impl Resizes {
    /// The next change; cancel-safe, for a `select!`.
    pub async fn next(&mut self) -> Option<()> {
        #[cfg(unix)]
        {
            match &mut self.signal {
                Some(signal) => signal.recv().await,
                None => std::future::pending().await,
            }
        }
        #[cfg(windows)]
        loop {
            self.every.tick().await;
            let size = terminal_size().ok();
            if size != self.last {
                self.last = size;
                return Some(());
            }
        }
    }
}

#[cfg(windows)]
mod console {
    use windows_sys::Win32::System::Console::{
        ENABLE_VIRTUAL_TERMINAL_INPUT, GetConsoleMode, GetStdHandle, STD_INPUT_HANDLE,
        SetConsoleMode,
    };

    pub fn input_mode() -> Option<u32> {
        let mut mode = 0;
        // SAFETY: the standard input handle, and a mode for the call to write.
        let ok = unsafe { GetConsoleMode(GetStdHandle(STD_INPUT_HANDLE), &mut mode) };
        (ok != 0).then_some(mode)
    }

    pub fn set_input_mode(mode: u32) {
        // SAFETY: the standard input handle, and a mode GetConsoleMode gave.
        if unsafe { SetConsoleMode(GetStdHandle(STD_INPUT_HANDLE), mode) } == 0 {
            let err = std::io::Error::last_os_error();
            tracing::warn!(%err, "cannot restore the console input mode");
        }
    }

    pub fn enable_vt_input() -> std::io::Result<()> {
        let mode = input_mode().ok_or_else(std::io::Error::last_os_error)?;
        // SAFETY: as above.
        match unsafe {
            SetConsoleMode(GetStdHandle(STD_INPUT_HANDLE), mode | ENABLE_VIRTUAL_TERMINAL_INPUT)
        } {
            0 => Err(std::io::Error::last_os_error()),
            _ => Ok(()),
        }
    }
}

/// Keystrokes from a plain thread: a blocking read must not keep the runtime from exiting.
/// A read error is passed on, not logged, since logs are invisible on the alternate screen.
pub fn read_stdin() -> mpsc::Receiver<std::io::Result<Vec<u8>>> {
    let (tx, rx) = mpsc::channel(64);
    std::thread::spawn(move || {
        let mut stdin = std::io::stdin();
        let mut buf = [0u8; 4096];
        loop {
            let read = match stdin.read(&mut buf) {
                Ok(0) => return,
                Ok(n) => Ok(buf[..n].to_vec()),
                Err(err) => Err(err),
            };
            let failed = read.is_err();
            if tx.blocking_send(read).is_err() || failed {
                return;
            }
        }
    });
    rx
}
