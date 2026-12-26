# Isbell's hook for Claude Code, Codex, pi and agy on Windows, as agent-hook.sh is elsewhere: records each
# session in ~/.isbell/sessions, so Isbell can list it and resume it once its pane is gone, under the title
# its terminal had in herdr; and tells herdr, for the pane the agent runs in, what the turn was asked, the
# tool it runs, the tool it asks leave to run, and its permission mode (pi: its model, thinking level and
# how full its context is), so Isbell's board and chat can show them. After `/clear`, the new session
# takes the role (`isbell role`) the one before it had on the pane. An agent that another agent runs as a
# command (`claude -p`) is left out of both.
#
#   powershell -File agent-hook.ps1 install   claude|codex|pi|agy [-ConfigDir DIR]   register it with the agent
#   powershell -File agent-hook.ps1 uninstall claude|codex|pi|agy [-ConfigDir DIR]   remove it
#   powershell -File agent-hook.ps1 status    claude|codex|pi|agy [-ConfigDir DIR]   say whether it is registered and current
#
# The agents' config files are agent-hook.sh's. The agent runs it as
# `powershell -NoProfile -ExecutionPolicy Bypass -File <path> report claude|codex|pi|agy`.
#
# The store is agent-hook.sh's, file for file and key for key, its paths written `C:/x`;
# integrations/test_agent_hook.py holds the two to it. Its version and events are agent-hook.sh's.
# Kept ASCII: Windows PowerShell reads a script without a BOM in the system's code page.
# A report runs .NET rather than cmdlets wherever it can: loading their modules (ConvertFrom-Json's,
# Join-Path's) would cost it 0.3 s.

param([string]$Action = '', [string]$Agent = '', [string]$ConfigDir = '')

$ISBELL_HOOK_VERSION = 15
$EVENTS = 'SessionStart UserPromptSubmit PreToolUse PermissionRequest PostToolUse Stop'
$AGY_EVENTS = 'SessionStart PreInvocation Stop'

$INSTALLED = "$HOME/.isbell/hooks/agent-hook.ps1".Replace('\', '/')
$STORE = "$HOME/.isbell/sessions".Replace('\', '/')
# What the agent runs: this script, installed, by Windows PowerShell, which every Windows has.
$COMMAND = "powershell -NoProfile -ExecutionPolicy Bypass -File `"$INSTALLED`" report $Agent"
# Kept of a session's prompts, and of its sessions newest first, per project.
$PROMPT_MAX = 200
$RECENT_MAX = 50
$UTF8 = [Text.UTF8Encoding]::new($false)
$INVARIANT = [Globalization.CultureInfo]::InvariantCulture
# What Python's str.isspace() takes for space, and so its `\s` and strip().
$SPACE = '[\t\n\v\f\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]'
$CLEAR_TOOL = 'isbell_tool', 'isbell_target'
$CLEAR_WAIT = 'isbell_wait_tool', 'isbell_wait_target'

function Say([string]$text) { [Console]::Error.WriteLine("isbell hook: $text") }

# --- JSON, as Python's json reads and writes it -------------------------------------------------
# An object is a dictionary whose keys are Python's: case and all, `Keys` and `Count` among them (so
# `.PSBase.Keys` on one read from a file, never `.Keys`).

function Read-Json([string]$text) {
    $text = $text.TrimStart([char]0xFEFF)
    # pwsh, which runs it in the tests alone: -NoEnumerate, as an array is one value, not its items.
    # (It cannot read keys only their case tells apart, and takes `"/Date(0)/"` for a date.)
    if ($PSVersionTable.PSVersion.Major -ge 6) { return , (ConvertFrom-Json -InputObject $text -AsHashtable -NoEnumerate) }
    if (-not $script:Json) {
        [void][Reflection.Assembly]::LoadWithPartialName('System.Web.Extensions')
        $script:Json = [Web.Script.Serialization.JavaScriptSerializer]::new()
        $script:Json.MaxJsonLength = [int]::MaxValue
    }
    # It takes `"\/Date(0)\/"` for a date; spelt `\u002f`, '/' is only '/'. (An escape `\/` is one
    # after an even run of '\'.)
    if ($text.Contains('\/')) { $text = [regex]::Replace($text, '(?<!\\)((?:\\\\)*)\\/', '$1\u002f') }
    , $script:Json.DeserializeObject($text)
}

function Test-Object($v) { $v -is [Collections.IDictionary] }

function Get-Field($v, [string]$name) { if ($v -is [Collections.IDictionary]) { $v[$name] } }

# A copy of `$v`, an object, whose keys stay in order and take new ones at the end.
function Copy-Object($v) {
    $out = [Collections.Specialized.OrderedDictionary]::new([StringComparer]::Ordinal)
    if ($v -is [Collections.IDictionary]) { foreach ($k in $v.PSBase.Keys) { $out[$k] = $v[$k] } }
    , $out
}

function Format-JsonString([string]$s) {
    $b = [Text.StringBuilder]::new('"')
    foreach ($c in $s.ToCharArray()) {
        switch ([int]$c) {
            0x22 { [void]$b.Append('\"') }
            0x5c { [void]$b.Append('\\') }
            0x0a { [void]$b.Append('\n') }
            0x0d { [void]$b.Append('\r') }
            0x09 { [void]$b.Append('\t') }
            0x08 { [void]$b.Append('\b') }
            0x0c { [void]$b.Append('\f') }
            default { if ([int]$c -lt 0x20) { [void]$b.Append(('\u{0:x4}' -f [int]$c)) } else { [void]$b.Append($c) } }
        }
    }
    $b.Append('"').ToString()
}

# `$v` as JSON: compact as json.dump writes it, or indented by `$indent` spaces.
function ConvertTo-JsonText($v, [int]$indent = 0, [int]$level = 0) {
    if ($null -eq $v) { return 'null' }
    if ($v -is [bool]) { if ($v) { return 'true' } else { return 'false' } }
    if ($v -is [string] -or $v -is [char]) { return Format-JsonString ([string]$v) }
    if ($v -is [double] -or $v -is [single]) { return $v.ToString('R', $INVARIANT) }
    if ($v -is [int] -or $v -is [long] -or $v -is [decimal] -or $v -is [Numerics.BigInteger]) { return $v.ToString($INVARIANT) }
    if ($v -is [ValueType]) { throw "cannot write a $($v.GetType().Name) as JSON" }
    $pad = if ($indent) { "`n" + (' ' * ($indent * ($level + 1))) } else { '' }
    $end = if ($indent) { "`n" + (' ' * ($indent * $level)) } else { '' }
    $sep = if ($indent) { ',' } else { ', ' }
    if (Test-Object $v) {
        if ($v.PSBase.Count -eq 0) { return '{}' }
        $items = foreach ($k in $v.PSBase.Keys) { $pad + (Format-JsonString $k) + ': ' + (ConvertTo-JsonText $v[$k] $indent ($level + 1)) }
        return '{' + ($items -join $sep) + $end + '}'
    }
    $list = @($v)
    if ($list.Count -eq 0) { return '[]' }
    $items = foreach ($x in $list) { $pad + (ConvertTo-JsonText $x $indent ($level + 1)) }
    '[' + ($items -join $sep) + $end + ']'
}

# Writes `$text` to `$path` whole or not at all, through `$tmp`.
function Write-Whole([string]$path, [string]$text, [string]$tmp) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    [IO.File]::WriteAllText($tmp, $text, $UTF8)
    if ([IO.File]::Exists($path)) { [IO.File]::Replace($tmp, $path, [NullString]::Value) } else { [IO.File]::Move($tmp, $path) }
}

# --- The store ----------------------------------------------------------------------------------

# `$p` when it is an absolute path, in the form `C:/x` on Windows; else nothing.
function Get-AbsolutePath($p) {
    if ($p -isnot [string]) { return $null }
    if ($p.StartsWith('/')) { return $p }
    if ($p -match '^[A-Za-z]:[\\/]') { return $p.Substring(0, 1).ToUpperInvariant() + $p.Substring(1).Replace('\', '/') }
    $null
}

function Get-Collapsed($s) {
    if ($s -isnot [string]) { return $null }
    [regex]::Replace([regex]::Replace($s, "$SPACE+", ' '), "^$SPACE+|$SPACE+`$", '')
}

# The first `$n` characters of `$s`, as Python counts them: a character beyond the BMP is one.
function Get-Head([string]$s, [int]$n) {
    $i = 0
    for ($count = 0; $count -lt $n -and $i -lt $s.Length; $count++) {
        if ([char]::IsHighSurrogate($s[$i]) -and $i + 1 -lt $s.Length -and [char]::IsLowSurrogate($s[$i + 1])) { $i += 2 } else { $i += 1 }
    }
    $s.Substring(0, $i)
}

# The last segment of a path, written with '/' or '\'.
function Get-BaseName([string]$p) { $p.Substring($p.LastIndexOfAny([char[]]'/\') + 1) }

function Get-Parent([string]$d) {
    $at = $d.LastIndexOf('/')
    if ($at -le 0) { return '/' }
    $up = $d.Substring(0, $at)
    if ($up -match '^[A-Z]:$') { return "$up/" }
    $up
}

# `$p` with its '.' and '..' segments taken out, as os.path.normpath does.
function Get-Normalized([string]$p) {
    $parts = [Collections.Generic.List[string]]::new()
    foreach ($part in $p.Split('/')) {
        if ($part -eq '' -or $part -eq '.') { continue }
        if ($part -eq '..') { if ($parts.Count -gt 1 -or ($parts.Count -eq 1 -and $parts[0] -notmatch '^[A-Z]:$')) { $parts.RemoveAt($parts.Count - 1) }; continue }
        $parts.Add($part)
    }
    $joined = $parts -join '/'
    if ($p.StartsWith('/')) { return "/$joined" }
    if ($joined -match '^[A-Z]:$') { return "$joined/" }
    $joined
}

# Neither a home nor a directory above one is a project's root (as web/src/model/files/repo.ts).
function Test-Broad([string]$d) { $d -cmatch '^/(?:root|(?:Users|home)(?:/[^/]+)?)?$' -or $d -cmatch '^[A-Z]:/(?:Users(?:/[^/]+)?)?$' }

# The repository a worktree was added from, as its .git file says; `$repo` itself otherwise.
function Get-MainOf([string]$repo) {
    $git = "$repo/.git"
    if (-not [IO.File]::Exists($git)) { return $repo }
    try { $line = @([IO.File]::ReadAllLines($git, $UTF8))[0] } catch { return $repo }
    $gitdir = if ($line -and $line.StartsWith('gitdir:')) { $line.Substring(7).Trim() } else { '' }
    # Git may write the path relative to the worktree.
    $joined = Get-AbsolutePath $gitdir
    if (-not $joined) { $joined = "$repo/$gitdir".Replace('\', '/') }
    $normal = Get-Normalized $joined
    $at = $normal.IndexOf('/.git/worktrees/')
    if ($at -ge 0) {
        $main = $normal.Substring(0, $at)
        if ([IO.Directory]::Exists($main)) { return $main }
    }
    $repo
}

# The project a directory is in: the deepest repository holding it, a worktree's being the one it was
# added from, or the directory itself.
function Get-RootOf([string]$cwd) {
    $cwd = $cwd.TrimEnd('/')
    if ($cwd -eq '') { $cwd = '/' } elseif ($cwd -match '^[A-Z]:$') { $cwd = "$cwd/" }
    $d = $cwd
    while (-not (Test-Broad $d)) {
        if ([IO.File]::Exists("$d/.git") -or [IO.Directory]::Exists("$d/.git")) { return Get-MainOf $d }
        $up = Get-Parent $d
        # A root Test-Broad does not know, such as `//server`.
        if ($up -eq $d) { break }
        $d = $up
    }
    $cwd
}

# The project's directory in the store: readable, and unique by the hash of its root.
function Get-KeyOf([string]$root) {
    $slug = [regex]::Replace($root, '[^A-Za-z0-9]+', '-')
    if ($slug.Length -gt 48) { $slug = $slug.Substring($slug.Length - 48) }
    $hash = [Security.Cryptography.SHA1]::Create().ComputeHash($UTF8.GetBytes($root))
    $slug.Trim('-') + '-' + [BitConverter]::ToString($hash, 0, 4).Replace('-', '').ToLowerInvariant()
}

# The file's value; `$default` when it is not there, or was left unreadable (written over again).
function Read-Stored([string]$path, $default) {
    if (-not [IO.File]::Exists($path)) { return , $default }
    try { return , (Read-Json ([IO.File]::ReadAllText($path, $UTF8))) }
    catch { Say "starting $path over, as it cannot be read: $($_.Exception.Message)"; return , $default }
}

function Write-Stored([string]$path, $value) { Write-Whole $path (ConvertTo-JsonText $value) "$path.tmp" }

# Keeps the session, its project, and its place among the project's latest, once it is asked
# something: a session file, a line in the month it began, the project's recent list, and the roots
# every project is reached from.
function Save-Session($e) {
    $event = Get-Field $e 'hook_event_name'
    $sid = Get-Field $e 'session_id'
    if (($event -cne 'UserPromptSubmit' -and $event -cne 'Stop') -or (Get-Field $e 'agent_id') -or -not $sid) { return }
    # Agents report where they work as an absolute path; another has no project to be found from.
    $cwd = Get-AbsolutePath (Get-Field $e 'cwd')
    if (-not $cwd) { return }
    # At a turn's end the terminal is titled for this session, not for one the pane ran before.
    $title = if ($event -ceq 'Stop') { Get-PaneTitle }
    # Where the agent keeps the conversation itself, which the chat is read from.
    $transcript = Get-AbsolutePath (Get-Field $e 'transcript_path')
    $prompt = if ($event -ceq 'UserPromptSubmit') { [string](Get-Field $e 'prompt') } else { '' }
    # Claude Code submits a background task's end itself; it is not what the session was asked.
    $asked = if ($prompt -and -not $prompt.StartsWith('<task-notification>')) { Get-Head (Get-Collapsed $prompt) $PROMPT_MAX } else { $null }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    # The command Isbell started the agent with, where it was its own, which resumes it the same way.
    $launch = "$env:ISBELL_LAUNCH".Trim()
    [void][IO.Directory]::CreateDirectory($STORE)
    $root = Get-RootOf $cwd
    $project = "$STORE/$(Get-KeyOf $root)"
    $path = "$project/sessions/$Agent-$sid.json"
    $stored = Read-Stored $path $null
    $line = $null
    if ($null -eq $stored) {
        if (-not $asked) { return }
        $session = [ordered]@{ agent = $Agent; id = $sid; cwd = $cwd; first = $asked; last = $asked; started = $now; updated = $now }
        if ($transcript) { $session['transcript'] = $transcript }
        if ($launch) { $session['launch'] = $launch }
        $line = [ordered]@{}
        foreach ($k in 'agent', 'id', 'cwd', 'first', 'started', 'launch') { if ($session.Contains($k)) { $line[$k] = $session[$k] } }
    } else {
        $session = Copy-Object $stored
        if ($asked) { $session['last'] = $asked }
        if ($transcript) { $session['transcript'] = $transcript }
        if ($launch) { $session['launch'] = $launch }
        if ($title) { $session['title'] = Get-Head $title $PROMPT_MAX }
        $session['updated'] = $now
    }
    Write-Stored $path $session
    # Agents in one project end their turns together: the shared files change one at a time (the
    # month's too, as .NET appends where the file ended when it was opened).
    $lock = $null
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (-not $lock) {
        try { $lock = [IO.File]::Open("$STORE/.lock", [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
        catch [IO.IOException] { if ([DateTime]::UtcNow -gt $deadline) { throw }; [Threading.Thread]::Sleep(20) }
    }
    try {
        if ($line) {
            [void][IO.Directory]::CreateDirectory("$project/months")
            $month = "$project/months/$([DateTime]::Now.ToString('yyyy-MM', $INVARIANT)).jsonl"
            [IO.File]::AppendAllText($month, (ConvertTo-JsonText $line) + "`n", $UTF8)
        }
        $recentPath = "$project/recent.json"
        $stored = Read-Stored $recentPath $null
        $others = @(if ($stored -is [array]) { $stored | Where-Object { -not ((Get-Field $_ 'agent') -ceq $Agent -and (Get-Field $_ 'id') -ceq $sid) } })
        if ($others.Count -ge $RECENT_MAX) { $others = $others[0..($RECENT_MAX - 2)] }
        Write-Stored $recentPath (@($session) + $others)
        $rootsPath = "$STORE/roots.json"
        $roots = Copy-Object (Read-Stored $rootsPath $null)
        $roots[$root] = [ordered]@{ key = (Get-KeyOf $root); updated = $now }
        Write-Stored $rootsPath $roots
    } finally { $lock.Dispose() }
}

# --- What herdr is told -------------------------------------------------------------------------

# What the tool works on, as one short line.
function Get-Target([string]$tool, $i) {
    if (-not (Test-Object $i)) { return $null }
    switch -CaseSensitive ($tool) {
        'Bash' {
            # Codex's description, when it asks leave, is why its sandbox stopped the command.
            if ($Agent -ceq 'codex') { return Get-Field $i 'command' }
            $d = Get-Field $i 'description'; if ($d) { return $d }; return Get-Field $i 'command'
        }
        { $_ -cin 'Read', 'Write', 'Edit', 'MultiEdit' } { $n = Get-BaseName ([string](Get-Field $i 'file_path')); if ($n) { return $n }; return $null }
        'NotebookEdit' { $n = Get-BaseName ([string](Get-Field $i 'notebook_path')); if ($n) { return $n }; return $null }
        { $_ -cin 'Grep', 'Glob' } { return Get-Field $i 'pattern' }
        'WebFetch' { return Get-Field $i 'url' }
        'WebSearch' { return Get-Field $i 'query' }
        { $_ -cin 'Agent', 'Task' } { return Get-Field $i 'description' }
        'ExitPlanMode' {
            $lines = [regex]::Split([string](Get-Field $i 'plan'), '\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]')
            $first = @($lines | Where-Object { [regex]::Replace($_, "^$SPACE+|$SPACE+`$", '') })[0]
            $line = [regex]::Replace([regex]::Replace([string]$first, '^#+', ''), "^$SPACE+|$SPACE+`$", '')
            if ($line) { return $line }; return $null
        }
    }
    $null
}

# The tool by the name the board knows: a Codex patch is an edit, of the files it touches.
function Get-Named([string]$tool, $i) {
    if ($tool -cne 'apply_patch') { return $tool, (Get-Target $tool $i) }
    $files = foreach ($m in [regex]::Matches([string](Get-Field $i 'command'), '(?m)^\*\*\* (?:Add|Update|Delete) File: (.+)$')) { Get-BaseName $m.Groups[1].Value.Trim() }
    $on = @($files) -join ', '
    'Edit', $(if ($on) { $on } else { $null })
}

function Get-Tokens($e) {
    $t = [ordered]@{}
    switch -CaseSensitive (Get-Field $e 'hook_event_name') {
        'SessionStart' { $t['isbell_ask'] = $null; $clear = $CLEAR_TOOL + $CLEAR_WAIT }
        'UserPromptSubmit' {
            $prompt = [string](Get-Field $e 'prompt')
            # Claude Code submits a background task's end itself; the question stays the user's.
            if (-not $prompt.StartsWith('<task-notification>')) { $t['isbell_ask'] = Get-Collapsed $prompt }
            $clear = $CLEAR_TOOL + $CLEAR_WAIT
        }
        'PreToolUse' {
            $tool, $on = Get-Named (Get-Field $e 'tool_name') (Get-Field $e 'tool_input')
            # A request turned down never reaches PostToolUse; the next tool means it is over.
            $t['isbell_tool'] = $tool; $t['isbell_target'] = Get-Collapsed $on
            $clear = $CLEAR_WAIT
        }
        'PermissionRequest' {
            $tool, $on = Get-Named (Get-Field $e 'tool_name') (Get-Field $e 'tool_input')
            $t['isbell_wait_tool'] = $tool; $t['isbell_wait_target'] = Get-Collapsed $on
            $clear = @()
        }
        'PostToolUse' { $clear = $CLEAR_WAIT }
        'Stop' { $clear = $CLEAR_TOOL + $CLEAR_WAIT }
        # pi's extension tells what pi is set to, and nothing else (Get-PiTokens).
        'PiState' { $clear = @() }
        default { return $null }
    }
    foreach ($k in $clear) { $t[$k] = $null }
    $t
}

# A JSON number, as pwsh reads it (long, double) and Windows PowerShell does (int, long, decimal).
function Test-Number($v) { $v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal] }

# What pi's extension told it is set to: its model, its thinking level (none for a model that does
# not think), and the share of its context window used ("?" while unknown) over the window.
function Get-PiTokens($e) {
    $t = [ordered]@{}
    $s = Get-Field $e 'isbell_pi'
    if (-not (Test-Object $s)) { return $t }
    $t['isbell_model'] = Get-Field $s 'model'
    $t['isbell_effort'] = Get-Field $s 'thinking'
    $used, $window = (Get-Field $s 'context_used'), (Get-Field $s 'context_window')
    $t['isbell_context'] = if ((Test-Number $window) -and $window -gt 0) {
        $share = if (Test-Number $used) { [math]::Round([double]$used, 1).ToString('G', $INVARIANT) } else { '?' }
        "$share/$([long][math]::Floor([double]$window))"
    }
    $t
}

# The processes above the hook, nearest first, up to herdr's server: what started that says nothing
# of the agents in its panes. Looked up once for the hook's run.
function Get-Above {
    if ($null -ne $script:above) { return , $script:above }
    # By its key, the quickest way WMI has (a query costs 0.1 s more).
    $process = { param($id) try { [wmi]"Win32_Process.Handle='$id'" } catch { $null } }
    $found = [Collections.Generic.List[object]]::new()
    $p = & $process $PID
    while ($p) {
        $child = $p
        $p = & $process $child.ParentProcessId
        # Windows keeps the id of a parent that has ended, which a later process may have taken.
        if (-not $p -or $p.Name -match '^herdr(\.exe)?$' -or $p.CreationDate -gt $child.CreationDate) { break }
        $found.Add($p)
    }
    $script:above = $found
    , $found
}

# The agent a process is, if any. pi is node there, running pi's launcher and then its package.
function Get-AgentOf($p) {
    if ($p.Name -match '^(claude|codex|pi|agy)(\.exe)?$') { return $Matches[1].ToLowerInvariant() }
    if ($p.Name -match '^node(\.exe)?$' -and
        $p.CommandLine -match '^\s*(?:"[^"]*"|\S+)\s+(?:"[^"]*|\S*)[\\/](?:pi-launcher\.js|pi-coding-agent[\\/])') { return 'pi' }
}

# Whether another agent runs this one, as a command of its own (`claude -p`, `codex exec`): it has
# that agent's pane in its env, but is not the session the pane shows. An agent started by a process
# of its own name, right above it, is one agent; Codex's shared daemon is no one's, though it stays
# under the codex that first started it.
function Test-Nested {
    if ($Agent -ceq 'codex' -and (Test-InCodexDaemon)) { return $false }
    $runs = 0
    $last = $null
    foreach ($p in (Get-Above)) {
        $name = Get-AgentOf $p
        if ($name -and $name -cne $last) { $runs++ }
        $last = $name
    }
    $runs -gt 1
}

# Whether Codex's shared daemon runs the hook, not the codex in the pane: the daemon serves every
# session, with the env of the terminal that first started it, so its HERDR_PANE_ID, if any, names
# some other pane. The nearest codex above the hook says which.
function Test-InCodexDaemon {
    foreach ($p in (Get-Above)) {
        if ($p.Name -match '^codex(\.exe)?$') { return $p.CommandLine -match '^\s*(?:"[^"]*"|\S+)\s+app-server(?:\s|$)' }
    }
    $false
}

function Test-InHerdr { $env:HERDR_ENV -eq '1' -and $env:HERDR_PANE_ID -and $env:HERDR_SOCKET_PATH -and -not (Test-PaneTaken) }

# Whether another agent holds the pane's foreground: it started this one apart (`Start-Process`), with
# the pane in its env but no longer under it, so Test-Nested cannot tell. When herdr cannot say, or this
# agent is not found above the hook, it is not. Looked up once for the hook's run.
function Test-PaneTaken {
    if ($null -ne $script:taken) { return $script:taken }
    $script:taken = $false
    try { $answer = Invoke-Herdr 'pane.process_info' ([ordered]@{ pane_id = $env:HERDR_PANE_ID }) }
    catch { Say "cannot read what the pane runs: $($_.Exception.Message)"; return $false }
    $own = @(foreach ($p in (Get-Above)) { [long]$p.ProcessId })
    if (@(foreach ($p in (Get-Above)) { Get-AgentOf $p }) -cnotcontains $Agent) { return $false }
    $front = @(foreach ($p in (Get-Field (Get-Field (Get-Field $answer 'result') 'process_info') 'foreground_processes')) {
            $run = @{ Name = Get-BaseName ([string](Get-Field $p 'argv0')); CommandLine = [string](Get-Field $p 'cmdline') }
            if (Get-AgentOf $run) { [long](Get-Field $p 'pid') }
        })
    $script:taken = $front.Count -gt 0 -and -not @($front | Where-Object { $own -contains $_ }).Count
    $script:taken
}

function Get-Nanos { ([DateTimeOffset]::UtcNow.UtcTicks - 621355968000000000) * 100 }

# herdr's answer to a request from the pane the agent runs in, through the named pipe it names after
# its socket path, as herdr's own clients ask.
function Invoke-Herdr([string]$method, $params) {
    $request = [ordered]@{ id = "isbell:${Agent}:$(Get-Nanos)"; method = $method; params = $params }
    $pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $env:HERDR_SOCKET_PATH, [IO.Pipes.PipeDirection]::InOut)
    try {
        $pipe.Connect(500)
        $bytes = $UTF8.GetBytes((ConvertTo-JsonText $request) + "`n")
        $pipe.Write($bytes, 0, $bytes.Length)
        $pipe.Flush()
        $read = [IO.StreamReader]::new($pipe, $UTF8).ReadLineAsync()
        if (-not $read.Wait(500)) { throw 'herdr did not answer' }
        if ($read.Result) { Read-Json $read.Result } else { [ordered]@{} }
    } finally { $pipe.Dispose() }
}

# What each agent tells its session by to the commands it runs, as `isbell role` reads it.
$SESSION_VAR = @{ claude = 'CLAUDE_CODE_SESSION_ID'; codex = 'CODEX_THREAD_ID'; pi = 'PI_SESSION_ID'; agy = 'ANTIGRAVITY_CONVERSATION_ID' }

# The role on the pane (`isbell role name` leaves it there) and the session that took it, as this
# agent left them, when that session is the one the pane runs (or ran last): none when there is
# none, or herdr cannot say.
function Get-PaneRole {
    try { $answer = Invoke-Herdr 'agent.get' ([ordered]@{ target = $env:HERDR_PANE_ID }) }
    catch { Say "cannot read the pane's role: $($_.Exception.Message)"; return $null }
    $running = Get-Field (Get-Field $answer 'result') 'agent'
    $tokens = Get-Field $running 'tokens'
    $taken = Get-Field $tokens 'isbell_role_session'
    # A role left by a session before the one the pane ran last is no one's now.
    if ((Get-Field $tokens 'isbell_agent') -cne $Agent -or -not $taken -or $taken -cne (Get-Field $tokens 'isbell_session')) { return $null }
    # agy tells a clear and its own start alike: only after a clear does herdr still have the session
    # before, from its own agy hook, which reports after this one.
    if ($Agent -ceq 'agy' -and (Get-Field (Get-Field $running 'agent_session') 'value') -cne $taken) { return $null }
    [ordered]@{ role = Get-Field $tokens 'isbell_role'; session = $taken }
}

# One argument on a Windows command line, as a program reads it back (quotes, and backslashes before
# them, escaped).
function Format-Argument([string]$s) { '"' + ($s -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }

# The session takes the role `$name`, as `isbell role name` does, so the pane has it. Started apart,
# hidden, so the agent does not wait: herdr already has `$session` running in the pane.
function Start-TakeRole([string]$session, [string]$name, [string]$cwd) {
    $var = $SESSION_VAR[$Agent]
    $isbell = Get-Command isbell -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
    if (-not $isbell) { $isbell = Join-Path $env:LOCALAPPDATA 'isbell\bin\isbell.exe' }
    if (-not $var -or -not (Test-Path -LiteralPath $isbell)) { return }
    # It inherits this process's environment: herdr's pane, and the session as its own.
    [Environment]::SetEnvironmentVariable($var, $session)
    $start = [Diagnostics.ProcessStartInfo]::new($isbell, "role name -- $(Format-Argument $name)")
    $start.UseShellExecute = $true
    $start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
    $start.WorkingDirectory = if ($cwd -and [IO.Directory]::Exists($cwd)) { $cwd } else { $HOME }
    [void][Diagnostics.Process]::Start($start)
}

# The title the agent gave its terminal, as herdr has it: what the session is about, which its list
# shows once the pane is gone. None outside herdr, or from Codex's daemon, whose pane is another's.
function Get-PaneTitle {
    if (-not (Test-InHerdr) -or ($Agent -ceq 'codex' -and (Test-InCodexDaemon))) { return $null }
    try {
        $answer = Invoke-Herdr 'pane.get' ([ordered]@{ pane_id = $env:HERDR_PANE_ID })
        $err = Get-Field $answer 'error'
        if ($err) { Say "herdr has no title for the pane: $(ConvertTo-JsonText $err)"; return $null }
        $title = Get-Collapsed (Get-Field (Get-Field (Get-Field $answer 'result') 'pane') 'terminal_title_stripped')
        if ($title) { $title } else { $null }
    } catch {
        Say "cannot read the pane's title: $($_.Exception.Message)"
        $null
    }
}

# --- agy ----------------------------------------------------------------------------------------

function Get-UserRequest($s) {
    if ($s -isnot [string]) { return '' }
    $m = [regex]::Match($s, "^$SPACE*<USER_REQUEST>\r?\n?([\s\S]*)\r?\n?</USER_REQUEST>")
    if ($m.Success) { return $m.Groups[1].Value }
    [regex]::Replace($s, "^$SPACE*<USER_REQUEST>\r?\n?", '')
}

# agy writes a truncated transcript.jsonl beside an untruncated transcript_full.jsonl.
function Get-FullTranscript($p) {
    $p = Get-AbsolutePath $p
    if (-not $p) { return $null }
    if ((Get-BaseName $p) -ceq 'transcript.jsonl') {
        $full = $p.Substring(0, $p.Length - 'transcript.jsonl'.Length) + 'transcript_full.jsonl'
        if ([IO.File]::Exists($full) -or [IO.Directory]::Exists($full)) { return $full }
    }
    $p
}

function ConvertFrom-Agy($e) {
    if (-not (Test-Object $e)) { return [ordered]@{} }
    $event = switch -CaseSensitive (Get-Field $e 'hookEventName') {
        'SessionStart' { 'SessionStart' }
        'PreInvocation' { 'UserPromptSubmit' }
        'Stop' { 'Stop' }
    }
    $cwd = Get-Field $e 'cwd'
    if (-not (Get-AbsolutePath $cwd)) {
        $paths = @(Get-Field $e 'workspacePaths')
        $cwd = if ($paths.Count -and $paths[0] -is [string]) { $paths[0] }
    }
    $sid = Get-Field $e 'conversationId'
    $root = Get-Field $e 'rootConversationId'
    $out = [ordered]@{
        hook_event_name = $event
        session_id = $sid
        cwd = $cwd
        transcript_path = Get-FullTranscript (Get-Field $e 'transcriptPath')
    }
    # agy gives every subagent its own conversationId while rootConversationId stays the parent
    # session's; mark it as a subagent so Save-Session and herdr skip it like Claude Code's.
    if ($root -is [string] -and $root -and ($sid -isnot [string] -or $root -cne $sid)) {
        $out['agent_id'] = if ($sid) { $sid } else { $root }
    }
    if ($event -ceq 'UserPromptSubmit') { $out['prompt'] = Get-UserRequest (Get-Field $e 'lastUserInput') }
    $out
}

# --- report -------------------------------------------------------------------------------------

function Invoke-Report {
    try {
        $stdin = [IO.MemoryStream]::new()
        [Console]::OpenStandardInput().CopyTo($stdin)
        try { $e = Read-Json ($UTF8.GetString($stdin.ToArray())) } catch { Say $_.Exception.Message; return }
        if ($Agent -ceq 'agy') { $e = ConvertFrom-Agy $e }

        # Neither the pane's session nor one the user would look for: it is the other agent's errand.
        if (Test-Nested) { return }

        try { Save-Session $e }
        # Never in the agent's way: the session is missing from Isbell's list, and its hook output says why.
        catch { Say "cannot record the session: $($_.Exception.Message)" }

        try {
            # A subagent's events would stand in for what the session itself is doing.
            if (-not (Test-InHerdr) -or (Get-Field $e 'agent_id') -or ($Agent -ceq 'codex' -and (Test-InCodexDaemon))) { return }
            $tokens = Get-Tokens $e
            if ($null -eq $tokens) { return }
            # After `/clear`, the role the session before left on the pane, read before this one reports.
            $cleared = (Get-Field $e 'hook_event_name') -ceq 'SessionStart' -and ((Get-Field $e 'source') -ceq 'clear' -or $Agent -ceq 'agy')
            $before = if ($cleared) { Get-PaneRole }
            $pi = Get-PiTokens $e
            foreach ($k in @($pi.Keys)) { $tokens[$k] = $pi[$k] }
            # Which agent reported, so what one leaves in a pane says nothing of the next there.
            $tokens['isbell_agent'] = $Agent
            # Which session runs in the pane, so Isbell's list can lead to it rather than start it again.
            $tokens['isbell_session'] = Get-Field $e 'session_id'
            $mode = Get-Field $e 'permission_mode'
            if ($mode) { $tokens['isbell_mode'] = $mode }
            foreach ($k in @($tokens.Keys)) { if (-not $tokens[$k]) { $tokens[$k] = $null } }
            $answer = Invoke-Herdr 'pane.report_metadata' ([ordered]@{
                    pane_id = $env:HERDR_PANE_ID
                    source = "isbell:$Agent"
                    seq = (Get-Nanos)
                    tokens = $tokens
                })
            $err = Get-Field $answer 'error'
            if ($err) { Say "herdr refused the report: $(ConvertTo-JsonText $err)" }
            elseif ((Get-Field $before 'role') -and (Get-Field $e 'session_id') -and (Get-Field $before 'session') -cne (Get-Field $e 'session_id')) {
                Start-TakeRole (Get-Field $e 'session_id') (Get-Field $before 'role') (Get-Field $e 'cwd')
            }
        }
        # Never in the agent's way: the board shows less, and the agent's hook output says why.
        catch { Say $_.Exception.Message }
    } finally {
        if ($Agent -ceq 'agy') { [Console]::Out.WriteLine('{}') }
    }
}

# --- install, uninstall, status -----------------------------------------------------------------

function Fail([string]$text) { [Console]::Error.WriteLine("agent-hook: $text"); exit 1 }

# The agent's config file, from its name and -ConfigDir.
function Get-ConfigFile {
    $file, $set, $default = switch -CaseSensitive ($Agent) {
        'claude' { 'settings.json', $env:CLAUDE_CONFIG_DIR, '.claude' }
        'codex' { 'hooks.json', $env:CODEX_HOME, '.codex' }
        'pi' { 'extensions/isbell-agent-hook.ts', $env:PI_CODING_AGENT_DIR, '.pi/agent' }
        'agy' { 'hooks.json', $env:AGY_CONFIG_DIR, '.gemini/config' }
        default { Fail 'name the agent: claude, codex, pi or agy' }
    }
    $dir = if ($ConfigDir) { $ConfigDir } elseif ($set) { $set } else { "$HOME/$default" }
    "$dir/$file".Replace('\', '/')
}

function Test-Ours($h) { (Test-Object $h) -and ([string](Get-Field $h 'command')).Contains('/.isbell/hooks/agent-hook.ps1') }

# Whether a Claude Code or Codex entry, a list of hooks, holds this one.
function Test-OursEntry($entry) { [bool](@(Get-Field $entry 'hooks') | Where-Object { Test-Ours $_ }) }

function Read-Config([string]$path) {
    if (-not [IO.File]::Exists($path)) { return , (Copy-Object $null) }
    try { $cfg = Read-Json ([IO.File]::ReadAllText($path, $UTF8)) } catch { Fail "cannot read ${path}: $($_.Exception.Message)" }
    if (-not (Test-Object $cfg)) { Fail "cannot read ${path}: expected a JSON object" }
    , (Copy-Object $cfg)
}

function Write-Config([string]$path, $cfg) { Write-Whole $path ((ConvertTo-JsonText $cfg 2) + "`n") "$path.isbell-tmp" }

# The hooks of Claude Code and Codex: an entry per event, beside the user's own.
function Set-Settings([string]$path, [bool]$install) {
    $settings = Read-Config $path
    $hooks = Copy-Object $settings['hooks']
    foreach ($event in @($hooks.PSBase.Keys)) {
        $kept = @(@($hooks[$event]) | Where-Object { -not (Test-OursEntry $_) })
        if ($kept.Count) { $hooks[$event] = $kept } else { $hooks.Remove($event) }
    }
    if ($install) {
        foreach ($event in $EVENTS.Split(' ')) {
            $entry = [ordered]@{ hooks = @([ordered]@{ type = 'command'; command = $COMMAND; timeout = 5 }) }
            if ($hooks.Contains($event)) { $hooks[$event] = @($hooks[$event]) + @($entry) } else { $hooks[$event] = @($entry) }
        }
    }
    if ($hooks.PSBase.Count) { $settings['hooks'] = $hooks } else { $settings.Remove('hooks') }
    Write-Config $path $settings
}

# agy's hooks: one key of its own, `isbell`.
function Set-Agy([string]$path, [bool]$install) {
    $cfg = Read-Config $path
    if ($install) {
        $spec = [ordered]@{}
        foreach ($event in $AGY_EVENTS.Split(' ')) { $spec[$event] = @([ordered]@{ type = 'command'; command = $COMMAND; timeout = 5 }) }
        $cfg['isbell'] = $spec
    } else { $cfg.Remove('isbell') }
    Write-Config $path $cfg
}

# pi's extension, written out by install: agent-hook.sh's, running this script.
function Get-PiExtension {
    @'
// Isbell's hook for pi, written by agent-hook.ps1 (install pi); installing again overwrites it.
// pi's events, told as Claude Code tells its hooks, go to the same agent-hook.ps1, which records the
// session and tells herdr what the turn was asked and the tool it runs, and what pi is set to.
// @ts-nocheck
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const HOOK = path.join(os.homedir(), ".isbell/hooks/agent-hook.ps1");
// pi's tools by the names the board knows them by (Claude Code's).
const TOOLS = { bash: "Bash", read: "Read", write: "Write", edit: "Edit", grep: "Grep", find: "Glob" };

// One report at a time, in the order pi's events came, as an agent runs its hooks.
let queue = Promise.resolve();

function report(ctx, event) {
  // A session pi keeps no file of (--no-session) cannot be resumed: it is told to herdr, not recorded.
  const kept = ctx.sessionManager.getSessionFile?.();
  const e = { ...event, cwd: ctx.cwd, session_id: kept ? ctx.sessionManager.getSessionId() : undefined, transcript_path: kept };
  const ran = queue.then(() => run(e));
  queue = ran;
  // What the hook says went wrong shows on pi's screen, when it has one. Off the queue: a context
  // pi has since replaced may throw, and the reports after it still go.
  ran.then(err => {
    if (err && ctx.hasUI) ctx.ui.notify("isbell hook: " + err, "warning");
  });
}

/** Runs the hook with the event; what it says went wrong, if anything. */
function run(e) {
  return new Promise(resolve => {
    // Its output stays off pi's screen.
    const child = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", HOOK, "report", "pi"], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    let err = "";
    child.stderr.on("data", d => (err += d));
    child.on("error", x => resolve(String(x)));
    child.on("close", () => resolve(err.trim()));
    child.stdin.end(JSON.stringify(e));
  });
}

// The file a tool works on, where Claude Code's tools give it.
const toolInput = args =>
  args && typeof args === "object" && "path" in args ? { ...args, file_path: args.path } : args;

// What pi is set to: its model, its thinking level where the model thinks (as pi's footer shows
// it), and how full its context is (no share right after a compaction).
function settings(pi, ctx, model = ctx.model, level = pi.getThinkingLevel?.()) {
  const usage = ctx.getContextUsage?.();
  return {
    model: model?.id,
    thinking: model?.reasoning ? level : undefined,
    context_used: usage?.percent ?? undefined,
    context_window: usage?.contextWindow,
  };
}

export default function (pi) {
  // Each report tells what pi is set to as well, for Isbell to show without reading pi's screen.
  const tell = (ctx, event, model, level) =>
    report(ctx, { ...event, isbell_pi: settings(pi, ctx, model, level) });
  // /new is pi's /clear.
  pi.on("session_start", (e, ctx) =>
    tell(ctx, { hook_event_name: "SessionStart", source: e.reason === "new" ? "clear" : undefined }));
  pi.on("input", (e, ctx) => {
    // What an extension sends in is not what the session was asked.
    if (e.source !== "extension") tell(ctx, { hook_event_name: "UserPromptSubmit", prompt: e.text });
  });
  pi.on("tool_execution_start", (e, ctx) => {
    // A call another tool made stands in for that tool.
    if (e.parentToolCallId) return;
    const tool_name = TOOLS[e.toolName] ?? e.toolName;
    tell(ctx, { hook_event_name: "PreToolUse", tool_name, tool_input: toolInput(e.args) });
  });
  pi.on("tool_execution_end", (e, ctx) => {
    if (!e.parentToolCallId) tell(ctx, { hook_event_name: "PostToolUse" });
  });
  pi.on("agent_settled", (_e, ctx) => tell(ctx, { hook_event_name: "Stop" }));
  // A compaction, /compact's included, empties the context with no turn to tell of it.
  pi.on("session_compact", (_e, ctx) => tell(ctx, { hook_event_name: "PiState" }));
  // Chosen with /model, /thinking or a key: told as the event has it, ahead of pi's own state.
  pi.on("model_select", (e, ctx) => tell(ctx, { hook_event_name: "PiState" }, e.model));
  pi.on("thinking_level_select", (e, ctx) => tell(ctx, { hook_event_name: "PiState" }, undefined, e.level));
}
'@
}

function Invoke-Install {
    $path = Get-ConfigFile
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($INSTALLED))
    if ($PSCommandPath.Replace('\', '/') -ne $INSTALLED) { [IO.File]::Copy($PSCommandPath, $INSTALLED, $true) }
    switch -CaseSensitive ($Agent) {
        # pi loads every extension in the directory; the file is written whole or not at all.
        'pi' { Write-Whole $path ((Get-PiExtension).Replace("`r`n", "`n") + "`n") "$path.tmp" }
        'agy' { Set-Agy $path $true }
        default { Set-Settings $path $true }
    }
    "registered in $path"
    'Sessions are recorded in ~/.isbell/sessions, for Isbell to list and resume.'
    switch -CaseSensitive ($Agent) {
        'pi' { "pi sessions started from now on report; running ones do once restarted. For its status on`nthe board, herdr's own integration: herdr integration install pi." }
        'agy' { "agy sessions started from now on report; running ones do once restarted. For its status on`nthe board, herdr's own integration: herdr integration install antigravity-cli." }
        'codex' { "Codex asks to trust the new hooks when it next starts: choose Trust all. They report from`nCodex started with --no-daemon, as Isbell starts it; its shared daemon runs them outside the pane." }
        default { 'Claude Code sessions started from now on report to herdr; running ones do once restarted.' }
    }
}

function Invoke-Uninstall {
    $path = Get-ConfigFile
    # The script stays: the other agents may still run it.
    switch -CaseSensitive ($Agent) {
        'pi' { if ([IO.File]::Exists($path)) { [IO.File]::Delete($path) } }
        'agy' { Set-Agy $path $false }
        default { Set-Settings $path $false }
    }
    "removed from $path"
}

function Invoke-Status {
    $path = Get-ConfigFile
    if ([IO.File]::Exists($INSTALLED)) {
        $have = ([regex]::Match([IO.File]::ReadAllText($INSTALLED), '(?m)^\$ISBELL_HOOK_VERSION = (\d+)')).Groups[1].Value
        if ($have -eq "$ISBELL_HOOK_VERSION") { "installed: $INSTALLED (v$have)" } else { "installed: $INSTALLED (v$have, this is v${ISBELL_HOOK_VERSION}: run install again)" }
    } else { "not installed: no $INSTALLED" }
    if ($Agent -ceq 'pi') {
        if ([IO.File]::Exists($path)) { "registered in $path"; return } else { "not registered in $path"; exit 1 }
    }
    $cfg = Read-Config $path
    if ($Agent -ceq 'agy') {
        $events = $AGY_EVENTS.Split(' ')
        $have = @($events | Where-Object { @(Get-Field $cfg['isbell'] $_) | Where-Object { Test-Ours $_ } }).Count
    } else {
        $events = $EVENTS.Split(' ')
        $have = @($events | Where-Object { @(Get-Field $cfg['hooks'] $_) | Where-Object { Test-OursEntry $_ } }).Count
    }
    "registered for $have of $($events.Count) events in $path"
    if ($have -ne $events.Count) { exit 1 }
}

if ($Action -cne 'report') { $ErrorActionPreference = 'Stop' }
switch -CaseSensitive ($Action) {
    'report' { Invoke-Report; exit 0 }
    'install' { Invoke-Install }
    'uninstall' { Invoke-Uninstall }
    'status' { Invoke-Status }
    default {
        Get-Content -LiteralPath $PSCommandPath -TotalCount 11 | ForEach-Object { $_ -replace '^# ?', '' }
        if ($Action) { exit 1 }
    }
}
