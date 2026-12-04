# Helper for .agent jobs: call Tower's MCP tools. Dot-source it: . "$PSScriptRoot\..\..\tools\jobs\tower.ps1"
$script:TowerId = 0
function Tool([string]$name, $arguments = @{}) {
  $script:TowerId++
  $body = @{ jsonrpc = '2.0'; id = $script:TowerId; method = 'tools/call'; params = @{ name = $name; arguments = $arguments } } | ConvertTo-Json -Depth 20 -Compress
  $r = Invoke-RestMethod -Uri 'http://localhost:7078/mcp' -Method Post -ContentType 'application/json' -Headers @{ 'x-actor' = 'claude-chat' } -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 600
  if ($r.error) { return [pscustomobject]@{ ok = $false; text = $r.error.message } }
  $t = ($r.result.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { $_.text }) -join "`n"
  return [pscustomobject]@{ ok = -not $r.result.isError; text = $t; data = $r.result.structuredContent }
}
# Tower runs queued jobs side by side: wait until the bench is idle before starting a run (two jobs collided on 2026-12-03).
function Wait-BenchIdle([int]$maxSecs = 900) {
  $end = (Get-Date).AddSeconds($maxSecs)
  while ((Get-Date) -lt $end) { $s = Tool 'bench_status'; if (-not $s.data.running) { return $true }; Start-Sleep 3 }
  return $false
}
function BenchRun([string]$name, $steps, [int]$wait = 150) {
  if (-not (Wait-BenchIdle)) { return [pscustomobject]@{ text = "bench never went idle" } }
  $r = Tool 'bench_run' @{ name=$name; steps=$steps; wait=$wait }
  if (-not (Wait-BenchIdle)) { return [pscustomobject]@{ text = "run didn't finish: $name" } }
  return $r
}
