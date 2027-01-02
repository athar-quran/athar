# Owner edition: everything in the public test build, plus the groups with the owner panel and the sky and weather controls.
# It has no account layer and no database: groups are made-up data kept on the phone (the fake database of tools\preview-groups.js).
# Pictures, tafsir, adhan and the engine parts are read from the public build next to it (../beta/), so only small files are uploaded.
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build_owner.ps1 -Version 276 -Out out\site276\owner
param([Parameter(Mandatory=$true)][int]$Version, [Parameter(Mandatory=$true)][string]$Out)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
if (-not [IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $root $Out }
$utf8 = New-Object Text.UTF8Encoding($false)
$tmp = Join-Path $root 'out\owner-tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
& (Join-Path $root 'tools\build_mobile.ps1') -CacheVersion $Version -Beta -NoHadith -Out $tmp | Out-Null
$s = [IO.File]::ReadAllText("$tmp\index.html", $utf8)
function Swap($a, $b) { $n = $script:s.Split([string[]]@($a), 'None').Count - 1; if ($n -ne 1) { throw "anchor x${n}: $a" }; $script:s = $script:s.Replace($a, $b) }

# 1. The made-up groups (first block of preview-groups.js) and the weather controls
$demo = [IO.File]::ReadAllText((Join-Path $root 'tools\preview-groups.js'), $utf8).Replace("`r", '')
$cut = $demo.IndexOf('/* SKYDEMO'); if ($cut -lt 0) { throw 'SKYDEMO' }
$demo = $demo.Substring(0, $cut)
foreach ($p in @(@("KEY='athar-preview.gdemo2'", "KEY='athar-owner.groups'"), @('معاينة: الأعضاء والأرقام غير حقيقية', 'تجربة على جهازك فقط: الأرقام غير حقيقية'))) { if (-not $demo.Contains($p[0])) { throw $p[0] }; $demo = $demo.Replace($p[0], $p[1]) }
$demo = "if(!S.prefs.sex)S.prefs.sex='m';`n" + $demo + [IO.File]::ReadAllText((Join-Path $root 'tools\owner-sky.js'), $utf8).Replace("`r", '')
Swap "applyPrefs();`nconst SPN=" ($demo + "`napplyPrefs();`nconst SPN=")

# 2. Name and storage of its own
$s = $s.Replace('athar-beta', 'athar-owner').Replace("نسخة تجريبية v$Version", "المالك v$Version").Replace("Test build v$Version", "Owner v$Version")
Swap '<title>(تجريبي) أثر' '<title>المالك – أثر'
Swap 'content="أثر تجريبي"' 'content="المالك"'

# 3. Shared files come from ../beta/
$s = [regex]::Replace($s, "(?<=[(`"'=, ])art/(?=[A-Za-z`$'])", '../beta/art/')
Swap "const DLB='';" "const DLB='../beta/';"
$s = $s.Replace('"splash/', '"../beta/splash/').Replace('"icons/', '"../beta/icons/').Replace("'icons/", "'../beta/icons/")
foreach ($f in 'adhkar.json', 'tajweed.json', 'lines.json') { if (-not $s.Contains("fetch('$f')")) { throw "fetch $f" }; $s = $s.Replace("fetch('$f')", "fetch('../beta/$f')") }

# 4. The script changed, so its security hash changes too
$m = [regex]::Matches($s, '(?s)<script>(.*?)</script>'); if ($m.Count -ne 1) { throw 'one script expected' }
$hash = [Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash($utf8.GetBytes($m[0].Groups[1].Value)))
if (([regex]::Matches($s, "'sha256-[A-Za-z0-9+/=]+'")).Count -ne 1) { throw 'hash' }
$s = [regex]::Replace($s, "'sha256-[A-Za-z0-9+/=]+'", { param($x) "'sha256-$hash'" })
if ($s -match 'firebaseapp|firestore\.googleapis') { throw 'the owner edition must not know any database' }

# 5. Service worker and manifest
$w = [IO.File]::ReadAllText("$tmp\sw.js", $utf8).Replace('athar-beta', 'athar-owner')
foreach ($d in "'art/", "'tafsir/", "'icons/") { $w = $w.Replace($d, $d.Replace("'", "'../beta/")) }
foreach ($f in 'adhkar.json', 'tajweed.json', 'lines.json') { $w = $w.Replace("'$f'", "'../beta/$f'") }
$w = $w.Replace('"asr/"+n', '"../beta/asr/"+n').Replace('"tafsir/"+n', '"../beta/tafsir/"+n')
$k = 'const own=q.url.startsWith(base)||'; if (-not $w.Contains($k)) { throw 'own' }
$w = $w.Replace($k, $k + 'q.url.startsWith(new URL("../beta/",base).href)||')
$j = [IO.File]::ReadAllText("$tmp\manifest.json", $utf8) | ConvertFrom-Json
$j.name = 'أثر – المالك'; $j.short_name = 'المالك'; $j.id = '/athar/owner/'
foreach ($i in $j.icons) { $i.src = '../beta/' + $i.src }

if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory -Force "$Out\asr" | Out-Null
[IO.File]::WriteAllText("$Out\index.html", $s, $utf8)
[IO.File]::WriteAllText("$Out\sw.js", $w, $utf8)
[IO.File]::WriteAllText("$Out\manifest.json", ($j | ConvertTo-Json -Depth 5), $utf8)
Get-ChildItem "$tmp\asr" -File | Where-Object { $_.Name -notmatch '\.gz\.\d+$' } | Copy-Item -Destination "$Out\asr"
Get-ChildItem $tmp -File -Filter *.html | Where-Object { $_.Name -ne 'index.html' } | Copy-Item -Destination $Out
Remove-Item $tmp -Recurse -Force
"owner v$Version -> $Out"
