# Installs OneTweak for FNV (borderless window) with a backup and before/after manifests, then switches the game to
# windowed mode on the second display. Why: in exclusive full screen on the TV the game's real window sits off screen,
# so clicking the TV never gives it focus and it gets no input (wiki/now.md, 2026-11-27/28).
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\fnv-install-onetweak.ps1 [-Archive <zip/7z>] [-Screen 1]
# The archive is the host's own download from https://www.nexusmods.com/newvegas/mods/59266 (main file "OneTweak for
# Fallout New Vegas", 2.0.1.1, 88 KB); by default the newest OneTweak* archive in Downloads.
# -Screen: which display gets the window (index in Windows' list; default the first that isn't the main one).
# Undo: delete Data\NVSE\Plugins\OneTweak.dll (and .ini), set bFull Screen=1 in FalloutPrefs.ini, or restore the backup.
param([string]$Archive, [int]$Screen = -1, [switch]$Force,
      [string]$Game = 'C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas')
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo '.agent\out'
$plugins = Join-Path $Game 'Data\NVSE\Plugins'
$sevenZip = 'C:\Program Files\7-Zip\7z.exe'

if (Get-Process falloutnv -ErrorAction SilentlyContinue) { throw 'The game is running: quit it first.' }
if (-not (Test-Path $plugins)) { throw "No NVSE plugins folder at $plugins" }
if ((Test-Path (Join-Path $plugins 'OneTweak.dll')) -and -not $Force) { throw 'OneTweak.dll is already installed (use -Force to reinstall).' }

# 1. The archive
if (-not $Archive) {
    $dl = Join-Path $env:USERPROFILE 'Downloads'
    $Archive = Get-ChildItem -LiteralPath $dl -File | Where-Object { $_.Name -like 'OneTweak*' -and $_.Extension -in '.zip', '.7z', '.rar' } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
    if (-not $Archive) { throw "No OneTweak* archive in $dl. Download it from Nexus first." }
}
$a = Get-Item -LiteralPath $Archive
Write-Output ("archive: {0} ({1:N0} bytes) sha256 {2}" -f $a.Name, $a.Length, (Get-FileHash -LiteralPath $a.FullName -Algorithm SHA256).Hash)
if ($a.Length -gt 1MB) { throw 'That archive is over 1 MB; the Nexus file is 88 KB. Check it before going on.' }

# 2. Extract into its own empty folder and find the DLL
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$x = Join-Path $out "onetweak-extract-$stamp"
New-Item -ItemType Directory -Force -Path $x | Out-Null
if (Test-Path $sevenZip) { & $sevenZip x -y "-o$x" $a.FullName | Out-Null; if ($LASTEXITCODE) { throw "7-Zip failed ($LASTEXITCODE)" } }
elseif ($a.Extension -eq '.zip') { Expand-Archive -LiteralPath $a.FullName -DestinationPath $x }
else { throw 'Need 7-Zip for a non-zip archive.' }
$files = Get-ChildItem -LiteralPath $x -Recurse -File
Write-Output ('archive holds: ' + (($files | ForEach-Object { $_.FullName.Substring($x.Length + 1) + " ($($_.Length))" }) -join ', '))
$dll = @($files | Where-Object { $_.Name -ieq 'OneTweak.dll' })
if ($dll.Count -ne 1) { throw "Expected one OneTweak.dll in the archive, found $($dll.Count)." }
$ini = @($files | Where-Object { $_.Name -ieq 'OneTweak.ini' -and $_.DirectoryName -eq $dll[0].DirectoryName })

# 3. Where the window goes
Add-Type -AssemblyName System.Windows.Forms
$screens = [System.Windows.Forms.Screen]::AllScreens
for ($i = 0; $i -lt $screens.Count; $i++) { Write-Output ("screen {0}: {1} primary={2} {3}" -f $i, $screens[$i].DeviceName, $screens[$i].Primary, $screens[$i].Bounds) }
if ($Screen -lt 0) { $Screen = [array]::IndexOf($screens, ($screens | Where-Object { -not $_.Primary } | Select-Object -First 1)) }
if ($Screen -lt 0) { $Screen = [array]::IndexOf($screens, ($screens | Where-Object { $_.Primary } | Select-Object -First 1)) }
$target = $screens[$Screen].Bounds
Write-Output ("window goes on screen {0} at {1},{2}" -f $Screen, $target.X, $target.Y)

# 4. Manifest + backup before (game folder hashes, My Games in both Documents folders, the exe)
& (Join-Path $PSScriptRoot 'fnv-manifest.ps1') -Label '12-before-onetweak' -Backup -Game $Game

# 5. Install
Copy-Item -LiteralPath $dll[0].FullName -Destination $plugins -Force
if ($ini.Count) { Copy-Item -LiteralPath $ini[0].FullName -Destination $plugins -Force }
Write-Output ("installed: OneTweak.dll{0} -> {1}" -f $(if ($ini.Count) { ' + OneTweak.ini' } else { '' }), $plugins)

# 6. Windowed mode and the window's place, in every copy of the settings (Documents may be redirected to OneDrive)
function Set-IniValue([string]$Path, [string]$Key, [string]$Value) {
    # Fallout.ini is kept read-only on this PC (so the launcher can't rewrite it): leave such files alone.
    if ((Get-Item -LiteralPath $Path).IsReadOnly) { return "  read-only, left alone ($Key)" }
    $enc = [System.Text.Encoding]::Default
    $text = [IO.File]::ReadAllText($Path, $enc)
    $re = '(?m)^(' + [regex]::Escape($Key) + ')=[^\r\n]*'
    if ($text -notmatch $re) { return "  $Key not in file (left alone)" }
    $old = [regex]::Match($text, $re).Value
    [IO.File]::WriteAllText($Path, [regex]::Replace($text, $re, "`$1=$Value"), $enc)
    return "  $old -> $Key=$Value"
}
$docs = @([Environment]::GetFolderPath('MyDocuments'), (Join-Path $env:USERPROFILE 'Documents')) | Select-Object -Unique
foreach ($d in $docs) {
    foreach ($name in 'FalloutPrefs.ini', 'Fallout.ini') {
        $f = Join-Path $d "My Games\FalloutNV\$name"
        if (-not (Test-Path $f)) { continue }
        Write-Output $f
        if ($name -eq 'FalloutPrefs.ini') { Set-IniValue $f 'bFull Screen' '0' }
        Set-IniValue $f 'iLocation X' ([string]$target.X)
        Set-IniValue $f 'iLocation Y' ([string]$target.Y)
    }
}

# 7. Manifest after, and what changed in the game folder
& (Join-Path $PSScriptRoot 'fnv-manifest.ps1') -Label '13-after-onetweak' -Game $Game
$before = Import-Csv (Join-Path $out 'manifest-12-before-onetweak.csv'); $after = Import-Csv (Join-Path $out 'manifest-13-after-onetweak.csv')
$b = @{}; foreach ($r in $before) { $b[$r.Path] = $r.SHA256 }
$changed = $after | Where-Object { $b[$_.Path] -ne $_.SHA256 }
Write-Output ('game folder changes: ' + (($changed | ForEach-Object { $_.Path }) -join ', '))
if ($target.Width -ne 1920 -or $target.Height -ne 1080) {
    Write-Output ("NOTE: that display is {0}x{1}; the game draws 1920x1080. Set the display to 1920x1080 first (Settings > System > Display)." -f $target.Width, $target.Height)
}
Write-Output 'Done. Start the game; OneTweak.ini appears in Data\NVSE\Plugins after the first run.'
