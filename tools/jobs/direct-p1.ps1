$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
function Roles { (Tool 'bench_roster' @{}).data.roles }
$SX = -52224; $SY = 136192
"NPC direction, probe 1 (wiki/npc-direction.md): walk to a point, stand; then run to another. One NCR trooper placed at the site; marker A 1,500 east, marker B 1,500 west. Walk: linked to A, DefaultTravelToLinkedPackage64 (Must Reach + Must Complete, radius 64). Run: linked to B, DefaultTravelToLinkedPackage (adds Always Run). Every second: position, distance to the marker, current package, speed; then 20 s at rest. Started by Tower when the game reads settled (host: 'You can start the test yourself'). Frame trace on."
# Start on the game's own state: settled = save running, no menu, not crossing a door, controls on, 5 steady full-speed reads
$ok = $false
for ($i = 0; $i -lt 300; $i++) { $s = Tool 'game_settled' @{}; if ($s.data.settled) { $ok = $true; break }; Start-Sleep 2 }
if (-not $ok) { "the game never read settled in 10 min: not starting (" + $s.text.Split("`n")[0] + ")"; exit 0 }
"settled: starting"
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
if ([math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY)) -gt 400) { "the player isn't at site 2: not starting"; exit 0 }
(Tool 'mem_trace' @{ on = $true; frames = $true; commands = $false }).text.Split("`n")[0]
BenchRun 'direct1-setup' @( @{ do='player'; detect=$false },
  @{ do='spawn'; role='mA'; base='XMarkerHeading'; at=@{ x=($SX + 1500); y=$SY; heading=90 } },
  @{ do='spawn'; role='mB'; base='XMarkerHeading'; at=@{ x=($SX - 1500); y=$SY; heading=270 } },
  @{ do='spawn'; role='w1'; base='VarNCRTrooper'; at=@{ x=$SX; y=($SY + 200); heading=90 } } ) | Out-Null
$all = @(Roles); $W = ($all | Where-Object { $_.role -eq 'w1' }).ref; $A = ($all | Where-Object { $_.role -eq 'mA' }).ref; $B = ($all | Where-Object { $_.role -eq 'mB' }).ref
$we = RefX $W
$pa = @((Num "$(RefX $A).GetPos X"), (Num "$(RefX $A).GetPos Y")); $pb = @((Num "$(RefX $B).GetPos X"), (Num "$(RefX $B).GetPos Y"))
"  walker {0} ({1}), package now {2}; A at {3:N0},{4:N0}; B at {5:N0},{6:N0}" -f $W, (Ev "GetEditorID ($we.GetBaseObject)"), (Ev "GetEditorID ($we.GetCurrentPackage)"), $pa[0], $pa[1], $pb[0], $pb[1]
(Tool 'cam_overhead' @{ up = 3200; pitch = 60; fov = 50 }).text.Split("`n")[0]
function Leg($name, $marker, $mp, $package, $limit) {
  "--- $name"
  Run "$W.SetLinkedReference $marker"; Run "$W.AddScriptPackage $package"
  $t0 = Get-Date; $last = $null; $path = 0.0; $arrived = $null; $still = 0
  $x0 = Num "$we.GetPos X"; $y0 = Num "$we.GetPos Y"; $straight = [math]::Sqrt(($mp[0] - $x0) * ($mp[0] - $x0) + ($mp[1] - $y0) * ($mp[1] - $y0))
  "  start {0:N0} from the marker" -f $straight
  while (((Get-Date) - $t0).TotalSeconds -lt $limit) {
    Start-Sleep 1
    $x = Num "$we.GetPos X"; $y = Num "$we.GetPos Y"; $s = [math]::Round(((Get-Date) - $t0).TotalSeconds)
    $d = [math]::Sqrt(($mp[0] - $x) * ($mp[0] - $x) + ($mp[1] - $y) * ($mp[1] - $y))
    $step = if ($last) { [math]::Sqrt(($x - $last[0]) * ($x - $last[0]) + ($y - $last[1]) * ($y - $last[1])) } else { 0 }; $path += $step; $last = @($x, $y)
    $pk = (Ev "GetEditorID ($we.GetCurrentPackage)") -replace '"',''
    "  {0,3}s  to marker {1,5:N0}  moved {2,4:N0}/s  running {3}  package {4}" -f $s, $d, $step, (Num "$we.IsRunning"), $pk
    if (-not $arrived -and $d -lt 150 -and $step -lt 10) { $still++ } else { if (-not $arrived) { $still = 0 } }
    if (-not $arrived -and $still -ge 2) { $arrived = $s; "  arrived (within 150, standing) at {0} s; path walked {1:N0} vs straight {2:N0}" -f $s, $path, $straight }
    if ($arrived -and $s -ge $arrived + 20) { break }
  }
  if (-not $arrived) { "  NOT arrived after $limit s ({0:N0} from the marker)" -f $d }
}
Leg 'walk to A (DefaultTravelToLinkedPackage64)' $A $pa 'DefaultTravelToLinkedPackage64' 120
Leg 'run to B (DefaultTravelToLinkedPackage, Always Run)' $B $pb 'DefaultTravelToLinkedPackage' 90
"--- clean-up"
BenchRun 'direct1-clear' @( @{ do='clear' } ) 600 | Out-Null
(Tool 'cam_leap' @{}).text.Split("`n")[0]
(Tool 'mem_trace' @{ on = $false }).text.Split("`n")[0]
"done"
