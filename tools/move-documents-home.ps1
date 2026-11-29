# Moves Documents and Pictures back from the leftover OneDrive folder to the normal profile folders.
# Why: OneDrive is uninstalled (2026-11-28) but Windows still keeps Documents and Pictures in %USERPROFILE%\OneDrive;
# the host doesn't want OneDrive on this PC. The game's settings and saves live in Documents\My Games\FalloutNV.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\move-documents-home.ps1          (look only: changes nothing)
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\move-documents-home.ps1 -Do      (copy, check, repoint)
# With -Do: backs up the registry keys and any local file that would be replaced, copies with robocopy (never
# replacing a newer local file), checks every file by hash, then points Windows at the local folders. The OneDrive
# folder is left in place. Sign out and back in (or restart) afterwards. Undo: tools\move-documents-home.ps1 -Undo
# (puts the old registry values back from the backup).
param([switch]$Do, [switch]$Undo)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo '.agent\out'
$me = $env:USERPROFILE
$usf = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
$sf = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders'
# Which registry values name each folder (legacy name + known-folder GUID)
$folders = @(
    @{ Name = 'Documents'; Values = @('Personal', '{F42EE2D3-909F-4907-8871-4C22FC0BF756}') },
    @{ Name = 'Pictures';  Values = @('My Pictures', '{0DDD015D-B06C-45D5-8C4C-F59713854639}') }
)

if ($Undo) {
    $last = Get-ChildItem -LiteralPath $out -Directory -Filter 'docs-move-*' | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $last) { throw 'No docs-move backup found in .agent\out.' }
    foreach ($k in 'user-shell-folders.reg', 'shell-folders.reg') { & reg.exe import (Join-Path $last.FullName $k); if ($LASTEXITCODE) { throw "reg import $k failed" } }
    Write-Output "Registry restored from $($last.FullName). Sign out and back in."
    exit 0
}

# 1. Nothing that writes there may be running
$busy = Get-Process falloutnv, geck, Resolve, OneDrive -ErrorAction SilentlyContinue
if ($busy) { $msg = 'Close these first: ' + (($busy | ForEach-Object { $_.ProcessName } | Select-Object -Unique) -join ', '); if ($Do) { throw $msg } else { Write-Output "NOTE: $msg" } }

# 2. What's where now
$plan = foreach ($f in $folders) {
    $cur = (Get-ItemProperty -LiteralPath $usf).($f.Values[0])
    $src = [Environment]::ExpandEnvironmentVariables($cur); $dst = Join-Path $me $f.Name
    $state = if ($src -ieq $dst) { 'already local' } else { 'move' }
    $files = if ($state -eq 'move') { @(Get-ChildItem -LiteralPath $src -Recurse -File -Force | Where-Object { $_.Name -ne 'desktop.ini' }) } else { @() }
    $clash = @(); $newer = @()
    foreach ($x in $files) {
        $t = Join-Path $dst $x.FullName.Substring($src.Length + 1)
        if (-not (Test-Path -LiteralPath $t)) { continue }
        $ti = Get-Item -LiteralPath $t -Force
        if ((Get-FileHash -LiteralPath $x.FullName).Hash -eq (Get-FileHash -LiteralPath $t).Hash) { continue }
        if ($ti.LastWriteTime -gt $x.LastWriteTime) { $newer += $t } else { $clash += $t }
    }
    [pscustomobject]@{ Name = $f.Name; Values = $f.Values; Src = $src; Dst = $dst; State = $state; Files = $files; Clash = $clash; Newer = $newer }
}
foreach ($p in $plan) {
    Write-Output ("{0}: {1} -> {2} [{3}]" -f $p.Name, $p.Src, $p.Dst, $p.State)
    if ($p.State -ne 'move') { continue }
    Write-Output ("  {0} files, {1:N0} bytes to copy" -f $p.Files.Count, ($p.Files | Measure-Object Length -Sum).Sum)
    foreach ($c in $p.Clash) { Write-Output "  replaces older local file (backed up first): $c" }
    foreach ($c in $p.Newer) { Write-Output "  KEEPS newer local file (OneDrive copy not copied): $c" }
}
if (-not $Do) { Write-Output 'Look only: nothing changed. Run again with -Do to move.'; exit 0 }

# 3. Backups: registry keys, and the local files that will be replaced
$bk = Join-Path $out ('docs-move-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $bk | Out-Null
& reg.exe export 'HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' (Join-Path $bk 'user-shell-folders.reg') /y | Out-Null
& reg.exe export 'HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders' (Join-Path $bk 'shell-folders.reg') /y | Out-Null
foreach ($p in $plan) { foreach ($c in $p.Clash) {
    $to = Join-Path $bk ('replaced\' + $c.Substring($me.Length + 1)); New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
    Copy-Item -LiteralPath $c -Destination $to -Force } }
Write-Output "backup: $bk"

# 4. Copy (attributes kept, so the read-only broadcast save stays read-only), then check every file by hash
foreach ($p in $plan | Where-Object { $_.State -eq 'move' }) {
    & robocopy.exe $p.Src $p.Dst /E /XO /COPY:DAT /DCOPY:DAT /XJ /R:1 /W:1 /XF desktop.ini /NP /NFL /NDL /NJH | Out-String | Write-Output
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $($p.Name) ($LASTEXITCODE); registry not changed." }
    $bad = @(foreach ($x in $p.Files) {
        $t = Join-Path $p.Dst $x.FullName.Substring($p.Src.Length + 1)
        if ($p.Newer -contains $t) { continue }
        if (-not (Test-Path -LiteralPath $t) -or (Get-FileHash -LiteralPath $t).Hash -ne (Get-FileHash -LiteralPath $x.FullName).Hash) { $t }
    })
    if ($bad.Count) { throw ("{0} files didn't copy right, registry not changed: {1}" -f $bad.Count, ($bad -join '; ')) }
    Write-Output ("{0}: all {1} files checked by hash" -f $p.Name, $p.Files.Count)
}

# 5. Point Windows at the local folders
foreach ($p in $plan | Where-Object { $_.State -eq 'move' }) {
    foreach ($v in $p.Values) { Set-ItemProperty -LiteralPath $usf -Name $v -Value ('%USERPROFILE%\' + $p.Name) -Type ExpandString }
    $old = Get-ItemProperty -LiteralPath $sf
    foreach ($v in $p.Values) { if ($null -ne $old.$v) { Set-ItemProperty -LiteralPath $sf -Name $v -Value $p.Dst } }
    Write-Output ("{0} now points at {1}" -f $p.Name, $p.Dst)
}
Write-Output "Done. Sign out and back in (or restart). The OneDrive folder is still there; delete it once the game and your apps look right. Undo: -Undo"
