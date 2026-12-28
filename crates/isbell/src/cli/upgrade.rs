//! `isbell upgrade`: has this machine's gateway upgrade isbell to the latest release, as a client does
//! from afar (`crate::upgrade`). On Windows it runs the install script, as the gateway there does.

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

/// Has this machine's gateway do it, which runs the new version to try it out.
#[cfg(unix)]
async fn upgrade(ctx: &Ctx) -> Result<(), CliError> {
    const SCRIPT: &str = "curl -fsSL https://isbell.fmap.cn/install.sh |";
    let failed = |message: String| Err(CliError::new("upgrade_failed", message));
    if let Some(wanted) = std::env::var("ISBELL_VERSION").ok().filter(|v| !v.is_empty()) {
        return failed(format!(
            "this installs the latest release only; for {wanted}, run: {SCRIPT} ISBELL_VERSION={wanted} sh"
        ));
    }
    let session = match ctx.session().await {
        Ok(session) => session,
        Err(err) => {
            return failed(format!("{}; to upgrade without it, run: {SCRIPT} sh", err.message));
        }
    };
    let own = ctx.config.machine.as_ref().map(|machine| &machine.id);
    let machines = session.machines();
    let Some((machine, _)) = machines.iter().find(|(m, on)| *on && Some(&m.machine.id) == own)
    else {
        return failed(format!(
            "this machine's gateway, which upgrades isbell, is not connected; run: {SCRIPT} sh"
        ));
    };
    eprintln!("Downloading isbell and checking its signature…");
    match session.call(&machine.machine.id, "isbell.upgrade", serde_json::json!({}), None).await {
        // It was there: it made way for the new version.
        Err(err) if err.code == "machine_offline" => {
            eprintln!(
                "The gateway is trying the new isbell out, for about a minute. If it does not hold, isbell {} goes on; the web page shows how it went.",
                env!("CARGO_PKG_VERSION")
            );
            Ok(())
        }
        Err(err) => Err(err.into()),
        Ok(answer) => failed(answer.to_string()),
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
