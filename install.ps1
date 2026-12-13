# isbell install.ps1
# (That first line is how `isbell upgrade` knows this script from a web page: keep it.)
# Installs isbell on Windows (x64), or upgrades it; the same command does both, in PowerShell:
#
#   irm https://isbell.fmap.dev/install.ps1 | iex
#
# $env:ISBELL_VERSION = 'v<version>' first installs that release instead of the latest, to go back
# to it.
# Once this machine is in a space, it also keeps the gateway running: a scheduled task, with no
# window, which runs it again after a failure, logging to %LOCALAPPDATA%\isbell\logs. A new task
# starts at the user's login; an existing one keeps who it runs as and when.
# Kept ASCII: Windows PowerShell reads a script without a BOM in the system's code page.

# Run by iex in the user's own session: a block of its own keeps its variables there, and it throws
# rather than exits, which would close their window.
& {
    # Cmdlets of script modules (Expand-Archive, Get-FileHash, the scheduled tasks') do not see this:
    # they are told to stop each time.
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'

    $Site = 'https://isbell.fmap.dev'
    $Repo = 'bencode/Isbell'
    $Task = 'isbell-gateway'
    $Root = Join-Path $env:LOCALAPPDATA 'isbell'
    $BinDir = Join-Path $Root 'bin'
    $Bin = Join-Path $BinDir 'isbell.exe'
    $LogDir = Join-Path $Root 'logs'
    $Hook = Join-Path $HOME '.isbell\hooks\agent-hook.ps1'

    function Say([string]$text) { Write-Host $text }
    function Fail([string]$text) { throw "isbell install: $text" }
    # Fails rather than hangs where the network does not get through.
    function Fetch([string]$url, [string]$to) { Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Uri $url -OutFile $to }
    # Whether a program succeeds, saying nothing: Windows PowerShell would take what it writes to
    # stderr for an error, which stops this script.
    function Test-Quiet([string]$exe) {
        $ErrorActionPreference = 'Continue'
        & $exe @args *> $null
        $LASTEXITCODE -eq 0
    }
    # The gateway's processes. It is stopped by its process: ending the task ends only the console
    # it runs in.
    function Get-GatewayProcess {
        Get-CimInstance Win32_Process -Filter "Name = 'isbell.exe'" |
            Where-Object { $_.ExecutablePath -eq $Bin -and $_.CommandLine -match '\sgateway\s+run(\s|$)' }
    }
    function Stop-Gateway {
        Get-GatewayProcess | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    }
    function Get-VersionOf([string]$exe) {
        $ErrorActionPreference = 'Continue'
        if (Test-Path -LiteralPath $exe) { (& $exe --version 2> $null) -join '' } else { '' }
    }

    # An Arm machine runs the x64 build too.
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($arch -ne 'AMD64' -and $arch -ne 'ARM64') {
        Fail "there is no ready-made isbell for $arch; build it from source (see https://github.com/$Repo/blob/main/docs/install.md#from-source)"
    }
    $Asset = 'isbell-x86_64-pc-windows-msvc.zip'

    $version = if ($env:ISBELL_VERSION) { $env:ISBELL_VERSION } else { 'latest' }
    $url = "$Site/releases/$version"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("isbell-" + [Guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $tmp)
    try {
        try { Fetch "$url/$Asset" "$tmp\$Asset" } catch { Fail "cannot download $url/$Asset" }
        try { Fetch "$url/$Asset.sha256" "$tmp\$Asset.sha256" } catch { Fail "cannot download $url/$Asset.sha256" }
        $want = ((Get-Content -LiteralPath "$tmp\$Asset.sha256" -TotalCount 1) -split '\s+')[0]
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath "$tmp\$Asset" -ErrorAction Stop).Hash -ne $want) { Fail 'the download does not match its checksum' }
        Expand-Archive -LiteralPath "$tmp\$Asset" -DestinationPath "$tmp\x" -ErrorAction Stop

        # Beside the old one first, so that what replaces it is a rename.
        $before = Get-VersionOf $Bin
        [void](New-Item -ItemType Directory -Force -Path $BinDir)
        $staged = Join-Path $BinDir 'isbell.new.exe'
        Copy-Item -LiteralPath "$tmp\x\isbell.exe" -Destination $staged -Force
        # Run by the gateway, as `isbell upgrade` from a page is, this holds the console of the
        # gateway's task: told by its parent, before that is stopped.
        $parent = (Get-CimInstance Win32_Process -Filter "ProcessId = $PID").ParentProcessId
        $byGateway = [bool](Get-GatewayProcess | Where-Object { $_.ProcessId -eq $parent })
        # The gateway runs the binary. Its cmd runs it again 10 s later, the old one if this fails.
        Stop-Gateway
        # A running isbell.exe (`isbell upgrade`'s own) cannot be replaced, but can be moved aside; the
        # ones moved aside before go, but for one still running.
        $aside = Join-Path $BinDir "isbell.old-$([Guid]::NewGuid().ToString('N')).exe"
        if (Test-Path -LiteralPath $Bin) { Move-Item -LiteralPath $Bin -Destination $aside -Force }
        try { Move-Item -LiteralPath $staged -Destination $Bin -Force }
        catch { if (Test-Path -LiteralPath $aside) { Move-Item -LiteralPath $aside -Destination $Bin -Force }; throw }
        Get-ChildItem -LiteralPath $BinDir -Filter 'isbell.old-*.exe' | Remove-Item -Force -ErrorAction SilentlyContinue
        $after = Get-VersionOf $Bin
        if (-not $before) { Say "Installed $after at $Bin" }
        elseif ($before -eq $after) { Say "$after is already the newest; reinstalled it at $Bin" }
        else { Say "Upgraded $before -> $after at $Bin" }

        # Keep an installed agent hook and its registrations current, without registering agents the
        # user has not opted into; not for a rollback, nor for a link to a checkout. Warns only.
        $hookItem = Get-Item -LiteralPath $Hook -ErrorAction SilentlyContinue
        if (-not $env:ISBELL_VERSION -and $hookItem -and -not ($hookItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { try {
            $versionRe = '(?m)^\$ISBELL_HOOK_VERSION = (\d+)'
            $new = try { Fetch "$Site/agent-hook.ps1" "$tmp\agent-hook.ps1"; [IO.File]::ReadAllText("$tmp\agent-hook.ps1") } catch { '' }
            $hookWant = [regex]::Match($new, $versionRe).Groups[1].Value
            if (-not $new.StartsWith("# Isbell's hook") -or -not $hookWant) {
                Say 'Could not fetch agent-hook.ps1; keeping existing hooks'
            } else {
                $hookHave = [regex]::Match([IO.File]::ReadAllText($Hook), $versionRe).Groups[1].Value
                if (-not $hookHave -or [int]$hookHave -lt [int]$hookWant) {
                    Copy-Item -LiteralPath "$tmp\agent-hook.ps1" -Destination "$Hook.isbell-tmp" -Force
                    Move-Item -LiteralPath "$Hook.isbell-tmp" -Destination $Hook -Force
                    Say "Updated agent hook (v$hookHave -> v$hookWant)"
                }
                $configs = [ordered]@{
                    claude = Join-Path $(if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { "$HOME\.claude" }) 'settings.json'
                    codex = Join-Path $(if ($env:CODEX_HOME) { $env:CODEX_HOME } else { "$HOME\.codex" }) 'hooks.json'
                    pi = Join-Path $(if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { "$HOME\.pi\agent" }) 'extensions\isbell-agent-hook.ts'
                    agy = Join-Path $(if ($env:AGY_CONFIG_DIR) { $env:AGY_CONFIG_DIR } else { "$HOME\.gemini\config" }) 'hooks.json'
                }
                $run = 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $Hook
                foreach ($agent in $configs.Keys) {
                    $cfg = $configs[$agent]
                    if (-not (Test-Path -LiteralPath $cfg -PathType Leaf)) { continue }
                    $was = [IO.File]::ReadAllText($cfg)
                    if ($agent -ne 'pi') {
                        if (-not $was.Contains('/.isbell/hooks/agent-hook.ps1')) { continue }
                        if (Test-Quiet @run status $agent) { continue }
                    }
                    if (Test-Quiet @run install $agent) {
                        if ([IO.File]::ReadAllText($cfg) -cne $was) { Say "Updated $agent hook" }
                    } else {
                        Say "Could not update $agent hook; run: powershell -ExecutionPolicy Bypass -File $Hook install $agent"
                    }
                }
            }
        } catch { Say "Could not update the agent hooks: $($_.Exception.Message)" } }
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    # The user's PATH, written to the registry as it is kept there: .NET would write it expanded, as
    # REG_SZ, and its %VARIABLES% would no longer follow their values.
    $envKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
    $userPath = [string]$envKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $onPath = @($userPath.Split(';') | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -eq $BinDir })
    if (-not $onPath) {
        $envKey.SetValue('Path', (@($userPath.TrimEnd(';'), $BinDir) | Where-Object { $_ }) -join ';', [Microsoft.Win32.RegistryValueKind]::ExpandString)
        # Setting a throwaway variable through .NET tells running programs the environment changed.
        [Environment]::SetEnvironmentVariable('ISBELL_INSTALL', '1', 'User')
        [Environment]::SetEnvironmentVariable('ISBELL_INSTALL', $null, 'User')
        $env:Path = "$env:Path;$BinDir"
        Say ''
        Say "Added $BinDir to your PATH; open a new terminal to use isbell there."
    }
    $envKey.Close()

    # herdr runs agents in PowerShell, which runs npm's agents (claude.ps1) only where scripts may run:
    # the policy a new PowerShell gets, whatever this one was started with.
    $policy = @('MachinePolicy', 'UserPolicy', 'CurrentUser', 'LocalMachine' | ForEach-Object { [string](Get-ExecutionPolicy -Scope $_) } |
        Where-Object { $_ -ne 'Undefined' })
    if (-not $policy -or @('Restricted', 'AllSigned') -contains $policy[0]) {
        Say ''
        Say 'PowerShell will not run scripts here, so agents installed with npm cannot start in herdr. Allow them with:'
        Say '  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned'
    }

    if (-not (Get-Command herdr -ErrorAction SilentlyContinue)) {
        Say ''
        Say 'isbell works with herdr (https://herdr.dev), which is not installed. Install it with:'
        Say '  irm https://herdr.dev/install.ps1 | iex'
    }

    # The gateway, once this machine is in a space: a scheduled task, at the user's login when this
    # registers it, else as the task already says. It runs with no window, in a headless console,
    # through a cmd that runs it again 10 s after it fails (Task Scheduler's own restart is for a
    # task that fails to start) and lets a clean exit, another gateway having taken the machine
    # over, end it, as launchd and systemd do elsewhere. The cmd names its paths by %LOCALAPPDATA%,
    # so that neither a space nor a code page gets in the way.
    if (Test-Quiet $Bin space show) {
        [void](New-Item -ItemType Directory -Force -Path $LogDir)
        $cmd = Join-Path $Root 'gateway.cmd'
        # cmd reads its file as it goes, and would go on in this one where it was in the old: stopped
        # first, with any gateway it ran again, to be started again below.
        Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" |
            Where-Object { $_.CommandLine -match [regex]::Escape($cmd) } |
            ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        Stop-Gateway
        [IO.File]::WriteAllText($cmd, ((
                    '@echo off',
                    'rem The gateway, as the scheduled task isbell-gateway runs it; install.ps1 writes this file.',
                    'rem When gateway.log is held (by a herdr server an older gateway started), the gateway',
                    'rem logs to gateway.2.log, and when that is held too, nowhere, so that it runs either way.',
                    'rem Only its clean exit ends the loop, told by && because a log cmd cannot open',
                    'rem leaves errorlevel 0.',
                    ':run',
                    'set "log=%LOCALAPPDATA%\isbell\logs\gateway.log"',
                    '(type nul >> "%log%") 2> nul || set "log=%LOCALAPPDATA%\isbell\logs\gateway.2.log"',
                    '(type nul >> "%log%") 2> nul || set "log=nul"',
                    '"%LOCALAPPDATA%\isbell\bin\isbell.exe" gateway run >> "%log%" 2>&1 && exit /b 0',
                    'ping -n 11 127.0.0.1 > nul',
                    'goto run') -join "`r`n") + "`r`n")
        # As Windows names the account: USERDOMAIN is the workgroup's in some sessions (ssh's).
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $action = New-ScheduledTaskAction -Execute (Join-Path $env:WINDIR 'System32\conhost.exe') -Argument "--headless `"$cmd`"" -ErrorAction Stop
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -ErrorAction Stop
        # A task there keeps who it runs as and when: one changed to run at boot with no one logged on
        # (S4U) stays so.
        $existing = Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
        if ($existing) {
            try { [void](Set-ScheduledTask -TaskName $Task -Action $action -Settings $settings -Principal $existing.Principal -Trigger $existing.Triggers -ErrorAction Stop) }
            catch { Say "Cannot update the scheduled task $Task, so it stays as it was: $($_.Exception.Message)" }
        } else {
            $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited -ErrorAction Stop
            $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user -ErrorAction Stop
            [void](Register-ScheduledTask -TaskName $Task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -ErrorAction Stop)
        }
        if ($byGateway) {
            # The task stays running while this holds its console, and Stop-ScheduledTask would take
            # that console away: the cmd starts here, as the task would, and the task runs it again
            # at the next login or boot.
            Start-Process -FilePath (Join-Path $env:WINDIR 'System32\conhost.exe') -ArgumentList '--headless', "`"$cmd`"" -WindowStyle Hidden -ErrorAction Stop
        } else {
            # Its cmd stopped, the task ends with its console; one that lingers is ended.
            $deadline = (Get-Date).AddSeconds(5)
            while ((Get-ScheduledTask -TaskName $Task -ErrorAction Stop).State -eq 'Running' -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }
            if ((Get-ScheduledTask -TaskName $Task -ErrorAction Stop).State -eq 'Running') { Stop-ScheduledTask -TaskName $Task -ErrorAction Stop }
            Start-ScheduledTask -TaskName $Task -ErrorAction Stop
        }
        # Up when its process has lasted 5 s.
        $deadline = (Get-Date).AddSeconds(45)
        do {
            $up = Get-GatewayProcess | Where-Object { $_.CreationDate -lt (Get-Date).AddSeconds(-5) }
            if (-not $up) { Start-Sleep -Seconds 1 }
        } until ($up -or (Get-Date) -gt $deadline)
        if (-not $up) {
            $why = "the gateway did not start: see the end of gateway.log, or of gateway.2.log if newer, in $LogDir."
            if ((Get-ScheduledTask -TaskName $Task -ErrorAction Stop).Principal.LogonType -eq 'Interactive') { $why += " The task runs it only while $user is logged on." }
            Fail $why
        }
        Say "The gateway runs (scheduled task $Task, logging in $LogDir)"
    } else {
        Say ''
        Say 'Next, on your first machine:'
        Say '  isbell space init'
        Say 'or on another machine, with the key from your first:'
        Say '  isbell space join <key>'
        Say 'Then run this install command again, to start the gateway:'
        Say "  irm $Site/install.ps1 | iex"
        Say 'and open https://isbell.fmap.dev and paste the key.'
    }
}
