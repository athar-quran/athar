# iPhone launch screens for the installed app ("Add to Home Screen").
# iOS shows an apple-touch-startup-image only when its size matches the phone exactly, so one image per iPhone size.
# Each image: the app background (--bg #2b3844, same gradient as the dark theme) with Eyad's green icon in the middle.
# Usage:  powershell -ExecutionPolicy Bypass -File tools\make_splash.ps1
# Output: web/splash/splash-<w>x<h>.jpg and web/splash/links.txt (the <link> tags build_mobile.ps1 adds).
param([string]$Root = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$out = Join-Path $Root 'web/splash'
New-Item -ItemType Directory -Force $out | Out-Null
$icon = [Drawing.Image]::FromFile((Join-Path $Root 'mobile/icon-512.png'))
# JPEG, quality 88: a gradient PNG is ~450 KB per phone, a JPEG ~60 KB.
$jpg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), 88L

# CSS width, CSS height, pixel ratio (portrait). Covers iPhone SE 1 to iPhone 17 / Air / Pro Max.
$devices = @(
  @(320, 568, 2), @(375, 667, 2), @(414, 736, 3), @(375, 812, 3), @(414, 896, 2), @(414, 896, 3),
  @(390, 844, 3), @(428, 926, 3), @(393, 852, 3), @(430, 932, 3), @(402, 874, 3), @(440, 956, 3), @(420, 912, 3)
)
$links = New-Object System.Collections.Generic.List[string]
foreach ($d in $devices) {
  $w = $d[0] * $d[2]; $h = $d[1] * $d[2]
  $bmp = New-Object Drawing.Bitmap $w, $h
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'
  $rect = New-Object Drawing.Rectangle 0, 0, $w, $h
  $br = New-Object Drawing.Drawing2D.LinearGradientBrush $rect, ([Drawing.ColorTranslator]::FromHtml('#3b4957')), ([Drawing.ColorTranslator]::FromHtml('#1c2834')), 80.0
  $blend = New-Object Drawing.Drawing2D.ColorBlend 3
  $blend.Colors = @([Drawing.ColorTranslator]::FromHtml('#3b4957'), [Drawing.ColorTranslator]::FromHtml('#2b3844'), [Drawing.ColorTranslator]::FromHtml('#1c2834'))
  $blend.Positions = @(0.0, 0.45, 1.0)
  $br.InterpolationColors = $blend
  $g.FillRectangle($br, $rect)
  # Icon: 36% of the screen width, rounded like an iOS icon, centred.
  $s = [int]($w * 0.36); $x = [int](($w - $s) / 2); $y = [int](($h - $s) / 2)
  $r = [int]($s * 0.225)
  $path = New-Object Drawing.Drawing2D.GraphicsPath
  $path.AddArc($x, $y, 2 * $r, 2 * $r, 180, 90); $path.AddArc($x + $s - 2 * $r, $y, 2 * $r, 2 * $r, 270, 90)
  $path.AddArc($x + $s - 2 * $r, $y + $s - 2 * $r, 2 * $r, 2 * $r, 0, 90); $path.AddArc($x, $y + $s - 2 * $r, 2 * $r, 2 * $r, 90, 90)
  $path.CloseFigure()
  $g.SetClip($path)
  $g.DrawImage($icon, $x, $y, $s, $s)
  $g.Dispose(); $br.Dispose(); $path.Dispose()
  $name = "splash-${w}x${h}.jpg"
  $bmp.Save((Join-Path $out $name), $jpg, $ep)
  $bmp.Dispose()
  $links.Add("<link rel=`"apple-touch-startup-image`" media=`"(device-width: $($d[0])px) and (device-height: $($d[1])px) and (-webkit-device-pixel-ratio: $($d[2])) and (orientation: portrait)`" href=`"splash/$name`">")
}
$icon.Dispose()
[IO.File]::WriteAllText((Join-Path $out 'links.txt'), ($links -join "`n"), (New-Object System.Text.UTF8Encoding($false)))
"made $($devices.Count) launch screens -> $out"
