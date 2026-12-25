# Adds the virtue (v) and hadith reference (s) of each morning/evening dhikr to web/adhkar.json, and splits the three
# surahs of both lists (id 76) into three entries (76, 176, 276). Run it after convert_adhkar.ps1.
# Source: github.com/Seen-Arabic/Morning-And-Evening-Adhkar-DB (MIT), from the book Hisn al-Muslim. No text is typed here.
# Entries are matched by the hisnmuslim id inside the source's audio link. Clean-up only: the stray symbol-font mark (U+2018),
# a leading comma, a leading "[surah, ayah]" label, and for id 93 the second line, which belongs to id 92.
# Evening wording: 77, 80, 81 and 90 take the full evening text (type 2) of the source; 78 and 89 take the full evening note
# of hisnmuslim.com itself, because the source has vowel mistakes in 89.
# Usage: powershell -ExecutionPolicy Bypass -File tools\add_adhkar_fadl.ps1 -Src <folder with ar.json and LICENSE>
param([Parameter(Mandatory=$true)][string]$Src, [string]$Root = '')
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$u = New-Object Text.UTF8Encoding($false); $p = Join-Path $Root 'web\adhkar.json'
$j = [IO.File]::ReadAllText($p, $u) | ConvertFrom-Json
$db = [IO.File]::ReadAllText((Join-Path $Src 'ar.json'), $u) | ConvertFrom-Json
$sur = @{ 112 = 76; 113 = 176; 114 = 276 }; $m = @{}
function Clean([string]$s) { ($s -replace " ?$([char]0x2018)", '' -replace '\s+', ' ' -replace "^[\s$([char]0x060C)]+", '' -replace '\s+\.$', '.').Trim() }
foreach ($x in $db) {
  if ($x.audio -match 'hisnmuslim\.com/audio/ar/(\d+)\.mp3$') { $id = [int]$Matches[1] } elseif ($x.audio -match '/(11[234])\.mp3$') { $id = $sur[[int]$Matches[1]] } else { continue }
  $ref = [string]$x.source; if ($id -eq 93) { $ref = ($ref -split "`n")[0] }
  if (-not $m.ContainsKey($id)) { $m[$id] = @((Clean (([string]$x.fadl) -replace '^\[[^\]]*\]\s*', '')), (Clean $ref)) }
}
foreach ($n in 'm', 'e') {
  if ($j.$n | Where-Object { $_.id -eq 176 }) { continue }
  $j.$n = @($j.$n | ForEach-Object { if ($_.id -eq 76) { $o = $_; $k = 0; foreach ($q in $o.q) { [pscustomobject][ordered]@{ id = @(76, 176, 276)[$k]; q = @(, $q); n = $o.n; r = $o.r }; $k++ } } else { $_ } })
}
if (-not ($j.s | Where-Object { $_.id -eq 199 })) { # sleep: 99 becomes 99, 199, 299; Ayat al-Kursi and the end of al-Baqarah come first
  $o = $j.s | Where-Object { $_.id -eq 99 }; $z = 0..2 | ForEach-Object { $h = [ordered]@{ id = @(99, 199, 299)[$_]; q = @(, $o.q[$_]) }; if ($_ -eq 0) { $h.b = $o.b }; if ($_ -eq 2) { $h.f = $o.f }; $h.n = $o.n; $h.r = $o.r; [pscustomobject]$h }
  $j.s = @($j.s | Where-Object { $_.id -in 100, 101 }) + @($z) + @($j.s | Where-Object { $_.id -notin 99, 100, 101 })
}
$x = $j.s | Where-Object { $_.id -eq 101 }; $x | Add-Member v $m[101][0] -Force; $x | Add-Member s $m[101][1] -Force
foreach ($x in $j.e) { if (-not $x.e) { continue }
  if ($x.id -in 78, 89) { $e = [string]$x.e; $x.t = Clean ($e.Substring($e.IndexOf(':') + 1) -replace '\.\s*$', '') }
  else { $y = @($db | Where-Object { $_.type -eq 2 -and $_.audio -match "/ar/$($x.id)\.mp3$" }); if ($y.Count -ne 1) { throw "evening $($x.id)" }; $x.t = Clean $y[0].content }
  $x.PSObject.Properties.Remove('e') }
$no = @()
foreach ($l in $j.m, $j.e) { foreach ($x in $l) {
  if (-not $m.ContainsKey([int]$x.id)) { $no += $x.id; continue }
  $v = $m[[int]$x.id]; if ($v[0]) { $x | Add-Member v $v[0] -Force }; if ($v[1]) { $x | Add-Member s $v[1] -Force } } }
$j | Add-Member fadl 'github.com/Seen-Arabic/Morning-And-Evening-Adhkar-DB (MIT)' -Force
$j | Add-Member fadlLicense ([IO.File]::ReadAllText((Join-Path $Src 'LICENSE'), $u).Trim()) -Force
[IO.File]::WriteAllText($p, ($j | ConvertTo-Json -Depth 6 -Compress), $u)
"evening $($j.e.Count), morning $($j.m.Count), with virtue $(@($j.m | Where-Object v).Count), with source $(@($j.m | Where-Object s).Count), unmatched: $no"