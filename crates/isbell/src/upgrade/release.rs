//! Fetching a release and making sure of it. Each archive has a signature beside it, `<archive>.sig`:
//! `<version> <base64 Ed25519 signature>`, over the version, the archive's name and its SHA-256, so
//! neither an older release nor another system's passes for the one asked for. The key's private
//! half signs in the release workflow alone (docs/development.md).

use std::fs::File;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use anyhow::{Context, Result, bail, ensure};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::{Signature, VerifyingKey};
use sha2::{Digest, Sha256};
use tokio::process::Command;

use super::{Place, VERSION};

/// Fixed as isbell is built: a setting here could be used to have it take another's release. A build
/// may be given its own, to try upgrades with.
const RELEASES: &str = match option_env!("ISBELL_BUILD_RELEASES") {
    Some(url) => url,
    None => "https://isbell.fmap.cn/releases",
};
const KEY: &str = match option_env!("ISBELL_BUILD_RELEASE_KEY") {
    Some(key) => key,
    None => include_str!("release-key.pub"),
};
const ASSET: &str = match (cfg!(target_os = "macos"), cfg!(target_arch = "aarch64")) {
    (true, true) => "isbell-aarch64-apple-darwin.tar.gz",
    (true, false) => "isbell-x86_64-apple-darwin.tar.gz",
    (false, true) => "isbell-aarch64-unknown-linux-musl.tar.gz",
    (false, false) => "isbell-x86_64-unknown-linux-musl.tar.gz",
};
const MAX_BYTES: usize = 200 << 20;
const CHECK_WITHIN: Duration = Duration::from_secs(30);

/// A release checked and unpacked beside the program in use; no other upgrade starts while it is
/// held.
pub struct Prepared {
    pub version: String,
    pub(super) program: PathBuf,
    _lock: File,
}

impl Prepared {
    #[cfg(test)]
    pub(super) fn for_test(version: &str, program: PathBuf, lock: File) -> Prepared {
        Prepared { version: version.into(), program, _lock: lock }
    }
}

/// Prepares release `wanted`, or the latest when that is newer than this one; `None` when it is not.
pub async fn prepare(place: &Place, wanted: Option<&str>) -> Result<Option<Prepared>> {
    let lock = place.lock().context("cannot take upgrade.lock")?;
    let lock = lock.context("another upgrade is under way")?;
    let from = match wanted.map(|w| w.strip_prefix('v').unwrap_or(w)) {
        Some(wanted) => {
            ensure!(numbers(wanted).is_some(), "{wanted:?} is not a version, as 0.23.0 is");
            format!("v{wanted}")
        }
        None => "latest".into(),
    };
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .build()?;
    let sig = fetch(&http, &format!("{RELEASES}/{from}/{ASSET}.sig")).await;
    let sig = match wanted {
        Some(_) => sig.context(
            "cannot get its signature; a release from before 0.23.0 has none, and takes install.sh",
        )?,
        None => sig?,
    };
    let signed = Signed::parse(&String::from_utf8_lossy(&sig))?;
    if let Some(wanted) = from.strip_prefix('v') {
        ensure!(signed.version == wanted, "asked for {wanted}, offered {}", signed.version);
        if wanted == VERSION {
            return Ok(None);
        }
    } else if numbers(&signed.version) <= numbers(VERSION) {
        return Ok(None);
    }
    tracing::debug!(version = %signed.version, "downloading isbell");
    // By its version, should `latest` move on meanwhile.
    let archive = fetch(&http, &format!("{RELEASES}/v{}/{ASSET}", signed.version)).await?;
    signed.check(KEY, ASSET, &archive)?;
    let program = place.beside(".isbell.new");
    let ready = async {
        unpack(&archive, &program).await.context("cannot unpack the release")?;
        try_out(&program, &signed.version).await
    };
    if let Err(err) = ready.await {
        let _ = std::fs::remove_file(&program);
        return Err(err);
    }
    Ok(Some(Prepared { version: signed.version, program, _lock: lock }))
}

/// `x.y.z` as numbers, which order versions.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<&str> = version.split('.').collect();
    let digits = |s: &&str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let numbers = parts.iter().filter(|s| digits(s)).map(|s| s.parse().ok());
    numbers.collect::<Option<Vec<u32>>>()?.try_into().ok().filter(|_| parts.len() == 3)
}

async fn fetch(http: &reqwest::Client, url: &str) -> Result<Vec<u8>> {
    let get = async {
        let mut response = http.get(url).send().await?.error_for_status()?;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            ensure!(body.len() + chunk.len() <= MAX_BYTES, "it is too large");
            body.extend_from_slice(&chunk);
        }
        anyhow::Ok(body)
    };
    get.await.with_context(|| format!("cannot download {url}"))
}

/// What a `.sig` claims, to be believed only once `check` passes.
struct Signed {
    version: String,
    signature: Signature,
}

impl Signed {
    fn parse(sig: &str) -> Result<Signed> {
        let bad = "the release's signature cannot be read";
        let (version, signature) = sig.trim().split_once(' ').context(bad)?;
        ensure!(numbers(version).is_some(), bad);
        let signature = STANDARD.decode(signature).context(bad)?;
        let signature = Signature::from_slice(&signature).context(bad)?;
        Ok(Signed { version: version.into(), signature })
    }

    fn check(&self, key: &str, asset: &str, archive: &[u8]) -> Result<()> {
        let key = STANDARD.decode(key.trim()).ok().and_then(|key| <[u8; 32]>::try_from(key).ok());
        let key = VerifyingKey::from_bytes(&key.context("this isbell has no release key")?)
            .context("this isbell's release key is not one")?;
        let hash: String = Sha256::digest(archive).iter().map(|b| format!("{b:02x}")).collect();
        let message = format!("isbell-release-1\n{}\n{asset}\n{hash}\n", self.version);
        key.verify_strict(message.as_bytes(), &self.signature)
            .map_err(|_| anyhow::anyhow!("the download is not the release Isbell signed"))
    }
}

/// The program in the archive, at `to`, on disk before anything points at it. By tar, as install.sh.
async fn unpack(archive: &[u8], to: &Path) -> Result<()> {
    let packed = to.with_extension("tar.gz");
    std::fs::write(&packed, archive)?;
    let program = File::create(to)?;
    let status = Command::new("tar")
        .arg("-xzOf")
        .arg(&packed)
        .arg("isbell")
        .stdin(Stdio::null())
        .stdout(program.try_clone()?)
        .status()
        .await;
    std::fs::remove_file(&packed)?;
    ensure!(status?.success(), "tar failed");
    program.set_permissions(std::fs::Permissions::from_mode(0o755))?;
    (&program).flush()?;
    program.sync_all()?;
    Ok(())
}

/// Runs the new program's own check: it starts here, is the version it should be, and reads this
/// machine's configuration and books.
async fn try_out(program: &Path, version: &str) -> Result<()> {
    let run = Command::new(program).args(["upgrade", "--check"]).kill_on_drop(true).output();
    let output = tokio::time::timeout(CHECK_WITHIN, run)
        .await
        .context("the new isbell did not finish its check")?
        .context("the new isbell does not start here")?;
    if !output.status.success() {
        let said = String::from_utf8_lossy(&output.stderr);
        bail!("the new isbell failed its check ({}): {}", output.status, said.trim());
    }
    let said = String::from_utf8_lossy(&output.stdout);
    ensure!(said.trim() == version, "the release {version} says it is {:?}", said.trim());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn sign(version: &str, asset: &str, archive: &[u8]) -> (String, String) {
        let key = SigningKey::from_bytes(&[7; 32]);
        let hash: String = Sha256::digest(archive).iter().map(|b| format!("{b:02x}")).collect();
        let sig = key.sign(format!("isbell-release-1\n{version}\n{asset}\n{hash}\n").as_bytes());
        let public = STANDARD.encode(key.verifying_key().as_bytes());
        (public, format!("{version} {}\n", STANDARD.encode(sig.to_bytes())))
    }

    #[test]
    fn takes_only_what_was_signed() {
        let (key, sig) = sign("1.2.3", "a.tar.gz", b"archive");
        let signed = Signed::parse(&sig).unwrap();
        signed.check(&key, "a.tar.gz", b"archive").unwrap();
        assert!(signed.check(&key, "a.tar.gz", b"archivf").is_err(), "a changed archive");
        assert!(signed.check(&key, "b.tar.gz", b"archive").is_err(), "another system's");
        let newer = Signed::parse(&sig.replace("1.2.3", "9.0.0")).unwrap();
        assert!(newer.check(&key, "a.tar.gz", b"archive").is_err(), "an old one as a new one");
        let other = STANDARD.encode(SigningKey::from_bytes(&[8; 32]).verifying_key().as_bytes());
        assert!(signed.check(&other, "a.tar.gz", b"archive").is_err(), "another's key");
        assert!(signed.check("", "a.tar.gz", b"archive").is_err(), "no key");
    }

    #[test]
    fn a_signature_that_is_none_is_refused() {
        for sig in ["", "1.2.3", "1.2.3 AAAA", "../../x AAAA", "<!doctype html> <html>"] {
            assert!(Signed::parse(sig).is_err(), "{sig:?}");
        }
    }

    #[test]
    fn orders_versions_by_number() {
        assert!(numbers("0.10.0") > numbers("0.9.9"));
        for not in ["1.2", "1.2.3.4", "1.2.x", "1.2.3-rc1", "1..3", "+1.2.3", ""] {
            assert_eq!(numbers(not), None, "{not:?}");
        }
    }

    #[test]
    fn has_a_release_key() {
        let key: [u8; 32] = STANDARD.decode(KEY.trim()).unwrap().try_into().unwrap();
        VerifyingKey::from_bytes(&key).unwrap();
    }
}
