# img-crop.ps1: cut a box out of a JPEG (vision.ts: a person's part of a stream frame). The box is in fractions of
# the image (0..1), so it doesn't depend on the frame's size. Prints {"ok":true,"out":...,"w":..,"h":..} or {"ok":false,"err":..}.
param(
    [Parameter(Mandatory = $true)][string]$In,
    [Parameter(Mandatory = $true)][string]$Out,
    [Parameter(Mandatory = $true)][double]$X, [Parameter(Mandatory = $true)][double]$Y,
    [Parameter(Mandatory = $true)][double]$W, [Parameter(Mandatory = $true)][double]$H,
    [int]$Quality = 90
)
try {
    Add-Type -AssemblyName System.Drawing
    $img = [System.Drawing.Image]::FromFile($In)
    try {
        # PowerShell names ignore case: $x would be the -X parameter (a double), so the pixel box has its own names
        [int]$px = [math]::Max(0, [math]::Round($X * $img.Width)); [int]$py = [math]::Max(0, [math]::Round($Y * $img.Height))
        [int]$pw = [math]::Min($img.Width - $px, [math]::Round($W * $img.Width)); [int]$ph = [math]::Min($img.Height - $py, [math]::Round($H * $img.Height))
        if ($pw -lt 8 -or $ph -lt 8) { @{ ok = $false; err = "box too small" } | ConvertTo-Json -Compress; exit 0 }
        $bmp = New-Object System.Drawing.Bitmap ([int]$pw), ([int]$ph)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try { $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $pw, $ph), (New-Object System.Drawing.Rectangle $px, $py, $pw, $ph), [System.Drawing.GraphicsUnit]::Pixel) } finally { $g.Dispose() }
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
        $params = New-Object System.Drawing.Imaging.EncoderParameters 1
        $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)
        try { $bmp.Save($Out, $codec, $params) } finally { $bmp.Dispose() }
        @{ ok = $true; out = $Out; w = $pw; h = $ph } | ConvertTo-Json -Compress
    } finally { $img.Dispose() }
} catch { @{ ok = $false; err = $_.Exception.Message } | ConvertTo-Json -Compress }
