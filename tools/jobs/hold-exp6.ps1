$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
# The site (2026-12-06: moved from site 1 to Tower's best open place, south-east of Brooks Tumbleweed Ranch)
$SX = -52224; $SY = 136192
function Roles { (Tool 'bench_roster' @{}).data.roles }
"Holding ground, experiment 6 (wiki/holding-ground.md), at the site ${SX}, ${SY}: where does the fight turn? Three rounds, each with a fresh garrison (as exp 2, 4, 5: own posts, d1-d3 guard 400, d4-d5 guard 128) and 6 Powder Gangers placed 4,000 north on the patrol-during-combat package, Health 150, then 200 (round 100 ran first, 20:07; exp 5: 40 = gangers gone in 5 s, 300 = gangers win in ~38 s). Each round ends when one side is all dead (or 180 s), then waits until nobody is in combat before the field is cleared. mem.trace once a frame for the whole run."
"waiting for F8 in the game (the host's go)"
$since = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
for ($i = 0; $i -lt 1800; $i++) { $r = Tool 'game_settled' @{ readySince = $since; claim = $true }; if ($r.data.ready) { break }; Start-Sleep 2 }
if (-not $r.data.ready) { "no F8 within an hour: not starting"; exit 0 }
"F8 pressed: starting"
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
$off = [math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY))
if ($off -gt 400) { "the player is {0:N0} from the site ($SX, $SY): not starting (player_goto x=$SX y=$SY)" -f $off; exit 0 }
(Tool 'mem_trace' @{ on = $true; frames = $true; commands = $false }).text.Split("`n")[0]
$ranks = @(@('1', 0, 250, 0), @('2', 238, 77, 72), @('3', 147, -202, 144), @('4', -147, -202, 216), @('5', -238, 77, 288))
function Sample($tag) {
  $rows = @()
  foreach ($d in $troops) { $e = RefX $d.ref
    if ((Num "$e.GetDead") -eq 1) { $rows += "{0}:dead" -f $d.role; continue }
    $x = Num "$e.GetPos X"; $y = Num "$e.GetPos Y"; $p = $post[$d.role]
    $pk = (Ev "GetEditorID ($e.GetCurrentPackage)") -replace '"','' -replace 'DefaultGuardLinkedRef512StayAtEdLoc400','G400' -replace 'DefaultGuardLinkedRef1024StayAtEdLoc128','G128' -replace 'DefaultFollowLinkedClose','follow'
    $rows += "{0}:{1}{2} post {3:N0} hold {4:N0}" -f $d.role, $pk, $(if ((Num "$e.IsInCombat") -eq 1) { "*" } else { "" }), [math]::Sqrt(($x - $p[0]) * ($x - $p[0]) + ($y - $p[1]) * ($y - $p[1])), [math]::Sqrt(($x - $SX) * ($x - $SX) + ($y - $SY) * ($y - $SY)) }
  "  {0,-5} {1}" -f $tag, ($rows -join ' | ')
  if ($script:showG) {
    $gr = @()
    foreach ($g in $script:showG) { $e = RefX $g.ref
      if ((Num "$e.GetDead") -eq 1) { $gr += "{0}:dead" -f $g.role; continue }
      $x = Num "$e.GetPos X"; $y = Num "$e.GetPos Y"; $h = [math]::Sqrt(($x - $SX) * ($x - $SX) + ($y - $SY) * ($y - $SY))
      if ($h -lt $script:closest) { $script:closest = $h }
      $pk = (Ev "GetEditorID ($e.GetCurrentPackage)") -replace '"','' -replace 'DefaultPatrolDuringCombatWeaponDrawnRun','PATROL' -replace 'the expression did not evaluate','none' -replace '^GetEditorID.*','none'
      $gr += "{0}:{1}{2} hold {3:N0}" -f $g.role, $pk, $(if ((Num "$e.IsInCombat") -eq 1) { "*" } else { "" }), $h }
    "  {0,-5} {1}" -f '', ($gr -join ' | ')
  }
}
function Alive($list) { $n = 0; foreach ($a in $list) { if ((Num "$(RefX $a.ref).GetDead") -eq 0) { $n++ } }; $n }
function Fighting($list) { $n = 0; foreach ($a in $list) { $e = RefX $a.ref; if ((Num "$e.GetDead") -eq 0 -and (Num "$e.IsInCombat") -eq 1) { $n++ } }; $n }
$summary = @()
$camUp = $false
# 2026-12-06 20:07: round 100 ran (garrison won, 27 s); the job then stopped on a bug ($script:gs and $gs are one
# variable at script level: clearing one cleared the other). The rounds left: 150, 200.
foreach ($hp in 150, 200) {
  "=== round: ganger Health $hp"
  $steps = @( @{ do='player'; detect=$false }, @{ do='spawn'; role='hold'; base='XMarkerHeading'; at=@{ x=$SX; y=$SY; heading=0 } } )
  foreach ($q in $ranks) { $steps += @{ do='spawn'; role="p$($q[0])"; base='XMarkerHeading'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
  foreach ($q in $ranks) { $steps += @{ do='spawn'; role="d$($q[0])"; base='VarNCRTrooper'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
  BenchRun "hold6-garrison-$hp" $steps | Out-Null
  $all = @(Roles)
  $H = ($all | Where-Object { $_.role -eq 'hold' }).ref
  $troops = @($all | Where-Object { $_.role -like 'd*' } | Sort-Object role)
  $pref = @{}; foreach ($q in $all | Where-Object { $_.role -like 'p*' }) { $pref['d' + $q.role.Substring(1)] = $q.ref }
  $post = @{}
  foreach ($d in $troops) { $pe = RefX $pref[$d.role]; $post[$d.role] = @((Num "$pe.GetPos X"), (Num "$pe.GetPos Y"))
    Run "$($d.ref).SetLinkedReference $($pref[$d.role])"
    $pk = if ($d.role -in 'd1','d2','d3') { 'DefaultGuardLinkedRef512StayAtEdLoc400' } else { 'DefaultGuardLinkedRef1024StayAtEdLoc128' }
    Run "$($d.ref).AddScriptPackage $pk" }
  "  garrison: " + (($troops | ForEach-Object { "$($_.role) $($_.ref)" }) -join ', ')
  if (-not $camUp) { (Tool 'cam_overhead' @{ up = 2400; pitch = 55; fov = 45 }).text.Split("`n")[0]; $camUp = $true }
  Start-Sleep 10
  $script:showG = $null; $script:closest = 1e9
  $steps = @(); for ($i = 1; $i -le 6; $i++) { $steps += @{ do='spawn'; role="g$i"; base='VarPowderGangerAll'; at=@{ x=($SX + ($i - 3.5) * 120); y=($SY + 4000); heading=180 } } }
  BenchRun "hold6-wave-$hp" $steps | Out-Null
  $gs = @(Roles | Where-Object { $_.role -like 'g*' })
  foreach ($g in $gs) { Run "$($g.ref).SetAV Health $hp"; Run "$($g.ref).SetLinkedReference $H"; Run "$($g.ref).SetForceRun 1"; Run "$($g.ref).AddScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun" }
  "  gangers: Health " + ((@($gs | ForEach-Object { Num "$(RefX $_.ref).GetAV Health" })) -join ', ')
  $script:showG = $gs
  $t0 = Get-Date; $end = $null; $maxPost = 0
  while (((Get-Date) - $t0).TotalSeconds -lt 180) {
    Sample ("{0:N0}s" -f ((Get-Date) - $t0).TotalSeconds)
    $ta = Alive $troops; $ga = Alive $gs
    if ($ta -eq 0 -or $ga -eq 0) { $end = (Get-Date) - $t0; break }
    Start-Sleep 2
  }
  $ta = Alive $troops; $ga = Alive $gs
  $who = if ($ga -eq 0 -and $ta -gt 0) { 'garrison' } elseif ($ta -eq 0 -and $ga -gt 0) { 'gangers' } elseif ($ta -eq 0 -and $ga -eq 0) { 'nobody' } else { 'undecided at 180 s' }
  $line = "  RESULT Health {0}: {1} won; length {2}; troopers left {3}/5, gangers left {4}/6; closest a ganger got to the hold {5:N0}" -f $hp, $who, $(if ($end) { "{0:N0} s" -f $end.TotalSeconds } else { '180+ s' }), $ta, $ga, $script:closest
  $line; $summary += $line
  $script:showG = $null
  for ($i = 0; $i -lt 30; $i++) { if ((Fighting ($troops + $gs)) -eq 0) { break }; Start-Sleep 1 }
  "  in combat before clearing: " + (Fighting ($troops + $gs))
  BenchRun "hold6-clear-$hp" @( @{ do='clear' } ) 600 | Out-Null
  Start-Sleep 3
}
"=== summary"; $summary
(Tool 'cam_leap' @{}).text.Split("`n")[0]
(Tool 'mem_trace' @{ on = $false }).text.Split("`n")[0]
"done"
