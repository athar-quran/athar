# Cuts Eyad's basmala calligraphy out of his phone screenshot (white on dark) into its own image:
# white glyphs on a transparent background, the status bar and home bar left out.
# The shape is the picture itself, never retyped in a font (CLAUDE.md rule 1).
# Usage:  powershell -ExecutionPolicy Bypass -File tools\make_basmala.ps1 -Src <screenshot.png>
# Output: web/basmala.png
param([Parameter(Mandatory)][string]$Src, [string]$Root = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$img = New-Object Drawing.Bitmap $Src
$W = $img.Width; $H = $img.Height
# Only the middle of the screen: the status bar (top 8%) and home bar (bottom 8%) are phone UI, not the artwork.
$y0 = [int]($H * 0.08); $y1 = [int]($H * 0.92)
$rect = New-Object Drawing.Rectangle 0, 0, $W, $H
$d = $img.LockBits($rect, 'ReadOnly', [Drawing.Imaging.PixelFormat]::Format32bppArgb)
$buf = New-Object byte[] ($d.Stride * $H); [Runtime.InteropServices.Marshal]::Copy($d.Scan0, $buf, 0, $buf.Length); $img.UnlockBits($d)
$lum = { param($x, $y) $i = $y * $d.Stride + $x * 4; (0.0722 * $buf[$i] + 0.7152 * $buf[$i + 1] + 0.2126 * $buf[$i + 2]) }
# Background brightness: the median of the four corners of the middle band.
$bg = (@((& $lum 4 ($y0 + 4)), (& $lum ($W - 5) ($y0 + 4)), (& $lum 4 ($y1 - 4)), (& $lum ($W - 5) ($y1 - 4))) | Sort-Object)[1]
$fg = 0.0
$minX = $W; $maxX = -1; $minY = $H; $maxY = -1
for ($y = $y0; $y -lt $y1; $y++) { for ($x = 0; $x -lt $W; $x++) { $l = & $lum $x $y; if ($l -gt $fg) { $fg = $l }
  if ($l -gt $bg + 60) { if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }; if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y } } } }
if ($maxX -lt 0) { throw 'no light artwork found' }
$pad = [int](($maxX - $minX) * 0.04)
$minX = [Math]::Max(0, $minX - $pad); $maxX = [Math]::Min($W - 1, $maxX + $pad); $minY = [Math]::Max($y0, $minY - $pad); $maxY = [Math]::Min($y1 - 1, $maxY + $pad)
$ow = $maxX - $minX + 1; $oh = $maxY - $minY + 1
$out = New-Object Drawing.Bitmap $ow, $oh, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
$od = $out.LockBits((New-Object Drawing.Rectangle 0, 0, $ow, $oh), 'WriteOnly', [Drawing.Imaging.PixelFormat]::Format32bppArgb)
$ob = New-Object byte[] ($od.Stride * $oh)
for ($y = 0; $y -lt $oh; $y++) { for ($x = 0; $x -lt $ow; $x++) {
  $a = [Math]::Max(0, [Math]::Min(1, ((& $lum ($x + $minX) ($y + $minY)) - $bg) / ($fg - $bg)))
  $i = $y * $od.Stride + $x * 4; $ob[$i] = 255; $ob[$i + 1] = 255; $ob[$i + 2] = 255; $ob[$i + 3] = [byte][Math]::Round($a * 255) } }
[Runtime.InteropServices.Marshal]::Copy($ob, 0, $od.Scan0, $ob.Length); $out.UnlockBits($od)
$dst = Join-Path $Root 'web/basmala.png'
$out.Save($dst, [Drawing.Imaging.ImageFormat]::Png); $out.Dispose(); $img.Dispose()
"basmala ${ow}x${oh} (from ${W}x${H}, crop $minX,$minY; background $([int]$bg), ink $([int]$fg)) -> $dst"
