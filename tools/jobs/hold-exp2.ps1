$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
function Ev($e) { $t = (Tool 'game_eval' @{ expr = $e }).text.Split("`n")[0]; if ($t -like "the game isn't connected*") { Write-Host "the game went away: stopping"; exit 0 }; $t }
function Num($e) { $t = Ev $e; $v = 0.0; if ([double]::TryParse($t, [ref]$v)) { $v } else { $null } }
function RefX($hex) { "(BuildRef 255 $([Convert]::ToInt32($hex.Substring(2),16)))" }
# The site (2026-12-06: moved from site 1 to Tower's best open place, south-east of Brooks Tumbleweed Ranch)
$SX = -52224; $SY = 136192
function Roles { (Tool 'bench_roster' @{}).data.roles }
"Holding ground, experiment 2 (wiki/holding-ground.md), at the site ${SX}, ${SY}: every trooper on a vanilla guard post package, each linked to its own post marker (exp 1: the guard package guards the linked ref). d1-d3: DefaultGuardLinkedRef512StayAtEdLoc400; d4-d5: DefaultGuardLinkedRef1024StayAtEdLoc128 (the tighter one). 60 s with no enemy, then 6 Powder Gangers run in from the north to the hold; every 2 s: package, in combat, distance from its post and from the hold. Overhead view 3."
"waiting for F8 in the game (the host's go)"
$since = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
for ($i = 0; $i -lt 1800; $i++) { $r = Tool 'game_settled' @{ readySince = $since; claim = $true }; if ($r.data.ready) { break }; Start-Sleep 2 }
if (-not $r.data.ready) { "no F8 within an hour: not starting"; exit 0 }
"F8 pressed: starting"
$px = Num 'player.GetPos X'; $py = Num 'player.GetPos Y'
$off = [math]::Sqrt(($px - $SX) * ($px - $SX) + ($py - $SY) * ($py - $SY))
if ($off -gt 400) { "the player is {0:N0} from the site ($SX, $SY): not starting (player_goto x=$SX y=$SY)" -f $off; exit 0 }
"--- A. the engine's settings (read only)"
foreach ($g in 'iAINumberActorsComplexScene','iNumberActorsInCombatPlayer','fCombatGuardRadiusMult','fCombatGuardRadiusMin','fGuardPackageAttackRadiusMult','fCombatGuardFollowBufferDistance','fCombatRadiusMinMult','fCombatFollowRadiusMult','fCombatFollowRadiusMin','fCombatLocationTargetRadiusMin','fCombatTargetLostRemoveDistance','fCombatSearchExteriorMaxRadius') { "  {0} = {1}" -f $g, (Ev "GetNumericGameSetting $g") }
"  CSNCRTrooper combat radius (trait 12) = " + (Ev 'GetCombatStyleTraitNumeric CSNCRTrooper 12')
"  CSNCRTrooper take-cover chance (trait 1) = " + (Ev 'GetCombatStyleTraitNumeric CSNCRTrooper 1')
"  DefaultCombatRangedstyle (the troopers' own, exp 1) combat radius (trait 12) = " + (Ev 'GetCombatStyleTraitNumeric DefaultCombatRangedstyle 12') + ", take-cover chance (trait 1) = " + (Ev 'GetCombatStyleTraitNumeric DefaultCombatRangedstyle 1')
foreach ($p in 'DefaultGuardLinkedRef512StayAtEdLoc400','DefaultGuardLinkedRef1024StayAtEdLoc128') {
  $flags = @(); foreach ($f in @(@(1,'mustReach'),@(2,'mustComplete'),@(22,'defensiveCombat'),@(25,'pretendInCombat'),@(26,'continueDuringCombat'),@(27,'noCombatAlert'))) { if ((Num "GetPackageFlag $p $($f[0])") -eq 1) { $flags += $f[1] } }
  "  {0}: flags {1}; location radius {2}" -f $p, ($flags -join ','), (Ev "GetPackageLocationRadius $p") }
"--- B. the garrison"
$posts = @(@('1', 0, 250, 0), @('2', 238, 77, 72), @('3', 147, -202, 144), @('4', -147, -202, 216), @('5', -238, 77, 288))
$steps = @( @{ do='player'; detect=$false }, @{ do='spawn'; role='hold'; base='XMarkerHeading'; at=@{ x=$SX; y=$SY; heading=0 } } )
foreach ($q in $posts) { $steps += @{ do='spawn'; role="p$($q[0])"; base='XMarkerHeading'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
foreach ($q in $posts) { $steps += @{ do='spawn'; role="d$($q[0])"; base='VarNCRTrooper'; at=@{ x=($SX + $q[1]); y=($SY + $q[2]); heading=$q[3] } } }
BenchRun 'hold2-garrison' $steps | Out-Null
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
}
"--- C. no enemy, 60 s (package names; * = in combat; distances from the trooper's post and from the hold)"
$t0 = Get-Date; while (((Get-Date) - $t0).TotalSeconds -lt 60) { Sample ("{0:N0}s" -f ((Get-Date) - $t0).TotalSeconds); Start-Sleep 2 }
"--- D. 6 Powder Gangers from the north, running to the hold"
$steps = @(); for ($i = 1; $i -le 6; $i++) { $steps += @{ do='spawn'; role="g$i"; base='VarPowderGangerAll'; at=@{ x=($SX + ($i - 3.5) * 120); y=($SY + 2500); heading=180 } } }
BenchRun 'hold2-wave' $steps | Out-Null
$gs = @(Roles | Where-Object { $_.role -like 'g*' })
foreach ($g in $gs) { Run "$($g.ref).SetLinkedReference $H"; Run "$($g.ref).SetForceRun 1"; Run "$($g.ref).AddScriptPackage DefaultTravelToLinkedPackage64" }
$t0 = Get-Date; $quiet = $null
while (((Get-Date) - $t0).TotalSeconds -lt 150) {
  Sample ("{0:N0}s" -f ((Get-Date) - $t0).TotalSeconds)
  $alive = 0; foreach ($g in $gs) { if ((Num "$(RefX $g.ref).GetDead") -eq 0) { $alive++ } }
  if ($alive -eq 0) { if (-not $quiet) { $quiet = Get-Date; "  all 6 gangers dead at {0:N0}s; 20 s more" -f ((Get-Date) - $t0).TotalSeconds } elseif (((Get-Date) - $quiet).TotalSeconds -ge 20) { break } }
  Start-Sleep 2
}
"--- E. clean-up"
BenchRun 'hold2-clear' @( @{ do='clear' } ) 600 | Out-Null
(Tool 'cam_leap' @{}).text.Split("`n")[0]
"done"
