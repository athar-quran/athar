# Build web/lines.json: which words sit on each of the 15 lines of every Mushaf page.
# Source: data/mushaf/madani-15-lines.json from https://github.com/bdsanxz/quran-registry
#         (derived from quran-qcf4 v1.1.0 by Mohamad Hajj Rabee, MIT License. Layout only: no Quran text, no fonts.)
# Usage:  powershell -ExecutionPolicy Bypass -File tools\convert_lines.ps1 -Source <madani-15-lines.json>
#
# Output: {source,license,p:[[line,...]]} one array per page. A line is one of
#   -s       surah name (surah s)
#   0        basmala
#   [s,a,w]  text line that starts at word w (from 0) of ayah a of surah s, and ends where the next line starts.
# Words are the whitespace-separated tokens of web/hafs.json, which is how the page draws them.
param([Parameter(Mandatory=$true)][string]$Source)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$utf8 = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Web.Extensions
$js = New-Object Web.Script.Serialization.JavaScriptSerializer; $js.MaxJsonLength = 2147483647; $js.RecursionLimit = 100
$src = $js.DeserializeObject([IO.File]::ReadAllText($Source, $utf8))
$hafs = $js.DeserializeObject([IO.File]::ReadAllText((Join-Path $root 'web\hafs.json'), $utf8))['t']
$quran = $js.DeserializeObject([IO.File]::ReadAllText((Join-Path $root 'web\quran.json'), $utf8))['surahs']
if ($src['license'] -ne 'MIT' -or $src['layout'].Count -ne 604) { throw 'unexpected source file' }

$letter = [regex]'[\u0621-\u063A\u0641-\u064A\u0671]'
$out = New-Object Text.StringBuilder
[void]$out.Append('{"source":"quran-registry (bdsanxz), from quran-qcf4 v1.1.0 by Mohamad Hajj Rabee, Madinah Mushaf 1441 AH","license":"MIT License. Copyright (c) 2026 Mohamad Hajj Rabee. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.","p":[')
# How many words the source counts in every ayah
$cnt = @{}
foreach ($pg in $src['layout']) { foreach ($ln in $pg['lines']) { if ($ln['type'] -eq 'ayah') { foreach ($r in $ln['ranges']) { $k = "$($r['chapter']):$($r['verse'])"; if ([int]$r['to'] -gt [int]$cnt[$k]) { $cnt[$k] = [int]$r['to'] } } } } }
$cs = 1; $ca = 1; $cw = 0          # the word we expect next (numbered as in the source)
$mark = 0; $moved = 0; $movedPages = @{}; $badCount = New-Object Collections.Generic.List[string]
$map = @{}
function Get-Map([int]$s, [int]$a) {
  # source word number (from 1) -> token number in hafs.json (from 0). A lone mark such as the rub sign is not a word in some editions.
  $k = "$s`:$a"; if ($map.ContainsKey($k)) { return ,$map[$k] }
  $t = @([regex]::Split($hafs[$s - 1][$a - 1], '\s+') | Where-Object { $_ })
  # v[i] = token of hafs.json where source word i+1 starts. In 'all' every token counts; otherwise only tokens with letters do,
  # and a lone mark (the rub sign) starts the line together with the word after it.
  $v = New-Object Collections.Generic.List[int]; $n = [int]$cnt[$k]
  if ($n -eq $t.Count) { for ($i = 0; $i -lt $n; $i++) { $v.Add($i) } }
  else {
    $script:marks++; $st = -1
    for ($i = 0; $i -lt $t.Count; $i++) { if ($letter.IsMatch($t[$i])) { if ($st -ge 0) { $v.Add($st); $st = -1 } else { $v.Add($i) } } elseif ($st -lt 0 -and $i -eq 0) { $st = $i } }
    # 27:20 and 36:22: the source counts the two words before the third as one ("ma liya"); hafs.json writes them apart
    if ($v.Count -eq $n + 1) { for ($i = 0; $i -lt $t.Count - 1; $i++) { $x = $t[$i] -replace '[^\u0621-\u063A\u0641-\u064A]', ''; $y = $t[$i + 1] -replace '[^\u0621-\u063A\u0641-\u064A]', ''; if ($x -match '^\u0648?\u0645\u0627$' -and $y -eq "$([char]0x644)$([char]0x64A)") { [void]$v.Remove($i + 1); "joined in the source: $k word $($i + 1)" | Out-Host; break } } }
    if ($v.Count -ne $n) { $badCount.Add("$k source $n, hafs.json $($t.Count) tokens, $($v.Count) with letters") ; $v.Clear(); for ($i = 0; $i -lt $n; $i++) { $v.Add([Math]::Min($i, $t.Count - 1)) } }
  }
  $map[$k] = @{ v = $v; n = $n }
  return ,$map[$k]
}
$marks = 0
for ($p = 1; $p -le 604; $p++) {
  $pg = $src['layout'][$p - 1]; if ($pg['page'] -ne $p) { throw "page order at $p" }
  $L = New-Object Collections.Generic.List[string]
  foreach ($ln in $pg['lines']) {
    switch ($ln['type']) {
      'surah_name' { if ($ln['chapter'] -ne $cs -or $ca -ne 1 -or $cw -ne 0) { throw "surah name out of place on page $p" }; $L.Add("-$cs") }
      'basmallah' { $L.Add('0') }
      'ayah' {
        $first = $true
        foreach ($r in $ln['ranges']) {
          $s = [int]$r['chapter']; $a = [int]$r['verse']; $m = Get-Map $s $a
          if ($s -ne $cs -or $a -ne $ca -or ([int]$r['from'] - 1) -ne $cw) { throw "gap on page ${p}: expected $cs`:$ca word $cw, got $s`:$a word $($r['from'])" }
          if ($first) { $L.Add("[$s,$a,$($m.v[$cw])]"); $first = $false }
          $cw = [int]$r['to']
          if ($cw -eq $m.n) { $ca++; $cw = 0; if ($ca -gt $hafs[$cs - 1].Count) { $cs++; $ca = 1 } }
          $qp = [int]$quran[$s - 1]['a'][$a - 1][2]
          if ([int]$r['from'] -eq 1 -and $qp -ne $p) { $moved++; $movedPages[$p] = 1 }
        }
      }
      default { throw "unknown line type $($ln['type'])" }
    }
  }
  if ($cw -ne 0) { throw "ayah $cs`:$ca is split between pages $p and $($p + 1)" }
  $want = if ($p -le 2) { 8 } else { 15 }
  if ($L.Count -ne $want) { throw "page $p has $($L.Count) lines" }
  if ($p -gt 1) { [void]$out.Append(',') }
  [void]$out.Append('[' + ($L -join ',') + ']')
}
if ($cs -ne 115) { throw "stopped at $cs`:$ca" }
if ($badCount.Count) { $badCount | Select-Object -First 20; throw "$($badCount.Count) ayahs have a different number of words" }
[void]$out.Append(']}')
[IO.File]::WriteAllText((Join-Path $root 'web\lines.json'), $out.ToString(), $utf8)
"lines.json: 604 pages, 6236 ayahs in order, every word placed once, $($out.Length) bytes"
"ayahs with a lone mark: $marks"
"ayahs on another page than quran.json: $moved, on pages: $((($movedPages.Keys | Sort-Object) -join ' '))"
