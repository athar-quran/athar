# Tiny static file server for testing web/ or mobile/ locally (no Python or Node needed).
# Usage: powershell -ExecutionPolicy Bypass -File tools\serve.ps1 -Dir mobile -Port 8765
param([string]$Dir = 'mobile', [int]$Port = 8765)
$root = if ([IO.Path]::IsPathRooted($Dir)) { $Dir } else { Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) $Dir }
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8'; '.wasm'='application/wasm'; '.mp3'='audio/mpeg'; '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.ttf'='font/ttf'; '.css'='text/css; charset=utf-8'; '.mov'='video/mp4'; '.mp4'='video/mp4'; '.webp'='image/webp'; '.webmanifest'='application/manifest+json'; '.svg'='image/svg+xml' }
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
"serving $root on http://localhost:$Port/"
while ($l.IsListening) {
  $c = $l.GetContext()
  $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath.TrimStart('/'))
  if (-not $p -or $p.EndsWith('/')) { $p += 'index.html' }
  $f = [IO.Path]::GetFullPath((Join-Path $root $p))
  if ($f.StartsWith($root) -and (Test-Path $f -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($f)
    $ext = [IO.Path]::GetExtension($f).ToLower()
    $c.Response.ContentType = $(if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' })
    $c.Response.ContentLength64 = $bytes.Length
    $c.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
