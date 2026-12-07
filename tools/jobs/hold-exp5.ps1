$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
# The site (2026-12-06: moved from site 1 to Tower's best open place, south-east of Brooks Tumbleweed Ranch)
$SX = -52224; $SY = 136192
function Roles { (Tool 'bench_roster' @{}).data.roles }
"Holding ground, experiment 5 (wiki/holding-ground.md), at the site ${SX}, ${SY}: longer fights from tougher attackers (host: do what you need with their stats or HP). The garrison as in exp 2 and 4. Two waves of 6 Powder Gangers placed 4,000 north (out of sight: at 2,500 the first try's gangers were shot while still being placed, one already dying when its Health was set) on the patrol-during-combat package (as exp 4): wave A with Health 300, wave B with Health 1000 (the gangers' own Health is read first). Every 2 s: troopers, then gangers (package, distance from the hold), wave length, closest approach, troopers lost. mem.trace once a frame (commands off: near normal speed) for the whole run."
"waiting for F8 in the game (the host's go)"
$since = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
for ($i = 0; $i -lt 1800; $i++) { $r = Tool 'game_settled' @{ readySince = $since; claim = $true }; if ($r.data.ready) { break }; Start-Sleep 2 }
if (-not $r.data.ready) { "no F8 within an hour: not starting"; exit 0 }
"F8 pressed: starting"
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
$off = [math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY))
if ($off -gt 400) { "the player is {0:N0} from the site ($SX, $SY): not starting (player_goto x=$SX y=$SY)" -f $off; exit 0 }
(Tool 'mem_trace' @{ on = $true; frames = $true; commands = $false }).text.Split("`n")[0]
"--- A. the engine's settings (read only)"
foreach ($g in 'iAINumberActorsComplexScene','iNumberActorsInCombatPlayer','fCombatGuardRadiusMult','fCombatGuardRadiusMin','fGuardPackageAttackRadiusMult','fCombatGuardFollowBufferDistance','fCombatRadiusMinMult','fCombatFollowRadiusMult','fCombatFollowRadiusMin','fCombatLocationTargetRadiusMin','fCombatTargetLostRemoveDistance','fCombatSearchExteriorMaxRadius') { "  {0} = {1}" -f $g, (Ev "GetNumericGameSetting $g") }
"  CSNCRTrooper combat radius (trait 12) = " + (Ev 'GetCombatStyleTraitNumeric CSNCRTrooper 12')
"  CSNCRTrooper take-cover chance (trait 1) = " + (Ev 'GetCombatStyleTraitNumeric CSNCRTrooper 1')
"  DefaultCombatRangedstyle (the troopers' own, exp 1) combat radius (trait 12) = " + (Ev 'GetCombatStyleTraitNumeric DefaultCombatRangedstyle 12') + ", take-cover chance (trait 1) = " + (Ev 'GetCombatStyleTraitNumeric DefaultCombatRangedstyle 1')
foreach ($p in 'DefaultGuardLinkedRef512StayAtEdLoc400','DefaultGuardLinkedRef1024StayAtEdLoc128','DefaultPatrolDuringCombatWeaponDrawnRun','DefaultTravelToLinkedPackage64') {
  $flags = @(); foreach ($f in @(@(1,'mustReach'),@(2,'mustComplete'),@(22,'defensiveCombat'),@(25,'pretendInCombat'),@(26,'continueDuringCombat'),@(27,'noCombatAlert'),@(13,'alwaysRun'),@(23,'weaponDrawn'))) { if ((Num "GetPackageFlag $p $($f[0])") -eq 1) { $flags += $f[1] } }
  "  {0}: flags {1}; location radius {2}" -f $p, ($flags -join ','), (Ev "GetPackageLocationRadius $p") }
"--- B. the garrison"
$posts = @(@('1', 0, 250, 0), @('2', 238, 77, 72), @('3', 147, -202, 144), @('4', -147, -202, 216), @('5', -238, 77, 288))
$steps = @( @{ do='player'; detect=$false }, @{ do='spawn'; role='hold'; base='XMarkerHeading'; at=@{ x=$SX; y=$SY; heading=0 } } )
foreach ($q in $posts) { $steps += @{ do='spawn'; role="p$($q[0])"; base='XMarkerHeading'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
foreach ($q in $posts) { $steps += @{ do='spawn'; role="d$($q[0])"; base='VarNCRTrooper'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
BenchRun 'hold5-garrison' $steps | Out-Null
$all = @(Roles)
$H = ($all | Where-Object { $_.role -eq 'hold' }).ref
$troops = @($all | Where-Object { $_.role -like 'd*' } | Sort-Object role)
$pref = @{}; foreach ($q in $all | Where-Object { $_.role -like 'p*' }) { $pref['d' + $q.role.Substring(1)] = $q.ref }
$post = @{}
foreach ($d in $troops) { $e = RefX $d.ref; $pe = RefX $pref[$d.role]; $post[$d.role] = @((Num "$pe.GetPos X"), (Num "$pe.GetPos Y"))
  Run "$($d.ref).SetLinkedReference $($pref[$d.role])"
  $pk = if ($d.role -in 'd1','d2','d3') { 'DefaultGuardLinkedRef512StayAtEdLoc400' } else { 'DefaultGuardLinkedRef1024StayAtEdLoc128' }
  Run "$($d.ref).AddScriptPackage $pk"
  "  {0} {1}: base {2}, combat style {3}, linked to post {4}, given {5}" -f $d.role, $d.ref, (Ev "GetEditorID ($e.GetBaseObject)"), (Ev "GetEditorID ($e.GetCombatStyle)"), $pref[$d.role], $pk }
(Tool 'cam_overhead' @{ up = 2400; pitch = 55; fov = 45 }).text.Split("`n")[0]
function Sample($tag) {
  $rows = @()
  foreach ($d in $troops) { $e = RefX $d.ref
    if ((Num "$e.GetDead") -eq 1) { $rows += "{0}:dead" -f $d.role; continue }
    $x = Num "$e.GetPos X"; $y = Num "$e.GetPos Y"; $p = $post[$d.role]
    $pk = (Ev "GetEditorID ($e.GetCurrentPackage)") -replace '"','' -replace 'DefaultGuardLinkedRef512StayAtEdLoc400','G400' -replace 'DefaultGuardLinkedRef1024StayAtEdLoc128','G128' -replace 'DefaultFollowLinkedClose','follow'
    $rows += "{0}:{1}{2} post {3:N0} hold {4:N0}" -f $d.role, $pk, $(if ((Num "$e.IsInCombat") -eq 1) { "*" } else { "" }), [math]::Sqrt(($x - $p[0]) * ($x - $p[0]) + ($y - $p[1]) * ($y - $p[1])), [math]::Sqrt(($x - $SX) * ($x - $SX) + ($y - $SY) * ($y - $SY)) }
  "  {0,-5} {1}" -f $tag, ($rows -join ' | ')
  if ($script:gs) {
    $gr = @()
    foreach ($g in $script:gs) { $e = RefX $g.ref
      if ((Num "$e.GetDead") -eq 1) { $gr += "{0}:dead" -f $g.role; continue }
      $x = Num "$e.GetPos X"; $y = Num "$e.GetPos Y"; $h = [math]::Sqrt(($x - $SX) * ($x - $SX) + ($y - $SY) * ($y - $SY))
      if ($h -lt $script:closest) { $script:closest = $h }
      $pk = (Ev "GetEditorID ($e.GetCurrentPackage)") -replace '"','' -replace 'DefaultPatrolDuringCombatWeaponDrawnRun','PATROL' -replace 'the expression did not evaluate','none' -replace '^GetEditorID.*','none'
      $gr += "{0}:{1}{2} hold {3:N0}" -f $g.role, $pk, $(if ((Num "$e.IsInCombat") -eq 1) { "*" } else { "" }), $h }
    "  {0,-5} {1}" -f '', ($gr -join ' | ')
  }
}
"--- C. no enemy, 20 s (package names; * = in combat; distances from the trooper's post and from the hold)"
$t0 = Get-Date; while (((Get-Date) - $t0).TotalSeconds -lt 20) { Sample ("{0:N0}s" -f ((Get-Date) - $t0).TotalSeconds); Start-Sleep 2 }
$waves = @(@{ tag = 'A'; prefix = 'g'; health = 300 }, @{ tag = 'B'; prefix = 'h'; health = 1000 })
foreach ($w in $waves) {
  "--- D{0}. 6 Powder Gangers from 4,000 north, Health {1}, patrolling to the hold (second row: gangers)" -f $w.tag, $w.health
  $script:gs = $null; $script:closest = 1e9
  $steps = @(); for ($i = 1; $i -le 6; $i++) { $steps += @{ do='spawn'; role="$($w.prefix)$i"; base='VarPowderGangerAll'; at=@{ x=($SX + ($i - 3.5) * 120); y=($SY + 4000); heading=180 } } }
  BenchRun "hold5-wave$($w.tag)" $steps | Out-Null
  $gs = @(Roles | Where-Object { $_.role -like "$($w.prefix)*" -and $_.role -ne 'hold' })
  $own = @(); foreach ($g in $gs) { $own += (Num "$(RefX $g.ref).GetAV Health") }
  "  their own Health: " + ($own -join ', ')
  foreach ($g in $gs) { Run "$($g.ref).SetAV Health $($w.health)"; Run "$($g.ref).SetLinkedReference $H"; Run "$($g.ref).SetForceRun 1"; Run "$($g.ref).AddScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun" }
  "  Health now: " + ((@($gs | ForEach-Object { Num "$(RefX $_.ref).GetAV Health" })) -join ', ')
  $script:gs = $gs
  $t0 = Get-Date; $quiet = $null
  while (((Get-Date) - $t0).TotalSeconds -lt 240) {
    Sample ("{0:N0}s" -f ((Get-Date) - $t0).TotalSeconds)
    $alive = 0; foreach ($g in $gs) { if ((Num "$(RefX $g.ref).GetDead") -eq 0) { $alive++ } }
    if ($alive -eq 0) { if (-not $quiet) { $quiet = Get-Date; "  wave {0}: all 6 dead at {1:N0}s (wave length); the closest any got to the hold: {2:N0}; 15 s more" -f $w.tag, ((Get-Date) - $t0).TotalSeconds, $script:closest; $script:gs = $null } elseif (((Get-Date) - $quiet).TotalSeconds -ge 15) { break } }
    Start-Sleep 2
  }
  if (-not $quiet) { "  wave {0}: {1} of 6 still alive after 240 s; the closest any got: {2:N0}" -f $w.tag, $alive, $script:closest }
  $lost = @($troops | Where-Object { (Num "$(RefX $_.ref).GetDead") -eq 1 } | ForEach-Object { $_.role }); "  troopers dead after wave {0}: {1}" -f $w.tag, $(if ($lost.Count) { $lost -join ', ' } else { 'none' })
}
"--- E. clean-up"
BenchRun 'hold5-clear' @( @{ do='clear' } ) 600 | Out-Null
(Tool 'cam_leap' @{}).text.Split("`n")[0]
(Tool 'mem_trace' @{ on = $false }).text.Split("`n")[0]
"done"
