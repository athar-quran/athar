# Build web/hafs.json (Mushaf display text) from the King Fahd Complex Hafs package.
# Source: https://qurancomplex.gov.sa/files/fonts/hafs-3.0.zip -> "KFGQPC Hafs V30.docx" (word/document.xml)
# The text is the Complex's own Hafs text, encoded for the KFGQPC Hafs font. Nothing is typed by hand.
# Validates against web/quran.json (Tanzil via Al-Quran Cloud): same surah/ayah counts, and the same
# base letters in every ayah (diacritics, hamza seats and spelling conventions ignored).
# Usage: powershell -ExecutionPolicy Bypass -File tools\convert_hafs.ps1 -DocXml <path to word/document.xml>
param([Parameter(Mandatory=$true)][string]$DocXml, [string]$Root = '')
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$utf8 = New-Object Text.UTF8Encoding($false)

function Get-Skel([string]$s) {
  $sb = New-Object System.Text.StringBuilder
  foreach ($c in $s.ToCharArray()) {
    $cp = [int]$c
    if ($cp -eq 0x0671 -or $cp -eq 0x0622 -or $cp -eq 0x0623 -or $cp -eq 0x0625) { [void]$sb.Append([char]0x0627) }
    elseif ($cp -eq 0x0649) { [void]$sb.Append([char]0x064A) }
    elseif (($cp -ge 0x0621 -and $cp -le 0x063A) -or ($cp -ge 0x0641 -and $cp -le 0x064A)) { [void]$sb.Append($c) }
  }
  $sb.ToString()
}
$x = [IO.File]::ReadAllText($DocXml, [Text.Encoding]::UTF8)
$paras = [regex]::Matches($x, '<w:p[ >].*?</w:p>')
$surahs = New-Object System.Collections.ArrayList
$cur = $null; $bsmCount = 0
foreach ($p in $paras) {
  $t = (([regex]::Matches($p.Value, '<w:t(?: [^>]*)?>([^<]*)</w:t>') | ForEach-Object { $_.Groups[1].Value }) -join '')
  $t = [Net.WebUtility]::HtmlDecode($t).Trim()
  if (-not $t) { continue }
  if ($t -notmatch '۝') {
    if ($t.StartsWith('سُورَةُ')) { $cur = New-Object System.Text.StringBuilder; [void]$surahs.Add(@{ title = $t; body = $cur }) }
    elseif ((Get-Skel $t) -eq (Get-Skel 'بسم الله الرحمن الرحيم')) { $bsmCount++ }
    else { throw "Unexpected paragraph: $t" }
    continue
  }
  if ($null -eq $cur) { throw 'ayah text before first surah header' }
  [void]$cur.Append(' ').Append($t)
}
if ($surahs.Count -ne 114) { throw "surahs: $($surahs.Count)" }
if ($bsmCount -ne 112) { throw "separate basmalas: $bsmCount (expected 112)" }

function Get-Digits([string]$d) { $n = 0; foreach ($c in $d.ToCharArray()) { $n = $n * 10 + ([int]$c - 0x0660) }; $n }
$out = @()
for ($si = 0; $si -lt 114; $si++) {
  $body = $surahs[$si].body.ToString()
  $ms = [regex]::Matches($body, '۝([٠-٩]+)')
  $ayat = @(); $prev = 0; $k = 1
  foreach ($m in $ms) {
    $n = Get-Digits $m.Groups[1].Value
    if ($n -ne $k) { throw "surah $($si+1): expected ayah $k, found $n" }
    $txt = $body.Substring($prev, $m.Index - $prev).Trim()
    if (-not $txt) { throw "surah $($si+1) ayah ${k}: empty" }
    $ayat += , $txt
    $prev = $m.Index + $m.Length; $k++
  }
  if ($body.Substring($prev).Trim()) { throw "surah $($si+1): text after last ayah" }
  $out += , $ayat
}

# --- validate against quran.json (Tanzil) ---
$q = [IO.File]::ReadAllText((Join-Path $Root 'web\quran.json'), $utf8) | ConvertFrom-Json
$bsmSkel = Get-Skel 'بسم الله الرحمن الرحيم'
$total = 0; $bad = @()
for ($si = 0; $si -lt 114; $si++) {
  $qa = $q.surahs[$si].a
  if ($qa.Count -ne $out[$si].Count) { throw "surah $($si+1): Tanzil $($qa.Count) ayahs vs Complex $($out[$si].Count)" }
  for ($ai = 0; $ai -lt $qa.Count; $ai++) {
    $total++
    $a = Get-Skel $qa[$ai][0]; $b = Get-Skel $out[$si][$ai]
    if ($ai -eq 0 -and $si -ne 0 -and $si -ne 8 -and $a.StartsWith($bsmSkel)) { $a = $a.Substring($bsmSkel.Length) }
    if ($a -ne $b) { $bad += "$($si+1):$($ai+1)" }
  }
}
"ayahs: $total; surahs: 114; base-letter mismatches: $($bad.Count)"
if ($bad.Count) { 'first mismatches: ' + (($bad | Select-Object -First 25) -join ' ') }

$json = @{ source = 'King Fahd Glorious Quran Printing Complex, KFGQPC Hafs V30 package (qurancomplex.gov.sa/files/fonts/hafs-3.0.zip). Display text for the KFGQPC Hafs font.'; t = $out } | ConvertTo-Json -Depth 4 -Compress
[IO.File]::WriteAllText((Join-Path $Root 'web\hafs.json'), $json, $utf8)
"wrote web\hafs.json ($([IO.File]::ReadAllBytes((Join-Path $Root 'web\hafs.json')).Length) bytes)"
