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
