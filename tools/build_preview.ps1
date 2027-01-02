# Build the private preview page (a Claude artifact, nothing goes to GitHub) from web/.
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build_preview.ps1 -Version 56
param([Parameter(Mandatory=$true)][int]$Version)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$out = Join-Path $root 'out\preview'
$utf8 = New-Object Text.UTF8Encoding($false)
$s = [IO.File]::ReadAllText((Join-Path $root 'web\index.html'), $utf8)
$about = 'A private test copy of ATHAR, an Arabic Quran app: Mushaf reading, recitation practice, memorisation, goals and daily worship tracking. Dark theme with gold accents, right to left, made for phones. Also described as a Quran companion or prayer and worship tracker.'
foreach ($r in @(
  @('<title>أثر – ATHAR</title>', "<title>أثر – معاينة</title>`n<meta name=`"claude:search`" content=`"$about`">`n<link rel=`"icon`" href=`"icon-512.png`">`n<link rel=`"apple-touch-icon`" href=`"icon-512.png`">"),
  @('.hdr{position:sticky;top:0;z-index:20;background:var(--bg)}', ".hdr{position:sticky;top:0;z-index:20;background:var(--bg)}`n.hdr::before{content:`"معاينة خاصة v$Version`";display:block;text-align:center;font-size:13px;padding:4px;background:var(--em);color:#1a1305}"),
  @("نسخة الويب التجريبية','Web preview')} 0.2", "معاينة خاصة v$Version','Private preview v$Version')}")
)) {
  if (([regex]::Matches($s, [regex]::Escape($r[0]))).Count -ne 1) { throw "anchor: $($r[0])" }
  $s = $s.Replace($r[0], $r[1])
}
# Own storage keys, so the preview never mixes with another copy of the app
foreach ($k in "'athar.state", "'athar.intro", "'athar.actp", "'athar.adhan", "'athar-tafsir'", "'athar-hadith","'athar.engine'", "'athar.hello'", "'athar.rec'", "'athar.wx'", "'athar-rec'", "'athar-engine'") {
  if (-not $s.Contains($k)) { throw "storage key not found: $k" }
  $s = $s.Replace($k, $k.Replace("'athar", "'athar-preview"))
}
# Groups need a real server. The preview alone gets a made-up group on this device, clearly labelled, to show the screens.
$demo = [IO.File]::ReadAllText((Join-Path $root 'tools\preview-groups.js'), $utf8)
$at = "applyPrefs();`nconst SPN="
if (-not $s.Contains($at)) { throw 'start anchor' }
$s = $s.Replace($at, $demo + "`n" + $at)
New-Item -ItemType Directory -Force $out | Out-Null
[IO.File]::WriteAllText((Join-Path $out 'index.html'), $s, $utf8)
foreach ($f in 'quran.json', 'tafsir.json', 'hafs.json', 'adhkar.json', 'tajweed.json', 'lines.json', 'qcf4.json', 'icon-512.png') { Copy-Item (Join-Path $root "web\$f") (Join-Path $out $f) -Force }
# QCF4 mushaf fonts: private preview only. Public release needs written permission from the King Fahd Complex.
New-Item -ItemType Directory -Force (Join-Path $out 'qcf4') | Out-Null
Copy-Item (Join-Path $root 'web\qcf4\*') (Join-Path $out 'qcf4') -Force
New-Item -ItemType Directory -Force (Join-Path $out 'tafsir') | Out-Null
Copy-Item (Join-Path $root 'web\tafsir\*.json') (Join-Path $out 'tafsir') -Force
New-Item -ItemType Directory -Force (Join-Path $out 'hadith') | Out-Null
Copy-Item (Join-Path $root 'web\hadith\*.json') (Join-Path $out 'hadith') -Force
New-Item -ItemType Directory -Force (Join-Path $out 'art') | Out-Null
Copy-Item (Join-Path $root 'web\art\*.*') (Join-Path $out 'art') -Force
# Group scenes (v258): 4.4 MB, loaded on the first visit to the groups, so they are not in the offline list.
New-Item -ItemType Directory -Force (Join-Path $out 'art/g') | Out-Null
Copy-Item (Join-Path $root 'web/art/g/*') (Join-Path $out 'art/g') -Force
New-Item -ItemType Directory -Force (Join-Path $out 'adhan') | Out-Null
Copy-Item (Join-Path $root 'web\adhan\*.mp3') (Join-Path $out 'adhan') -Force
Write-Output "preview v$Version -> $out"
