# cam-shot.ps1: one screenshot of the game as a JPEG (Tower: F11 / "Mark this view", game_screenshot, the tour logger).
#
# Default: copy the game window's pixels from the screen. The game runs as a borderless window (OneTweak), so what
# is on its screen is the game frame. No key press, nothing left in the game folder, about 0.4 s for 4K -> 1920.
# Measured 2026-11-29 on the host PC: the window is 3840x2160 at 0,0 (DISPLAY2). The process is made per-monitor
# DPI aware first; the screen is at 300% scaling, and without that the rectangle would be in scaled units.
#
# Why not Print Screen any more: from 2026-11-28 (the day OneTweak went in) the game stopped writing
# ScreenShotN.png when the key was sent; every screenshot on the 2026-11-29 Goodsprings tour failed. -PrintScreen
# keeps the old way (the game saves <game root>\ScreenShotN.png, Fallout.ini bAllowScreenShot=1) for a test.
#
# Only while FalloutNV.exe is the front window: the game doesn't render in the background, so the screen would show
# a stale frame, and another window could cover it. -AllowBackground skips that check (tests only).
# -FromPng <file> converts that PNG only (used to file earlier screenshots).
#
# Prints one line of JSON: {"ok":true,"out":"...","w":1920,"h":1080,"ms":374} or {"ok":false,"err":"..."}.

param(
    [Parameter(Mandatory = $true)][string]$GameDir,
    [Parameter(Mandatory = $true)][string]$Out,
    [int]$Quality = 85,
    [int]$Width = 1920,          # 0 = the window's own size
    [int]$WaitMs = 6000,
    [switch]$PrintScreen,
    [switch]$AllowBackground,
    [string]$FromPng = ""
)

function Done($obj) { $obj | ConvertTo-Json -Compress; exit 0 }

Add-Type -Namespace VS -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v);
[DllImport("user32.dll")] public static extern bool GetClientRect(System.IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool ClientToScreen(System.IntPtr h, ref POINT p);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr WindowFromPoint(POINT p);
public struct RECT { public int L, T, R, B; }
public struct POINT { public int X, Y; }
'@
Add-Type -AssemblyName System.Drawing
$sw = [Diagnostics.Stopwatch]::StartNew()

function Save-Jpeg([System.Drawing.Image]$img) {
    $w = if ($Width -gt 0 -and $Width -lt $img.Width) { $Width } else { $img.Width }
    $h = [int][math]::Round($img.Height * $w / $img.Width)
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
    $params = New-Object System.Drawing.Imaging.EncoderParameters 1
    $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)
    New-Item -ItemType Directory -Force -Path (Split-Path $Out -Parent) | Out-Null
    if ($w -eq $img.Width) { $img.Save($Out, $codec, $params) } else {
        $small = New-Object System.Drawing.Bitmap $w, $h
        $g = [System.Drawing.Graphics]::FromImage($small)
        try {
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.DrawImage($img, 0, 0, $w, $h)
        } finally { $g.Dispose() }
        try { $small.Save($Out, $codec, $params) } finally { $small.Dispose() }
    }
    return @{ w = $w; h = $h }
}

if ($FromPng) {
    $img = [System.Drawing.Image]::FromFile((Get-Item -LiteralPath $FromPng).FullName)
    try { $size = Save-Jpeg $img } finally { $img.Dispose() }
    Done @{ ok = $true; png = (Split-Path $FromPng -Leaf); out = $Out; w = $size.w; h = $size.h; ms = $sw.ElapsedMilliseconds }
}

$game = Get-Process -Name FalloutNV -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $game) { Done @{ ok = $false; err = "game not running" } }
[void][VS.Win]::SetProcessDpiAwarenessContext([IntPtr]-4)   # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
$hwnd = $game.MainWindowHandle
$fgPid = [uint32]0
[void][VS.Win]::GetWindowThreadProcessId([VS.Win]::GetForegroundWindow(), [ref]$fgPid)
$unobstructed = $false
if (-not $AllowBackground -and $fgPid -ne $game.Id -and -not $PrintScreen -and $hwnd -ne [IntPtr]::Zero -and -not [VS.Win]::IsIconic($hwnd)) {
    # Dual-monitor QoL: with OneTweak borderless window, FNV keeps rendering at 60 fps on its monitor while
    # Antigravity/chat is focused on another monitor. Allow capture if 5/5 sample points on FNV's rect are unobstructed.
    $rcCheck = New-Object VS.Win+RECT; [void][VS.Win]::GetClientRect($hwnd, [ref]$rcCheck)
    $orgCheck = New-Object VS.Win+POINT; [void][VS.Win]::ClientToScreen($hwnd, [ref]$orgCheck)
    if ($rcCheck.R -gt 100 -and $rcCheck.B -gt 100) {
        $unobstructed = $true
        foreach ($frac in @(@(0.5, 0.5), @(0.15, 0.15), @(0.85, 0.15), @(0.15, 0.85), @(0.85, 0.85))) {
            $pt = New-Object VS.Win+POINT
            $pt.X = [int]($orgCheck.X + $rcCheck.R * $frac[0])
            $pt.Y = [int]($orgCheck.Y + $rcCheck.B * $frac[1])
            $wp = [uint32]0
            [void][VS.Win]::GetWindowThreadProcessId([VS.Win]::WindowFromPoint($pt), [ref]$wp)
            if ($wp -ne $game.Id) { $unobstructed = $false; break }
        }
    }
}
if (-not $AllowBackground -and $fgPid -ne $game.Id -and -not $unobstructed) {
    $fg = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
    Done @{ ok = $false; err = "game not in front (front: $($fg.ProcessName))" }
}

if (-not $PrintScreen) {
    if ($hwnd -eq [IntPtr]::Zero -or [VS.Win]::IsIconic($hwnd)) { Done @{ ok = $false; err = "no game window (minimized?)" } }
    $rc = New-Object VS.Win+RECT; [void][VS.Win]::GetClientRect($hwnd, [ref]$rc)
    $org = New-Object VS.Win+POINT; [void][VS.Win]::ClientToScreen($hwnd, [ref]$org)
    if ($rc.R -le 0 -or $rc.B -le 0) { Done @{ ok = $false; err = "game window has no size" } }
    try {
        $bmp = New-Object System.Drawing.Bitmap $rc.R, $rc.B
        try {
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            try { $g.CopyFromScreen($org.X, $org.Y, 0, 0, $bmp.Size) } finally { $g.Dispose() }
            $size = Save-Jpeg $bmp
        } finally { $bmp.Dispose() }
    } catch { Done @{ ok = $false; err = "screen copy: $($_.Exception.Message)" } }
    Done @{ ok = $true; out = $Out; w = $size.w; h = $size.h; ms = $sw.ElapsedMilliseconds; bytes = (Get-Item -LiteralPath $Out).Length }
}

# -PrintScreen: the old way
$before = Get-ChildItem -LiteralPath $GameDir -Filter "ScreenShot*.png" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
$since = if ($before) { $before.LastWriteTime } else { [datetime]::MinValue }
# Print Screen: VK_SNAPSHOT 0x2C, scan code 0x37 with the extended-key flag (E0 37), so DirectInput sees it too
[VS.Win]::keybd_event(0x2C, 0x37, 1, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[VS.Win]::keybd_event(0x2C, 0x37, 3, [UIntPtr]::Zero)
$deadline = (Get-Date).AddMilliseconds($WaitMs)
$png = $null
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 150
    $n = Get-ChildItem -LiteralPath $GameDir -Filter "ScreenShot*.png" -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -gt $since } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($n) {
        Start-Sleep -Milliseconds 300   # wait until the game has finished writing it (size steady)
        $again = Get-Item -LiteralPath $n.FullName
        if ($again.Length -gt 0 -and $again.Length -eq $n.Length) { $png = $again; break }
    }
}
if (-not $png) { Done @{ ok = $false; err = "no new screenshot within $WaitMs ms (did the game take the key?)" } }
try {
    $img = [System.Drawing.Image]::FromFile($png.FullName)
    try { $size = Save-Jpeg $img } finally { $img.Dispose() }
} catch { Done @{ ok = $false; err = "jpeg: $($_.Exception.Message)"; png = $png.Name } }
Done @{ ok = $true; png = $png.Name; out = $Out; w = $size.w; h = $size.h; ms = $sw.ElapsedMilliseconds }
