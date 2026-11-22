# S-00: read-only inventory of the Fallout: New Vegas install. Changes nothing.
# Writes .agent\out\000-fnv-inventory.log next to this repo. Windows PowerShell 5.1 compatible.
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $repo '.agent\out'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$log = Join-Path $outDir '000-fnv-inventory.log'
Set-Content -Path $log -Value ("FNV inventory " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) -Encoding UTF8
function Out-Log([string]$text) { Add-Content -Path $log -Value $text -Encoding UTF8; Write-Host $text }

# 1. Find candidate install folders (Steam libraries, GOG, Epic, common paths)
$candidates = New-Object System.Collections.Generic.List[string]
$steamRoots = @()
foreach ($key in @('HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam')) {
    try {
        $p = Get-ItemProperty -Path $key -ErrorAction Stop
        if ($p.SteamPath) { $steamRoots += $p.SteamPath }
        if ($p.InstallPath) { $steamRoots += $p.InstallPath }
    } catch { }
}
foreach ($root in ($steamRoots | Select-Object -Unique)) {
    $vdf = Join-Path $root 'steamapps\libraryfolders.vdf'
    $libs = @($root)
    if (Test-Path $vdf) {
        foreach ($m in [regex]::Matches((Get-Content $vdf -Raw), '"path"\s+"([^"]+)"')) {
            $libs += ($m.Groups[1].Value -replace '\\\\', '\')
        }
    }
    foreach ($lib in ($libs | Select-Object -Unique)) {
        $candidates.Add((Join-Path $lib 'steamapps\common\Fallout New Vegas'))
    }
}
foreach ($key in @('HKLM:\SOFTWARE\WOW6432Node\GOG.com\Games\1454587428', 'HKLM:\SOFTWARE\WOW6432Node\Bethesda Softworks\FalloutNV')) {
    try {
        $p = Get-ItemProperty -Path $key -ErrorAction Stop
        if ($p.path) { $candidates.Add($p.path) }
        if ($p.'Installed Path') { $candidates.Add($p.'Installed Path') }
    } catch { }
}
$candidates.Add('C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas')
$candidates.Add('C:\GOG Games\Fallout New Vegas')
$candidates.Add('C:\Program Files\Epic Games\FalloutNewVegas')

$found = @()
foreach ($c in ($candidates | Select-Object -Unique)) {
    if ($c -and (Test-Path (Join-Path $c 'FalloutNV.exe'))) { $found += (Resolve-Path $c).Path }
}
$found = $found | Select-Object -Unique
Out-Log ("Install folders found: " + $found.Count)
if ($found.Count -eq 0) { Out-Log 'No FalloutNV.exe found. Tell Claude where the game is installed.'; exit 2 }

foreach ($game in $found) {
    Out-Log ''
    Out-Log ("=== " + $game)
    $store = 'unknown'
    if ($game -match 'steamapps') { $store = 'Steam' }
    elseif (Test-Path (Join-Path $game 'goggame-1454587428.info')) { $store = 'GOG' }
    elseif ($game -match 'Epic') { $store = 'Epic' }
    Out-Log ("Store guess: " + $store)

    foreach ($exeName in @('FalloutNV.exe', 'FalloutNV_backup.exe', 'nvse_loader.exe', 'GECK.exe', 'FalloutNVLauncher.exe')) {
        $exe = Join-Path $game $exeName
        if (Test-Path $exe) {
            $item = Get-Item $exe
            $hash = (Get-FileHash -Path $exe -Algorithm SHA256).Hash
            $ver = $item.VersionInfo.FileVersion
            Out-Log ("{0}: version={1} size={2} modified={3} sha256={4}" -f $exeName, $ver, $item.Length, $item.LastWriteTime.ToString('yyyy-MM-dd'), $hash)
        }
    }

    $data = Join-Path $game 'Data'
    $plugins = Join-Path $data 'NVSE\Plugins'
    Out-Log ''
    Out-Log 'NVSE plugins (Data\NVSE\Plugins):'
    if (Test-Path $plugins) {
        Get-ChildItem $plugins -Filter *.dll -ErrorAction SilentlyContinue | ForEach-Object {
            Out-Log ("  {0}  version={1}  size={2}" -f $_.Name, $_.VersionInfo.FileVersion, $_.Length)
        }
    } else { Out-Log '  (folder missing: xNVSE plugins not installed)' }

    Out-Log ''
    Out-Log 'Plugins (.esm/.esp in Data):'
    Get-ChildItem -Path (Join-Path $data '*') -Include *.esm, *.esp -File -ErrorAction SilentlyContinue |
        Sort-Object Name | ForEach-Object { Out-Log ("  " + $_.Name + "  " + $_.Length) }

    Out-Log ''
    Out-Log 'Root files of interest:'
    Get-ChildItem $game -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.dll', '.exe', '.ini', '.txt' } |
        Sort-Object Name | ForEach-Object { Out-Log ("  " + $_.Name + "  " + $_.Length) }
}

# 2. Load order and INIs (Documents\My Games\FalloutNV, LocalAppData\FalloutNV)
Out-Log ''
$myGames = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'My Games\FalloutNV'
$plTxt = Join-Path $env:LOCALAPPDATA 'FalloutNV\plugins.txt'
if (Test-Path $plTxt) { Out-Log 'plugins.txt:'; Get-Content $plTxt | ForEach-Object { Out-Log ('  ' + $_) } }
else { Out-Log 'plugins.txt: not found' }
foreach ($ini in @('Fallout.ini', 'FalloutPrefs.ini', 'FalloutCustom.ini')) {
    $p = Join-Path $myGames $ini
    if (Test-Path $p) {
        Out-Log ($ini + ': present')
        Select-String -Path $p -Pattern '^\s*(iSize W|iSize H|bFull Screen|uGridsToLoad|iNumHWThreads|bUseThreadedAI|bUseMultibounds|fDefaultFOV|fDefault1stPersonFOV)\s*=' |
            ForEach-Object { Out-Log ('  ' + $_.Line.Trim()) }
    } else { Out-Log ($ini + ': not found') }
}
$saves = Join-Path $myGames 'Saves'
if (Test-Path $saves) { Out-Log ('Saves: ' + (Get-ChildItem $saves -Filter *.fos -ErrorAction SilentlyContinue).Count + ' .fos files') }

# 3. Mod managers and tools on this PC
Out-Log ''
foreach ($p in @("$env:LOCALAPPDATA\ModOrganizer", 'C:\Modding\MO2', "$env:ProgramFiles\Mod Organizer 2", "$env:APPDATA\Vortex")) {
    if (Test-Path $p) { Out-Log ('Mod manager folder: ' + $p) }
}
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) { Out-Log ('node: ' + (& node --version)) } else { Out-Log 'node: not on PATH' }
Out-Log ''
Out-Log 'Done. Read-only: nothing was changed.'
exit 0
