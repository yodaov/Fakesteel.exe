param([switch]$Stop, [switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$gameUrl = 'http://127.0.0.1:5173/'
$gameFolder = $PSScriptRoot
function Get-GameHealth {
    try { return Invoke-RestMethod -Uri ($gameUrl + '__fakesteel/health') -TimeoutSec 1 } catch { return $null }
}
try {
    $gameHealth = Get-GameHealth
    if ($Stop) {
        if ($gameHealth -and $gameHealth.app -eq 'FakeSteel') {
            $gameState = Get-Content -LiteralPath (Join-Path $gameHealth.folder '.server-state.json') -Raw | ConvertFrom-Json
            if ($gameState.pid -ne $gameHealth.pid) { throw 'The saved server identity does not match the running game.' }
            Invoke-RestMethod -Uri ($gameUrl + '__fakesteel/stop') -Method Post -Headers @{'X-FakeSteel-Token'=$gameState.token} -TimeoutSec 3 | Out-Null
            Write-Host 'FakeSteel stopped. You can close its browser tab.'
        } else { Write-Host 'FakeSteel is not running.' }
        exit 0
    }
    if (!(Test-Path -LiteralPath (Join-Path $gameFolder 'dist/index.html'))) { throw 'The game files are missing. Extract the entire ZIP before launching.' }
    if (!$gameHealth) {
        $gameNode = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
        if (!$gameNode) { throw 'Node.js is missing. Install Node.js 20 or newer, then launch again.' }
        # Explorer brokers this launch, outside Codex and its child-process job.
        # Windows Script Host hides only the small local server console.
        $gameShell = New-Object -ComObject Shell.Application
        $gameArgs = '"' + (Join-Path $gameFolder 'start-server.vbs') + '" "' + $gameNode + '"'
        $gameShell.ShellExecute('wscript.exe', $gameArgs, $gameFolder, 'open', 0)
        $gameDeadline = [DateTime]::UtcNow.AddSeconds(15)
        do {
            Start-Sleep -Milliseconds 250
            $gameHealth = Get-GameHealth
        } while (!$gameHealth -and [DateTime]::UtcNow -lt $gameDeadline)
    }
    if (!$gameHealth -or $gameHealth.app -ne 'FakeSteel') { throw 'The game could not start. Port 5173 may be in use. See server.log in the game folder.' }
    if (!$gameHealth.standalone) { throw 'An old Codex preview is using the game port. Close that preview server, then launch again.' }
    if (!$NoOpen) {
        $gameBrowserShell = New-Object -ComObject Shell.Application
        $gameBrowserShell.ShellExecute($gameUrl, '', '', 'open', 1)
    }
    Write-Host 'FakeSteel is running independently. You can close Codex.'
    exit 0
} catch {
    Write-Host ('Launch failed: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}

