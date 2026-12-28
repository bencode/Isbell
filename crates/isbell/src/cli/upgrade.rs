//! `isbell upgrade`: puts the latest release in this one's place and restarts the gateway service
//! with it, watching until the new gateway has proved itself (`crate::upgrade`). On Windows it runs
//! the install script, as the gateway there does when a client asks it to upgrade.

use super::Ctx;
use super::output::CliError;
use crate::book::Books;

#[cfg(windows)]
const INSTALL_SCRIPT: &str = "https://isbell.fmap.cn/install.ps1";

/// On Windows, install.ps1, as `irm | iex` runs it.
#[cfg(windows)]
pub(crate) fn install_command() -> std::process::Command {
    let script = format!(
        "$s = Invoke-RestMethod -UseBasicParsing -TimeoutSec 60 '{INSTALL_SCRIPT}'
if ($s -is [string] -and $s.StartsWith('# isbell install.ps1')) {{ Invoke-Expression $s }}
else {{ [Console]::Error.WriteLine('isbell upgrade: {INSTALL_SCRIPT} is not the install script'); exit 1 }}"
    );
    let mut command = std::process::Command::new("powershell");
    command.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script]);
    command
}

pub async fn run(ctx: &Ctx, check: bool) -> Result<(), CliError> {
    if check {
        return see_that_it_runs();
    }
    upgrade(ctx).await
}

/// The configuration was read to come here; the books are what else this machine keeps.
fn see_that_it_runs() -> Result<(), CliError> {
    let books = Books::home()?;
    books.read::<crate::book::roles::Roles>()?;
    books.read::<crate::book::goals::Goals>()?;
    books.read::<crate::book::messages::Messages>()?;
    println!("{}", env!("CARGO_PKG_VERSION"));
    Ok(())
}

#[cfg(unix)]
async fn upgrade(ctx: &Ctx) -> Result<(), CliError> {
    use isbell_proto::state::{UpgradePhase as Phase, UpgradeWhy as Why};

    use crate::service;
    use crate::upgrade::{self, Place, VERSION};

    let failed = |message: String| CliError::new("upgrade_failed", message);
    let say = |text: String| match ctx.out.json {
        true => eprintln!("{text}"),
        false => println!("{text}"),
    };
    let place = Place::of_this_program().map_err(failed)?;
    if place.read().is_some_and(|u| u.phase == Phase::Trial) && service::status()?.running {
        return Err(failed(format!(
            "isbell {VERSION} is still proving itself; try again in a while"
        )));
    }
    let wanted = std::env::var("ISBELL_VERSION").ok().filter(|v| !v.is_empty());
    say("Downloading isbell and checking its signature…".into());
    let prepared = upgrade::prepare(&place, wanted.as_deref())
        .await
        .map_err(|err| failed(format!("{err:#}")))?;
    let Some(prepared) = prepared else {
        say(format!("isbell {VERSION} is already the one to run"));
        return Ok(());
    };
    let to = &prepared.version;
    let serves = service::SUPPORTED && service::runs(&place.exe)? && service::status()?.running;
    upgrade::swap(&place, &prepared, serves)
        .map_err(|err| failed(format!("cannot put the new isbell in place: {err}")))?;
    say(format!("Installed isbell {VERSION} -> {to}"));
    if !serves {
        say("No gateway service runs it: if you run `isbell gateway run`, start that again.".into());
        return Ok(());
    }
    service::restart().map_err(|err| {
        failed(format!("cannot restart the gateway ({err:#}); run: isbell gateway install"))
    })?;
    say("Restarted the gateway. Watching that it stays connected for a minute; Ctrl+C stops only the watching…".into());
    let mut left = 8 * 60;
    let ended = loop {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        left -= 1;
        match place.read() {
            Some(u) if u.phase != Phase::Trial => break u,
            _ if left == 0 => {
                return Err(failed("the gateway did not say how it went; see its log".into()));
            }
            _ => {}
        }
    };
    match (ended.phase, ended.why) {
        (Phase::Done, _) => {
            say(format!("isbell {to} works"));
            Ok(())
        }
        (_, Some(Why::Crashed)) => {
            Err(failed(format!("isbell {to} kept failing; {VERSION} runs again")))
        }
        _ => Err(failed(format!("isbell {to} did not stay connected; {VERSION} runs again"))),
    }
}

#[cfg(windows)]
async fn upgrade(_ctx: &Ctx) -> Result<(), CliError> {
    let status = install_command().status().map_err(|err| {
        CliError::new("upgrade_failed", format!("cannot run the install script: {err}"))
    })?;
    if status.success() {
        Ok(())
    } else {
        Err(CliError::new("upgrade_failed", format!("the install script failed ({status})")))
    }
}
