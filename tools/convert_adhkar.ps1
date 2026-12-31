# Build web/adhkar.json from Hisn al-Muslim (hisnmuslim.com/api/ar/27.json and 28.json).
# No dhikr text is typed here: texts, notes and counts come from the source. Quran passages are replaced by
# references, so the app shows them from its own verified Mushaf text.
# Usage: powershell -ExecutionPolicy Bypass -File tools\convert_adhkar.ps1 -Src <folder with hisn27.json, hisn28.json>
param([Parameter(Mandatory=$true)][string]$Src, [string]$Root = '')
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$u = New-Object Text.UTF8Encoding($false)
function Read-Set($n) { $j = [IO.File]::ReadAllText((Join-Path $Src "hisn$n.json"), $u).TrimStart([char]0xFEFF) | ConvertFrom-Json; $j.($j.PSObject.Properties.Name) }
function Clean([string]$s) { ($s -replace '\s+', ' ' -replace 'ـ{2,}', '' -replace '\s+([،.:])', '$1' -replace '^[\s.]+', '').Trim() }
# Quran passages by source id: [surah, from, to]
$quran = @{ 75 = @(,@(2,255,255)); 76 = @(@(112,1,4),@(113,1,5),@(114,1,6)); 99 = @(@(112,1,4),@(113,1,5),@(114,1,6)); 100 = @(,@(2,255,255)); 101 = @(,@(2,285,286)) }
$open = [string][char]0xFD3F; $close = [string][char]0xFD3E
function Convert-Item($x) {
  $id = [int]$x.ID; $raw = [string]$x.ARABIC_TEXT
  # Typos in the source vowel marks. Each correct form is in the same source: 98 as in item 90 (nabiyyina), 80 as in its own
  # evening text (malaikataka), 110 has a space before the kasra. Only the mark changes, never a letter.
  if ($id -eq 98) { $raw = $raw -replace "$([char]0x646)$([char]0x64E)$([char]0x628)$([char]0x64E)(?=$([char]0x64A))", "$([char]0x646)$([char]0x64E)$([char]0x628)$([char]0x650)" }
  if ($id -eq 80) { $raw = $raw -replace "(?<=$([char]0x626)$([char]0x650)$([char]0x643)$([char]0x64E)$([char]0x62A))$([char]0x650)(?=$([char]0x643))", [string][char]0x64E }
  if ($id -eq 110) { $raw = $raw -replace "$([char]0x629) $([char]0x650)", "$([char]0x629)$([char]0x650)" } $r = [int]$x.REPEAT; $o = [ordered]@{ id = $id }
  $eve = @([regex]::Matches($raw, '\[([^\]]+)\]') | ForEach-Object { Clean $_.Groups[1].Value })
  $body = Clean ([regex]::Replace($raw, '\[[^\]]+\]', ''))
  if ($quran.ContainsKey($id)) {
    $o.q = $quran[$id]
    if ($id -eq 99) { # instructions before and after the passages
      $o.b = Clean ($body.Substring(0, $body.IndexOf([string][char]0x0628 + [char]0x0633 + [char]0x0645 + ' ')) -replace '^\(\(', '')
      $tail = $body.Substring($body.LastIndexOf([char]0xFD3E) + 1); if (-not $tail) { throw 'tail' }
      $k = $tail.IndexOf('))'); $o.f = Clean $tail.Substring(0, $k); $note = Clean ($tail.Substring($k + 2))
    } else { $note = Clean ($body.Substring($body.LastIndexOf([char]0xFD3E) + 1)); if ($id -eq 75) { $o.b = Clean $body.Substring(0, $body.IndexOf([char]0xFD3F)) } }
  } else {
    $a = $body.IndexOf('(('); $z = $body.LastIndexOf('))'); if ($a -ne 0 -or $z -lt 0) { throw "format $id" }
    # 106 ends with ")))": the first bracket belongs to the text
    if ($body.Substring($z - 1, 1) -eq ')' ) { } ; $o.t = Clean $body.Substring(2, $z - 2); $note = Clean $body.Substring($z + 2)
    if ($id -eq 106) { $o.t = Clean $body.Substring(2, $body.LastIndexOf('))') - 2); $note = '' }
  }
  $note = ($note -replace '^[.\s]+|[.\s]+$', '').Trim(); if ($note) { $o.n = $note }
  if ($eve.Count) { $o.e = $eve }
  # counts written in the text win over the API field
  $plain = [regex]::Replace("$note $($o.t)", '[ً-ْٰ]', '')
  if ($plain -match ([string][char]0x0633 + [char]0x0628 + [char]0x0639 + ' ' + [char]0x0645 + [char]0x0631)) { $r = 7 }
  if ($id -eq 106) { $r = 100 }
  $o.r = $r; $o
}
$ms = Read-Set 27 | ForEach-Object { Convert-Item $_ }; $sl = Read-Set 28 | ForEach-Object { Convert-Item $_ }
if ($ms.Count -ne 24 -or $sl.Count -ne 13) { throw 'unexpected counts' }
# The source marks 93, 94, 95 "when morning comes", 97 "when evening comes", 96 "a hundred times a day" (shown in the morning)
$out = [ordered]@{ source = 'Hisn al-Muslim, hisnmuslim.com/api/ar/27.json and 28.json'
  m = @($ms | Where-Object { $_.id -ne 97 }); e = @($ms | Where-Object { $_.id -notin 93, 94, 95, 96 }); s = @($sl) }
[IO.File]::WriteAllText((Join-Path $Root 'web\adhkar.json'), ($out | ConvertTo-Json -Depth 6 -Compress), $u)
"morning $($out.m.Count), evening $($out.e.Count), sleep $($out.s.Count)"
