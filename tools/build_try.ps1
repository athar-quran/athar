# Local try-out copy of the installable version, for "Try ATHAR.cmd". Nothing leaves this computer.
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build_try.ps1 -Version 63
param([Parameter(Mandatory=$true)][int]$Version)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$out = Join-Path $root 'out\try'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $root 'mobile\*.png'), (Join-Path $root 'mobile\manifest.json') $out -Force
& (Join-Path $root 'tools\build_mobile.ps1') -CacheVersion $Version -Out $out
