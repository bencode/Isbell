//! Paths as they travel between a gateway and its clients ("wire form"): '/'-separated whatever
//! the system, so that clients split, join and compare them one way. On Unix that is the path as
//! it is; on Windows `C:\Users\me` travels as `C:/Users/me`, its drive letter upper-case and
//! without the `\\?\` prefix `canonicalize` adds. Windows takes '/' as a separator, so a path in
//! wire form works there as it is.

use std::path::Path;

/// `path` in wire form; a relative path stays relative.
pub(crate) fn to_wire(path: &Path) -> String {
    let path = path.to_string_lossy();
    if cfg!(windows) { windows_wire(&path) } else { path.into_owned() }
}

/// A path string from elsewhere (herdr, an agent) in wire form.
pub(crate) fn wire(path: &str) -> String {
    to_wire(Path::new(path))
}

/// Whether `path` starts with a Windows drive: `C:/…` or `C:\…`.
pub(crate) fn is_drive_path(path: &str) -> bool {
    matches!(path.as_bytes(), [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic())
}

/// `C:\x` → `C:/x`, `\\?\C:\x` → `C:/x`, `\\?\UNC\host\share` → `//host/share`.
fn windows_wire(path: &str) -> String {
    let path = match path.strip_prefix(r"\\?\") {
        Some(rest) => match rest.strip_prefix(r"UNC\") {
            Some(unc) => format!(r"\\{unc}"),
            None => rest.to_owned(),
        },
        None => path.to_owned(),
    };
    let mut wire = path.replace('\\', "/");
    if let [drive, b':', ..] = wire.as_bytes()
        && drive.is_ascii_lowercase()
    {
        wire[..1].make_ascii_uppercase();
    }
    wire
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_windows_path_travels_with_forward_slashes() {
        assert_eq!(windows_wire(r"C:\Users\me\proj"), "C:/Users/me/proj");
        assert_eq!(windows_wire(r"\\?\C:\Users\me"), "C:/Users/me");
        assert_eq!(windows_wire(r"c:\x"), "C:/x");
        assert_eq!(windows_wire(r"\\?\UNC\host\share\x"), "//host/share/x");
        assert_eq!(windows_wire(r".claude\worktrees\inside"), ".claude/worktrees/inside");
        assert_eq!(windows_wire("C:/already"), "C:/already");
    }

    #[test]
    fn a_drive_path_is_told_apart() {
        assert!(is_drive_path("C:/Users") && is_drive_path(r"d:\x"));
        assert!(!is_drive_path("C:") && !is_drive_path("/C:/x") && !is_drive_path("box:/x"));
    }

    #[test]
    fn a_unix_path_travels_as_it_is() {
        if cfg!(unix) {
            assert_eq!(to_wire(Path::new("/Users/me/a\\b")), "/Users/me/a\\b");
        }
    }
}
