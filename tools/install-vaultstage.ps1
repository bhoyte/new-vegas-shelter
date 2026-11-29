# Installs the freshly built VaultStage plugin (stage\vaultstage\build) into the game, keeping a backup of the old one.
# The game must be closed: Windows locks a loaded DLL.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-vaultstage.ps1          (install)
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-vaultstage.ps1 -Undo    (put the last backup back)
# Build first: tools\build-vaultstage.cmd (or bash tests/check.sh). The next game start logs the version in
# Data\NVSE\Plugins\VaultStage\vaultstage.log, and Tower's game_status shows it in the handshake.
param([switch]$Undo)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo '.agent\out'
$build = Join-Path $repo 'stage\vaultstage\build'
$game = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Bethesda Softworks\FalloutNV' -ErrorAction SilentlyContinue).'Installed Path'
if (-not $game) { $game = 'C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas\' }
$plugins = Join-Path $game 'Data\NVSE\Plugins'
if (-not (Test-Path -LiteralPath $plugins)) { throw "No plugin folder at $plugins" }
if (Get-Process falloutnv -ErrorAction SilentlyContinue) { throw 'Close the game first (the plugin DLL is locked while it runs).' }

function Show-File([string]$p) {
    if (-not (Test-Path -LiteralPath $p)) { return "  (none) $p" }
    $i = Get-Item -LiteralPath $p
    '  {0}  {1:N0} B  {2:yyyy-MM-dd HH:mm}  {3}' -f $i.Name, $i.Length, $i.LastWriteTime, (Get-FileHash -LiteralPath $p).Hash.Substring(0, 16)
}

if ($Undo) {
    $last = Get-ChildItem -LiteralPath $out -Directory -Filter 'vaultstage-backup-*' | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $last) { throw 'No vaultstage-backup-* folder in .agent\out' }
    foreach ($f in 'VaultStage.dll', 'VaultStage.pdb') { $s = Join-Path $last.FullName $f; if (Test-Path -LiteralPath $s) { Copy-Item -LiteralPath $s -Destination (Join-Path $plugins $f) -Force } }
    Write-Output "Restored from $($last.FullName):"; Show-File (Join-Path $plugins 'VaultStage.dll')
    exit 0
}

$dll = Join-Path $build 'VaultStage.dll'
if (-not (Test-Path -LiteralPath $dll)) { throw "No build at ${dll}: run tools\build-vaultstage.cmd first" }
$bk = Join-Path $out ('vaultstage-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $bk | Out-Null
foreach ($f in 'VaultStage.dll', 'VaultStage.pdb') { $s = Join-Path $plugins $f; if (Test-Path -LiteralPath $s) { Copy-Item -LiteralPath $s -Destination $bk -Force } }
Write-Output "Old plugin backed up to $bk"; Show-File (Join-Path $bk 'VaultStage.dll')
foreach ($f in 'VaultStage.dll', 'VaultStage.pdb') { $s = Join-Path $build $f; if (Test-Path -LiteralPath $s) { Copy-Item -LiteralPath $s -Destination (Join-Path $plugins $f) -Force } }
Write-Output 'Installed:'; Show-File (Join-Path $plugins 'VaultStage.dll')
if ((Get-FileHash -LiteralPath $dll).Hash -ne (Get-FileHash -LiteralPath (Join-Path $plugins 'VaultStage.dll')).Hash) { throw 'Installed DLL does not match the build.' }
Write-Output 'Start the game from Steam and load the save; Tower reconnects by itself. Undo: -Undo'
