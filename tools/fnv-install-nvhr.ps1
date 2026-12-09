# Installs New Vegas Heap Replacer (NVHR) into Fallout: New Vegas with a manifest + backup before and manifest after,
# or removes it cleanly with -Undo.
#
# Why (ADR-006, 2026-12-07): 6 crashes on 2026-12-05/06 were vanilla heap-0 free-list corruption (0x00aaa60a), dated by
# VaultStage 0.6.2's heap watch to garrison placement. NVHR hooks FNV's allocator via root d3dx9_38.dll -> Data\NVHR\nvhr_<isa>.dll.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\fnv-install-nvhr.ps1 -FromBuild [-Isa AVX2] [-Quiet]
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\fnv-install-nvhr.ps1 [-Archive <zip/7z>] [-Isa AVX2] [-Quiet]
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\fnv-install-nvhr.ps1 -Undo
#
# -FromBuild: install from our local MSVC build of ref\Heap-Replacer (github.com/iranrmrf/Heap-Replacer).
# -Isa:       ISA build to install (default AVX2; this PC is Ryzen 5 5600).
# -Quiet:     also create a blank d3dx9_38.tmp in the game root to suppress NVHR's startup console window.
param(
    [switch]$FromBuild,
    [string]$Archive,
    [string]$Isa = 'AVX2',
    [switch]$Quiet,
    [switch]$Force,
    [switch]$Undo,
    [string]$Game = 'C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo '.agent\out'
$sevenZip = 'C:\Program Files\7-Zip\7z.exe'
$targetRootDll = Join-Path $Game 'd3dx9_38.dll'
$targetRootPdb = Join-Path $Game 'd3dx9_38.pdb'
$targetTmp = Join-Path $Game 'd3dx9_38.tmp'
$targetHrLog = Join-Path $Game 'hr.log'
$targetNvhrDir = Join-Path $Game 'Data\NVHR'

if (Get-Process falloutnv -ErrorAction SilentlyContinue) { throw 'The game is running: quit it first.' }
if (-not (Test-Path (Join-Path $Game 'FalloutNV.exe'))) { throw "No FalloutNV.exe at $Game" }

if ($Undo) {
    $removed = @()
    foreach ($p in $targetRootDll, $targetRootPdb, $targetTmp) {
        if (Test-Path -LiteralPath $p) {
            Remove-Item -LiteralPath $p -Force
            $removed += (Split-Path -Leaf $p)
        }
    }
    if (Test-Path -LiteralPath $targetNvhrDir) {
        Remove-Item -LiteralPath $targetNvhrDir -Recurse -Force
        $removed += 'Data\NVHR\'
    }
    if (-not $removed.Count) { Write-Output 'NVHR is not installed.' }
    else { Write-Output ('Removed: ' + ($removed -join ', ')) }
    & (Join-Path $PSScriptRoot 'fnv-manifest.ps1') -Label '17-undo-nvhr' -Game $Game
    exit 0
}

if ((Test-Path -LiteralPath $targetRootDll) -and -not $Force) {
    throw 'd3dx9_38.dll is already in the game root (use -Force to replace, or -Undo to remove).'
}

$isaLower = $Isa.ToLowerInvariant()
$coreName = "nvhr_$isaLower.dll"
$srcLoader = $null; $srcLoaderPdb = $null; $srcCore = $null; $srcCorePdb = $null

if ($FromBuild) {
    $bin = Join-Path $repo 'ref\Heap-Replacer\binaries\Release'
    $srcLoader = Get-Item -LiteralPath (Join-Path $bin "cpu_info\$Isa\d3dx9_38.dll")
    $p = Join-Path $bin "cpu_info\$Isa\d3dx9_38.pdb"
    if (Test-Path -LiteralPath $p) { $srcLoaderPdb = Get-Item -LiteralPath $p }
    $srcCore = Get-Item -LiteralPath (Join-Path $bin "heap_replacer\$Isa\$coreName")
    $p = Join-Path $bin "heap_replacer\$Isa\nvhr_$isaLower.pdb"
    if (Test-Path -LiteralPath $p) { $srcCorePdb = Get-Item -LiteralPath $p }
} else {
    if (-not $Archive) {
        $dl = Join-Path $env:USERPROFILE 'Downloads'
        $Archive = Get-ChildItem -LiteralPath $dl -File |
            Where-Object { ($_.Name -match 'NVHR|Heap.?Replacer|69779') -and ($_.Extension -in '.zip', '.7z', '.rar') } |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1 -ExpandProperty FullName
        if (-not $Archive) {
            throw "No NVHR archive in $dl. Pass -FromBuild or download from https://www.nexusmods.com/newvegas/mods/69779."
        }
    }
    $a = Get-Item -LiteralPath $Archive
    Write-Output ("archive: {0} ({1:N0} bytes) sha256 {2}" -f $a.Name, $a.Length, (Get-FileHash -LiteralPath $a.FullName -Algorithm SHA256).Hash)
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $x = Join-Path $out "nvhr-extract-$stamp"
    New-Item -ItemType Directory -Force -Path $x | Out-Null
    if (Test-Path $sevenZip) {
        & $sevenZip x -y "-o$x" $a.FullName | Out-Null
        if ($LASTEXITCODE) { throw "7-Zip failed ($LASTEXITCODE)" }
    } elseif ($a.Extension -eq '.zip') {
        Expand-Archive -LiteralPath $a.FullName -DestinationPath $x
    } else {
        throw 'Need 7-Zip for a non-zip archive.'
    }
    $files = Get-ChildItem -LiteralPath $x -Recurse -File
    $srcLoader = $files | Where-Object { $_.Name -ieq 'd3dx9_38.dll' } | Select-Object -First 1
    $srcCore = $files | Where-Object { $_.Name -ieq $coreName } | Select-Object -First 1
    if (-not $srcLoader) { throw 'No d3dx9_38.dll found in archive.' }
}

Write-Output ("loader: {0} ({1:N0} B) sha256 {2}" -f $srcLoader.Name, $srcLoader.Length, (Get-FileHash -LiteralPath $srcLoader.FullName -Algorithm SHA256).Hash)
if ($srcCore) {
    Write-Output ("core:   {0} ({1:N0} B) sha256 {2}" -f $srcCore.Name, $srcCore.Length, (Get-FileHash -LiteralPath $srcCore.FullName -Algorithm SHA256).Hash)
}

# 1. Manifest + backup before
& (Join-Path $PSScriptRoot 'fnv-manifest.ps1') -Label '16-before-nvhr' -Backup -Game $Game

# 2. Install
Copy-Item -LiteralPath $srcLoader.FullName -Destination $targetRootDll -Force
if ($srcLoaderPdb) { Copy-Item -LiteralPath $srcLoaderPdb.FullName -Destination $targetRootPdb -Force }
if ($srcCore) {
    New-Item -ItemType Directory -Force -Path $targetNvhrDir | Out-Null
    Copy-Item -LiteralPath $srcCore.FullName -Destination (Join-Path $targetNvhrDir $srcCore.Name) -Force
    if ($srcCorePdb) { Copy-Item -LiteralPath $srcCorePdb.FullName -Destination (Join-Path $targetNvhrDir $srcCorePdb.Name) -Force }
}
if ($Quiet) {
    [IO.File]::WriteAllText($targetTmp, '')
    Write-Output ("created: {0} (hides NVHR startup console)" -f $targetTmp)
}

# 3. Manifest after + diff
& (Join-Path $PSScriptRoot 'fnv-manifest.ps1') -Label '17-after-nvhr' -Game $Game
$before = Import-Csv (Join-Path $out 'manifest-16-before-nvhr.csv')
$after = Import-Csv (Join-Path $out 'manifest-17-after-nvhr.csv')
$b = @{}; foreach ($r in $before) { $b[$r.Path] = $r.SHA256 }
$changed = $after | Where-Object { $b[$_.Path] -ne $_.SHA256 }
Write-Output ('game folder changes: ' + (($changed | ForEach-Object { $_.Path }) -join ', '))
Write-Output 'Done. Launch Fallout: New Vegas from Steam; watch for the brief NVHR console window ("Use AVX2", "found!") and hr.log in the game root.'
