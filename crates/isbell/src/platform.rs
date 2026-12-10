//! What differs between Unix and Windows below the gateway: the home directory, private file
//! modes, the user id, and a child process that outlives this one.

use std::path::PathBuf;

#[cfg(unix)]
use crate::env_path;

/// The user's home: `$HOME` on Unix. On Windows the profile directory (`%USERPROFILE%`), where the
/// agents keep theirs too; a `HOME` that Git Bash or MSYS set is not it.
pub(crate) fn home() -> Option<PathBuf> {
    #[cfg(unix)]
    {
        env_path("HOME")
    }
    #[cfg(windows)]
    {
        std::env::home_dir()
    }
}

/// Files and directories only their owner may read: modes 0600 and 0700 on Unix. Windows has no
/// modes; what isbell keeps is under the user's profile, whose ACL already keeps others out.
pub(crate) trait Private {
    fn private(&mut self) -> &mut Self;
}

impl Private for std::fs::OpenOptions {
    fn private(&mut self) -> &mut Self {
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(self, 0o600);
        self
    }
}

impl Private for std::fs::DirBuilder {
    fn private(&mut self) -> &mut Self {
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(self, 0o700);
        self
    }
}

/// The real user id: launchd and systemd address the user's own domain by it. Their code is built
/// everywhere, for its tests; on Windows, which has neither, it is never run.
pub(crate) fn uid() -> u32 {
    #[cfg(unix)]
    {
        rustix::process::getuid().as_raw()
    }
    #[cfg(not(unix))]
    {
        unreachable!("no launchd or systemd here")
    }
}

/// Starts `command` so that it outlives this process: in its own process group on Unix; on
/// Windows detached from this console and, where the job this process runs in allows it, out of
/// that job, whose end (an SSH session's, a scheduled task's) would end it too.
pub(crate) fn spawn_detached(
    command: &mut tokio::process::Command,
) -> std::io::Result<tokio::process::Child> {
    #[cfg(unix)]
    {
        command.process_group(0).spawn()
    }
    #[cfg(windows)]
    {
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        const ERROR_ACCESS_DENIED: i32 = 5;
        let flags = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
        match command.creation_flags(flags | CREATE_BREAKAWAY_FROM_JOB).spawn() {
            // A job that does not allow breaking away refuses the flag; start it in the job then.
            Err(err) if err.raw_os_error() == Some(ERROR_ACCESS_DENIED) => {
                command.creation_flags(flags).spawn()
            }
            started => started,
        }
    }
}

/// The short (8.3) name of an existing path, where the volume keeps them: a name without spaces.
#[cfg(windows)]
pub(crate) fn short_path(path: &std::path::Path) -> Option<PathBuf> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: `wide` is NUL-terminated; a null buffer of length 0 asks for the length needed.
    let needed = unsafe { GetShortPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0) };
    if needed == 0 {
        return None;
    }
    let mut short = vec![0u16; needed as usize];
    // SAFETY: `short` holds `needed` u16s, the length asked for.
    let len = unsafe { GetShortPathNameW(wide.as_ptr(), short.as_mut_ptr(), needed) };
    (len != 0 && len < needed)
        .then(|| PathBuf::from(std::ffi::OsString::from_wide(&short[..len as usize])))
}

#[cfg(not(windows))]
pub(crate) fn short_path(_: &std::path::Path) -> Option<PathBuf> {
    None
}
