# agent-runner.ps1 — lets Claude run jobs on this PC during a session.
#
# Claude drops PowerShell scripts into  .agent\queue\  (e.g. 010-install-node.ps1).
# This runner starts each one in its own process, in name order, and writes:
#   .agent\out\<job>.log    combined stdout + stderr
#   .agent\out\<job>.exit   exit code, written when the job finishes
#   .agent\runner.json      heartbeat (updated every second) so Claude knows the runner is alive
# To stop a running job, Claude drops  .agent\queue\<job>.stop
#
# Close this window to stop the runner. Nothing runs unless this window is open.
#
# Normally Tower runs jobs itself (tower/src/ops.ts). This standalone runner is the fallback:
# the Tower supervisor starts it in "safe mode" when Tower keeps crashing, so fixes can still land.

param(
    [int]$DurationSeconds = 0,   # 0 = run until the window is closed
    [string]$Label = "standalone"
)

$ErrorActionPreference = "Continue"
$root  = Split-Path $PSScriptRoot -Parent
$agent = Join-Path $root ".agent"
$queue = Join-Path $agent "queue"
$out   = Join-Path $agent "out"
$done  = Join-Path $agent "done"
foreach ($d in @($agent, $queue, $out, $done)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }

if ($DurationSeconds -eq 0) { $host.UI.RawUI.WindowTitle = "Claude agent runner (close to stop)" }
Write-Host "Claude agent runner [$Label] watching $queue" -ForegroundColor Cyan
Write-Host "Close this window to stop it." -ForegroundColor DarkGray

$jobs = @{}   # name -> Process
$started = Get-Date

function Refresh-Path {
    $m = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $u = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$m;$u"
}

$until = if ($DurationSeconds -gt 0) { (Get-Date).AddSeconds($DurationSeconds) } else { [datetime]::MaxValue }
while ((Get-Date) -lt $until) {
    # launch new jobs
    Get-ChildItem -Path $queue -Filter *.ps1 -ErrorAction SilentlyContinue | Sort-Object Name | ForEach-Object {
        $name = $_.BaseName
        $script = Join-Path $done $_.Name
        Move-Item -Force $_.FullName $script
        $log = Join-Path $out "$name.log"
        $err = Join-Path $out "$name.err.log"
        Remove-Item -ErrorAction SilentlyContinue (Join-Path $out "$name.exit")
        Refresh-Path
        $env:CP_ROOT = $root
        Write-Host ("{0}  start {1}" -f (Get-Date -Format HH:mm:ss), $name) -ForegroundColor Yellow
        $p = Start-Process -FilePath "powershell.exe" `
            -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$script`"") `
            -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError $err `
            -WindowStyle Hidden -PassThru
        $null = $p.Handle   # keep the handle so ExitCode is readable later
        Set-Content -Path (Join-Path $out "$name.pid") -Value $p.Id
        $jobs[$name] = $p
    }

    # stop requests
    Get-ChildItem -Path $queue -Filter *.stop -ErrorAction SilentlyContinue | ForEach-Object {
        $name = $_.BaseName
        Remove-Item -Force $_.FullName
        if ($jobs.ContainsKey($name) -and -not $jobs[$name].HasExited) {
            & taskkill.exe /PID $jobs[$name].Id /T /F | Out-Null
            Write-Host ("{0}  stopped {1}" -f (Get-Date -Format HH:mm:ss), $name) -ForegroundColor Magenta
        }
    }

    # finished jobs
    foreach ($name in @($jobs.Keys)) {
        $p = $jobs[$name]
        if ($p.HasExited) {
            $code = $p.ExitCode
            Set-Content -Path (Join-Path $out "$name.exit") -Value "$code"
            $color = if ($code -eq 0) { "Green" } else { "Red" }
            Write-Host ("{0}  done  {1} (exit {2})" -f (Get-Date -Format HH:mm:ss), $name, $code) -ForegroundColor $color
            $jobs.Remove($name)
        }
    }

    # heartbeat
    $running = @($jobs.Keys) -join ","
    $hb = '{"label":"' + $Label + '","pid":' + $PID + ',"started":"' + $started.ToString("s") + '","now":"' + (Get-Date).ToString("s") + '","running":"' + $running + '"}'
    # best effort: a reader (Tower) may have the file open for a moment
    try { Set-Content -Path (Join-Path $agent "runner.json") -Value $hb -ErrorAction Stop } catch { }

    Start-Sleep -Milliseconds 1000
}
Remove-Item -ErrorAction SilentlyContinue (Join-Path $agent "runner.json")
Write-Host "runner [$Label] finished" -ForegroundColor DarkGray
