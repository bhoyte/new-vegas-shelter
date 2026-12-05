# Confirms what a world.noise record is: NCR trooper vs Powder Ganger at site 1, each record placed against the
# shooter-to-target line (read on arrival). Teleports the player to site 1. Run as a job; see wiki/detection-formula.md.
$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
Set-Location 'C:\Users\bento\Desktop\new-vegas-shelter\tower'
& node --test --test-reporter=spec test/*.test.ts 2>&1 | Select-String -Pattern '^.{0,4}(tests|pass|fail) ' | Select-Object -Last 3
if ($LASTEXITCODE -ne 0) { "tests failed"; exit 1 }
Invoke-RestMethod -Uri 'http://localhost:7078/api/ops/restart' -Method Post -Headers @{ 'x-actor' = 'claude-chat' } -ContentType 'application/json' -Body '{}' | Out-Null
Start-Sleep 25
function Ev($e) { $r = Tool 'game_eval' @{ expr = $e }; if ($r.data.type -eq 'number') { $r.data.num } elseif ($r.data.type -eq 'form') { $r.data.form_id } else { $null } }
function Ref($id) { $n = [Convert]::ToUInt32($id, 16); "(BuildRef {0} {1})" -f ($n -shr 24), ($n -band 0xFFFFFF) }
"--- teleport the player to site 1 (open flat ground south of Goodsprings)"
# ground there measured in earlier bench runs: (-72517, -5211) z 8325
$p = @{ x = -72517; y = -5211; z = 8325 }
Tool 'game_run' @{ line = ("player.SetPos X {0}" -f $p.x) } | Out-Null
Tool 'game_run' @{ line = ("player.SetPos Y {0}" -f $p.y) } | Out-Null
Tool 'game_run' @{ line = ("player.SetPos Z {0}" -f ($p.z + 40)) } | Out-Null
Tool 'game_run' @{ line = "player.SetAngle Z 0" } | Out-Null
Start-Sleep 6
(Tool 'nav_nearest' @{ x = -72517; y = -5211; z = 8325; max = 300 }).text.Split("`n")[0]
"player at {0:N0}, {1:N0}, {2:N0}" -f (Ev 'player.GetPos X'), (Ev 'player.GetPos Y'), (Ev 'player.GetPos Z')
function Since($t0) { (Tool 'world_events' @{ kinds = @('noise','hit','death'); limit = 200 }).data.events | Where-Object { $_.at -ge $t0 } }
$rows = @()
foreach ($trial in 1..4) {
  "=== trial ${trial}: NCR trooper 300 north of the player, Powder Ganger 900 north (600 apart, open ground)"
  BenchRun "confirm-a-$trial" @( @{ do='player'; detect=$false }, @{ do='spawn'; role='subject'; base='VarNCRTrooper'; dist=300; dir=0 } ) | Out-Null
  $tr = ((Tool 'bench_roster' @{}).data.roles | Where-Object { $_.role -eq 'subject' }).ref
  $R = Ref $tr
  $wpn = (Tool 'game_eval' @{ expr = "GetName ($R.GetEquippedObject 5)" }).data.str
  $ammoForm = Ev "$R.GetEquippedCurrentAmmo"
  $ammoExpr = if ($ammoForm) { "$R.GetItemCount (BuildRef {0} {1})" -f ([Convert]::ToUInt32($ammoForm,16) -shr 24), ([Convert]::ToUInt32($ammoForm,16) -band 0xFFFFFF) } else { "$R.GetItemCount Ammo556mm" }
  $a0 = Ev $ammoExpr
  $t1 = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  BenchRun "confirm-b-$trial" @( @{ do='spawn'; role='stimulus'; base='VarPowderGangerAll'; dist=900; dir=0 } ) | Out-Null
  $gr = ((Tool 'bench_roster' @{}).data.roles | Where-Object { $_.role -eq 'stimulus' }).ref
  for ($k = 0; $k -lt 15; $k++) { Start-Sleep 2; if ((Ev ("{0}.GetDead" -f (Ref $gr))) -eq 1) { break } }
  Start-Sleep 2
  $a1 = Ev $ammoExpr
  $ev = Since $t1
  $noise = @($ev | Where-Object { $_.kind -eq 'noise' -and $_.actor.ref -eq $tr })
  $hitA = @($ev | Where-Object { $_.kind -eq 'hit' -and $_.other.ref -eq $tr -and $_.actor.ref -like 'FF*' })
  $hitO = @($ev | Where-Object { $_.kind -eq 'hit' -and $_.other.ref -eq $tr -and $_.actor.ref -notlike 'FF*' })
  "  trooper {0} with {1}; ammo form {2}; ammo {3} -> {4} = {5} shots" -f $tr, $wpn, $ammoForm, $a0, $a1, ($a0 - $a1)
  "  hits on the ganger {0}, on other things {1}; noise records {2}; ganger dead {3}" -f $hitA.Count, $hitO.Count, $noise.Count, (Ev ("{0}.GetDead" -f (Ref $gr)))
  foreach ($rec in $noise) {
    if (-not $rec.sourcePos -or -not $rec.targetPos) { "    a{0}: no positions" -f $rec.action; continue }
    $S = $rec.sourcePos; $T = $rec.targetPos; $N = $rec.pos
    $ux = $T.x - $S.x; $uy = $T.y - $S.y; $uz = $T.z - $S.z; $L = [math]::Sqrt($ux*$ux + $uy*$uy + $uz*$uz); $ux /= $L; $uy /= $L; $uz /= $L
    $vx = $N.x - $S.x; $vy = $N.y - $S.y; $vz = $N.z - $S.z
    $along = $vx*$ux + $vy*$uy + $vz*$uz
    $lat = [math]::Sqrt([math]::Max(0, ($vx*$vx + $vy*$vy + $vz*$vz) - $along*$along))
    $toT = [math]::Sqrt([math]::Pow($N.x-$T.x,2) + [math]::Pow($N.y-$T.y,2) + [math]::Pow($N.z-$T.z,2))
    "    a{0}: shooter-target {1:N0}; along the line {2:N0} ({3:N2} of the way), off the line {4:N0}, from the target {5:N0}, height vs shooter {6:N0}" -f $rec.action, $L, $along, ($along / $L), $lat, $toT, ($N.z - $S.z)
  }
  Tool 'bench_reset' @{} | Out-Null
  Start-Sleep 3
}
