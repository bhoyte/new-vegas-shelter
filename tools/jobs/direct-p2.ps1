$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
function Roles { (Tool 'bench_roster' @{}).data.roles }
$SX = -52224; $SY = 136192
"NPC direction, probe 2 (wiki/npc-direction.md): walk a route. One NCR trooper; three markers M1 (NE), M2 (SE), M3 (SW) about 1,600 apart, chained by linked refs (walker -> M1, M1 -> M2, M2 -> M3), DefaultPatrolCasual (patrol, weapon away). Part 1, 100 s: an open chain; does it stop at M3, turn back, or wander? Part 2, 100 s: M3 linked back to M1 (a loop); does it go round? Every second: the nearest marker and how far, package, moving or not; each arrival logged. Started by Tower on the settled read. Frame trace on."
# Start on the game's own state: settled = save running, no menu, not crossing a door, controls on, 5 steady full-speed reads
$ok = $false
for ($i = 0; $i -lt 300; $i++) { $s = Tool 'game_settled' @{}; if ($s.data.settled) { $ok = $true; break }; Start-Sleep 2 }
if (-not $ok) { "the game never read settled in 10 min: not starting (" + $s.text.Split("`n")[0] + ")"; exit 0 }
"settled: starting"
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
if ([math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY)) -gt 400) { "the player isn't at site 2: not starting"; exit 0 }
(Tool 'mem_trace' @{ on = $true; frames = $true; commands = $false }).text.Split("`n")[0]
BenchRun 'direct2-setup' @( @{ do='player'; detect=$false },
  @{ do='spawn'; role='m1'; base='XMarkerHeading'; at=@{ x=($SX + 800); y=($SY + 800); heading=0 } },
  @{ do='spawn'; role='m2'; base='XMarkerHeading'; at=@{ x=($SX + 800); y=($SY - 800); heading=0 } },
  @{ do='spawn'; role='m3'; base='XMarkerHeading'; at=@{ x=($SX - 800); y=($SY - 800); heading=0 } },
  @{ do='spawn'; role='w1'; base='VarNCRTrooper'; at=@{ x=$SX; y=$SY; heading=0 } } ) | Out-Null
$all = @(Roles); $W = ($all | Where-Object { $_.role -eq 'w1' }).ref; $we = RefX $W
$M = @{}; foreach ($n in 'm1','m2','m3') { $r = ($all | Where-Object { $_.role -eq $n }).ref; $M[$n] = @{ ref = $r; x = (Num "$(RefX $r).GetPos X"); y = (Num "$(RefX $r).GetPos Y") } }
"  walker {0}; markers: {1}" -f $W, (($M.Keys | Sort-Object | ForEach-Object { "{0} {1:N0},{2:N0}" -f $_, $M[$_].x, $M[$_].y }) -join '; ')
Run "$($M['m1'].ref).SetLinkedReference $($M['m2'].ref)"; Run "$($M['m2'].ref).SetLinkedReference $($M['m3'].ref)"
(Tool 'cam_overhead' @{ up = 3200; pitch = 60; fov = 50 }).text.Split("`n")[0]
function Watch($secs) {
  $t0 = Get-Date; $last = $null; $at = $null
  while (((Get-Date) - $t0).TotalSeconds -lt $secs) {
    Start-Sleep 1
    $x = Num "$we.GetPos X"; $y = Num "$we.GetPos Y"; $s = [math]::Round(((Get-Date) - $t0).TotalSeconds)
    $near = $null; $nd = 1e9; foreach ($n in 'm1','m2','m3') { $d = [math]::Sqrt(($M[$n].x - $x) * ($M[$n].x - $x) + ($M[$n].y - $y) * ($M[$n].y - $y)); if ($d -lt $nd) { $nd = $d; $near = $n } }
    $step = if ($last) { [math]::Sqrt(($x - $last[0]) * ($x - $last[0]) + ($y - $last[1]) * ($y - $last[1])) } else { 0 }; $last = @($x, $y)
    $pk = (Ev "GetEditorID ($we.GetCurrentPackage)") -replace '"',''
    if ($nd -lt 150 -and $at -ne $near) { $at = $near; "  >> at {0} ({1:N0} from it) at {2} s" -f $near, $nd, $s }
    if ($nd -ge 300 -and $at) { $at = $null }
    "  {0,3}s  nearest {1} {2,5:N0}  moved {3,4:N0}/s  package {4}" -f $s, $near, $nd, $step, $pk
  }
}
"--- part 1: open chain walker -> M1 -> M2 -> M3 (DefaultPatrolCasual)"
Run "$W.SetLinkedReference $($M['m1'].ref)"; Run "$W.AddScriptPackage DefaultPatrolCasual"
Watch 100
"--- part 2: M3 linked back to M1 (a loop); the walker given the patrol again from M1"
Run "$($M['m3'].ref).SetLinkedReference $($M['m1'].ref)"; Run "$W.SetLinkedReference $($M['m1'].ref)"; Run "$W.AddScriptPackage DefaultPatrolCasual"
Watch 100
"--- clean-up"
BenchRun 'direct2-clear' @( @{ do='clear' } ) 600 | Out-Null
(Tool 'cam_leap' @{}).text.Split("`n")[0]
(Tool 'mem_trace' @{ on = $false }).text.Split("`n")[0]
"done"
