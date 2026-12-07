$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
function Roles { (Tool 'bench_roster' @{}).data.roles }
# The spot (Tower's map, world-cells.json furniture): three chairs, three mattresses and an idle marker around a ruined
# house north-east of Nellis, no NPCs placed within 4,000, two creatures (a Mister Gutsy among them).
$FX = 26480; $FY = 136970
$PX = 26480; $PY = 136500   # the player (camera) stands 470 south, out of the way
"NPC direction, probe 3 (wiki/npc-direction.md): hang around a spot. Tower moves the player to a spot it found on its map with chairs, mattresses and an idle marker, north-east of Nellis; then one NCR trooper is placed 600 off and given DefaultSandboxLinkedMarker256NoSleepNoWander (00129113) linked to a marker among the chairs. 150 s: where it goes, whether it sits (GetSitting: 0 no, 1-2 sitting down, 3 seated, 4 getting up), idles, package. Then the same with DefaultSandboxLinkedMarker256 (sleep allowed). Started by Tower on the settled read. Frame trace on."
function Settled { for ($i = 0; $i -lt 300; $i++) { $s = Tool 'game_settled' @{}; if ($s.data.settled) { return $true }; Start-Sleep 2 }; return $false }
if (-not (Settled)) { "the game never read settled: not starting"; exit 0 }
"settled: moving the player"
(Tool 'map_place' @{ x = $FX; y = $FY }).text.Split("`n")[0..1]
try { (Tool 'player_goto' @{ x = $PX; y = $PY; heading = 0 }).text.Split("`n")[0] } catch { "goto failed: $_"; exit 0 }
if (-not (Settled)) { "not settled after the move: stopping"; exit 0 }
"settled after the move: starting"
(Tool 'mem_trace' @{ on = $true; frames = $true; commands = $false }).text.Split("`n")[0]
BenchRun 'direct3-setup' @( @{ do='player'; detect=$false },
  @{ do='spawn'; role='spot'; base='XMarkerHeading'; at=@{ x=$FX; y=$FY; heading=0 } },
  @{ do='spawn'; role='s1'; base='VarNCRTrooper'; at=@{ x=($FX - 600); y=$FY; heading=90 } } ) | Out-Null
$all = @(Roles); $W = ($all | Where-Object { $_.role -eq 's1' }).ref; $SP = ($all | Where-Object { $_.role -eq 'spot' }).ref; $we = RefX $W
$sx = Num "$(RefX $SP).GetPos X"; $sy = Num "$(RefX $SP).GetPos Y"
"  trooper {0}; spot marker {1} at {2:N0},{3:N0}" -f $W, $SP, $sx, $sy
$chairs = @(@('Chair01F', 26634, 136973), @('Chair02F', 26562, 137126), @('Chair01F', 26288, 136924), @('BedMattress01R', 26315, 136802), @('BedMattress01R', 26352, 137022), @('BedMattress01FloorL', 26482, 136745))
(Tool 'cam_overhead' @{ up = 1600; pitch = 60; fov = 50 }).text.Split("`n")[0]
function Watch($secs) {
  $t0 = Get-Date; $lastSit = -1
  while (((Get-Date) - $t0).TotalSeconds -lt $secs) {
    Start-Sleep 2
    $x = Num "$we.GetPos X"; $y = Num "$we.GetPos Y"; $s = [math]::Round(((Get-Date) - $t0).TotalSeconds)
    $near = $null; $nd = 1e9; foreach ($c in $chairs) { $d = [math]::Sqrt(($c[1] - $x) * ($c[1] - $x) + ($c[2] - $y) * ($c[2] - $y)); if ($d -lt $nd) { $nd = $d; $near = $c[0] } }
    $sit = Num "$we.GetSitting"; $idle = Num "$we.IsIdlePlaying"; $act = Num "$we.GetAnimAction"
    $pk = (Ev "GetEditorID ($we.GetCurrentPackage)") -replace '"',''
    $spot = [math]::Sqrt(($sx - $x) * ($sx - $x) + ($sy - $y) * ($sy - $y))
    "  {0,3}s  from spot {1,4:N0}  nearest {2} {3,4:N0}  sitting {4}  idle {5}  anim action {6}  package {7}" -f $s, $spot, $near, $nd, $sit, $idle, $act, $pk
    if ($sit -ne $lastSit) { if ($sit -eq 3) { "  >> seated at {0} s, on/near {1} ({2:N0})" -f $s, $near, $nd }; $lastSit = $sit }
  }
}
"--- part 1: DefaultSandboxLinkedMarker256NoSleepNoWander"
Run "$W.SetLinkedReference $SP"; Run "$W.AddScriptPackage DefaultSandboxLinkedMarker256NoSleepNoWander"
Watch 150
"--- part 2: DefaultSandboxLinkedMarker256 (sleep and wander allowed)"
Run "$W.AddScriptPackage DefaultSandboxLinkedMarker256"
Watch 120
"--- clean-up"
BenchRun 'direct3-clear' @( @{ do='clear' } ) 600 | Out-Null
(Tool 'cam_leap' @{}).text.Split("`n")[0]
(Tool 'mem_trace' @{ on = $false }).text.Split("`n")[0]
"done"
