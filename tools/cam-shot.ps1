# cam-shot.ps1: one screenshot for a camera mark (Tower runs it on F11 / "Mark this view").
#
# The game saves Print Screen as <game root>\ScreenShotN.png (Fallout.ini: bAllowScreenShot=1). No script command
# takes a screenshot (JIP, JohnnyGuitar, ShowOff checked 2026-11-27), so this presses Print Screen for the host, but
# only when FalloutNV.exe is the front window (otherwise the key would go to whatever is in front). Then it waits for
# the new PNG and writes a JPEG copy to -Out. The PNG stays where the game put it.
#
# -FromPng <file> skips the key press and only converts that PNG (used to file earlier screenshots).
#
# Prints one line of JSON: {"ok":true,"png":"ScreenShot16.png","out":"..."} or {"ok":false,"err":"..."}.

param(
    [Parameter(Mandatory = $true)][string]$GameDir,
    [Parameter(Mandatory = $true)][string]$Out,
    [int]$Quality = 85,
    [int]$WaitMs = 6000,
    [string]$FromPng = ""
)

function Done($obj) { $obj | ConvertTo-Json -Compress; exit 0 }

Add-Type -Namespace VS -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);
'@

if ($FromPng) { $png = Get-Item -LiteralPath $FromPng } else {
$fgPid = [uint32]0
[void][VS.Win]::GetWindowThreadProcessId([VS.Win]::GetForegroundWindow(), [ref]$fgPid)
$fg = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
if (-not $fg -or $fg.ProcessName -ne "FalloutNV") { Done @{ ok = $false; err = "game not in front (front: $($fg.ProcessName))" } }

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
        # wait until the game has finished writing it (size steady)
        Start-Sleep -Milliseconds 300
        $again = Get-Item -LiteralPath $n.FullName
        if ($again.Length -gt 0 -and $again.Length -eq $n.Length) { $png = $again; break }
    }
}
if (-not $png) { Done @{ ok = $false; err = "no new screenshot within $WaitMs ms (did the game take the key?)" } }
}

try {
    Add-Type -AssemblyName System.Drawing
    $img = [System.Drawing.Image]::FromFile($png.FullName)
    try {
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
        $params = New-Object System.Drawing.Imaging.EncoderParameters 1
        $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)
        New-Item -ItemType Directory -Force -Path (Split-Path $Out -Parent) | Out-Null
        $img.Save($Out, $codec, $params)
    } finally { $img.Dispose() }
} catch { Done @{ ok = $false; err = "jpeg: $($_.Exception.Message)"; png = $png.Name } }

Done @{ ok = $true; png = $png.Name; out = $Out; bytes = (Get-Item -LiteralPath $Out).Length }
