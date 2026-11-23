# S-00: SHA-256 manifest of the whole FNV install (read-only for the game), and optionally a backup of the
# user settings and saves. Run before and after every install step; diff the manifests.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\fnv-manifest.ps1 -Label before-xnvse [-Backup]
# Writes .agent\out\manifest-<label>.csv (+ .agent\out\s00-backup-<label>\ with -Backup). Windows PowerShell 5.1.
param([Parameter(Mandatory = $true)][string]$Label, [switch]$Backup,
      [string]$Game = 'C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas')
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo '.agent\out'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$csv = Join-Path $out "manifest-$Label.csv"
$rows = Get-ChildItem -LiteralPath $Game -Recurse -File | ForEach-Object {
    [pscustomobject]@{
        Path   = $_.FullName.Substring($Game.Length + 1)
        Length = $_.Length
        SHA256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
}
$rows | Sort-Object Path | Export-Csv -LiteralPath $csv -NoTypeInformation -Encoding UTF8
Write-Output ("manifest: {0} files, {1:N0} bytes -> {2}" -f $rows.Count, ($rows | Measure-Object Length -Sum).Sum, $csv)
if ($Backup) {
    $dest = Join-Path $out "s00-backup-$Label"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    # Windows' "Documents" may be redirected (OneDrive) while the game keeps using the profile folder: check both
    $docs = @([Environment]::GetFolderPath('MyDocuments'), (Join-Path $env:USERPROFILE 'Documents')) | Select-Object -Unique
    foreach ($d in $docs) {
        $myGames = Join-Path $d 'My Games\FalloutNV'
        if (Test-Path $myGames) { Copy-Item -LiteralPath $myGames -Destination (Join-Path $dest ('MyGames-' + ($d -replace '[\:]', '_'))) -Recurse -Force }
    }
    $plugins = Join-Path $env:LOCALAPPDATA 'FalloutNV'
    if (Test-Path $plugins) { Copy-Item -LiteralPath $plugins -Destination (Join-Path $dest 'LocalAppData-FalloutNV') -Recurse -Force }
    Copy-Item -LiteralPath (Join-Path $Game 'FalloutNV.exe') -Destination (Join-Path $dest 'FalloutNV.exe.orig') -Force
    Write-Output ("backup: {0} files -> {1}" -f (Get-ChildItem $dest -Recurse -File).Count, $dest)
}
