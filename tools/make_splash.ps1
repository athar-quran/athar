# iPhone launch screens for the installed app ("Add to Home Screen").
# iOS shows an apple-touch-startup-image only when its size matches the phone exactly, so one image per iPhone size.
# Each image: black, with the basmala calligraphy Eyad chose (web/basmala.svg, traced from his picture by tools/trace_basmala.ps1)
# in the middle at 54% of the screen width, the same as the in-app splash (.splash .bsmx).
# Usage:  powershell -ExecutionPolicy Bypass -File tools\make_splash.ps1
# Output: web/splash/splash-<w>x<h>.jpg and web/splash/links.txt (the <link> tags build_mobile.ps1 adds).
param([string]$Root = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$out = Join-Path $Root 'web/splash'
New-Item -ItemType Directory -Force $out | Out-Null
# The basmala outline: only M, Q and Z commands (that is what trace_basmala.ps1 writes).
$svg = [IO.File]::ReadAllText((Join-Path $Root 'web/basmala.svg'))
$vb = [regex]::Match($svg, 'viewBox="0 0 ([\d.]+) ([\d.]+)"'); $vbW = [double]$vb.Groups[1].Value; $vbH = [double]$vb.Groups[2].Value
$cmds = [regex]::Matches([regex]::Match($svg, ' d="([^"]+)"').Groups[1].Value, '([MQZ])([^MQZ]*)')
$ci = [Globalization.CultureInfo]::InvariantCulture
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
  $g.Clear([Drawing.Color]::Black)
  $s = $w * 0.54 / $vbW; $ox = ($w - $vbW * $s) / 2; $oy = ($h - $vbH * $s) / 2
  $path = New-Object Drawing.Drawing2D.GraphicsPath ([Drawing.Drawing2D.FillMode]::Alternate)
  $cx = 0.0; $cy = 0.0
  foreach ($c in $cmds) {
    $n = @($c.Groups[2].Value.Trim() -split '\s+' | Where-Object { $_ } | ForEach-Object { [double]::Parse($_, $ci) * $s })
    switch ($c.Groups[1].Value) {
      'M' { $path.StartFigure(); $cx = $n[0] + $ox; $cy = $n[1] + $oy }
      'Q' { $qx = $n[0] + $ox; $qy = $n[1] + $oy; $ex = $n[2] + $ox; $ey = $n[3] + $oy
            # A quadratic curve as the equivalent cubic one.
            $path.AddBezier([single]$cx, [single]$cy, [single]($cx + 2 / 3 * ($qx - $cx)), [single]($cy + 2 / 3 * ($qy - $cy)), [single]($ex + 2 / 3 * ($qx - $ex)), [single]($ey + 2 / 3 * ($qy - $ey)), [single]$ex, [single]$ey)
            $cx = $ex; $cy = $ey }
      'Z' { $path.CloseFigure() }
    }
  }
  $br = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#f2f2f2'))
  $g.FillPath($br, $path)
  $g.Dispose(); $br.Dispose(); $path.Dispose()
  $name = "splash-${w}x${h}.jpg"
  $bmp.Save((Join-Path $out $name), $jpg, $ep)
  $bmp.Dispose()
  $links.Add("<link rel=`"apple-touch-startup-image`" media=`"(device-width: $($d[0])px) and (device-height: $($d[1])px) and (-webkit-device-pixel-ratio: $($d[2])) and (orientation: portrait)`" href=`"splash/$name`">")
}
[IO.File]::WriteAllText((Join-Path $out 'links.txt'), ($links -join "`n"), (New-Object System.Text.UTF8Encoding($false)))
"made $($devices.Count) launch screens -> $out"
