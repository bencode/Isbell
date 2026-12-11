# isbell install.ps1
# Installs isbell on Windows (x64), or upgrades it; the same command does both, in PowerShell:
#
#   irm https://isbell.fmap.dev/install.ps1 | iex
#
# $env:ISBELL_VERSION = 'v0.1.0' first installs that release instead of the latest, to go back to it.
# Once this machine is in a space, it also keeps the gateway running: a scheduled task started at
# login and again after a failure, with no window, logging to %LOCALAPPDATA%\isbell\logs.
# Kept ASCII: Windows PowerShell reads a script without a BOM in the system's code page.

# Run by iex in the user's own session: a block of its own keeps its variables there, and it throws
# rather than exits, which would close their window.
& {
    # Cmdlets of script modules (Expand-Archive, Get-FileHash, the scheduled tasks') do not see this:
    # they are told to stop each time.
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    # Windows PowerShell may offer TLS 1.0 only, which the site refuses.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $Site = 'https://isbell.fmap.dev'
    $Repo = 'bencode/Isbell'
    $Task = 'isbell-gateway'
    $Root = Join-Path $env:LOCALAPPDATA 'isbell'
    $BinDir = Join-Path $Root 'bin'
    $Bin = Join-Path $BinDir 'isbell.exe'
    $Old = Join-Path $BinDir 'isbell.old.exe'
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

        # The gateway runs the binary: stopped first, by its process, as ending the task ends only
        # the cmd it runs it in.
        $before = Get-VersionOf $Bin
        $running = @(Get-CimInstance Win32_Process -Filter "Name = 'isbell.exe'" |
            Where-Object { $_.ExecutablePath -eq $Bin -and $_.CommandLine -match '\sgateway\s+run(\s|$)' })
        foreach ($p in $running) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
        # A running isbell.exe (`isbell upgrade`'s own) cannot be replaced, but can be moved aside.
        [void](New-Item -ItemType Directory -Force -Path $BinDir)
        Remove-Item -LiteralPath $Old -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $Bin) {
            $aside = if (Test-Path -LiteralPath $Old) { Join-Path $BinDir ("isbell.old-" + [Guid]::NewGuid().ToString('N') + '.exe') } else { $Old }
            Move-Item -LiteralPath $Bin -Destination $aside -Force
        }
        Get-ChildItem -LiteralPath $BinDir -Filter 'isbell.old-*.exe' | Remove-Item -Force -ErrorAction SilentlyContinue
        Copy-Item -LiteralPath "$tmp\x\isbell.exe" -Destination $Bin
        $after = Get-VersionOf $Bin
        if (-not $before) { Say "Installed $after at $Bin" }
        elseif ($before -eq $after) { Say "$after is already the newest; reinstalled it at $Bin" }
        else { Say "Upgraded $before -> $after at $Bin" }

        # Keep an installed agent hook and its registrations current, without registering agents the
        # user has not opted into; not for a rollback, nor for a link to a checkout. Warns only.
        $hookItem = Get-Item -LiteralPath $Hook -ErrorAction SilentlyContinue
        if (-not $env:ISBELL_VERSION -and $hookItem -and -not ($hookItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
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
                foreach ($agent in $configs.Keys) {
                    $cfg = $configs[$agent]
                    if (-not (Test-Path -LiteralPath $cfg -PathType Leaf)) { continue }
                    $run = 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $Hook
                    if ($agent -ne 'pi') {
                        if (-not ([IO.File]::ReadAllText($cfg)).Contains('/.isbell/hooks/agent-hook.ps1')) { continue }
                        if (Test-Quiet @run status $agent) { continue }
                    }
                    $was = [IO.File]::ReadAllText($cfg)
                    if (Test-Quiet @run install $agent) {
                        if ([IO.File]::ReadAllText($cfg) -cne $was) { Say "Updated $agent hook" }
                    } else {
                        Say "Could not update $agent hook; run: powershell -ExecutionPolicy Bypass -File $Hook install $agent"
                    }
                }
            }
        }
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    # The user's PATH, as the registry keeps it: its %VARIABLES% stay unexpanded.
    $envKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $userPath = [string]$envKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $onPath = @($userPath.Split(';') | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -eq $BinDir })
    if (-not $onPath) {
        $envKey.SetValue('Path', (@($userPath.TrimEnd(';'), $BinDir) | Where-Object { $_ }) -join ';', [Microsoft.Win32.RegistryValueKind]::ExpandString)
        # Setting a variable through .NET tells running programs that the environment changed.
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

    # The gateway, once this machine is in a space: a task at the user's login, run with no window by
    # a headless console, again a minute after it fails, for as long as it runs.
    if (Test-Quiet $Bin space show) {
        [void](New-Item -ItemType Directory -Force -Path $LogDir)
        # As Windows names the account: USERDOMAIN is the workgroup's in some sessions (ssh's).
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $log = Join-Path $LogDir 'gateway.log'
        $action = New-ScheduledTaskAction -Execute (Join-Path $env:WINDIR 'System32\conhost.exe') `
            -Argument "--headless cmd /c `"`"$Bin`" gateway run >> `"$log`" 2>&1`"" -ErrorAction Stop
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
            -MultipleInstances IgnoreNew -ErrorAction Stop
        $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited -ErrorAction Stop
        $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user -ErrorAction Stop
        [void](Register-ScheduledTask -TaskName $Task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force -ErrorAction Stop)
        # The instance that ran the old binary ends with it; a new one starts only once it has.
        for ($i = 0; $i -lt 50 -and (Get-ScheduledTask -TaskName $Task -ErrorAction Stop).State -eq 'Running'; $i++) { Start-Sleep -Milliseconds 200 }
        Start-ScheduledTask -TaskName $Task -ErrorAction Stop
        Say "Started the gateway (scheduled task $Task, logging to $log)"
    } else {
        Say ''
        Say 'Next, on your first machine:'
        Say '  isbell space init'
        Say 'or on another machine, with the key from your first:'
        Say '  isbell space join <key>'
        Say 'Then run this install command again, to start the gateway, and open https://isbell.fmap.dev and paste the key.'
    }
}
