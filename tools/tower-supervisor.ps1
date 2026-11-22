# tower-supervisor.ps1: keeps Tower (new-vegas-shelter, port 7078) running. Started by START-TOWER.cmd. Copied from cp2077-live 2026-11-22.
#
#  - Tower exits with code 75  -> restart right away (requested restart, e.g. after an update)
#  - Tower exits with code 0   -> stop (normal shutdown)
#  - Tower crashes             -> restart after 3 s
#  - 3 crashes within 2 min    -> SAFE MODE: run the standalone job runner for 2 min so fixes can
#                                 still be delivered into .agent/queue, then try Tower again.

param([switch]$Autostart)

$root  = Split-Path $PSScriptRoot -Parent
$tower = Join-Path $root "tower"
$runner = Join-Path $PSScriptRoot "agent-runner.ps1"
$env:TOWER_SUPERVISED = "1"
$host.UI.RawUI.WindowTitle = "NV Tower (supervisor) - close to stop Tower"

function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Say($msg, $color = "Gray") { Write-Host ("{0}  {1}" -f (Get-Date -Format HH:mm:ss), $msg) -ForegroundColor $color }

# An older Tower (e.g. started by the job runner) may still hold the port: stop it, but only if it is ours.
$old = Get-NetTCPConnection -LocalPort 7078 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($old) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($old.OwningProcess)" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -match 'server\.ts') {
        Say "stopping an older Tower (pid $($old.OwningProcess)) that still holds port 7078" Yellow
        Stop-Process -Id $old.OwningProcess -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    } else {
        Say "port 7078 is used by another program ($($proc.Name)); Tower will fail to start" Red
    }
}

$crashes = New-Object System.Collections.Generic.List[datetime]
$first = $true
Say "Tower supervisor started (repo $root)" Cyan

while ($true) {
    Refresh-Path
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Say "node not found on PATH. Install Node.js 24 LTS. Falling back to the job runner for 2 min." Red
        & $runner -DurationSeconds 120 -Label "safe-mode"
        continue
    }
    $nodeArgs = @("src/server.ts")
    if ($first -and -not $Autostart) { $nodeArgs += "--open" }
    $first = $false

    Push-Location $tower
    Say "starting Tower" Green
    & node @nodeArgs
    $code = $LASTEXITCODE
    Pop-Location

    if ($code -eq 0) { Say "Tower stopped normally." Cyan; break }
    if ($code -eq 75) { Say "restart requested" Yellow; continue }

    Say "Tower exited with code $code" Red
    $now = Get-Date
    $crashes.Add($now)
    $recent = @($crashes | Where-Object { ($now - $_).TotalSeconds -lt 120 })
    if ($recent.Count -ge 3) {
        Say "SAFE MODE: Tower crashed $($recent.Count) times in 2 min. Running the job runner for 2 min so a fix can be delivered." Magenta
        $crashes.Clear()
        & $runner -DurationSeconds 120 -Label "safe-mode"
        Say "leaving safe mode, trying Tower again" Yellow
    } else {
        Start-Sleep -Seconds 3
    }
}
Say "supervisor exiting" DarkGray
Start-Sleep -Seconds 3
