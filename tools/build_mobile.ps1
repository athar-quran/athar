# Build the installable phone version (mobile/) from web/index.html.
# PowerShell port of build_mobile.py, for machines without Python.
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build_mobile.ps1 -CacheVersion 11 [-Out <dir>]
param(
  [Parameter(Mandatory=$true)][int]$CacheVersion,
  [string]$Root = '',
  [string]$Out = '',
  [switch]$Beta,
  # Leaves the hadith section out of this build (pages, texts, pictures, credits); only a locked card stays on the home page. The source in web/ is not touched.
  [switch]$NoHadith,
  # Locks the groups: the section opens and says 'soon', and nothing in it reads or writes the database.
  [switch]$NoGroups,
  # Path to a Firebase web config (JSON). Without it the build has no account layer, only local storage.
  [string]$Firebase = '',
  [string]$Contact = '',
  # Android app: address of ATHAR's own files (ends with /). Muezzin voices and every tafsir book but Al-Muyassar are left out of the app,
  # and the reader downloads the ones they want from inside it.
  [string]$Assets = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
if (-not $Out) { $Out = Join-Path $Root $(if ($Beta) { 'beta' } else { 'mobile' }) }
$utf8 = New-Object System.Text.UTF8Encoding($false)
$s = [IO.File]::ReadAllText((Join-Path $Root 'web/index.html'), $utf8)

if ($NoHadith) {
  foreach ($x in @(
    "\`$\{hqCard\('#hadith','hadith',tr\('[^']*','Hadith'\),tr\('[^']*','The six hadith books'\)\)\}",
    "else if\(h==='hadith'\)vHadith\(\);else if\(h==='hadith-saved'\)vHdSaved\(\);else if\(\(m=h\.match\(/\^hadith-[^;]*;",
    "\['book',tr\('\u0627\u0644\u062D\u062F\u064A\u062B','Hadith'\),tr\('[^']*','[^']*'\)\],")) {
    if (([regex]::Matches($s, $x)).Count -ne 1) { throw "NoHadith anchor: $x" }
    # The card stays visible with a small lock (v256); routes and texts are removed.
    $to = if ($x -match "hqCard") { [regex]::Match($s, $x).Value -replace "^\`$\{hqCard\('#hadith',", '${hqLock(' -replace "tr\('[^']*','The six hadith books'\)", "tr('\u0642\u0631\u064A\u0628\u0627\u064B','Coming soon')" } else { '' }
    $at = [regex]::Match($s, $x); $s = $s.Remove($at.Index, $at.Length).Insert($at.Index, $to)
  }
}

if ($NoGroups) {
  if (([regex]::Matches($s, 'const GLK=false,')).Count -ne 1) { throw 'NoGroups anchor' }
  $s = $s.Replace('const GLK=false,', 'const GLK=true,')
}

if ($Assets) {
  if ($Assets -notmatch '^https://[a-z0-9.-]+/([a-z0-9/_-]+/)?$') { throw 'Assets must be an https folder address ending with /' }
  if (([regex]::Matches($s, [regex]::Escape("const DLB='';"))).Count -ne 1) { throw 'DLB anchor not found' }
  $s = $s.Replace("const DLB='';", "const DLB='$Assets';")
}

$WS = @'
function webSpeech(){const R=window.SpeechRecognition||window.webkitSpeechRecognition;if(!R)return null;let r=null,fin=null,par=null,st=null,want=false;
 const mk=()=>{r=new R();r.lang='ar-SA';r.continuous=true;r.interimResults=true;r.maxAlternatives=5;
  r.onresult=e=>{let p='';for(let i=e.resultIndex;i<e.results.length;i++){const x=e.results[i];if(x.isFinal){if(fin)fin({text:x[0].transcript,confidence:x[0].confidence,alts:[...x].slice(1).map(v=>v.transcript)})}else p+=x[0].transcript}if(par)par({text:p})};
  r.onerror=e=>{const w={'not-allowed':'not_granted','service-not-allowed':'not_granted','audio-capture':'failed',network:'network'}[e.error];if(w){want=false;if(st)st({state:'idle',reason:w})}};
  r.onend=()=>{if(want){const again=()=>{try{r.start();return true}catch(e){return false}};if(again())return;setTimeout(()=>{if(want&&!again()&&st)st({state:'idle',reason:'failed'})},300);return}if(st)st({state:'idle',reason:'stopped'})}};
 return {start(){want=true;mk();r.start();return Promise.resolve()},stop(){want=false;try{if(r)r.stop()}catch(e){}return Promise.resolve()},onFinal(f){fin=f},onPartial(f){par=f},onState(f){st=f}}}
function wireDict(d){DICT=d;try{DICT.onFinal(({text,confidence,alts})=>handleText(text||'',confidence,alts));DICT.onPartial(({text})=>partialText(text||''));DICT.onState(({state,reason})=>{if(state==='idle')rcIdle(reason)})}catch(e){}const n=$('#rnoDict');if(n)n.hidden=true}
function initWebSpeech(){const w=webSpeech();if(w)wireDict(w)}
if('serviceWorker' in navigator){const hadSW=!!navigator.serviceWorker.controller;let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadSW&&!reloaded){reloaded=true;try{if(!document.getElementById('splash'))sessionStorage.setItem('athar.noent','1')}catch(e){}location.reload()}});addEventListener('load',()=>navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}))}

'@
$WS = $WS.Replace("`r`n", "`n")

$rep = @(
  @('<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<meta name=`"viewport`" content=`"width=device-width, initial-scale=1, viewport-fit=cover`">`n<link rel=`"manifest`" href=`"manifest.json`">`n<meta name=`"theme-color`" content=`"#0e0f10`">`n<meta name=`"apple-mobile-web-app-capable`" content=`"yes`">`n<meta name=`"mobile-web-app-capable`" content=`"yes`">`n<meta name=`"apple-mobile-web-app-status-bar-style`" content=`"black-translucent`">`n<meta name=`"apple-mobile-web-app-title`" content=`"أثر`">`n<link rel=`"apple-touch-icon`" href=`"icon-180.png`">`n<link rel=`"icon`" href=`"icon-192.png`">"),
  @('.hdr{position:sticky;top:0;z-index:20;background:var(--bg)}',
    ".hdr{position:sticky;top:0;z-index:20;background:var(--bg);padding-top:env(safe-area-inset-top)}`nmain{padding-bottom:calc(100px + env(safe-area-inset-bottom))!important}`n.sheet{padding-bottom:calc(28px + env(safe-area-inset-bottom))}"),
  @('تنبيه صادق: التعرف يعتمد على خدمة عامة لتحويل الكلام إلى نص (من Claude)',
    'تنبيه صادق: التعرف يعتمد على خدمة تحويل الكلام إلى نص الموجودة في متصفح جهازك'),
  @('يُحفظ في متصفحك، ويُزامَن بشكل خاص مع حسابك في Claude عند تسجيل الدخول، ولا يراه غيرك.',
    'يُحفظ على جهازك فقط، ولا يراه غيرك.'),
  @('Progress is stored in your browser and privately synced to your Claude account.',
    'Progress is stored only on your device. No one else can see it.'),
  @('وضع الضيف — التقدم محفوظ في هذا المتصفح فقط',
    'تقدمك محفوظ على هذا الجهاز'),
  @('/* ===== البدء ===== */',
    ("/* ===== التعرف على الصوت من المتصفح (نسخة الجوال) ===== */`n" + $WS + "`n/* ===== البدء ===== */")),
  @('(async()=>{try{if(!window.claude||!window.claude.use)return;',
    '(async()=>{try{if(!window.claude||!window.claude.use){initWebSpeech();return}'),
  @('if(dict){DICT=dict;try{',
    'if(!dict)initWebSpeech();if(dict){DICT=dict;try{'),
  @("نسخة الويب التجريبية','Web preview')} 0.2",
    "نسخة الجوال','Mobile')} 0.5")
)
foreach ($p in $rep) {
  $a = $p[0]; $b = $p[1]
  $n = ([regex]::Matches($s, [regex]::Escape($a))).Count
  if ($n -ne 1) { throw "Expected exactly 1 match, found ${n}: $($a.Substring(0, [Math]::Min(50, $a.Length)))" }
  $s = $s.Replace($a, $b)
}

# iPhone launch screens (tools/make_splash.ps1) and no automatic phone-number links (prayer times, ayah numbers).
$spl = Join-Path $Root 'web/splash/links.txt'
if (-not (Test-Path $spl)) { throw 'web/splash/links.txt missing: run tools\make_splash.ps1 first' }
$ic = '<link rel="icon" href="icon-192.png">'
if (([regex]::Matches($s, [regex]::Escape($ic))).Count -ne 1) { throw 'icon link not found' }
$s = $s.Replace($ic, $ic + "`n<meta name=`"format-detection`" content=`"telephone=no`">`n" + ([IO.File]::ReadAllText($spl, $utf8).Replace("`r", '')))

# Account layer: sync.js + cloud.js are added only when a real Firebase config is supplied.
$fb = $null
if ($Firebase) {
  $fb = [IO.File]::ReadAllText((Resolve-Path $Firebase).Path, $utf8) | ConvertFrom-Json
  foreach ($k in 'apiKey', 'authDomain', 'projectId', 'appId') { if (-not $fb.$k) { throw "Firebase config: $k is missing" } }
  if ($fb.private_key -or $fb.type -eq 'service_account') { throw 'This is a service account key. It must never enter the app.' }
  $sync = [IO.File]::ReadAllText((Join-Path $Root 'web/sync.js'), $utf8) -replace "(?m)^if\(typeof module!=='undefined'.*$", ''
  $cloud = [IO.File]::ReadAllText((Join-Path $Root 'web/cloud.js'), $utf8)
  $slot = '/*FIREBASE_CONFIG*/null'
  if (-not $cloud.Contains($slot)) { throw 'cloud.js config slot not found' }
  $cloud = $cloud.Replace($slot, ($fb | ConvertTo-Json -Compress))
  $s = $s.Replace('/* ===== البدء ===== */', ($sync + "`n" + $cloud + "`n/* ===== البدء ===== */").Replace("`r", ''))
  $old = 'يُحفظ على جهازك فقط، ولا يراه غيرك.'
  if (([regex]::Matches($s, [regex]::Escape($old))).Count -ne 1) { throw 'data usage text not found' }
  $s = $s.Replace($old, 'يُحفظ على جهازك. وإذا سجّلت الدخول يُزامَن مع حسابك على خوادم Google Firebase، ولا يقرؤه مستخدم غيرك.')
  $old = 'Progress is stored only on your device. No one else can see it.'
  if (([regex]::Matches($s, [regex]::Escape($old))).Count -ne 1) { throw 'English data usage text not found' }
  $s = $s.Replace($old, 'Progress is stored on your device. If you sign in, it is synced to your account on Google Firebase servers, and no other user can read it.')
}

# -Beta: a test build hosted under <site>/beta/. It shares the origin with production, so every storage key,
# cache name and the app identity must differ, or the two versions would overwrite each other's data.
if ($Beta) {
  foreach ($k in "'athar.state", "'athar.intro", "'athar.actp", "'athar.adhan", "'athar-audio'", "'athar-tafsir'", "'athar-azan'", "'athar-hadith","'athar.engine'", "'athar-engine'", "'athar.hello'", "'athar.rec'", "'athar-rec'", "'athar.wx'", "'athar.qibla'") {
    if (-not $s.Contains($k)) { throw "storage key not found: $k" }
    $s = $s.Replace($k, $k.Replace("'athar", "'athar-beta"))
  }
  if ($fb) { if (-not $s.Contains("SMEM='athar.sync'")) { throw 'sync key not found' }; $s = $s.Replace("SMEM='athar.sync'", "SMEM='athar-beta.sync'") }
  # Data files are byte-identical to production, so the test build reads them from the parent folder.
  # The icon is new (web/icons, tools/make_icons.ps1), so the test build carries its own copy.
  foreach ($f in 'quran.json', 'tafsir.json', 'hafs.json') {
    if (([regex]::Matches($s, [regex]::Escape("fetch('$f')"))).Count -lt 1) { throw "fetch not found: $f" }
    $s = $s.Replace("fetch('$f')", "fetch('../$f')")
  }
  $s = $s.Replace('"icon-180.png"', '"icons/icon-180.png"').Replace('"icon-192.png"', '"icons/icon-192.png"').Replace("'icon-192.png'", "'icons/icon-192.png'").Replace('"icon-512.png"', '"icons/icon-512.png"')
  if ($s -match "(localStorage|caches)\.\w+\('athar[.-](?!beta)") { throw 'beta build still uses a production storage key' }
  foreach ($r in @(
    @('<meta name="apple-mobile-web-app-title" content="أثر">', '<meta name="apple-mobile-web-app-title" content="أثر تجريبي"><meta name="robots" content="noindex">'),
    @('<title>أثر', '<title>(تجريبي) أثر'),
    @("نسخة الجوال','Mobile')} 0.5", "نسخة تجريبية v$CacheVersion','Test build v$CacheVersion')}"),
    @("main{padding-bottom:calc(100px", ".hdr::before{content:`"نسخة تجريبية v$CacheVersion`";display:block;text-align:center;font-size:13px;padding:4px;background:var(--em);color:#1a1305}`nmain{padding-bottom:calc(100px"))) {
    if (([regex]::Matches($s, [regex]::Escape($r[0]))).Count -ne 1) { throw "beta anchor: $($r[0])" }
    $s = $s.Replace($r[0], $r[1])
  }
}

# Content-Security-Policy: only the app's own inline script (by hash) may run. GitHub Pages cannot send
# custom headers, so it is a <meta>. The hash is recomputed on every build.
$m = [regex]::Matches($s, '(?s)<script>(.*?)</script>')
if ($m.Count -ne 1 -or ([regex]::Matches($s, '<script')).Count -ne 1) { throw 'Expected exactly one inline <script>' }
if ($s.Contains("`r")) { throw 'index.html must use LF line endings (the CSP hash depends on it)' }
$sha = [Security.Cryptography.SHA256]::Create()
$hash = [Convert]::ToBase64String($sha.ComputeHash($utf8.GetBytes($m[0].Groups[1].Value)))
$csp = "default-src 'none'; script-src 'sha256-$hash' 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' blob: https://cdn.islamic.network https://everyayah.com; connect-src 'self' https://cdn.islamic.network https://everyayah.com https://api.open-meteo.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'"
if ($fb) {
  $sc = "'self' https://apis.google.com"; $cn = ' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com'; $fr = "https://$($fb.authDomain)"
  if ($fb.appCheckKey) { $sc += ' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/'; $cn += ' https://content-firebaseappcheck.googleapis.com https://www.google.com/recaptcha/'; $fr += ' https://www.google.com/recaptcha/' }
  if ($fb.emulator) { $cn += ' http://127.0.0.1:9099 http://127.0.0.1:8080'; $fr += ' http://127.0.0.1:9099' }
  $csp = $csp.Replace("script-src 'sha256-$hash' 'self'", "script-src 'sha256-$hash' $sc").Replace("connect-src 'self'", "connect-src 'self'$cn").Replace("img-src 'self' data:", "img-src 'self' data: https://lh3.googleusercontent.com") + "; frame-src $fr"
}
if ($Assets) { $csp = $csp.Replace("connect-src 'self'", "connect-src 'self' $(([Uri]$Assets).GetLeftPart('Authority'))") }
$cs = '<meta charset="utf-8">'
if (([regex]::Matches($s, [regex]::Escape($cs))).Count -ne 1) { throw 'charset meta not found' }
$s = $s.Replace($cs, "$cs`n<meta http-equiv=`"Content-Security-Policy`" content=`"$csp`">`n<meta name=`"referrer`" content=`"no-referrer`">")

New-Item -ItemType Directory -Force $Out | Out-Null
[IO.File]::WriteAllText((Join-Path $Out 'index.html'), $s, $utf8)
if (-not $Beta) { foreach ($f in 'quran.json', 'tafsir.json', 'hafs.json', 'adhkar.json') { Copy-Item (Join-Path $Root "web/$f") (Join-Path $Out $f) -Force } }
# Adhkar changed after v20 (virtue and source lines), so the test build carries its own copy.
if ($Beta) { Copy-Item (Join-Path $Root 'web/adhkar.json') (Join-Path $Out 'adhkar.json') -Force }
# Tajweed colours (tools/convert_tajweed.ps1). New since v20, so the test build keeps its own copy instead of reading the parent folder.
Copy-Item (Join-Path $Root 'web/tajweed.json') (Join-Path $Out 'tajweed.json') -Force
# 15-line page layout (tools/convert_lines.ps1)
Copy-Item (Join-Path $Root 'web/lines.json') (Join-Path $Out 'lines.json') -Force
# Tafsir books (tools/convert_tafsir.ps1). The page keeps opened parts in its own cache; the service worker only pre-caches Al-Muyassar.
New-Item -ItemType Directory -Force (Join-Path $Out 'tafsir') | Out-Null
Get-ChildItem (Join-Path $Root 'web/tafsir/*.json') | Where-Object { -not $Assets -or $_.Name -match '^(muyassar.*|[a-z]+)\.json$' } | Copy-Item -Destination (Join-Path $Out 'tafsir') -Force
# The six hadith books (tools/convert_hadith.ps1). Not pre-cached: each opened part is kept by the page in its own cache.
if (-not $NoHadith) {
  New-Item -ItemType Directory -Force (Join-Path $Out 'hadith') | Out-Null
  Copy-Item (Join-Path $Root 'web/hadith/*.json') (Join-Path $Out 'hadith') -Force
}
# On-device recitation engine (web/asr). Not pre-cached: the reader downloads it from settings into the 'athar-engine' cache.
New-Item -ItemType Directory -Force (Join-Path $Out 'asr') | Out-Null
Copy-Item (Join-Path $Root 'web/asr/*') (Join-Path $Out 'asr') -Force
New-Item -ItemType Directory -Force (Join-Path $Out 'splash') | Out-Null
Copy-Item (Join-Path $Root 'web/splash/*.jpg') (Join-Path $Out 'splash') -Force

# ATHAR's own artwork (web/art): home cards, goal and stat icons, prayer skies. Pre-cached, so it also shows offline.
New-Item -ItemType Directory -Force (Join-Path $Out 'art') | Out-Null
Copy-Item (Join-Path $Root 'web/art/*.*') (Join-Path $Out 'art') -Force
# Group scenes (v258): 4.4 MB, loaded on the first visit to the groups, so they are not in the offline list.
New-Item -ItemType Directory -Force (Join-Path $Out 'art/g') | Out-Null
Copy-Item (Join-Path $root 'web/art/g/*') (Join-Path $Out 'art/g') -Force
if ($NoHadith) { Get-ChildItem (Join-Path $Out 'art') -File | Where-Object { $_.Name -match '^(hd-.+|nabawi)\.jpg$' } | Remove-Item }

# Muezzin recordings (IslamWeb, source named in the app). Not pre-cached: the page keeps the ones the reader downloads ('athar-azan').
if (-not $Assets) {
  New-Item -ItemType Directory -Force (Join-Path $Out 'adhan') | Out-Null
  Copy-Item (Join-Path $Root 'web/adhan/*.mp3') (Join-Path $Out 'adhan') -Force
}

# Google's Firebase web library, served from our own folder (web/fb). Without it sign-in cannot start.
if ($fb) {
  New-Item -ItemType Directory -Force (Join-Path $Out 'fb') | Out-Null
  foreach ($x in @('app', 'auth', 'firestore') + $(if ($fb.appCheckKey) { 'app-check' })) {
    $f = Join-Path $Root "web/fb/firebase-$x-compat.js"
    if (Test-Path $f) { Copy-Item $f (Join-Path $Out 'fb') -Force } else { Write-Warning "web/fb/firebase-$x-compat.js is missing: sign-in will not work in this build" }
  }
}

$swSrc = Join-Path $Root 'mobile/sw.js'
$sw = if (Test-Path $swSrc) { [IO.File]::ReadAllText($swSrc, $utf8) } else { '' }
$sw = [regex]::Replace($sw, "const C='athar-v\d+'", "const C='athar-v$CacheVersion'")
if (-not $sw.Contains("'tajweed.json'")) { if (-not $sw.Contains("'adhkar.json',")) { throw 'sw.js CORE list not found' }; $sw = $sw.Replace("'adhkar.json',", "'adhkar.json','tajweed.json',") }
if (-not $sw.Contains("'lines.json'")) { $sw = $sw.Replace("'tajweed.json',", "'tajweed.json','lines.json',") }
if (-not $sw.Contains("'art/")) { $sw = $sw.Replace("'lines.json',", "'lines.json'," + ((Get-ChildItem (Join-Path $Root 'web/art/*.*') | Sort-Object Name | ForEach-Object { "'art/$($_.Name)'," }) -join '')) }
# Artwork added later also joins the offline list.
Get-ChildItem (Join-Path $Root 'web/art/*.*') | Sort-Object Name | ForEach-Object { if (-not $sw.Contains("'art/$($_.Name)'")) { $sw = $sw.Replace("'manifest.json',", "'art/$($_.Name)','manifest.json',") } }
if ($NoHadith) { $sw = [regex]::Replace($sw, "'art/(hd-[a-z]+|nabawi)\.jpg',", '') }
if (-not $sw.Contains('tafsir/muyassar')) {
  $k = ' if(!own&&!font)return;'
  if (-not $sw.Contains($k)) { throw 'sw.js anchor not found' }
  $sw = $sw.Replace("'tajweed.json',", "'tajweed.json','tafsir/muyassar.json','tafsir/muyassar-0.json','tafsir/muyassar-1.json',").Replace($k, $k + "
 if(own&&q.url.includes('/tafsir/')){e.respondWith(hit(q).then(h=>h||fetch(q)));return}")
}
if (-not $sw.Contains('/hadith/')) {
  $k = ' if(!own&&!font)return;'
  $sw = $sw.Replace($k, $k + "
 if(own&&q.url.includes('/hadith/')){e.respondWith(fetch(q));return}")
}
if (-not $sw.Contains('/adhan/')) {
  $k = ' if(!own&&!font)return;'
  $sw = $sw.Replace($k, $k + "
 if(own&&q.url.includes('/adhan/')){e.respondWith(fetch(q));return}")
}
if (-not $sw.Contains('/asr/')) {
  $k = ' if(!own&&!font)return;'
  $sw = $sw.Replace($k, $k + "
 if(own&&q.url.includes('/asr/')){e.respondWith((q.cache==='reload'?Promise.resolve():caches.match(q)).then(h=>h||fetch(q)));return}")
}
if ($Beta) {
  $sw = $sw.Replace("const C='athar-v", "const C='athar-beta-v").Replace('/^athar-v\d+$/', '/^athar-beta-v\d+$/')
  foreach ($f in 'quran.json', 'tafsir.json', 'hafs.json') { $sw = $sw.Replace("'$f'", "'../$f'") }
  foreach ($f in 'icon-192.png', 'icon-180.png', 'icon-512.png') { $sw = $sw.Replace("'$f'", "'icons/$f'") }
  New-Item -ItemType Directory -Force (Join-Path $Out 'icons') | Out-Null
  Copy-Item (Join-Path $Root 'web/icons/*.png') (Join-Path $Out 'icons') -Force
  $own = 'const own=q.url.startsWith(base),'
  if (-not $sw.Contains($own)) { throw 'sw.js own check not found' }
  $sw = $sw.Replace($own, 'const own=q.url.startsWith(base)||CORE.some(f=>f.startsWith("../")&&new URL(f,base).href===q.url),')
  if (-not ($sw.Contains("const C='athar-beta-v") -and $sw.Contains('/^athar-beta-v\d+$/'))) { throw 'beta sw.js not isolated' }
  # Upload limits: big engine files are gzipped and cut in 3 MB parts, the two longest tafsir books are gzipped.
  # The test service worker joins and unpacks them again, byte for byte.
  function Get-Gzip([byte[]]$b) { $m = New-Object IO.MemoryStream; $g = New-Object IO.Compression.GZipStream($m, [IO.Compression.CompressionLevel]::Optimal, $true); $g.Write($b, 0, $b.Length); $g.Dispose(); , $m.ToArray() }
  Get-ChildItem (Join-Path $Out 'asr') -File | Where-Object { $_.Name -match '\.\d+$' } | Remove-Item
  $parts = @()
  foreach ($f in Get-ChildItem (Join-Path $Out 'asr') -File | Where-Object { $_.Length -gt 8MB }) {
    $b = Get-Gzip ([IO.File]::ReadAllBytes($f.FullName)); $k = 0
    for ($at = 0; $at -lt $b.Length; $at += 3MB) {
      $len = [Math]::Min(3MB, $b.Length - $at); $piece = New-Object byte[] $len; [Array]::Copy($b, $at, $piece, 0, $len)
      [IO.File]::WriteAllBytes("$($f.FullName).gz.$k", $piece); $k++
    }
    Remove-Item $f.FullName; $parts += "'$($f.Name)':$k"
  }
  foreach ($f in Get-ChildItem (Join-Path $Out 'tafsir') -File | Where-Object { $_.Name -match '^(ibnkathir|tabari)-\d+\.json$' }) {
    [IO.File]::WriteAllBytes("$($f.FullName).gz", (Get-Gzip ([IO.File]::ReadAllBytes($f.FullName)))); Remove-Item $f.FullName
  }
  foreach ($dir in 'asr', 'tafsir') {
    $j = 'h||fetch(q)));return}'; $at = $sw.IndexOf($j, $sw.IndexOf("'/$dir/'")); if ($at -lt 0) { throw "sw.js $dir rule not found" }
    $sw = $sw.Substring(0, $at) + 'h||join(q)));return}' + $sw.Substring($at + $j.Length)
  }
  $sw = $sw.Replace("self.addEventListener('install'", "const PARTS={" + ($parts -join ',') + "};`n" + 'const join=q=>{const n=new URL(q.url).pathname.split("/").pop(),k=PARTS[n],tf=/^(ibnkathir|tabari)-\d+\.json$/.test(n);if(!k&&!tf)return fetch(q);const u=k?[...Array(k).keys()].map(i=>"asr/"+n+".gz."+i):["tafsir/"+n+".gz"];let i=0,rd=null;const s=new ReadableStream({async pull(c){for(;;){if(!rd){if(i===u.length)return c.close();const r=await fetch(new URL(u[i++],base));if(!r.ok)throw new Error("net");rd=r.body.getReader()}const{done,value}=await rd.read();if(done){rd=null;continue}c.enqueue(value);return}}});return new Response(s.pipeThrough(new DecompressionStream("gzip")),{headers:{"Content-Type":tf?"application/json":n.endsWith(".wasm")?"application/wasm":"application/octet-stream"}})};' + "`nself.addEventListener('install'")
  $mf = [IO.File]::ReadAllText((Join-Path $Root 'mobile/manifest.json'), $utf8) | ConvertFrom-Json
  $mf.name = 'أثر (تجريبي)'; $mf.short_name = 'أثر تجريبي'; $mf.id = '/athar/beta/'
  foreach ($i in $mf.icons) { $i.src = 'icons/' + $i.src }
  [IO.File]::WriteAllText((Join-Path $Out 'manifest.json'), ($mf | ConvertTo-Json -Depth 5), $utf8)
}
[IO.File]::WriteAllText((Join-Path $Out 'sw.js'), $sw, $utf8)
# Policy pages (no scripts). The contact line comes from -Contact; without it they point to the public GitHub issues page.
$issues = 'https://github.com/athar-quran/athar/issues'
if ($Contact -and $Contact -notmatch '^[^@\s<>"]+@[^@\s<>"]+\.[a-z]+$') { throw 'Contact must be an email address' }
$line = if ($Contact) { "<a href=`"mailto:$Contact`">$Contact</a>" } else { "<a href=`"$issues`">صفحة الملاحظات على GitHub</a> (صفحة عامة يراها الجميع، فلا تكتب فيها معلومات شخصية)" }
foreach ($f in 'privacy.html', 'terms.html', 'support.html', 'delete-account.html') {
  $h = [IO.File]::ReadAllText((Join-Path $Root "web/pages/$f"), $utf8).Replace("`r", '')
  [IO.File]::WriteAllText((Join-Path $Out $f), $h.Replace('{{CONTACT}}', $line), $utf8)
}
"built mobile $($s.Length) chars, cache athar-v$CacheVersion -> $Out"
