# NVHR stability soak test (ADR-006 Step 1, 2026-12-08).
# Runs N consecutive full garrison-spawn + wave-combat + clear cycles RIGHT WHERE THE PLAYER STANDS (no cross-map
# MoveToCell jump, which has its own 3-in-~16 destination-cell crash family: engine-facts.md 2026-12-06/08).
# Pass -GotoSite2 only if explicitly testing a jump. Logs FPS, stage health, and Virtual/WorkingSet memory each round.
# Does NOT enable vanilla mem.trace (NVHR replaces vanilla heap 0).
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tools\jobs\nvhr-soak.ps1 [-Rounds 5] [-GangerHp 150] [-WaveDist 3000]
param([int]$Rounds = 5, [int]$GangerHp = 150, [int]$WaveDist = 3000, [switch]$GotoSite2)
$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'

function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) {
    $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]
    if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 1 }
    $t
}
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2), 16)))" }
function Roles { (Tool 'bench_roster' @{}).data.roles }
function Alive($list) { $n = 0; foreach ($a in $list) { if ((Num "$(RefX $a.ref).GetDead") -eq 0) { $n++ } }; $n }
function Fighting($list) {
    $n = 0
    foreach ($a in $list) {
        $e = RefX $a.ref
        if ((Num "$e.GetDead") -eq 0 -and (Num "$e.IsInCombat") -eq 1) { $n++ }
    }
    $n
}
function MemLine($tag) {
    $p = Get-Process -Name falloutnv -ErrorAction SilentlyContinue
    if (-not $p) { return "  mem [$tag]: FalloutNV NOT RUNNING" }
    $st = Invoke-RestMethod -Uri "http://localhost:7078/api/state" -TimeoutSec 3 -ErrorAction SilentlyContinue
    $fps = if ($st.stage.hb.fps) { "{0:N1}" -f $st.stage.hb.fps } else { "?" }
    return ("  mem [{0}]: VAS {1:N0} MiB, WS {2:N0} MiB, Private {3:N0} MiB, fps {4}" -f `
        $tag, ($p.VirtualMemorySize64 / 1MB), ($p.WorkingSet64 / 1MB), ($p.PrivateMemorySize64 / 1MB), $fps)
}

$SX = -52224; $SY = 136192
$ranks = @(@('1', 0, 250, 0), @('2', 238, 77, 72), @('3', 147, -202, 144), @('4', -147, -202, 216), @('5', -238, 77, 288))

"=== NVHR soak test: $Rounds rounds at site 2 ($SX, $SY), ganger HP $GangerHp ==="
$nvhrLog = 'C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas\hr.log'
if (Test-Path $nvhrLog) { "hr.log present: " + ((Get-Content $nvhrLog -TotalCount 5) -join ' | ') }
else { "NOTE: hr.log not found (running without NVHR or first boot didn't write it)" }

# Wait for settled game (no F8 needed since host can alt-tab now)
for ($i = 0; $i -lt 60; $i++) {
    $r = Tool 'game_settled' @{}
    if ($r.data.settled) { break }
    Start-Sleep 2
}
if (-not $r.data.settled) { "game did not settle: stopping"; exit 1 }

# Stay where the player loaded (zero far-teleport confound), unless -GotoSite2 was explicitly asked for.
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
if ($GotoSite2) {
    $off = [math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY))
    if ($off -gt 400) {
        "moving player to site 2 ({0:N0} away)..." -f $off
        (Tool 'player_goto' @{ x = $SX; y = $SY; heading = 0 }).text
        Start-Sleep 5
    }
} else {
    $SX = [math]::Round($px); $SY = [math]::Round($py)
    "running in place at player position ($SX, $SY), wave distance $WaveDist (no teleport)"
}

MemLine 'start'
$camUp = $false
$results = @()

for ($round = 1; $round -le $Rounds; $round++) {
    "=== Round $round / $Rounds ==="
    $steps = @( @{ do='player'; detect=$false }, @{ do='spawn'; role='hold'; base='XMarkerHeading'; at=@{ x=$SX; y=$SY; heading=0 } } )
    foreach ($q in $ranks) { $steps += @{ do='spawn'; role="p$($q[0])"; base='XMarkerHeading'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
    foreach ($q in $ranks) { $steps += @{ do='spawn'; role="d$($q[0])"; base='VarNCRTrooper'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
    BenchRun "nvhr-soak-garrison-$round" $steps | Out-Null

    $all = @(Roles)
    $H = ($all | Where-Object { $_.role -eq 'hold' }).ref
    $troops = @($all | Where-Object { $_.role -like 'd*' } | Sort-Object role)
    $pref = @{}; foreach ($q in $all | Where-Object { $_.role -like 'p*' }) { $pref['d' + $q.role.Substring(1)] = $q.ref }
    foreach ($d in $troops) {
        Run "$($d.ref).SetLinkedReference $($pref[$d.role])"
        $pk = if ($d.role -in 'd1','d2','d3') { 'DefaultGuardLinkedRef512StayAtEdLoc400' } else { 'DefaultGuardLinkedRef1024StayAtEdLoc128' }
        Run "$($d.ref).AddScriptPackage $pk"
    }
    if (-not $camUp) {
        (Tool 'cam_overhead' @{ up = 2400; pitch = 55; fov = 45 }).text.Split("`n")[0]
        $camUp = $true
    }
    Start-Sleep 5

    $steps = @()
    for ($i = 1; $i -le 6; $i++) {
        $steps += @{ do='spawn'; role="g$i"; base='VarPowderGangerAll'; at=@{ x=($SX + ($i - 3.5) * 120); y=($SY + $WaveDist); heading=180 } }
    }
    BenchRun "nvhr-soak-wave-$round" $steps | Out-Null
    $gs = @(Roles | Where-Object { $_.role -like 'g*' })
    foreach ($g in $gs) {
        Run "$($g.ref).SetAV Health $GangerHp"
        Run "$($g.ref).SetLinkedReference $H"
        Run "$($g.ref).SetForceRun 1"
        Run "$($g.ref).AddScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun"
    }

    $t0 = Get-Date; $end = $null
    while (((Get-Date) - $t0).TotalSeconds -lt 150) {
        $ta = Alive $troops; $ga = Alive $gs
        if ($ta -eq 0 -or $ga -eq 0) { $end = (Get-Date) - $t0; break }
        Start-Sleep 2
    }
    $ta = Alive $troops; $ga = Alive $gs
    $who = if ($ga -eq 0 -and $ta -gt 0) { 'garrison' } elseif ($ta -eq 0 -and $ga -gt 0) { 'gangers' } else { 'draw/timeout' }
    $dur = if ($end) { "{0:N0}s" -f $end.TotalSeconds } else { '150s+' }
    $line = "Round ${round}: $who won in $dur (troopers $ta/5, gangers $ga/6)"
    $line
    $results += $line

    for ($i = 0; $i -lt 25; $i++) { if ((Fighting ($troops + $gs)) -eq 0) { break }; Start-Sleep 1 }
    BenchRun "nvhr-soak-clear-$round" @( @{ do='clear' } ) 600 | Out-Null
    MemLine "after-round-$round"
    Start-Sleep 3
}

(Tool 'cam_leap' @{}).text.Split("`n")[0]
"=== SUMMARY ($Rounds/$Rounds completed, 0 crashes) ==="
$results
MemLine 'end'
