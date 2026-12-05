$ErrorActionPreference = 'Continue'
. 'C:\Users\bento\Desktop\new-vegas-shelter\tools\jobs\tower.ps1'
function Ev($e) { $r = Tool 'game_eval' @{ expr = $e }; if ($r.data.type -eq 'number') { $r.data.num } else { $null } }
function Ref($id) { $n = [Convert]::ToUInt32($id, 16); "(BuildRef {0} {1})" -f ($n -shr 24), ($n -band 0xFFFFFF) }
function Run($l) { (Tool 'game_run' @{ line = $l }).text | Out-Null }
"Creatures, measured by behavior (engine values only, no formula). Site 1. Each creature held facing north; a held Powder Ganger placed in front (north) and behind (south) at 500/1000/1500/2500; then the creature released with the ganger 1200 behind it."
Run "player.SetPos X -72517"; Run "player.SetPos Y -5511"; Run "player.SetPos Z 8365"; Start-Sleep 4
$types = 'VCrTier2GeckoMed', 'VCrTier1CoyoteMed', 'VCrTier1GiantRatMed', 'VCrTier2RadscorpionMed', 'VCrTier2GiantMantisMed'
foreach ($t in $types) {
  BenchRun "cr-$t" @(
    @{ do='player'; detect=$false },
    @{ do='spawn'; role='creature'; base=$t; at=@{ x=-72517; y=-4911; heading=0 } }, @{ do='hold'; role='creature'; on=$true },
    @{ do='spawn'; role='stimulus'; base='VarPowderGangerAll'; at=@{ x=-72517; y=-6911; heading=0 } }, @{ do='hold'; role='stimulus'; on=$true } ) | Out-Null
  $roles = (Tool 'bench_roster' @{}).data.roles
  $C = ($roles | Where-Object { $_.role -eq 'creature' }).ref; $G = ($roles | Where-Object { $_.role -eq 'stimulus' }).ref
  $rC = Ref $C; $rG = Ref $G
  $nm = (Tool 'game_eval' @{ expr = "GetName $rC" }).data.str
  $row = @()
  foreach ($ang in 0, 180) { foreach ($d in 500, 1000, 1500, 2500) {
    BenchRun 'cr-place' @( @{ do='face'; role='creature'; toward=0 }, @{ do='place'; role='stimulus'; from='creature'; dist=$d; angle=$ang; face=$false }, @{ do='wait'; secs=2 } ) | Out-Null
    $row += "{0}{1}: {2}/{3}" -f $(if ($ang -eq 0) { 'front ' } else { 'behind ' }), $d, (Ev "$rC.GetDetectionValue $rG"), (Ev "$rG.GetDetectionValue $rC")
  } }
  "=== {0} ({1}, Per {2}, aggression {3}, confidence {4})" -f $nm, $t, (Ev "$rC.GetAV Perception"), (Ev "$rC.GetAV Aggression"), (Ev "$rC.GetAV Confidence")
  "  detection value creature->ganger / ganger->creature: " + ($row -join '; ')
  # released, ganger 1200 behind
  BenchRun 'cr-free' @( @{ do='face'; role='creature'; toward=0 }, @{ do='place'; role='stimulus'; from='creature'; dist=1200; angle=180; face=$false }, @{ do='wait'; secs=1 } ) | Out-Null
  $d0 = Ev "$rC.GetDistance $rG"
  Run "$C.SetRestrained 0"
  $s = foreach ($k in 1..10) { Start-Sleep 1; "{0:N0}{1}" -f (Ev "$rC.GetDistance $rG"), $(if ((Ev "$rC.IsInCombat") -eq 1) { 'c' } else { '' }) }
  "  released with the ganger 1200 behind (held): distance each s (c = in combat): $($s -join ' '); ganger dead {0}, creature dead {1}" -f (Ev "$rG.GetDead"), (Ev "$rC.GetDead")
  Tool 'bench_reset' @{} | Out-Null
  Start-Sleep 2
}
